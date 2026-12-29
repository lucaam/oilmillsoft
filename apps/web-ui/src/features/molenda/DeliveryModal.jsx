import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Group, List, Loader, Modal, NativeSelect, Paper, Radio, SimpleGrid, Skeleton, Stack, Switch, Text, TextInput, Textarea } from '@mantine/core'
import { IconAlertTriangle, IconDatabase, IconLock } from '@tabler/icons-react'
import { apiFetch, describeError } from '../../lib/api'
import { formatEuro, formatPercent, formatPricePerKg, millToday, toNumber } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, Notice, notify } from '../../ui'
import DetailList from '../booking/DetailList'
import { attemptKeys, codeText, kgText, litersText, parseKg, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import StructuredReasonFields from '../compliance/StructuredReasonFields'
import { EMPTY_STRUCTURED_REASON, structuredReasonBody, structuredReasonState } from '../compliance/complianceModel'

const PREVIEW_DELAY_MS = 300
// a refusal: the delivery's own codes, then the stock's, then the compliance's
const ERROR_NAMESPACES = ['molenda.errors', 'stock.errors', 'compliance.errors']
// a warning: the delivery's (also the compliance's advisories on the molenda), the stock's, the compliance's codes
const WARNING_NAMESPACES = ['molenda.warnings', 'stock.warnings', 'compliance.errors', 'compliance.codes']
const OVERRIDE_REASON_MAX = 200
// the reason of a warning with reason_required (services.molenda.MIN_CONFIRMATION_REASON)
const CONFIRM_REASON = Object.freeze({ min: 10, max: 200 })

// The text of a refused delivery or preview: its code (molenda, stock, compliance), else
// describeError.
export function deliveryErrorText(t, error, fallbackKey) {
  // a late registration names the SIAN term it passed, when the refusal says it
  if (error?.code === 'late_reason_required' && Number.isInteger(error.data?.term_days)) {
    return t('molenda.errors.late_reason_required_term', { term: error.data.term_days })
  }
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
// a warning confirmed with a structured reason (FASCICOLO_NO_SALE under the confirm policy): its
// `reason_codes`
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

// The delivery of a partita, driven by the server's preview: every change asks the preview again
// (debounced), and the molenda, the oil returned or kept in deposit, the cash due and the warnings
// shown are always the server's computation. The confirmation sends the same choices with an
// Idempotency-Key; a 409 confirmation_required shows its warnings and the next confirmation
// confirms them (`acknowledge`, or `confirmations` with a reason where the server requires one,
// structured for a warning with `reason_codes`). Unknown codes get a generic text and are confirmed
// as the others. The real date of a delivery registered later goes to the preview and the record,
// with the reason of a late registration. No undo is registered: a delivery is undone on the card.
export default function DeliveryModal({ ticket, onClose, onDelivered }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const tanks = useStockTanks()
  const base = `/queue-tickets/${ticket.id}/delivery/`
  const number = ticket.queue_number ?? ticket.id

  // the choices; null: the server's default (payment, coverage, withdrawal)
  const [payment, setPayment] = useState(null)
  const [covered, setCovered] = useState(null)
  const [override, setOverride] = useState(false)
  const [overrideKg, setOverrideKg] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [tankId, setTankId] = useState('')
  const [withdrawKg, setWithdrawKg] = useState(null)
  const [notes, setNotes] = useState('')
  // the real date (empty: today, now) and the reason of a late registration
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
  // only the molenda at a value per kg lets the office choose the lines: a percent or a quintal
  // pays the milling lines, whatever is chosen
  const coverageFixed = preview?.covered_selectable !== true
  const coveredKeys = covered ?? lines.filter((line) => line.covered).map((line) => line.key)
  const toggleCovered = changed((key) => {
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
  // a date past the SIAN term needs the reason of the late registration (10-200 characters)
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
      notify.success(t('molenda.delivered', { number }), info || undefined)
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
    // kg of oil per quintal of olives
    quintal: () => t('molenda.rate_per_quintal', { kg: kgText(preview?.molenda_rate) }),
  }
  const molendaRate = molendaRates[preview?.molenda_mode]?.() ?? null
  const tankOptions = [
    { value: '', label: t0b ? t('molenda.tank_same', { tank: tankLabel(batchTank) }) : t('molenda.tank_none') },
    ...tanks.active.map((tank) => ({
      value: String(tank.id),
      label: [tankLabel(tank), tank.name, t('molenda.tank_free', { liters: litersText(tank.free_liters) })].filter(Boolean).join(' · '),
    })),
  ]
  const stat = (subj, value, description, extra = {}) => (
    <Paper withBorder p="sm" data-test-subj={subj} {...extra}>
      {previewLoading ? <Skeleton height={22} width="60%" /> : <Text fz="lg" fw={700}>{value}</Text>}
      <Text size="xs" c="dimmed">{description}</Text>
    </Paper>
  )

  return (
    <Modal opened onClose={onClose} title={t('molenda.title', { number })} size={680} attributes={{ content: { 'data-test-subj': 'delivery-modal' } }}>
      <Stack gap="md">
        {!preview && previewLoading && <Stack gap="xs">{[1, 2, 3, 4, 5].map((key) => <Skeleton key={key} height={14} />)}</Stack>}
        {preview && (
          <>
            <DetailList
              data-test-subj="delivery-oil"
              items={[
                { title: t('molenda.oil_kg'), description: kgText(preview.oil_kg) },
                { title: t('molenda.oil_liters'), description: litersText(preview.oil_liters) },
                { title: t('molenda.yield'), description: preview.yield_percent == null ? '—' : formatPercent(preview.yield_percent, 2) },
                ...(molendaRate ? [{ title: t('molenda.rate'), description: molendaRate }] : []),
              ]}
            />
            {t0b && (
              <Notice tone="info" icon={<IconDatabase size={18} />} title={t('molenda.deposit_callout', { tank: tankLabel(batchTank) })} data-test-subj="delivery-deposit-callout" />
            )}
            <Radio.Group
              name={`delivery-payment-${ticket.id}`}
              label={t('molenda.payment')}
              value={shownPayment}
              onChange={choosePayment}
              data-test-subj="delivery-payment"
            >
              <Group gap="lg" mt="xs">
                <Radio value="cash" label={t('molenda.payment_cash')} disabled={busy} wrapperProps={{ 'data-test-subj': 'delivery-payment-cash' }} />
                <Radio value="oil" label={t('molenda.payment_oil')} disabled={busy || oilPaymentDisabled} wrapperProps={{ 'data-test-subj': 'delivery-payment-oil' }} />
              </Group>
            </Radio.Group>
            {oilPaymentDisabled && (
              <Text size="xs" c="dimmed" data-test-subj="delivery-payment-help">{!(oilKg > 0) ? t('molenda.oil_needs_oil') : t('molenda.oil_needs_mode')}</Text>
            )}
            {oilPreview && lines.length > 0 && (
              <Checkbox.Group label={t('molenda.covered')} description={coverageFixed ? t('molenda.covered_fixed') : undefined}
                value={coveredKeys} data-test-subj="delivery-covered">
                <Stack gap="xs" mt="xs">
                  {lines.map((line) => (
                    <Checkbox
                      key={line.key}
                      value={line.key}
                      label={`${line.description} · ${formatEuro(line.amount)}`}
                      // a toggle starts from the coverage on screen: never from a stale preview
                      disabled={coverageFixed || busy || previewLoading}
                      onChange={() => toggleCovered(line.key)}
                      wrapperProps={{ 'data-test-subj': `delivery-covered-${line.key}` }}
                    />
                  ))}
                </Stack>
              </Checkbox.Group>
            )}
            {oilPreview && (
              <>
                <Switch
                  label={t('molenda.override')}
                  checked={override}
                  onChange={toggleOverride}
                  disabled={busy || (previewLoading && !override)}
                  data-test-subj="delivery-override"
                />
                {override && (
                  <>
                    <DecimalInput
                      label={t('molenda.override_kg')}
                      description={t('molenda.override_computed', { kg: kgText(preview.molenda_kg_computed) })}
                      unit="kg"
                      value={overrideKg}
                      error={overrideInvalid ? t('molenda.override_kg_invalid', { kg: kgText(preview.oil_kg) }) : undefined}
                      onChange={changed((value) => setOverrideKg(value))}
                      disabled={busy}
                      data-test-subj="delivery-override-kg"
                    />
                    <Textarea
                      label={t('molenda.override_reason')}
                      description={t('molenda.no_personal_data')}
                      autosize
                      minRows={2}
                      maxLength={OVERRIDE_REASON_MAX}
                      value={overrideReason}
                      error={reasonMissing ? t('molenda.override_reason_required') : undefined}
                      onChange={changed((event) => setOverrideReason(event.currentTarget.value))}
                      disabled={busy}
                      data-test-subj="delivery-override-reason"
                    />
                  </>
                )}
              </>
            )}
            {/* the tank of the molenda as soon as the oil payment is chosen: with the policy that
                requires one the preview without it is refused, and the operator picks it here */}
            {oil && (
              <NativeSelect
                label={t0b ? t('molenda.tank_t0b') : t('molenda.tank')}
                description={tanks.error ? describeError(tanks.error, t('molenda.tanks_failed')) : undefined}
                data={tankOptions}
                value={tankId}
                onChange={changed((event) => setTankId(event.currentTarget.value))}
                rightSection={tanks.loading ? <Loader size="xs" /> : undefined}
                disabled={busy}
                data-test-subj="delivery-tank"
              />
            )}
            {t0b && (
              <DecimalInput
                label={t('molenda.withdraw_kg')}
                description={t('molenda.withdraw_help')}
                unit="kg"
                value={withdrawKg ?? String(preview.withdraw_kg ?? '')}
                error={withdrawInvalid ? t('molenda.withdraw_invalid') : undefined}
                onChange={changed((value) => setWithdrawKg(value))}
                disabled={busy}
                data-test-subj="delivery-withdraw-kg"
              />
            )}
            <TextInput label={t('molenda.notes')} description={t('molenda.no_personal_data')} maxLength={200} value={notes}
              onChange={(event) => setNotes(event.currentTarget.value)} disabled={busy} data-test-subj="delivery-notes" />
            <DateField label={t('molenda.occurred_on')} description={t('molenda.occurred_on_help')} max={millToday()} value={occurredOn}
              onChange={changed((value) => setOccurredOn(value || ''))} disabled={busy} data-test-subj="delivery-occurred-on" />
            {late && (
              <Textarea
                label={t('molenda.late_reason', { days: late.days, term: late.term_days })}
                description={t('molenda.no_personal_data')}
                autosize
                minRows={2}
                maxLength={CONFIRM_REASON.max}
                value={lateReason}
                error={lateReason.trim() !== '' && !reasonOk(lateReason) ? t('molenda.confirm_reason_invalid', CONFIRM_REASON) : undefined}
                onChange={(event) => setLateReason(event.currentTarget.value)}
                disabled={busy}
                data-test-subj="delivery-late-reason"
              />
            )}
            <SimpleGrid cols={{ base: 2, xs: t0b ? 4 : 3 }} spacing="sm">
              {stat('delivery-molenda-kg', kgText(preview.molenda_kg), t('molenda.molenda_kg'))}
              {stat('delivery-returned-kg', kgText(preview.oil_returned_kg), t0b ? t('molenda.withdrawn_kg') : t('molenda.returned_kg'))}
              {t0b && stat('delivery-kept-kg', kgText(preview.oil_kept_in_stock_kg), t('molenda.kept_kg'))}
              {/* what the customer pays is gross; without a rate only the net is known */}
              {stat(
                'delivery-cash-due',
                formatEuro(preview.amount_due_cash_gross ?? preview.amount_due_cash),
                `${t('molenda.cash_due')} · ${t(preview.amount_due_cash_gross != null ? 'molenda.vat_included' : 'molenda.vat_excluded')}`,
                { 'data-vat-included': preview.amount_due_cash_gross != null ? 'true' : 'false' },
              )}
            </SimpleGrid>
          </>
        )}
        {blockers.length > 0 && (
          <ErrorAlert icon={<IconLock size={18} />} error={t('molenda.blocked')} data-test-subj="delivery-blockers">
            <List size="sm">
              {blockers.map((blocker) => (
                <List.Item key={blocker.id ?? blocker.code}>{codeText(t, blocker.code, ['molenda.blockers', 'compliance.codes'], blocker) ?? blocker.code}</List.Item>
              ))}
            </List>
          </ErrorAlert>
        )}
        {warnings.length > 0 && (
          <Notice
            tone={confirmWarnings || warnings.some((warning) => warning.severity !== 'info') ? 'warning' : 'info'}
            icon={<IconAlertTriangle size={18} />}
            title={confirmWarnings ? t('molenda.confirm_warnings') : t('molenda.warnings_title')}
            data-test-subj="delivery-warnings"
          >
            <Stack gap="sm">
              <List size="sm">
                {warnings.map((warning, index) => (
                  <List.Item key={`${warning.code}-${index}`} data-test-subj={`delivery-warning-${warning.code}`} data-severity={warning.severity || 'warning'}>
                    {deliveryWarningText(t, warning)}
                  </List.Item>
                ))}
              </List>
              {reasonWarnings.filter(isStructured).map((warning) => (
                <Box key={warning.code} data-test-subj={`delivery-confirm-structured-${warning.code}`}>
                  <Text size="xs" mb={4}>{t('molenda.confirm_structured', { warning: deliveryWarningText(t, warning) })}</Text>
                  <StructuredReasonFields
                    value={confirmReasons[warning.code] ?? EMPTY_STRUCTURED_REASON}
                    onChange={(next) => setConfirmReasons((previous) => ({ ...previous, [warning.code]: next }))}
                    showErrors={Boolean(warning.reason_invalid)}
                    serverRefused={Boolean(warning.reason_invalid)}
                    idPrefix={`delivery-confirm-${warning.code}`}
                    testSubj={`delivery-confirm-reason-${warning.code}`}
                  />
                </Box>
              ))}
              {reasonWarnings.filter((warning) => !isStructured(warning)).map((warning) => {
                const value = confirmReasons[warning.code] ?? ''
                const invalid = Boolean(warning.reason_invalid) || (value.trim() !== '' && !reasonOk(value))
                return (
                  <Textarea
                    key={warning.code}
                    label={t('molenda.confirm_reason', { warning: deliveryWarningText(t, warning) })}
                    description={`${t('molenda.confirm_reason_help', CONFIRM_REASON)} ${t('molenda.no_personal_data')}`}
                    autosize
                    minRows={2}
                    maxLength={CONFIRM_REASON.max}
                    value={value}
                    error={invalid ? t('molenda.confirm_reason_invalid', CONFIRM_REASON) : undefined}
                    onChange={(event) => {
                      const text = event.currentTarget.value
                      setConfirmReasons((previous) => ({ ...previous, [warning.code]: text }))
                    }}
                    disabled={busy}
                    data-test-subj={`delivery-confirm-reason-${warning.code}`}
                  />
                )
              })}
            </Stack>
          </Notice>
        )}
        {shownError && (
          <ErrorAlert
            error={deliveryErrorText(t, shownError, submitError ? 'molenda.save_failed' : 'molenda.preview_failed')}
            data-test-subj={`delivery-error-${shownError.code || 'request'}`}
          />
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="delivery-cancel">{t('molenda.cancel')}</Button>
          <Button color="green" onClick={confirm} loading={busy} disabled={!canConfirm} data-test-subj="delivery-confirm">
            {confirmWarnings ? t('molenda.confirm_anyway') : t('molenda.confirm')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
