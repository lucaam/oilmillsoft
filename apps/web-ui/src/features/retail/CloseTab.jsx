import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Paper, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { formatDate, formatEuro, formatLiters, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, Notice, ReasonModal, StatusBadge } from '../../ui'
import { attemptKeys } from '../stock/stockFormat'
import { loadCloses, loadDay, loadQuarantine, loadS0, recordClose, restock, voidClose } from './retailApi'
import { REASON_MAX, REASON_MIN, RT_SERIAL, Z_NUMBER, centsOf, fromCents, parseUnits, retailErrorText, splitOf } from './retailModel'
import { Warnings } from './SaleTab'

const nonZero = (amount) => /[1-9]/.test(String(amount ?? ''))
const emptyClose = () => ({ closed_on: millToday(), rt_serial: '', z_number: '', total_amount: '', amount_cash: '', amount_electronic: '', amount_not_collected: '', notes: '' })

// The daily close of the counter: the day's sales and the net of each register's documents, the
// "Z" totals copied from the till (a difference opens RT_DAILY_TOTAL_MISMATCH), the closes
// recorded (a mistake voided by retail.void), the S0 lines of the SIAN per lot and period, the
// returns waiting in quarantine and their restock (retail.void).
export default function CloseTab({ user }) {
  const { t } = useTranslation()
  const canVoid = can(user, 'retail.void')
  const [day, setDay] = useState(millToday())
  const [summary, setSummary] = useState(null)
  const [closes, setCloses] = useState([])
  const [s0, setS0] = useState([])
  const [quarantine, setQuarantine] = useState([])
  const [form, setForm] = useState(emptyClose)
  const [busy, setBusy] = useState(false)
  // the read's error and an action's apart: a reload must not clear why an action was refused
  const [loadError, setLoadError] = useState('')
  const [refusal, setRefusal] = useState(null) // { day, text }
  // a refusal speaks of its day: another day does not show it
  const error = refusal?.day === day ? refusal.text : ''
  const setError = (text) => setRefusal(text ? { day, text } : null)
  const [warnings, setWarnings] = useState([])
  const [saved, setSaved] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [restocking, setRestocking] = useState(null) // { row, units }
  const keys = useRef(attemptKeys())

  const load = useCallback(async (signal) => {
    setLoadError('')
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
      if (failure.name !== 'AbortError') setLoadError(retailErrorText(t, failure, 'retail.close.load_failed'))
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
  const set = (field) => (value) => setForm({ ...form, [field]: field === 'rt_serial' ? value.toUpperCase().trim() : value })
  const fromEvent = (field) => (event) => set(field)(event.currentTarget.value)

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

  // ReasonModal's onConfirm: a refusal is a text the modal shows, and it stays open
  const runVoid = async (reason) => {
    try {
      await voidClose(voiding.id, { reason })
    } catch (failure) {
      throw retailErrorText(t, failure, 'retail.close.void_failed')
    }
    setVoiding(null)
    load()
  }

  const runRestock = async (reason) => {
    try {
      await restock({ run_id: restocking.row.run.id, format_id: restocking.row.format.id, units: parseUnits(restocking.units), reason })
    } catch (failure) {
      throw retailErrorText(t, failure, 'retail.close.restock_failed')
    }
    setRestocking(null)
    load()
  }

  const sales = summary?.sales
  const closeColumns = [
    { field: 'rt_serial', name: t('retail.rt.serial') },
    { field: 'z_number', name: t('retail.close.z_number') },
    { field: 'total_amount', name: t('retail.close.total'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'comparison', name: t('retail.close.comparison'), render: (comparison, close) => {
      if (close.voided) return <StatusBadge>{t('retail.close.voided')}</StatusBadge>
      return (
        <Stack gap={2} align="flex-start">
          {comparison.matches
            ? <StatusBadge tone="success" data-test-subj={`retail-close-match-${close.id}`}>{t('retail.close.matches')}</StatusBadge>
            : <StatusBadge tone="warning" data-test-subj={`retail-close-mismatch-${close.id}`}>{t('retail.close.differs', { difference: formatEuro(comparison.difference_total) })}</StatusBadge>}
          {nonZero(comparison.expected_unsplit) && (
            <Text size="xs" c="dimmed" data-test-subj={`retail-close-unsplit-${close.id}`}>{t('retail.close.unsplit_short', { amount: formatEuro(comparison.expected_unsplit) })}</Text>
          )}
        </Stack>
      )
    } },
    { id: 'void', name: t('retail.close.void'), hideable: false, render: (close) => (canVoid && !close.voided ? (
      <Button variant="subtle" size="compact-sm" color="red" onClick={() => setVoiding(close)} data-test-subj={`retail-close-void-${close.id}`}>
        {t('retail.close.void')}
      </Button>
    ) : null) },
  ]
  const s0Columns = [
    { field: 'period', name: t('retail.s0.period'), render: (period, row) => <span data-test-subj={`retail-s0-row-${row.id}`}>{period}</span> },
    { field: 'run', name: t('retail.sale.lot'), render: (run) => run?.lot_code ?? '—' },
    { field: 'oil_liters', name: t('retail.s0.liters'), align: 'right', render: (value, row) => <span data-test-subj={`retail-s0-liters-${row.id}`}>{formatLiters(value)}</span> },
    { field: 'operation_date', name: t('retail.s0.operation_date'), render: (day) => formatDate(day) },
    { field: 'due_date', name: t('retail.s0.due_date'), render: (day) => formatDate(day) },
    { field: 'status', name: t('retail.s0.status'), render: (value, row) => `${t(`retail.s0.statuses.${value}`, { defaultValue: value })}${row.revision ? ` · ${t('retail.s0.revision', { revision: row.revision })}` : ''}` },
  ]
  const quarantineColumns = [
    { field: 'run', name: t('retail.sale.lot'), render: (run) => run.lot_code },
    { field: 'format', name: t('retail.close.format'), render: (format) => format.code },
    { field: 'units', name: t('retail.close.units'), align: 'right', render: (units, row) => <span data-test-subj={`retail-quarantine-units-${row.run.id}-${row.format.id}`}>{units}</span> },
    { id: 'restock', name: t('retail.close.restock'), hideable: false, render: (row) => (canVoid ? (
      <Button variant="subtle" size="compact-sm" onClick={() => setRestocking({ row, units: String(row.units) })}
        data-test-subj={`retail-restock-${row.run.id}-${row.format.id}`}>{t('retail.close.restock')}</Button>
    ) : null) },
  ]

  const fact = (label, value, testSubj) => (
    <div>
      <Text size="xs" c="dimmed">{label}</Text>
      <Text size="sm" fw={600} data-test-subj={testSubj}>{value}</Text>
    </div>
  )

  return (
    <Stack gap="md" data-test-subj="retail-close-tab">
      <DateField w={200} label={t('retail.close.day')} max={millToday()} value={day} onChange={setDay} data-test-subj="retail-close-day" />
      {/* a refused close first; the read of the day, when it failed, with its retry */}
      <ErrorAlert error={error || loadError} onRetry={error ? undefined : () => load()} data-test-subj="retail-close-error" />
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Paper withBorder p="md" data-test-subj="retail-day">
          <Stack gap="sm">
            <Title order={3} size="h5">{t('retail.close.day_title')}</Title>
            {sales && (
              <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
                {fact(t('retail.close.confirmed'), sales.confirmed, 'retail-day-confirmed')}
                {fact(t('retail.close.without_document'), sales.without_document, 'retail-day-without-document')}
                {fact(t('retail.close.total'), formatEuro(sales.total), 'retail-day-total')}
                {fact(t('retail.sale.cash'), formatEuro(sales.cash))}
                {fact(t('retail.sale.electronic'), formatEuro(sales.electronic))}
              </SimpleGrid>
            )}
            {(summary?.registers || []).map((register) => (
              <div key={register.rt_serial} data-test-subj={`retail-register-${register.rt_serial}`}>
                <Text size="sm">{t('retail.close.register', { serial: register.rt_serial, count: register.documents, total: formatEuro(register.total) })}</Text>
                {nonZero(register.unsplit) && (
                  <Text size="xs" c="dimmed" data-test-subj={`retail-register-unsplit-${register.rt_serial}`}>
                    {t('retail.close.unsplit', { amount: formatEuro(register.unsplit) })}
                  </Text>
                )}
              </div>
            ))}
          </Stack>
        </Paper>
        <Paper withBorder p="md">
          <form onSubmit={save} noValidate>
            <Stack gap="sm">
              <div>
                <Title order={3} size="h5">{t('retail.close.form_title')}</Title>
                <Text size="xs" c="dimmed">{t('retail.close.form_help')}</Text>
              </div>
              {/* the fields at the bottom of the row: the number's hint over it does not lower it */}
              <Group grow align="flex-end" gap="sm" wrap="nowrap">
                <TextInput label={t('retail.rt.serial')} value={form.rt_serial} onChange={fromEvent('rt_serial')} data-test-subj="retail-close-rt_serial" />
                <TextInput label={t('retail.close.z_number')} description={t('retail.close.z_number_help')} value={form.z_number}
                  error={form.z_number !== '' && !Z_NUMBER.test(form.z_number)} onChange={fromEvent('z_number')} data-test-subj="retail-close-z_number" />
              </Group>
              <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
                {['total_amount', 'amount_cash', 'amount_electronic', 'amount_not_collected'].map((field) => (
                  <DecimalInput key={field} label={t(`retail.close.${field}`)} unit="€" value={form[field]} error={form[field] !== '' && centsOf(form[field]) === null}
                    onChange={set(field)} data-test-subj={`retail-close-${field}`} />
                ))}
              </SimpleGrid>
              {form.total_amount !== '' && split === null && <Text size="xs" c="red">{t('retail.close.split_mismatch')}</Text>}
              <Textarea label={t('retail.close.notes')} description={t('retail.no_personal_data')} autosize minRows={1} value={form.notes} onChange={fromEvent('notes')}
                data-test-subj="retail-close-notes" />
              <Group>
                <OnlineOnly>
                  <Button variant="filled" type="submit" loading={busy} disabled={!valid} data-test-subj="retail-close-save">{t('retail.close.save')}</Button>
                </OnlineOnly>
              </Group>
              {saved && (
                <Notice tone={warnings.length ? 'warning' : 'success'}
                  title={t('retail.close.saved', { z: saved.z_number })} data-test-subj="retail-close-saved">
                  <Warnings warnings={warnings} testSubj="retail-close-warnings" />
                </Notice>
              )}
            </Stack>
          </form>
        </Paper>
      </SimpleGrid>
      <Stack gap="xs">
        <Title order={3} size="h5">{t('retail.close.closes_title')}</Title>
        <Box data-test-subj="retail-closes">
          <DataTable items={closes} itemId="id" columns={closeColumns} searchable={false} noItemsMessage={t('retail.close.no_closes')} />
        </Box>
      </Stack>
      <Stack gap="xs">
        <div>
          <Title order={3} size="h5">{t('retail.s0.title')}</Title>
          <Text size="xs" c="dimmed">{t('retail.s0.help')}</Text>
        </div>
        <Box data-test-subj="retail-s0">
          <DataTable items={s0} itemId="id" columns={s0Columns} searchable={false} noItemsMessage={t('retail.s0.empty')} />
        </Box>
      </Stack>
      <Stack gap="xs">
        <div>
          <Title order={3} size="h5">{t('retail.close.quarantine_title')}</Title>
          <Text size="xs" c="dimmed">{t('retail.close.quarantine_help')}</Text>
        </div>
        <Box data-test-subj="retail-quarantine">
          <DataTable items={quarantine} itemId={(row) => `${row.run.id}-${row.format.id}`} columns={quarantineColumns} searchable={false}
            noItemsMessage={t('retail.close.quarantine_empty')} />
        </Box>
      </Stack>
      {voiding && (
        <ReasonModal title={t('retail.close.void_title', { z: voiding.z_number })} label={t('retail.reason')} confirmLabel={t('retail.close.void')}
          minLength={REASON_MIN} maxLength={REASON_MAX} testSubj="retail-close-void" onConfirm={runVoid} onClose={() => setVoiding(null)} />
      )}
      {restocking && (
        <ReasonModal title={t('retail.close.restock_title', { lot: restocking.row.run.lot_code })} description={t('retail.close.restock_body')}
          label={t('retail.reason')} confirmLabel={t('retail.close.restock')} danger={false} minLength={REASON_MIN} maxLength={REASON_MAX}
          canConfirm={Boolean(parseUnits(restocking.units))} testSubj="retail-restock" onConfirm={runRestock} onClose={() => setRestocking(null)}>
          <TextInput label={t('retail.close.units')} inputMode="numeric" value={restocking.units}
            error={restocking.units !== '' && !parseUnits(restocking.units)}
            onChange={(event) => {
              const { value } = event.currentTarget
              setRestocking((previous) => ({ ...previous, units: value }))
            }}
            data-test-subj="retail-restock-units" />
        </ReasonModal>
      )}
    </Stack>
  )
}
