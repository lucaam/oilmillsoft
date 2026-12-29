import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, NativeSelect, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { apiFetch, fetchAll } from '../../lib/api'
import undoStore, { withUndo } from '../../lib/undoStore'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, ErrorAlert, FormDrawer } from '../../ui'
import { attemptKeys, kgText, tankLabel } from '../stock/stockFormat'
import useStockTanks from '../stock/useStockTanks'
import { bottlingErrorText, bottlingWarningText, capacityText, lineLiters, litersText, parseUnits, sumLiters } from './bottlingModel'

// A bottling request: the customer (fixed when it comes from the deposit), formats x quantities
// of the active packaged formats, the expected litres, the preferred tank and notes. New: POST
// /bottling/orders/ with its Idempotency-Key; `no_stock` is only a warning (the stock is checked
// at the TL). Edit (an open request without TL): PATCH, and the undo of the previous lines is
// registered after the ok. Props: { customer?, balances?, order?, onClose, onSaved(order, warnings) }.
export default function OrderFormFlyout({ customer = null, balances = null, order = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const editing = Boolean(order)
  const fixedCustomer = order?.customer ?? customer
  const tanks = useStockTanks({ enabled: !balances })
  const [formats, setFormats] = useState(null)
  const [formatsError, setFormatsError] = useState(null)
  const [customerId, setCustomerId] = useState(fixedCustomer?.id ? String(fixedCustomer.id) : '')
  const [quantities, setQuantities] = useState(() => Object.fromEntries((order?.lines || []).map((line) => [line.format.id, String(line.quantity)])))
  const [tankId, setTankId] = useState(() => {
    if (order?.preferred_tank) return String(order.preferred_tank.id)
    const stocked = (balances || []).filter((line) => Number(line.balance_kg) > 0)
    return stocked.length === 1 ? String(stocked[0].tank_id) : ''
  })
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())

  // the formats of the request's lines stay offered even if no longer packaged (they can be removed)
  const kept = useMemo(() => (order?.lines || []).map((line) => line.format.id).join(','), [order])
  useEffect(() => {
    const controller = new AbortController()
    const keep = new Set(kept ? kept.split(',').map(Number) : [])
    fetchAll('/packaging-formats/?active=1', { signal: controller.signal })
      .then((list) => setFormats(list.filter((fmt) => fmt.packaged || keep.has(fmt.id))))
      .catch((failure) => {
        if (failure?.name === 'AbortError') return
        setFormatsError(bottlingErrorText(t, failure, 'bottling.form.formats_failed'))
      })
    return () => controller.abort()
  }, [kept, t])

  const lines = (formats || []).map((fmt) => ({ fmt, quantity: parseUnits(quantities[fmt.id]) })).filter((line) => line.quantity)
  const invalid = Object.values(quantities).some((text) => String(text).trim() !== '' && parseUnits(text) === null)
  const expected = sumLiters(lines.map((line) => lineLiters(line.fmt.capacity_liters, line.quantity)))
  const valid = Boolean(customerId) && lines.length > 0 && !invalid

  const tankOptions = balances
    ? balances.map((line) => ({ value: String(line.tank_id), label: `${tankLabel(line)} · ${kgText(line.balance_kg)}` }))
    : tanks.tanks.map((item) => ({ value: String(item.id), label: [tankLabel(item), item.name].filter(Boolean).join(' · ') }))

  const save = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (busyRef.current || !valid) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const body = {
      lines: lines.map((line) => ({ format_id: line.fmt.id, quantity: line.quantity })),
      preferred_tank_id: tankId ? Number(tankId) : null,
      notes: notes.trim(),
    }
    try {
      if (editing) {
        const previous = {
          lines: order.lines.map((line) => ({ format_id: line.format.id, quantity: line.quantity })),
          preferred_tank_id: order.preferred_tank?.id ?? null,
          notes: order.notes ?? '',
        }
        const answer = await withUndo(async () => {
          const saved = await apiFetch(`/bottling/orders/${order.id}/`, { method: 'PATCH', body })
          undoStore.setLastAction({
            type: 'bottling_order_lines', page: 'bottling', description: t('bottling.form.undo', { id: order.id }),
            undo: { endpoint: `/bottling/orders/${order.id}/`, method: 'PATCH', body: previous },
          })
          return saved
        })
        onSaved?.(answer, answer?.warnings || [])
      } else {
        const payload = { customer_id: Number(customerId), ...body }
        const answer = await apiFetch('/bottling/orders/', { method: 'POST', body: payload, idempotencyKey: keys.current.keyFor(payload) })
        keys.current.settle()
        onSaved?.(answer?.order, answer?.warnings || [])
      }
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      setError(bottlingErrorText(t, failure, 'bottling.form.failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="bottling-order-form-cancel">{t('bottling.close')}</Button>
      <OnlineOnly>
        <Button variant="filled" onClick={save} loading={busy} data-test-subj="bottling-order-save">
          {editing ? t('bottling.form.save_edit') : t('bottling.form.save')}
        </Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer
      title={editing ? t('bottling.form.title_edit', { id: order.id }) : t('bottling.form.title_new')}
      size="sm"
      onClose={onClose}
      onSubmit={save}
      busy={busy}
      footer={footer}
      data-test-subj="bottling-order-form"
    >
      <ErrorAlert error={error} data-test-subj="bottling-order-error" />
      {fixedCustomer ? (
        <TextInput label={t('bottling.form.customer')} readOnly value={fixedCustomer.customer_number || String(fixedCustomer.id)} data-test-subj="bottling-order-customer" />
      ) : (
        <CustomerPicker
          label={t('bottling.form.customer')}
          value={customerId}
          onChange={(value) => setCustomerId(String(value || ''))}
          disabled={busy}
          error={submitted && !customerId ? t('bottling.form.customer_required') : null}
          withAsterisk
          data-test-subj="bottling-order-customer"
        />
      )}
      <Stack gap="xs">
        <Title order={4}>{t('bottling.form.formats')}</Title>
        <ErrorAlert error={formatsError} data-test-subj="bottling-order-formats-error" />
        {!formats && !formatsError && <Skeleton height={96} />}
        {formats && formats.length === 0 && <Text size="sm" c="dimmed">{t('bottling.form.no_formats')}</Text>}
        <SimpleGrid cols={2} spacing="sm">
          {(formats || []).map((fmt) => {
            const typed = quantities[fmt.id] ?? ''
            const bad = typed.trim() !== '' && parseUnits(typed) === null
            return (
              <TextInput
                key={fmt.id}
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                label={`${fmt.name} (${capacityText(fmt.capacity_liters)})`}
                value={typed}
                onChange={(event) => {
                  const { value } = event.currentTarget
                  setQuantities((previous) => ({ ...previous, [fmt.id]: value }))
                  setError(null)
                }}
                error={bad ? t('bottling.form.quantity_invalid') : null}
                disabled={busy}
                data-test-subj={`bottling-order-qty-${fmt.code}`}
              />
            )
          })}
        </SimpleGrid>
        {submitted && lines.length === 0 && !invalid && (
          <Text size="sm" c="red" data-test-subj="bottling-order-lines-required">{t('bottling.form.lines_required')}</Text>
        )}
        <Paper withBorder p="xs" data-test-subj="bottling-form-expected">
          <Text fw={650} size="lg">{litersText(expected)}</Text>
          <Text size="xs" c="dimmed">{t('bottling.form.expected')}</Text>
        </Paper>
      </Stack>
      <NativeSelect
        label={t('bottling.form.tank')}
        description={t('bottling.form.tank_help')}
        value={tankId}
        onChange={(event) => setTankId(event.currentTarget.value)}
        data={[{ value: '', label: t('bottling.form.tank_none') }, ...tankOptions]}
        disabled={busy}
        data-test-subj="bottling-order-tank"
      />
      <TextInput
        label={t('bottling.form.notes')}
        description={t('bottling.reason.help')}
        maxLength={500}
        value={notes}
        onChange={(event) => setNotes(event.currentTarget.value)}
        disabled={busy}
        data-test-subj="bottling-order-notes"
      />
    </FormDrawer>
  )
}

// The toast texts of a saved request: its warnings (no_stock), joined.
export const warningsText = (t, warnings) => (warnings || []).map((warning) => bottlingWarningText(t, warning)).join(' · ')
