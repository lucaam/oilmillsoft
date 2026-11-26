import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiConfirmModal,
  EuiDescriptionList,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { formatDateTime, formatEuro, formatLiters, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys } from '../stock/stockFormat'
import { loadCloses, loadDay, loadQuarantine, loadS0, recordClose, restock, voidClose } from './retailApi'
import { REASON_MAX, RT_SERIAL, Z_NUMBER, centsOf, fromCents, parseUnits, reasonValid, retailErrorText, splitOf } from './retailModel'
import { Warnings } from './SaleTab'

const dateText = (iso) => (iso ? formatDateTime(`${iso}T12:00:00`, { dateStyle: 'short' }) : '—')
const emptyClose = () => ({ closed_on: millToday(), rt_serial: '', z_number: '', total_amount: '', amount_cash: '', amount_electronic: '', amount_not_collected: '', notes: '' })

// The daily close of the counter (§5.2 points 6-8; `retail-close-tab`): the day's sales and the net of
// each register's documents, the "Z" totals copied from the till (`retail-close-<field>`,
// `retail-close-save`: a difference opens RT_DAILY_TOTAL_MISMATCH), the closes recorded (a mistake
// voided by retail.void), the S0 lines of the SIAN per lot and period (`retail-s0-row-<id>`), the
// returns waiting in quarantine and their restock (retail.void; Q-H-ICQRF-7 is still open).
export default function CloseTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const canVoid = can(user, 'retail.void')
  const [day, setDay] = useState(millToday())
  const [summary, setSummary] = useState(null)
  const [closes, setCloses] = useState([])
  const [s0, setS0] = useState([])
  const [quarantine, setQuarantine] = useState([])
  const [form, setForm] = useState(emptyClose)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState([])
  const [saved, setSaved] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [restocking, setRestocking] = useState(null)
  const [reason, setReason] = useState('')
  const keys = useRef(attemptKeys())

  const load = useCallback(async (signal) => {
    setError('')
    try {
      const [daySummary, closeRows, s0Rows, quarantineRows] = await Promise.all([
        loadDay(day, { signal }), loadCloses({ date_from: day, date_to: day }, { signal }), loadS0({}, { signal }), loadQuarantine({ signal }),
      ])
      setSummary(daySummary)
      setCloses(closeRows)
      setS0(s0Rows)
      setQuarantine(quarantineRows.results || [])
      setForm((previous) => ({ ...previous, closed_on: day, rt_serial: previous.rt_serial || daySummary.registers?.[0]?.rt_serial || '' }))
    } catch (failure) {
      if (failure.name !== 'AbortError') setError(retailErrorText(t, failure, 'retail.close.load_failed'))
    }
  }, [day, t])

  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    const stop = onDataChanged(['retail.', 'sian.', 'finished_goods.'], () => load())
    return () => {
      request.abort()
      stop?.()
    }
  }, [load])

  const totalCents = centsOf(form.total_amount)
  const split = totalCents === null ? null : splitOf(totalCents, { cash: form.amount_cash, electronic: form.amount_electronic, notCollected: form.amount_not_collected })
  const valid = RT_SERIAL.test(form.rt_serial) && Z_NUMBER.test(form.z_number) && split !== null
  const set = (field) => (event) => setForm({ ...form, [field]: field === 'rt_serial' ? event.target.value.toUpperCase().trim() : event.target.value })

  const save = async (event) => {
    event?.preventDefault?.()
    if (busy || !valid) return
    setBusy(true)
    setError('')
    const body = { closed_on: form.closed_on, rt_serial: form.rt_serial, z_number: form.z_number, total_amount: fromCents(totalCents), ...split,
      ...(form.notes.trim() ? { notes: form.notes.trim() } : {}) }
    try {
      const answer = await recordClose(body, { idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      setWarnings(answer.warnings || [])
      setSaved(answer.close)
      setForm({ ...emptyClose(), closed_on: day, rt_serial: form.rt_serial })
      load()
    } catch (failure) {
      keys.current.settle(failure)
      setError(retailErrorText(t, failure, 'retail.close.save_failed'))
    } finally {
      setBusy(false)
    }
  }

  const runVoid = async () => {
    if (!voiding || !reasonValid(reason)) return
    setBusy(true)
    try {
      await voidClose(voiding.id, { reason: reason.trim() })
      setVoiding(null)
      setReason('')
      load()
    } catch (failure) {
      setError(retailErrorText(t, failure, 'retail.close.void_failed'))
    } finally {
      setBusy(false)
    }
  }

  const runRestock = async () => {
    if (!restocking || !reasonValid(reason) || !parseUnits(restocking.units)) return
    setBusy(true)
    try {
      await restock({ run_id: restocking.row.run.id, format_id: restocking.row.format.id, units: parseUnits(restocking.units), reason: reason.trim() })
      setRestocking(null)
      setReason('')
      load()
    } catch (failure) {
      setError(retailErrorText(t, failure, 'retail.close.restock_failed'))
    } finally {
      setBusy(false)
    }
  }

  const sales = summary?.sales
  const closeColumns = [
    { field: 'rt_serial', name: t('retail.rt.serial') },
    { field: 'z_number', name: t('retail.close.z_number') },
    { field: 'total_amount', name: t('retail.close.total'), render: (value) => formatEuro(value) },
    { field: 'comparison', name: t('retail.close.comparison'), render: (comparison, close) => (close.voided
      ? <EuiBadge color="default">{t('retail.close.voided')}</EuiBadge>
      : comparison.matches
        ? <EuiBadge color="success" data-test-subj={`retail-close-match-${close.id}`}>{t('retail.close.matches')}</EuiBadge>
        : <EuiBadge color="warning" data-test-subj={`retail-close-mismatch-${close.id}`}>{t('retail.close.differs', { difference: formatEuro(comparison.difference_total) })}</EuiBadge>) },
    { name: '', render: (close) => (canVoid && !close.voided ? (
      <EuiButtonEmpty size="s" color="danger" css={target} onClick={() => { setVoiding(close); setReason('') }} data-test-subj={`retail-close-void-${close.id}`}>
        {t('retail.close.void')}
      </EuiButtonEmpty>
    ) : null) },
  ]
  const s0Columns = [
    { field: 'period', name: t('retail.s0.period'), render: (period, row) => <span data-test-subj={`retail-s0-row-${row.id}`}>{period}</span> },
    { field: 'run', name: t('retail.sale.lot'), render: (run) => run?.lot_code ?? '—' },
    { field: 'oil_liters', name: t('retail.s0.liters'), render: (value, row) => <span data-test-subj={`retail-s0-liters-${row.id}`}>{formatLiters(value)}</span> },
    { field: 'operation_date', name: t('retail.s0.operation_date'), render: dateText },
    { field: 'due_date', name: t('retail.s0.due_date'), render: dateText },
    { field: 'status', name: t('retail.s0.status'), render: (value, row) => `${t(`retail.s0.statuses.${value}`, { defaultValue: value })}${row.revision ? ` · ${t('retail.s0.revision', { revision: row.revision })}` : ''}` },
  ]
  const quarantineColumns = [
    { field: 'run', name: t('retail.sale.lot'), render: (run) => run.lot_code },
    { field: 'format', name: t('retail.close.format'), render: (format) => format.code },
    { field: 'units', name: t('retail.close.units'), render: (units, row) => <span data-test-subj={`retail-quarantine-units-${row.run.id}-${row.format.id}`}>{units}</span> },
    { name: '', render: (row) => (canVoid ? (
      <EuiButtonEmpty size="s" css={target} onClick={() => { setRestocking({ row, units: String(row.units) }); setReason('') }}
        data-test-subj={`retail-restock-${row.run.id}-${row.format.id}`}>{t('retail.close.restock')}</EuiButtonEmpty>
    ) : null) },
  ]

  return (
    <div data-test-subj="retail-close-tab">
      <EuiFormRow label={t('retail.close.day')}>
        <EuiFieldText type="date" max={millToday()} value={day} onChange={(event) => setDay(event.target.value)} data-test-subj="retail-close-day" />
      </EuiFormRow>
      <EuiSpacer size="m" />
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="retail-close-error" /><EuiSpacer size="m" /></>}
      <EuiFlexGroup gutterSize="l" wrap>
        <EuiFlexItem style={{ minWidth: 300 }}>
          <EuiPanel hasBorder paddingSize="m" data-test-subj="retail-day">
            <EuiTitle size="xs"><h3>{t('retail.close.day_title')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {sales && (
              <EuiDescriptionList compressed type="column" listItems={[
                { title: t('retail.close.confirmed'), description: <span data-test-subj="retail-day-confirmed">{sales.confirmed}</span> },
                { title: t('retail.close.without_document'), description: <span data-test-subj="retail-day-without-document">{sales.without_document}</span> },
                { title: t('retail.close.total'), description: <span data-test-subj="retail-day-total">{formatEuro(sales.total)}</span> },
                { title: t('retail.sale.cash'), description: formatEuro(sales.cash) },
                { title: t('retail.sale.electronic'), description: formatEuro(sales.electronic) },
              ]} />
            )}
            {(summary?.registers || []).map((register) => (
              <EuiText key={register.rt_serial} size="s" data-test-subj={`retail-register-${register.rt_serial}`}>
                <p>{t('retail.close.register', { serial: register.rt_serial, documents: register.documents, total: formatEuro(register.total) })}</p>
              </EuiText>
            ))}
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem style={{ minWidth: 320 }}>
          <EuiPanel hasBorder paddingSize="m">
            <EuiTitle size="xs"><h3>{t('retail.close.form_title')}</h3></EuiTitle>
            <EuiText size="xs" color="subdued"><p>{t('retail.close.form_help')}</p></EuiText>
            <EuiSpacer size="s" />
            <EuiForm component="form" onSubmit={save}>
              <EuiFlexGroup gutterSize="s" wrap>
                <EuiFlexItem><EuiFormRow label={t('retail.rt.serial')}><EuiFieldText value={form.rt_serial} onChange={set('rt_serial')} data-test-subj="retail-close-rt_serial" /></EuiFormRow></EuiFlexItem>
                <EuiFlexItem><EuiFormRow label={t('retail.close.z_number')} isInvalid={form.z_number !== '' && !Z_NUMBER.test(form.z_number)}><EuiFieldText value={form.z_number} placeholder="0001" onChange={set('z_number')} data-test-subj="retail-close-z_number" /></EuiFormRow></EuiFlexItem>
              </EuiFlexGroup>
              <EuiFlexGroup gutterSize="s" wrap>
                {['total_amount', 'amount_cash', 'amount_electronic', 'amount_not_collected'].map((field) => (
                  <EuiFlexItem key={field} style={{ minWidth: 120 }}>
                    <EuiFormRow label={t(`retail.close.${field}`)} isInvalid={form[field] !== '' && centsOf(form[field]) === null}>
                      <EuiFieldText inputMode="decimal" append="€" value={form[field]} onChange={set(field)} data-test-subj={`retail-close-${field}`} />
                    </EuiFormRow>
                  </EuiFlexItem>
                ))}
              </EuiFlexGroup>
              {form.total_amount !== '' && split === null && <EuiText size="xs" color="danger"><p>{t('retail.close.split_mismatch')}</p></EuiText>}
              <EuiFormRow label={t('retail.close.notes')} helpText={t('retail.no_personal_data')} fullWidth>
                <EuiTextArea fullWidth rows={1} value={form.notes} onChange={set('notes')} data-test-subj="retail-close-notes" />
              </EuiFormRow>
              <EuiSpacer size="s" />
              <OnlineOnly>
                <EuiButton type="submit" fill css={target} isLoading={busy} isDisabled={!valid} data-test-subj="retail-close-save">{t('retail.close.save')}</EuiButton>
              </OnlineOnly>
            </EuiForm>
            {saved && (
              <>
                <EuiSpacer size="s" />
                <EuiCallOut size="s" color={warnings.length ? 'warning' : 'success'} iconType={warnings.length ? 'warning' : 'check'}
                  title={t('retail.close.saved', { z: saved.z_number })} data-test-subj="retail-close-saved">
                  <Warnings warnings={warnings} testSubj="retail-close-warnings" />
                </EuiCallOut>
              </>
            )}
          </EuiPanel>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('retail.close.closes_title')}</h3></EuiTitle>
      <EuiBasicTable items={closes} itemId="id" columns={closeColumns} tableLayout="auto" noItemsMessage={t('retail.close.no_closes')} data-test-subj="retail-closes" />
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('retail.s0.title')}</h3></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('retail.s0.help')}</p></EuiText>
      <EuiBasicTable items={s0} itemId="id" columns={s0Columns} tableLayout="auto" noItemsMessage={t('retail.s0.empty')} data-test-subj="retail-s0" />
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('retail.close.quarantine_title')}</h3></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('retail.close.quarantine_help')}</p></EuiText>
      <EuiBasicTable items={quarantine} itemId={(row) => `${row.run.id}-${row.format.id}`} columns={quarantineColumns} tableLayout="auto"
        noItemsMessage={t('retail.close.quarantine_empty')} data-test-subj="retail-quarantine" />
      {voiding && (
        <EuiConfirmModal title={t('retail.close.void_title', { z: voiding.z_number })} onCancel={() => setVoiding(null)} onConfirm={runVoid}
          cancelButtonText={t('retail.cancel')} confirmButtonText={t('retail.close.void')} buttonColor="danger" defaultFocusedButton="cancel"
          confirmButtonDisabled={!reasonValid(reason) || busy} data-test-subj="retail-close-void-modal">
          <EuiFormRow label={t('retail.reason')} helpText={t('retail.no_personal_data')} fullWidth>
            <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj="retail-close-void-reason" />
          </EuiFormRow>
        </EuiConfirmModal>
      )}
      {restocking && (
        <EuiConfirmModal title={t('retail.close.restock_title', { lot: restocking.row.run.lot_code })} onCancel={() => setRestocking(null)} onConfirm={runRestock}
          cancelButtonText={t('retail.cancel')} confirmButtonText={t('retail.close.restock')} defaultFocusedButton="cancel"
          confirmButtonDisabled={!reasonValid(reason) || !parseUnits(restocking.units) || busy} data-test-subj="retail-restock-modal">
          <EuiText size="s"><p>{t('retail.close.restock_body')}</p></EuiText>
          <EuiFormRow label={t('retail.close.units')}>
            <EuiFieldText inputMode="numeric" value={restocking.units} onChange={(event) => setRestocking({ ...restocking, units: event.target.value })} data-test-subj="retail-restock-units" />
          </EuiFormRow>
          <EuiFormRow label={t('retail.reason')} helpText={t('retail.no_personal_data')} fullWidth>
            <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj="retail-restock-reason" />
          </EuiFormRow>
        </EuiConfirmModal>
      )}
    </div>
  )
}
