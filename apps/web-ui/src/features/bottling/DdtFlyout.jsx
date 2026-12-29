import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, NativeSelect, SimpleGrid, Skeleton, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconPrinter } from '@tabler/icons-react'
import { apiFetch, fetchAll } from '../../lib/api'
import { formatDate, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DateField, ErrorAlert, FormDrawer, Notice, notify } from '../../ui'
import { attemptKeys, tankLabel } from '../stock/stockFormat'
import { REASON_MAX, REASON_MIN, TRANSPORTS, bottlingErrorText, bottlingWarningText, kgText, lineLiters, litersText, parseUnits, reasonValid, sumLiters } from './bottlingModel'
import { printDdt } from './ddtPrint'

// "Emetti DDT": the customer (fixed from a request), the date (today, never in the future; a past
// day needs a reason), the transport and its carrier, the packages, the causale (empty: the
// default "…in conto deposito"), the lines prefilled from the open lots' balances (at most the
// units available) and the customer's withdrawals not yet in a DDT. Issued with its
// Idempotency-Key: the number stays on screen with the print. No undo: a DDT is voided.
// Props: { customer?, order?, onClose, onIssued(answer) }.
export default function DdtFlyout({ customer = null, order = null, onClose, onIssued }) {
  const { t } = useTranslation()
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
      notify.error(bottlingErrorText(t, failure, 'bottling.ddt.print_failed'))
    } finally {
      setPrinting(false)
    }
  }

  const locked = busy || Boolean(issued)
  let dateError = null
  if (future) dateError = t('bottling.errors.invalid_date')
  else if (!form.date) dateError = t('bottling.run.date_required')

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={issued ? 'ddt-done' : 'ddt-cancel'}>{t('bottling.close')}</Button>
      {!issued && (
        <OnlineOnly>
          <Button variant="filled" onClick={issue} loading={busy} data-test-subj="ddt-issue">{t('bottling.ddt.issue')}</Button>
        </OnlineOnly>
      )}
    </Group>
  )

  return (
    <FormDrawer title={t('bottling.ddt.title')} subtitle={t('bottling.ddt.subtitle')} onClose={onClose} onSubmit={issue} busy={busy} footer={footer} data-test-subj="ddt-flyout">
      {error && <ErrorAlert error={error.message} data-code={error.code} data-test-subj="ddt-error" />}
      {fixed ? (
        <TextInput label={t('bottling.ddt.customer')} readOnly value={fixed.customer_number || String(fixed.id)} data-test-subj="ddt-customer" />
      ) : (
        <CustomerPicker
          label={t('bottling.ddt.customer')}
          value={customerId}
          onChange={(value) => setCustomerId(String(value || ''))}
          disabled={locked}
          error={submitted && !customerId ? t('bottling.form.customer_required') : null}
          withAsterisk
          data-test-subj="ddt-customer"
        />
      )}
      <Stack gap="xs">
        <Title order={4}>{t('bottling.ddt.packaged_lines')}</Title>
        <ErrorAlert error={loadError} data-test-subj="ddt-load-error" />
        {customerId && lots === null && !loadError && <Skeleton height={72} />}
        {lots && rows.length === 0 && <Text size="sm" c="dimmed" data-test-subj="ddt-no-lots">{t('bottling.ddt.no_lots')}</Text>}
        <SimpleGrid cols={2} spacing="sm">
          {rows.map(({ key, lot, line }) => {
            const bad = badRows.some((row) => row.key === key)
            return (
              <TextInput
                key={key}
                type="number"
                min={0}
                max={line.available_units}
                step={1}
                inputMode="numeric"
                label={`${lot.lot_code} · ${line.format.name}`}
                description={t('bottling.ddt.available', { units: line.available_units })}
                value={units[key] ?? ''}
                onChange={(event) => {
                  const { value } = event.currentTarget
                  setUnits((previous) => ({ ...previous, [key]: value }))
                  setError(null)
                }}
                error={bad ? t('bottling.ddt.units_invalid', { count: line.available_units }) : null}
                disabled={locked}
                data-test-subj={`ddt-line-${lot.lot_code}-${line.format.code}`}
              />
            )
          })}
        </SimpleGrid>
      </Stack>
      {bulk.length > 0 && (
        <Stack gap="xs">
          <Title order={4}>{t('bottling.ddt.bulk_lines')}</Title>
          {bulk.map((movement) => (
            <Checkbox
              key={movement.movement_id}
              checked={Boolean(chosenBulk[movement.movement_id])}
              onChange={(event) => {
                const { checked } = event.currentTarget
                setChosenBulk((previous) => ({ ...previous, [movement.movement_id]: checked }))
              }}
              disabled={locked}
              label={t('bottling.ddt.bulk_line', { kg: kgText(movement.kg), tank: tankLabel(movement.tank), date: formatDate(movement.moved_at) })}
              data-test-subj={`ddt-bulk-${movement.movement_id}`}
            />
          ))}
        </Stack>
      )}
      {submitted && chosenLines.length + bulkLines.length === 0 && (
        <Text size="sm" c="red" data-test-subj="ddt-lines-required">{t('bottling.ddt.lines_required')}</Text>
      )}
      <Text size="sm" fw={500} data-test-subj="ddt-total">{t('bottling.ddt.total', { liters: litersText(totalLiters), count: chosenLines.length + bulkLines.length })}</Text>
      <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="sm">
        <DateField
          label={t('bottling.ddt.date')}
          max={today}
          value={form.date}
          onChange={set('date')}
          error={dateError}
          description={backdated ? t('bottling.ddt.backdated_help') : t('bottling.ddt.date_help')}
          disabled={locked}
          withAsterisk
          data-test-subj="ddt-date"
        />
        <TextInput
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          label={t('bottling.ddt.packages')}
          description={t('bottling.ddt.packages_help')}
          value={form.packages}
          onChange={(event) => set('packages')(event.currentTarget.value)}
          error={!packagesOk ? t('bottling.form.quantity_invalid') : null}
          disabled={locked}
          data-test-subj="ddt-packages"
        />
      </SimpleGrid>
      {backdated && (
        <Textarea
          label={t('bottling.ddt.backdate_reason')}
          description={t('bottling.reason.help')}
          autosize
          minRows={2}
          maxLength={REASON_MAX}
          value={form.backdateReason}
          onChange={(event) => set('backdateReason')(event.currentTarget.value)}
          error={submitted && !backdateOk ? t('bottling.reason.length', { min: REASON_MIN, max: REASON_MAX }) : null}
          disabled={locked}
          withAsterisk
          data-test-subj="ddt-backdate-reason"
        />
      )}
      <NativeSelect
        label={t('bottling.ddt.transport')}
        value={form.transport}
        onChange={(event) => set('transport')(event.currentTarget.value)}
        data={TRANSPORTS.map((value) => ({ value, label: t(`bottling.transport.${value}`) }))}
        disabled={locked}
        data-test-subj="ddt-transport"
      />
      {form.transport === 'carrier' && (
        <TextInput
          label={t('bottling.ddt.carrier')}
          description={t('bottling.ddt.carrier_help')}
          maxLength={120}
          value={form.carrier}
          onChange={(event) => set('carrier')(event.currentTarget.value)}
          error={submitted && !carrierOk ? t('bottling.errors.carrier_required') : null}
          disabled={locked}
          withAsterisk
          data-test-subj="ddt-carrier"
        />
      )}
      <TextInput
        label={t('bottling.ddt.reason')}
        description={t('bottling.ddt.reason_help')}
        maxLength={120}
        placeholder={t('bottling.ddt.reason_default')}
        value={form.reason}
        onChange={(event) => set('reason')(event.currentTarget.value)}
        disabled={locked}
        data-test-subj="ddt-reason"
      />
      <TextInput
        label={t('bottling.ddt.notes')}
        description={t('bottling.reason.help')}
        maxLength={500}
        value={form.notes}
        onChange={(event) => set('notes')(event.currentTarget.value)}
        disabled={locked}
        data-test-subj="ddt-notes"
      />
      {issued?.note && (
        <Notice tone="success" title={t('bottling.ddt.issued', { label: issued.note.label })} data-test-subj="ddt-issued">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t('bottling.ddt.issued_text', { liters: litersText(issued.note.total_liters), kg: kgText(issued.note.total_kg) })}</Text>
            {(issued.closed_order_ids || []).length > 0 && (
              <Text size="sm" data-test-subj="ddt-closed-orders">{t('bottling.ddt.closed_orders', { count: issued.closed_order_ids.length })}</Text>
            )}
            {(issued.warnings || []).length > 0 && (
              <List size="sm">
                {issued.warnings.map((warning, index) => (
                  <List.Item key={`${warning.code}-${index}`} data-test-subj={`ddt-warning-${warning.code}`}>{bottlingWarningText(t, warning)}</List.Item>
                ))}
              </List>
            )}
            <Button variant="filled" leftSection={<IconPrinter size={16} />} onClick={print} loading={printing} data-test-subj="ddt-print">
              {t('bottling.ddt.print_copies', { count: (issued.note.copies || []).length || 2 })}
            </Button>
          </Stack>
        </Notice>
      )}
    </FormDrawer>
  )
}
