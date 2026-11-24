import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckboxGroup,
  EuiDescriptionList,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiRadioGroup,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiSwitch,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError } from '../../lib/api'
import { formatEuro, formatPercent, formatPricePerKg, millToday, toNumber } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { attemptKeys, codeText, kgText, litersText, parseKg, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import StructuredReasonFields from '../compliance/StructuredReasonFields'
import { EMPTY_STRUCTURED_REASON, structuredReasonBody, structuredReasonState } from '../compliance/complianceModel'

const PREVIEW_DELAY_MS = 300
// a refusal: the delivery's own codes, then the stock's, then ADM-1's (passed through with their
// status: threshold_missing, ...)
const ERROR_NAMESPACES = ['molenda.errors', 'stock.errors', 'compliance.errors']
// a warning: the delivery's (also ADM-1's advisories on the molenda), the stock's, ADM-1's codes
const WARNING_NAMESPACES = ['molenda.warnings', 'stock.warnings', 'compliance.errors', 'compliance.codes']
const OVERRIDE_REASON_MAX = 200
// the reason of a warning with reason_required (services.molenda.MIN_CONFIRMATION_REASON)
const CONFIRM_REASON = Object.freeze({ min: 10, max: 200 })

// The text of a refused delivery or preview: its code (molenda, stock, compliance), else
// describeError.
export function deliveryErrorText(t, error, fallbackKey) {
  return codeText(t, error?.code, ERROR_NAMESPACES, error?.data) ?? describeError(error, t(fallbackKey))
}

// The text of a warning of the delivery ({code, severity, ...}): the list of codes is open-ended,
// an unknown one gets a generic text with its code (never dropped).
export function deliveryWarningText(t, warning) {
  const generic = warning?.severity === 'info' ? 'stock.warning_generic' : 'molenda.warning_generic'
  return codeText(t, warning?.code, WARNING_NAMESPACES, warning) ?? t(generic, { code: String(warning?.code ?? '') })
}

const reasonOk = (text) => {
  const length = String(text ?? '').trim().length
  return length >= CONFIRM_REASON.min && length <= CONFIRM_REASON.max
}
// a warning confirmed with a structured reason (ADM-1's FASCICOLO_NO_SALE under the confirm
// policy, domain review A1 and A8): its `reason_codes`
const isStructured = (warning) => Array.isArray(warning?.reason_codes) && warning.reason_codes.length > 0
const confirmReasonOk = (warning, value) => (isStructured(warning)
  ? structuredReasonState(value ?? EMPTY_STRUCTURED_REASON) === 'ok'
  : reasonOk(value))

// What the confirmation sends for the warnings of a 409 confirmation_required: every one that
// is not only informative, in `acknowledge`, or in `confirmations` with its reason when it has
// reason_required (the only way the server accepts it): a text, or for a warning with
// `reason_codes` the structured reason {reason_code, reason_date, reason}.
export function confirmationBody(warnings, reasons = {}) {
  const toConfirm = (warnings || []).filter((warning) => warning?.code && warning.severity !== 'info')
  const acknowledge = [...new Set(toConfirm.filter((warning) => !warning.reason_required).map((warning) => warning.code))]
  const confirmations = toConfirm.filter((warning) => warning.reason_required)
    .map((warning) => (isStructured(warning)
      ? { code: warning.code, ...structuredReasonBody(reasons[warning.code] ?? EMPTY_STRUCTURED_REASON) }
      : { code: warning.code, reason: String(reasons[warning.code] ?? '').trim() }))
  return {
    ...(acknowledge.length ? { acknowledge } : {}),
    ...(confirmations.length ? { confirmations } : {}),
  }
}

// The delivery of a partita (docs/specs/fase-2-funzioni-competitor.md F6, amministrazione-sian-
// pacchetti.md §4.3 and §4.5), driven by the server's preview: every change asks the preview
// again (debounced), and what the modal shows (molenda, oil returned, kept in deposit, cash due,
// warnings) is always the server's computation, never the client's. The confirmation sends the
// same choices with an Idempotency-Key; a 409 confirmation_required shows its warnings in
// `delivery-warnings` and the next confirmation confirms them: `acknowledge` with their codes,
// or `confirmations` with a reason (`delivery-confirm-reason-<code>`, 10-200 characters) for a
// warning with reason_required. Unknown codes are shown with a generic text and confirmed as
// the others. No undo is registered: a delivery is undone with "Annulla consegna" on the card
// (§4.5).
// Domain review of wave E: a warning with `reason_codes` (FASCICOLO_NO_SALE) takes the structured
// reason (StructuredReasonFields: `delivery-confirm-reason-<code>-code-<reason>`, the date
// `delivery-confirm-reason-<code>-date`, the text `delivery-confirm-reason-<code>`); the real
// date of a delivery registered later (`delivery-occurred-on`, B4) goes to the preview and the
// record, with the reason of a late registration (`delivery-late-reason`) when the preview says
// `late_registration`.
export default function DeliveryModal({ ticket, onClose, onDelivered }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const tanks = useStockTanks()
  const base = `/queue-tickets/${ticket.id}/delivery/`
  const number = ticket.queue_number ?? ticket.id
  const target = touch ? TOUCH_TARGET : undefined

  // the choices; null: the server's default (payment, coverage, withdrawal)
  const [payment, setPayment] = useState(null)
  const [covered, setCovered] = useState(null)
  const [override, setOverride] = useState(false)
  const [overrideKg, setOverrideKg] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [tankId, setTankId] = useState('')
  const [withdrawKg, setWithdrawKg] = useState(null)
  const [notes, setNotes] = useState('')
  // B4: the real date (empty: today, now) and the reason of a late registration
  const [occurredOn, setOccurredOn] = useState('')
  const [lateReason, setLateReason] = useState('')

  const [preview, setPreview] = useState(null)
  const [previewLoading, setPreviewLoading] = useState(true)
  const [previewError, setPreviewError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [confirmWarnings, setConfirmWarnings] = useState(null)
  // the reasons of the warnings with reason_required, by code (kept while the operator edits)
  const [confirmReasons, setConfirmReasons] = useState({})
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())
  const firstPreview = useRef(true)

  const t0b = preview?.sian_mode === 't0b'
  const shownPayment = payment ?? preview?.payment_mode ?? 'cash'
  const oil = shownPayment === 'oil'
  // the lines, the computed molenda and the tank belong to the preview of the payment shown:
  // right after a switch to oil the preview on screen is still the cash one
  const oilPreview = oil && preview?.payment_mode === 'oil'
  const oilKg = toNumber(preview?.oil_kg) ?? 0
  const overrideValue = parseKg(overrideKg, { zero: true })
  const overrideInvalid = oil && override && (overrideValue === null || Number(overrideValue) > oilKg)
  const reasonMissing = oil && override && overrideReason.trim() === ''
  const withdrawValue = withdrawKg === null ? null : parseKg(withdrawKg, { zero: true })
  const withdrawInvalid = t0b && withdrawKg !== null && withdrawValue === null

  // the preview's query: only what the operator chose (absent = the server's default)
  const query = useMemo(() => {
    const params = new URLSearchParams()
    if (payment) params.set('payment', payment)
    if (oil && covered !== null) params.set('covered', covered.join(','))
    if (oil && override && overrideValue !== null) params.set('molenda_kg', overrideValue)
    if (withdrawValue !== null) params.set('withdraw_kg', withdrawValue)
    if (oil && tankId) params.set('tank_id', tankId)
    if (occurredOn) params.set('occurred_on', occurredOn)
    return params.toString()
  }, [payment, oil, covered, override, overrideValue, withdrawValue, tankId, occurredOn])

  useEffect(() => {
    const controller = new AbortController()
    const delay = firstPreview.current ? 0 : PREVIEW_DELAY_MS
    firstPreview.current = false
    setPreviewLoading(true)
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch(`${base}preview/${query ? `?${query}` : ''}`, { signal: controller.signal })
        setPreview(data)
        setPreviewError(null)
      } catch (failure) {
        if (failure?.name === 'AbortError' || controller.signal.aborted) return
        setPreviewError(failure)
      } finally {
        if (!controller.signal.aborted) setPreviewLoading(false)
      }
    }, delay)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [base, query])

  // any change of the choices asks for a new confirmation
  const changed = (apply) => (...args) => {
    apply(...args)
    setSubmitError(null)
    setConfirmWarnings(null)
  }

  const lines = preview?.lines || []
  const coveredKeys = covered ?? lines.filter((line) => line.covered).map((line) => line.key)
  const toggleCovered = changed((optionId) => {
    const key = optionId.replace(/^delivery-covered-/, '')
    setCovered(coveredKeys.includes(key) ? coveredKeys.filter((item) => item !== key) : [...coveredKeys, key])
  })
  const choosePayment = changed((next) => {
    setPayment(next)
    setCovered(null) // the default coverage of the other mode
  })
  const toggleOverride = changed((event) => {
    const on = event.target.checked
    setOverride(on)
    if (on && overrideKg === '') setOverrideKg(String(preview?.molenda_kg_computed ?? preview?.molenda_kg ?? ''))
  })

  const blockers = preview?.blockers || []
  const warnings = confirmWarnings ?? preview?.warnings ?? []
  const oilPaymentDisabled = !preview?.molenda_available || !(oilKg > 0)
  const reasonWarnings = (confirmWarnings || []).filter((warning) => warning.severity !== 'info' && warning.reason_required)
  const confirmReasonMissing = reasonWarnings.some((warning) => !confirmReasonOk(warning, confirmReasons[warning.code]))
  // B4: a date past the SIAN term needs the reason of the late registration (10-200 characters)
  const late = (preview?.warnings || []).find((warning) => warning.code === 'late_registration') ?? null
  const lateReasonMissing = Boolean(late) && !reasonOk(lateReason)
  const canConfirm = Boolean(preview) && !previewLoading && !previewError && blockers.length === 0
    && !overrideInvalid && !reasonMissing && !withdrawInvalid && !confirmReasonMissing && !lateReasonMissing && !offline.disabled

  const confirm = async () => {
    if (busyRef.current || !canConfirm) return
    busyRef.current = true
    setBusy(true)
    setSubmitError(null)
    const body = {
      payment_mode: shownPayment,
      ...(oil && covered !== null ? { covered_line_ids: covered } : {}),
      ...(oil && override ? { molenda_kg: overrideValue, override_reason: overrideReason.trim() } : {}),
      ...(oil && tankId ? { tank_id: Number(tankId) } : {}),
      ...(t0b && withdrawValue !== null ? { withdraw_kg: withdrawValue } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(occurredOn ? { occurred_on: occurredOn } : {}),
      ...(occurredOn && late ? { late_reason: lateReason.trim() } : {}),
      ...(confirmWarnings ? confirmationBody(confirmWarnings, confirmReasons) : {}),
    }
    try {
      const answer = await apiFetch(base, { method: 'POST', body, idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      const info = (answer?.warnings || []).map((warning) => deliveryWarningText(t, warning)).join(' · ')
      addToast({ title: t('molenda.delivered', { number }), text: info || undefined, color: 'success' })
      onDelivered?.(answer)
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      if (failure?.code === 'confirmation_required') {
        setConfirmWarnings(failure.data?.warnings || [])
      } else {
        setSubmitError(failure)
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const shownError = submitError ?? previewError
  const batchTank = preview?.storage_tank ?? ticket.batch?.storage_tank ?? null
  const molendaRates = {
    percent: () => formatPercent(preview?.molenda_rate, 2),
    value: () => formatPricePerKg(preview?.molenda_rate),
    // B7: kg of oil per quintal of olives
    quintal: () => t('molenda.rate_per_quintal', { kg: kgText(preview?.molenda_rate) }),
  }
  const molendaRate = molendaRates[preview?.molenda_mode]?.() ?? null
  const tankOptions = [
    { value: '', text: t0b ? t('molenda.tank_same', { tank: tankLabel(batchTank) }) : t('molenda.tank_none') },
    ...tanks.active.map((tank) => ({
      value: String(tank.id),
      text: [tankLabel(tank), tank.name, t('molenda.tank_free', { liters: litersText(tank.free_liters) })].filter(Boolean).join(' · '),
    })),
  ]

  return (
    <EuiModal onClose={onClose} data-test-subj="delivery-modal" css={{ maxWidth: 680, width: '100%' }}>
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t('molenda.title', { number })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        {!preview && previewLoading && <EuiSkeletonText lines={5} />}
        {preview && (
          <>
            <EuiDescriptionList
              type="column"
              compressed
              data-test-subj="delivery-oil"
              listItems={[
                { title: t('molenda.oil_kg'), description: kgText(preview.oil_kg) },
                { title: t('molenda.oil_liters'), description: litersText(preview.oil_liters) },
                { title: t('molenda.yield'), description: preview.yield_percent == null ? '—' : formatPercent(preview.yield_percent, 2) },
                ...(molendaRate ? [{ title: t('molenda.rate'), description: molendaRate }] : []),
              ]}
            />
            {t0b && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut size="s" color="primary" iconType="database" title={t('molenda.deposit_callout', { tank: tankLabel(batchTank) })} data-test-subj="delivery-deposit-callout" />
              </>
            )}
            <EuiSpacer size="m" />
            <EuiFormRow label={t('molenda.payment')} fullWidth>
              <EuiRadioGroup
                name={`delivery-payment-${ticket.id}`}
                data-test-subj="delivery-payment"
                idSelected={`delivery-payment-${shownPayment}`}
                onChange={(id) => choosePayment(id.replace(/^delivery-payment-/, ''))}
                options={[
                  { id: 'delivery-payment-cash', label: t('molenda.payment_cash'), 'data-test-subj': 'delivery-payment-cash' },
                  {
                    id: 'delivery-payment-oil',
                    label: t('molenda.payment_oil'),
                    disabled: oilPaymentDisabled,
                    'data-test-subj': 'delivery-payment-oil',
                  },
                ]}
                disabled={busy}
              />
            </EuiFormRow>
            {oilPaymentDisabled && (
              <EuiText size="xs" color="subdued" data-test-subj="delivery-payment-help">
                <p>{!(oilKg > 0) ? t('molenda.oil_needs_oil') : t('molenda.oil_needs_mode')}</p>
              </EuiText>
            )}
            {oilPreview && lines.length > 0 && (
              <EuiFormRow label={t('molenda.covered')} fullWidth>
                <EuiCheckboxGroup
                  data-test-subj="delivery-covered"
                  options={lines.map((line) => ({
                    id: `delivery-covered-${line.key}`,
                    label: `${line.description} · ${formatEuro(line.amount)}`,
                    'data-test-subj': `delivery-covered-${line.key}`,
                  }))}
                  idToSelectedMap={Object.fromEntries(lines.map((line) => [`delivery-covered-${line.key}`, coveredKeys.includes(line.key)]))}
                  onChange={toggleCovered}
                  // a toggle starts from the coverage on screen: never from a stale preview
                  disabled={busy || previewLoading}
                />
              </EuiFormRow>
            )}
            {oilPreview && (
              <>
                <EuiFormRow fullWidth>
                  <EuiSwitch
                    label={t('molenda.override')}
                    checked={override}
                    onChange={toggleOverride}
                    disabled={busy || (previewLoading && !override)}
                    data-test-subj="delivery-override"
                  />
                </EuiFormRow>
                {override && (
                  <>
                    <EuiFormRow
                      label={t('molenda.override_kg')}
                      fullWidth
                      isInvalid={overrideInvalid}
                      error={overrideInvalid ? t('molenda.override_kg_invalid', { kg: kgText(preview.oil_kg) }) : undefined}
                      helpText={t('molenda.override_computed', { kg: kgText(preview.molenda_kg_computed) })}
                    >
                      <EuiFieldNumber
                        fullWidth
                        min={0}
                        step={0.01}
                        inputMode="decimal"
                        append="kg"
                        value={overrideKg}
                        isInvalid={overrideInvalid}
                        onChange={changed((event) => setOverrideKg(event.target.value))}
                        disabled={busy}
                        data-test-subj="delivery-override-kg"
                      />
                    </EuiFormRow>
                    <EuiFormRow
                      label={t('molenda.override_reason')}
                      fullWidth
                      isInvalid={reasonMissing}
                      error={reasonMissing ? t('molenda.override_reason_required') : undefined}
                      helpText={t('molenda.no_personal_data')}
                    >
                      <EuiTextArea
                        fullWidth
                        rows={2}
                        maxLength={OVERRIDE_REASON_MAX}
                        value={overrideReason}
                        isInvalid={reasonMissing}
                        onChange={changed((event) => setOverrideReason(event.target.value))}
                        disabled={busy}
                        data-test-subj="delivery-override-reason"
                      />
                    </EuiFormRow>
                  </>
                )}
              </>
            )}
            {/* the tank of the molenda as soon as the oil payment is chosen: with the policy that
                requires one (domain review B1, the default) the preview without it is refused
                (molenda_tank_required), and the operator picks it here */}
            {oil && (
              <EuiFormRow
                label={t0b ? t('molenda.tank_t0b') : t('molenda.tank')}
                fullWidth
                helpText={tanks.error ? describeError(tanks.error, t('molenda.tanks_failed')) : undefined}
              >
                <EuiSelect
                  fullWidth
                  options={tankOptions}
                  value={tankId}
                  onChange={changed((event) => setTankId(event.target.value))}
                  isLoading={tanks.loading}
                  disabled={busy}
                  data-test-subj="delivery-tank"
                />
              </EuiFormRow>
            )}
            {t0b && (
              <EuiFormRow
                label={t('molenda.withdraw_kg')}
                fullWidth
                isInvalid={withdrawInvalid}
                error={withdrawInvalid ? t('molenda.withdraw_invalid') : undefined}
                helpText={t('molenda.withdraw_help')}
              >
                <EuiFieldNumber
                  fullWidth
                  min={0}
                  step={0.01}
                  inputMode="decimal"
                  append="kg"
                  value={withdrawKg ?? String(preview.withdraw_kg ?? '')}
                  isInvalid={withdrawInvalid}
                  onChange={changed((event) => setWithdrawKg(event.target.value))}
                  disabled={busy}
                  data-test-subj="delivery-withdraw-kg"
                />
              </EuiFormRow>
            )}
            <EuiFormRow label={t('molenda.notes')} fullWidth helpText={t('molenda.no_personal_data')}>
              <EuiFieldText fullWidth maxLength={200} value={notes} onChange={(event) => setNotes(event.target.value)} disabled={busy} data-test-subj="delivery-notes" />
            </EuiFormRow>
            <EuiFormRow label={t('molenda.occurred_on')} helpText={t('molenda.occurred_on_help')} fullWidth>
              <EuiFieldText fullWidth type="date" max={millToday()} value={occurredOn}
                onChange={changed((event) => setOccurredOn(event.target.value || ''))} disabled={busy} data-test-subj="delivery-occurred-on" />
            </EuiFormRow>
            {late && (
              <EuiFormRow
                label={t('molenda.late_reason', { days: late.days, term: late.term_days })}
                fullWidth
                isInvalid={lateReason.trim() !== '' && !reasonOk(lateReason)}
                error={lateReason.trim() !== '' && !reasonOk(lateReason) ? t('molenda.confirm_reason_invalid', CONFIRM_REASON) : undefined}
                helpText={t('molenda.no_personal_data')}
              >
                <EuiTextArea fullWidth rows={2} maxLength={CONFIRM_REASON.max} value={lateReason}
                  onChange={(event) => setLateReason(event.target.value)} disabled={busy} data-test-subj="delivery-late-reason" />
              </EuiFormRow>
            )}
            <EuiSpacer size="m" />
            <EuiFlexGroup gutterSize="m" wrap responsive={false}>
              <EuiFlexItem css={{ minWidth: 140 }}>
                <EuiStat title={kgText(preview.molenda_kg)} description={t('molenda.molenda_kg')} titleSize="s" isLoading={previewLoading} data-test-subj="delivery-molenda-kg" />
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 140 }}>
                <EuiStat title={kgText(preview.oil_returned_kg)} description={t0b ? t('molenda.withdrawn_kg') : t('molenda.returned_kg')} titleSize="s" isLoading={previewLoading} data-test-subj="delivery-returned-kg" />
              </EuiFlexItem>
              {t0b && (
                <EuiFlexItem css={{ minWidth: 140 }}>
                  <EuiStat title={kgText(preview.oil_kept_in_stock_kg)} description={t('molenda.kept_kg')} titleSize="s" isLoading={previewLoading} data-test-subj="delivery-kept-kg" />
                </EuiFlexItem>
              )}
              <EuiFlexItem css={{ minWidth: 140 }}>
                {/* what the customer pays is gross (review C2/D2); without a rate only the net is known */}
                <EuiStat
                  title={formatEuro(preview.amount_due_cash_gross ?? preview.amount_due_cash)}
                  description={`${t('molenda.cash_due')} · ${t(preview.amount_due_cash_gross != null ? 'molenda.vat_included' : 'molenda.vat_excluded')}`}
                  titleSize="s"
                  isLoading={previewLoading}
                  data-test-subj="delivery-cash-due"
                  data-vat-included={preview.amount_due_cash_gross != null ? 'true' : 'false'}
                />
              </EuiFlexItem>
            </EuiFlexGroup>
          </>
        )}
        {blockers.length > 0 && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="danger" iconType="lock" title={t('molenda.blocked')} data-test-subj="delivery-blockers">
              <ul>
                {blockers.map((blocker) => (
                  <li key={blocker.id ?? blocker.code}>{codeText(t, blocker.code, ['molenda.blockers', 'compliance.codes'], blocker) ?? blocker.code}</li>
                ))}
              </ul>
            </EuiCallOut>
          </>
        )}
        {warnings.length > 0 && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut
              size="s"
              color={confirmWarnings || warnings.some((warning) => warning.severity !== 'info') ? 'warning' : 'primary'}
              iconType="warning"
              title={confirmWarnings ? t('molenda.confirm_warnings') : t('molenda.warnings_title')}
              data-test-subj="delivery-warnings"
            >
              <ul>
                {warnings.map((warning, index) => (
                  <li key={`${warning.code}-${index}`} data-test-subj={`delivery-warning-${warning.code}`} data-severity={warning.severity || 'warning'}>
                    {deliveryWarningText(t, warning)}
                  </li>
                ))}
              </ul>
              {reasonWarnings.filter(isStructured).map((warning) => (
                <div key={warning.code} data-test-subj={`delivery-confirm-structured-${warning.code}`}>
                  <EuiSpacer size="s" />
                  <EuiText size="xs"><p>{t('molenda.confirm_structured', { warning: deliveryWarningText(t, warning) })}</p></EuiText>
                  <StructuredReasonFields
                    value={confirmReasons[warning.code] ?? EMPTY_STRUCTURED_REASON}
                    onChange={(next) => setConfirmReasons((previous) => ({ ...previous, [warning.code]: next }))}
                    showErrors={Boolean(warning.reason_invalid)}
                    serverRefused={Boolean(warning.reason_invalid)}
                    idPrefix={`delivery-confirm-${warning.code}`}
                    testSubj={`delivery-confirm-reason-${warning.code}`}
                  />
                </div>
              ))}
              {reasonWarnings.filter((warning) => !isStructured(warning)).map((warning) => {
                const value = confirmReasons[warning.code] ?? ''
                const invalid = Boolean(warning.reason_invalid) || (value.trim() !== '' && !reasonOk(value))
                return (
                  <EuiFormRow
                    key={warning.code}
                    label={t('molenda.confirm_reason', { warning: deliveryWarningText(t, warning) })}
                    fullWidth
                    isInvalid={invalid}
                    error={invalid ? t('molenda.confirm_reason_invalid', CONFIRM_REASON) : undefined}
                    helpText={`${t('molenda.confirm_reason_help', CONFIRM_REASON)} ${t('molenda.no_personal_data')}`}
                  >
                    <EuiTextArea
                      fullWidth
                      rows={2}
                      maxLength={CONFIRM_REASON.max}
                      value={value}
                      isInvalid={invalid}
                      onChange={(event) => setConfirmReasons((previous) => ({ ...previous, [warning.code]: event.target.value }))}
                      disabled={busy}
                      data-test-subj={`delivery-confirm-reason-${warning.code}`}
                    />
                  </EuiFormRow>
                )
              })}
            </EuiCallOut>
          </>
        )}
        {shownError && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut
              size="s"
              color="danger"
              iconType="error"
              title={deliveryErrorText(t, shownError, submitError ? 'molenda.save_failed' : 'molenda.preview_failed')}
              data-test-subj={`delivery-error-${shownError.code || 'request'}`}
            />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="delivery-cancel">{t('molenda.cancel')}</EuiButtonEmpty>
        <EuiButton fill color="success" onClick={confirm} isLoading={busy} isDisabled={!canConfirm} css={target} data-test-subj="delivery-confirm">
          {confirmWarnings ? t('molenda.confirm_anyway') : t('molenda.confirm')}
        </EuiButton>
      </EuiModalFooter>
    </EuiModal>
  )
}
