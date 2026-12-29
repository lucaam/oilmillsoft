import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, List, Paper, Progress, SimpleGrid, Skeleton, Stack, Table, Text, Title, VisuallyHidden } from '@mantine/core'
import { IconArrowBackUp, IconCirclePlus, IconFileText, IconPencil, IconRefresh, IconTag, IconTruckDelivery } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, toNumber } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, FormDrawer, ReasonModal, StatusBadge, notify } from '../../ui'
import { attemptKeys, tankLabel } from '../stock/stockFormat'
import { bottlingErrorText, capacityText, customerLabel, densityText, kgText, litersText } from './bottlingModel'
import DdtFlyout from './DdtFlyout'
import { printSign } from './ddtPrint'
import LabelledModal from './LabelledModal'
import OrderFormFlyout, { warningsText } from './OrderFormFlyout'
import RunFlyout from './RunFlyout'

export const STATUS_TONES = Object.freeze({ open: 'info', closed: 'success', cancelled: 'neutral' })

function Detail({ label, children }) {
  return (
    <div>
      <Text size="xs" c="dimmed">{label}</Text>
      <Text size="sm">{children}</Text>
    </div>
  )
}

// The lots of a request with their balance per format and the actions on each: the reversal of
// a TL (can(user, 'stock.adjust')), the sign of a TL1 until its TL2, "etichettato il" of a TL1.
function Lot({ run, user, onSign, onLabel, onReverse }) {
  const { t } = useTranslation()
  return (
    <Paper withBorder p="sm" data-test-subj={`bottling-lot-row-${run.lot_code}`}>
      <Stack gap={6}>
        <Group gap="xs" wrap="wrap">
          <Text component="strong" fw={700} data-test-subj="bottling-lot-code">{run.lot_code}</Text>
          <StatusBadge variant="outline">{run.operation}</StatusBadge>
          {run.is_organic && <StatusBadge tone="success">{t('bottling.lots.organic')}</StatusBadge>}
          {run.certification && (
            <StatusBadge tone="secondary" data-test-subj="bottling-lot-certification">
              {t('bottling.lots.certified', { certification: run.certification.toUpperCase(), name: run.certification_name || '' }).trim()}
            </StatusBadge>
          )}
          {run.labelled_at && (
            <StatusBadge tone="success" leftSection={<IconTag size={12} />} data-test-subj="bottling-lot-labelled">
              {t('bottling.lots.labelled_on', { date: formatDateTime(run.labelled_at, { dateStyle: 'short' }) })}
            </StatusBadge>
          )}
          {run.reversed_at && <StatusBadge tone="warning" data-test-subj="bottling-lot-reversed">{t('bottling.lots.reversed')}</StatusBadge>}
          {!run.reversed_at && !run.open && <StatusBadge tone="success">{t('bottling.lots.returned')}</StatusBadge>}
        </Group>
        <Text size="xs" c="dimmed">
          {t('bottling.lots.summary', {
            date: formatDateTime(run.performed_at, { dateStyle: 'short' }), tank: tankLabel(run.tank), kg: kgText(run.bulk_kg),
            liters: litersText(run.liters_obtained), density: densityText(run.density_implied), category: t(`bottling.categories.${run.category}`, { defaultValue: run.category }),
          })}
        </Text>
        <List size="sm">
          {run.lines.map((line) => (
            <List.Item key={line.format.id} data-test-subj={`bottling-lot-line-${run.lot_code}-${line.format.code}`}>
              {t('bottling.lots.line', { format: line.format.name, units: line.units, available: line.available_units, liters: litersText(line.liters) })}
            </List.Item>
          ))}
        </List>
        <Text size="xs" data-test-subj="bottling-lot-residual">{t('bottling.lots.residual', { liters: litersText(run.residual_liters) })}</Text>
        <Group gap="xs" wrap="wrap">
          {run.sign_available && (
            <Button variant="subtle" size="xs" leftSection={<IconFileText size={14} />} onClick={() => onSign(run)} data-test-subj="bottling-run-sign">
              {t('bottling.lots.sign')}
            </Button>
          )}
          {run.labellable && can(user, 'bottling.write') && (
            <OnlineOnly>
              <Button variant="subtle" size="xs" leftSection={<IconTag size={14} />} onClick={() => onLabel(run)} data-test-subj="bottling-run-labelled">
                {t('bottling.lots.label')}
              </Button>
            </OnlineOnly>
          )}
          {run.reversible && can(user, 'stock.adjust') && (
            <OnlineOnly>
              <Button variant="subtle" size="xs" color="red" leftSection={<IconArrowBackUp size={14} />} onClick={() => onReverse(run)} data-test-subj="bottling-run-reverse">
                {t('bottling.lots.reverse')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
      </Stack>
    </Paper>
  )
}

// The drawer of a request: its lines and expected litres, the litres given back, its lots, and
// the actions of the role: register a TL, issue a DDT, close (409 liters_mismatch with the lots
// left), cancel with a reason (no lot yet), edit the lines (no TL yet).
// Props: { orderId, user, onClose, onChanged }.
export default function OrderFlyout({ orderId, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const [order, setOrder] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [mode, setMode] = useState('detail')
  const [modal, setModal] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [closing, setClosing] = useState(false)
  const controller = useRef(null)
  const keys = useRef(attemptKeys())

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    try {
      const data = await apiFetch(`/bottling/orders/${orderId}/`, { signal: request.signal })
      setOrder(data)
      setLoadError(null)
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setLoadError(bottlingErrorText(t, failure, 'bottling.order.load_failed'))
    }
  }, [orderId, t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['bottling.', 'stock.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const changed = () => {
    load()
    onChanged?.()
  }

  // a write with its Idempotency-Key (a new one after any answer); a refusal becomes its text
  const post = async (path, body, fallback) => {
    try {
      const answer = await apiFetch(path, { method: 'POST', body, idempotencyKey: keys.current.keyFor({ path, body }) })
      keys.current.settle()
      return answer
    } catch (failure) {
      keys.current.settle(failure)
      throw bottlingErrorText(t, failure, fallback)
    }
  }

  const close = async () => {
    setClosing(true)
    setActionError(null)
    try {
      await post(`/bottling/orders/${orderId}/close/`, {}, 'bottling.order.close_failed')
      notify.success(t('bottling.order.closed_ok', { id: orderId }))
      changed()
    } catch (message) {
      setActionError(message)
    } finally {
      setClosing(false)
    }
  }

  const sign = async (run) => {
    try {
      await printSign(run)
    } catch (failure) {
      notify.error(bottlingErrorText(t, failure, 'bottling.lots.sign_failed'))
    }
  }

  if (mode === 'run' && order) {
    return <RunFlyout order={order} onClose={() => setMode('detail')} onSaved={changed} />
  }
  if (mode === 'ddt' && order) {
    return <DdtFlyout order={order} onClose={() => setMode('detail')} onIssued={changed} />
  }
  if (mode === 'edit' && order) {
    return (
      <OrderFormFlyout order={order} onClose={() => setMode('detail')} onSaved={(_saved, warnings) => {
        notify.success(t('bottling.form.saved_edit', { id: order.id }), warningsText(t, warnings) || undefined)
        changed()
      }} />
    )
  }

  const open = order?.status === 'open'
  const live = (order?.runs || []).filter((run) => !run.reversed_at)
  const openLots = live.filter((run) => run.open)
  const expected = toNumber(order?.expected_liters) ?? 0
  const returned = toNumber(order?.returned_liters) ?? 0
  const writer = can(user, 'bottling.write')

  const footer = order ? (
    <Group justify="flex-end" gap="sm" wrap="wrap">
      {open && order.can_edit_lines && writer && (
        <OnlineOnly>
          <Button variant="subtle" leftSection={<IconPencil size={16} />} onClick={() => setMode('edit')} data-test-subj="bottling-order-edit">{t('bottling.order.edit')}</Button>
        </OnlineOnly>
      )}
      {open && live.length === 0 && writer && (
        <OnlineOnly>
          <Button variant="subtle" color="red" onClick={() => setModal({ kind: 'cancel' })} data-test-subj="bottling-order-cancel">{t('bottling.order.cancel')}</Button>
        </OnlineOnly>
      )}
      {open && live.length > 0 && writer && (
        <OnlineOnly>
          <Button variant="default" onClick={close} loading={closing} data-test-subj="bottling-order-close">{t('bottling.order.close')}</Button>
        </OnlineOnly>
      )}
      {openLots.length > 0 && can(user, 'ddt.issue') && (
        <OnlineOnly>
          <Button variant="default" leftSection={<IconTruckDelivery size={16} />} onClick={() => setMode('ddt')} data-test-subj="ddt-new">{t('bottling.ddt.new')}</Button>
        </OnlineOnly>
      )}
      {open && writer && (
        <OnlineOnly>
          <Button leftSection={<IconCirclePlus size={16} />} onClick={() => setMode('run')} data-test-subj="bottling-run-new">{t('bottling.run.new')}</Button>
        </OnlineOnly>
      )}
    </Group>
  ) : null

  const title = (
    <Group gap="sm" wrap="wrap">
      <span>{t('bottling.order.title', { id: orderId })}</span>
      {order && <StatusBadge tone={STATUS_TONES[order.status]} data-test-subj="bottling-order-status">{t(`bottling.status.${order.status}`)}</StatusBadge>}
    </Group>
  )

  return (
    <FormDrawer
      title={title}
      subtitle={order ? `${customerLabel(order.customer)} · ${formatDateTime(order.requested_at, { dateStyle: 'short' })}` : null}
      onClose={onClose}
      footer={footer}
      data-test-subj="bottling-order-flyout"
    >
      {loadError && (
        <ErrorAlert error={loadError} data-test-subj="bottling-order-load-error">
          <Button mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={load} data-test-subj="bottling-order-retry">
            {t('bottling.retry')}
          </Button>
        </ErrorAlert>
      )}
      {!order && !loadError && <Skeleton height={200} />}
      {order && (
        <>
          <Table>
            <caption><VisuallyHidden>{t('bottling.order.lines')}</VisuallyHidden></caption>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('bottling.order.format')}</Table.Th>
                <Table.Th ta="right">{t('bottling.order.quantity')}</Table.Th>
                <Table.Th ta="right">{t('bottling.order.liters')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {order.lines.map((line) => (
                <Table.Tr key={line.id ?? line.format.id} data-test-subj={`bottling-order-line-${line.format.code}`}>
                  <Table.Td>{`${line.format.name} (${capacityText(line.format.capacity_liters)})`}</Table.Td>
                  <Table.Td ta="right">{line.quantity}</Table.Td>
                  <Table.Td ta="right">{litersText(line.liters)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          <SimpleGrid cols={2} spacing="sm">
            <Detail label={t('bottling.order.expected_liters')}><span data-test-subj="bottling-expected-liters">{litersText(order.expected_liters)}</span></Detail>
            <Detail label={t('bottling.order.bottled_liters')}>{litersText(order.bottled_liters)}</Detail>
            <Detail label={t('bottling.order.returned_liters')}><span data-test-subj="bottling-returned-liters">{litersText(order.returned_liters)}</span></Detail>
            <Detail label={t('bottling.order.preferred_tank')}>{order.preferred_tank ? tankLabel(order.preferred_tank) : '—'}</Detail>
            {order.notes && <Detail label={t('bottling.form.notes')}>{order.notes}</Detail>}
            {order.cancel_reason && <Detail label={t('bottling.order.cancel_reason')}>{order.cancel_reason}</Detail>}
          </SimpleGrid>
          <Box data-test-subj="bottling-order-progress">
            <Group justify="space-between" gap="xs">
              <Text size="xs" c="dimmed">{t('bottling.order.progress')}</Text>
              <Text size="xs">{`${litersText(order.returned_liters)} / ${litersText(order.expected_liters)}`}</Text>
            </Group>
            <Progress value={expected > 0 ? Math.min(100, (returned / expected) * 100) : 0} color="green" aria-label={t('bottling.order.progress')} />
          </Box>
          <Stack gap="xs">
            <Title order={4}>{t('bottling.lots.title')}</Title>
            {order.runs.length === 0 && <Text size="sm" c="dimmed" data-test-subj="bottling-lots-empty">{t('bottling.lots.empty')}</Text>}
            {order.runs.map((run) => (
              <Lot key={run.id} run={run} user={user} onSign={sign} onLabel={(item) => setModal({ kind: 'labelled', run: item })}
                onReverse={(item) => setModal({ kind: 'reverse', run: item })} />
            ))}
          </Stack>
          <ErrorAlert error={actionError} data-test-subj="bottling-order-action-error" />
        </>
      )}
      {modal?.kind === 'cancel' && (
        <ReasonModal
          testSubj="bottling-order-cancel"
          title={t('bottling.order.cancel_title', { id: orderId })}
          description={t('bottling.order.cancel_text')}
          confirmLabel={t('bottling.order.cancel')}
          onClose={() => setModal(null)}
          onConfirm={async (reason) => {
            await post(`/bottling/orders/${orderId}/cancel/`, { reason }, 'bottling.order.cancel_failed')
            setModal(null)
            notify.success(t('bottling.order.cancelled_ok', { id: orderId }))
            changed()
          }}
        />
      )}
      {modal?.kind === 'labelled' && (
        <LabelledModal run={modal.run} onClose={() => setModal(null)} onDone={() => {
          notify.success(t('bottling.lots.labelled_ok', { lot: modal.run.lot_code }))
          setModal(null)
          changed()
        }} />
      )}
      {modal?.kind === 'reverse' && (
        <ReasonModal
          testSubj="bottling-run-reverse"
          title={t('bottling.lots.reverse_title', { lot: modal.run.lot_code })}
          description={t('bottling.lots.reverse_text')}
          confirmLabel={t('bottling.lots.reverse')}
          onClose={() => setModal(null)}
          onConfirm={async (reason) => {
            await post(`/bottling/runs/${modal.run.id}/reverse/`, { reason }, 'bottling.lots.reverse_failed')
            notify.success(t('bottling.lots.reversed_ok', { lot: modal.run.lot_code }))
            setModal(null)
            changed()
          }}
        />
      )}
    </FormDrawer>
  )
}
