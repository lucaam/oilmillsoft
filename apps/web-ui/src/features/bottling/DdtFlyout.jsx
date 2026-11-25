import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, fetchAll } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys, tankLabel } from '../stock/stockFormat'
import { REASON_MAX, REASON_MIN, TRANSPORTS, bottlingErrorText, bottlingWarningText, kgText, lineLiters, litersText, parseUnits, reasonValid, sumLiters } from './bottlingModel'
import { printDdt } from './ddtPrint'

// "Emetti DDT" (docs/specs/amministrazione-sian-pacchetti.md §8.3 "DDT", §8.5; domain opinion
// §1, decisions 6-8): the customer (fixed from a request), the date (`ddt-date`: today, never in
// the future; a past day needs a reason, `ddt-backdate-reason`), the transport (`ddt-transport`,
// the carrier `ddt-carrier`), the packages (`ddt-packages`), the causale (`ddt-reason`: empty is
// the default "…in conto deposito"), the lines prefilled from the open lots' balances
// (`ddt-line-<lotCode>-<formatCode>`: the units, at most the available ones) and the customer's
// withdrawals not yet in a DDT (`ddt-bulk-<movementId>`). Issued with `ddt-issue` (POST
// /delivery-notes/, its Idempotency-Key): the number in a success callout (`ddt-issued`) and the
// print (`ddt-print`). No undo: a DDT is voided. Props: { customer?, order?, onClose,
// onIssued(answer) }.
export default function DdtFlyout({ customer = null, order = null, onClose, onIssued }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const today = millToday()
  const fixed = order?.customer ?? customer
  const orderId = order?.id ?? null
  const [customerId, setCustomerId] = useState(fixed?.id ? String(fixed.id) : '')
  const [lots, setLots] = useState(null)
  const [bulk, setBulk] = useState([])
  const [loadError, setLoadError] = useState(null)
  const [units, setUnits] = useState({})
  const [chosenBulk, setChosenBulk] = useState({})
  const [form, setForm] = useState({ date: today, backdateReason: '', transport: 'recipient', carrier: '', packages: '', reason: '', notes: '' })
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [issued, setIssued] = useState(null)
  const [printing, setPrinting] = useState(false)
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())

  const load = useCallback(async (signal) => {
    if (!customerId) {
      setLots([])
      setBulk([])
      return
    }
    setLots(null)
    setLoadError(null)
    try {
      const [open, candidates] = await Promise.all([
        fetchAll(`/bottling/lots/?customer_id=${customerId}&open=1`, { signal }),
        apiFetch(`/delivery-notes/bulk-candidates/?customer_id=${customerId}`, { signal }),
      ])
      setLots(open)
      setBulk(candidates?.results || [])
      // the lots of the request (all of them without a request): every unit still to give back
      setUnits(Object.fromEntries(open.flatMap((lot) => lot.lines
        .filter((line) => line.available_units > 0)
        .map((line) => [`${lot.id}:${line.format.id}`, !orderId || lot.order_id === orderId ? String(line.available_units) : '']))))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(bottlingErrorText(t, failure, 'bottling.ddt.load_failed'))
    }
  }, [customerId, orderId, t])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }

  const rows = useMemo(() => (lots || []).flatMap((lot) => lot.lines
    .filter((line) => line.available_units > 0)
    .map((line) => ({ key: `${lot.id}:${line.format.id}`, lot, line }))), [lots])
  const chosenLines = rows.map((row) => ({ ...row, count: parseUnits(units[row.key]) })).filter((row) => row.count)
  const badRows = rows.filter((row) => {
    const text = String(units[row.key] ?? '').trim()
    return text !== '' && (parseUnits(text) === null || parseUnits(text) > row.line.available_units)
  })
  const bulkLines = bulk.filter((movement) => chosenBulk[movement.movement_id])
  const backdated = form.date < today
  const future = form.date > today
  const backdateOk = !backdated || reasonValid(form.backdateReason)
  const carrierOk = form.transport !== 'carrier' || form.carrier.trim() !== ''
  const packagesOk = form.packages.trim() === '' || parseUnits(form.packages) !== null
  const valid = Boolean(customerId) && (chosenLines.length + bulkLines.length) > 0 && badRows.length === 0 && Boolean(form.date) && !future
    && backdateOk && carrierOk && packagesOk
  const totalLiters = sumLiters(chosenLines.map((row) => lineLiters(row.line.format.capacity_liters, row.count)))

  const issue = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (busyRef.current || !valid || issued) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const payload = {
      customer_id: Number(customerId),
      lines: [
        ...chosenLines.map((row) => ({ kind: 'packaged', run_id: row.lot.id, format_id: row.line.format.id, units: row.count })),
        ...bulkLines.map((movement) => ({ kind: 'bulk', movement_id: movement.movement_id })),
      ],
      transport_by: form.transport,
      ...(form.transport === 'carrier' ? { carrier_name: form.carrier.trim() } : {}),
      ...(form.date !== today ? { issued_on: form.date, backdate_reason: form.backdateReason.trim() } : {}),
      ...(form.packages.trim() ? { packages_count: Number(form.packages) } : {}),
      ...(form.reason.trim() ? { reason: form.reason.trim() } : {}),
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    }
    try {
      const answer = await apiFetch('/delivery-notes/', { method: 'POST', body: payload, idempotencyKey: keys.current.keyFor(payload) })
      keys.current.settle()
      setIssued(answer)
      onIssued?.(answer)
    } catch (failure) {
      keys.current.settle(failure)
      setError({ code: failure?.code || 'request', message: bottlingErrorText(t, failure, 'bottling.ddt.failed') })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const print = async () => {
    if (!issued?.note || printing) return
    setPrinting(true)
    try {
      await printDdt(issued.note)
    } catch (failure) {
      addToast({ title: bottlingErrorText(t, failure, 'bottling.ddt.print_failed'), color: 'danger' })
    } finally {
      setPrinting(false)
    }
  }

  const locked = busy || Boolean(issued)
  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="ddt-flyout-title" data-test-subj="ddt-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="ddt-flyout-title">{t('bottling.ddt.title')}</h2></EuiTitle>
        <EuiText size="s" color="subdued"><p>{t('bottling.ddt.subtitle')}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="ddt-form" onSubmit={issue} noValidate>
          <EuiFormRow label={t('bottling.ddt.customer')} fullWidth isInvalid={submitted && !customerId}
            error={submitted && !customerId ? t('bottling.form.customer_required') : undefined}>
            {fixed ? (
              <EuiFieldText fullWidth readOnly value={fixed.customer_number || String(fixed.id)} data-test-subj="ddt-customer" />
            ) : (
              <CustomerComboBox value={customerId} onChange={(value) => setCustomerId(String(value || ''))} isDisabled={locked} data-test-subj="ddt-customer" />
            )}
          </EuiFormRow>
          <EuiSpacer size="m" />
          <EuiText size="s"><h4>{t('bottling.ddt.packaged_lines')}</h4></EuiText>
          <EuiSpacer size="xs" />
          {loadError && <EuiCallOut size="s" color="danger" iconType="error" title={loadError} data-test-subj="ddt-load-error" />}
          {customerId && lots === null && !loadError && <EuiSkeletonText lines={3} />}
          {lots && rows.length === 0 && <EuiText size="s" color="subdued" data-test-subj="ddt-no-lots"><p>{t('bottling.ddt.no_lots')}</p></EuiText>}
          {rows.map(({ key, lot, line }) => {
            const typed = units[key] ?? ''
            const bad = badRows.some((row) => row.key === key)
            return (
              <EuiFormRow key={key} fullWidth display="columnCompressed" isInvalid={bad}
                label={`${lot.lot_code} · ${line.format.name}`}
                helpText={t('bottling.ddt.available', { units: line.available_units })}
                error={bad ? t('bottling.ddt.units_invalid', { units: line.available_units }) : undefined}>
                <EuiFieldNumber compressed={!touch} min={0} max={line.available_units} step={1} inputMode="numeric" value={typed} isInvalid={bad}
                  onChange={(event) => { setUnits((previous) => ({ ...previous, [key]: event.target.value })); setError(null) }}
                  disabled={locked} data-test-subj={`ddt-line-${lot.lot_code}-${line.format.code}`} />
              </EuiFormRow>
            )
          })}
          {bulk.length > 0 && (
            <>
              <EuiSpacer size="m" />
              <EuiText size="s"><h4>{t('bottling.ddt.bulk_lines')}</h4></EuiText>
              <EuiSpacer size="xs" />
              {bulk.map((movement) => (
                <EuiCheckbox key={movement.movement_id} id={`ddt-bulk-${movement.movement_id}`} checked={Boolean(chosenBulk[movement.movement_id])}
                  onChange={(event) => setChosenBulk((previous) => ({ ...previous, [movement.movement_id]: event.target.checked }))} disabled={locked}
                  label={t('bottling.ddt.bulk_line', { kg: kgText(movement.kg), tank: tankLabel(movement.tank), date: formatDateTime(movement.moved_at, { dateStyle: 'short' }) })}
                  data-test-subj={`ddt-bulk-${movement.movement_id}`} />
              ))}
            </>
          )}
          {submitted && chosenLines.length + bulkLines.length === 0 && (
            <EuiText size="s" color="danger" data-test-subj="ddt-lines-required"><p>{t('bottling.ddt.lines_required')}</p></EuiText>
          )}
          <EuiSpacer size="s" />
          <EuiText size="s" data-test-subj="ddt-total"><p>{t('bottling.ddt.total', { liters: litersText(totalLiters), lines: chosenLines.length + bulkLines.length })}</p></EuiText>
          <EuiSpacer size="m" />
          <EuiFlexGroup gutterSize="m" wrap responsive={false}>
            <EuiFlexItem css={{ minWidth: 180 }}>
              <EuiFormRow label={t('bottling.ddt.date')} fullWidth isInvalid={!form.date || future}
                error={future ? t('bottling.errors.invalid_date') : !form.date ? t('bottling.run.date_required') : undefined}
                helpText={backdated ? t('bottling.ddt.backdated_help') : t('bottling.ddt.date_help')}>
                <EuiFieldText fullWidth type="date" max={today} value={form.date} onChange={(event) => set('date')(event.target.value)} disabled={locked}
                  data-test-subj="ddt-date" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem css={{ minWidth: 140 }}>
              <EuiFormRow label={t('bottling.ddt.packages')} fullWidth isInvalid={!packagesOk} error={!packagesOk ? t('bottling.form.quantity_invalid') : undefined}
                helpText={t('bottling.ddt.packages_help')}>
                <EuiFieldNumber fullWidth min={1} step={1} inputMode="numeric" value={form.packages} onChange={(event) => set('packages')(event.target.value)}
                  disabled={locked} data-test-subj="ddt-packages" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          {backdated && (
            <EuiFormRow label={t('bottling.ddt.backdate_reason')} fullWidth isInvalid={submitted && !backdateOk}
              error={submitted && !backdateOk ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : undefined} helpText={t('bottling.reason.help')}>
              <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={form.backdateReason} isInvalid={submitted && !backdateOk}
                onChange={(event) => set('backdateReason')(event.target.value)} disabled={locked} data-test-subj="ddt-backdate-reason" />
            </EuiFormRow>
          )}
          <EuiFormRow label={t('bottling.ddt.transport')} fullWidth>
            <EuiSelect fullWidth value={form.transport} onChange={(event) => set('transport')(event.target.value)} disabled={locked}
              options={TRANSPORTS.map((value) => ({ value, text: t(`bottling.transport.${value}`) }))} data-test-subj="ddt-transport" />
          </EuiFormRow>
          {form.transport === 'carrier' && (
            <EuiFormRow label={t('bottling.ddt.carrier')} fullWidth isInvalid={submitted && !carrierOk}
              error={submitted && !carrierOk ? t('bottling.errors.carrier_required') : undefined} helpText={t('bottling.ddt.carrier_help')}>
              <EuiFieldText fullWidth maxLength={120} value={form.carrier} onChange={(event) => set('carrier')(event.target.value)} disabled={locked}
                data-test-subj="ddt-carrier" />
            </EuiFormRow>
          )}
          <EuiFormRow label={t('bottling.ddt.reason')} fullWidth helpText={t('bottling.ddt.reason_help')}>
            <EuiFieldText fullWidth maxLength={120} placeholder={t('bottling.ddt.reason_default')} value={form.reason}
              onChange={(event) => set('reason')(event.target.value)} disabled={locked} data-test-subj="ddt-reason" />
          </EuiFormRow>
          <EuiFormRow label={t('bottling.ddt.notes')} fullWidth helpText={t('bottling.reason.help')}>
            <EuiFieldText fullWidth maxLength={500} value={form.notes} onChange={(event) => set('notes')(event.target.value)} disabled={locked}
              data-test-subj="ddt-notes" />
          </EuiFormRow>
          {error && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="danger" iconType="error" title={error.message} data-test-subj="ddt-error" data-code={error.code} />
            </>
          )}
          {issued?.note && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut color="success" iconType="check" title={t('bottling.ddt.issued', { label: issued.note.label })} data-test-subj="ddt-issued">
                <p>{t('bottling.ddt.issued_text', { liters: litersText(issued.note.total_liters), kg: kgText(issued.note.total_kg) })}</p>
                {(issued.closed_order_ids || []).length > 0 && <p data-test-subj="ddt-closed-orders">{t('bottling.ddt.closed_orders', { count: issued.closed_order_ids.length })}</p>}
                {(issued.warnings || []).length > 0 && (
                  <ul>
                    {issued.warnings.map((warning, index) => (
                      <li key={`${warning.code}-${index}`} data-test-subj={`ddt-warning-${warning.code}`}>{bottlingWarningText(t, warning)}</li>
                    ))}
                  </ul>
                )}
                <EuiButton size="s" iconType="document" onClick={print} isLoading={printing} css={target} data-test-subj="ddt-print">
                  {t('bottling.ddt.print_copies', { count: (issued.note.copies || []).length || 2 })}
                </EuiButton>
              </EuiCallOut>
            </>
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj={issued ? 'ddt-done' : 'ddt-cancel'}>{t('bottling.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          {!issued && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" form="ddt-form" fill isLoading={busy} css={target} data-test-subj="ddt-issue">{t('bottling.ddt.issue')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
