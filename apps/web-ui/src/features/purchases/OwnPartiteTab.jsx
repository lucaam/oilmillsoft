import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Box, Button, Group, NativeSelect, Stack, Text, Title } from '@mantine/core'
import { IconArrowMerge, IconArrowRight, IconCirclePlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import undoStore from '../../lib/undoStore'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, ErrorAlert, StatusBadge, notify } from '../../ui'
import { attachToOwnPartita, createOwnPartita, errorText, loadIntakes, loadOwnTickets, paths } from './purchasesApi'
import { intakeKgText, kgText, momentText, partyText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

// "Partite conto proprio": the own partite (account `own`, no customer), the completed and collected
// ones too (a backend without the account filter gives the active ones only, and the tab says so),
// newest first; the intakes not yet in a partita, which become a new own partita (one supplier per
// partita with the policy per_supplier: 409 own_partita_mixed_supplier) or join a queued one. The
// creation registers the queue's undo after an ok answer only. The milling is the queue's.
export default function OwnPartiteTab({ user }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const offline = useOnlineOnly()
  const write = useWrite()
  const [target, setTarget] = useState('')
  const [error, setError] = useState(null)
  const canWrite = can(user, 'purchases.write')
  const loadFree = useCallback((signal) => loadIntakes({ free: true }, { signal }), [])
  const loadTickets = useCallback((signal) => loadOwnTickets({ signal }), [])
  const free = useList(loadFree)
  const tickets = useList(loadTickets)
  const own = useMemo(() => tickets.items.filter((ticket) => ticket.account === 'own').sort((a, b) => b.id - a.id), [tickets.items])
  const activeOnly = tickets.raw?.complete === false
  const queued = useMemo(() => own.filter((ticket) => ticket.status === 'queued'), [own])

  const create = async (selected, clear) => {
    setError(null)
    const body = { intake_ids: selected.map((item) => item.id) }
    const result = await write.run(paths.partite, body, (idempotencyKey) => createOwnPartita(body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.partite.create_failed'))
      return
    }
    clear?.()
    const number = result.data?.queue_number
    notify.success(t('purchases.partite.created', { number, kg: kgText(result.data?.olives_kg) }))
    // the queue's undo of the enqueue, only after an ok answer
    if (result.data?.event_id) {
      undoStore.setLastAction({
        type: 'queue.enqueued', page: 'purchases', description: t('purchases.partite.undo', { number }),
        undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: Number(result.data.event_id) } },
      })
    }
    free.reload()
    tickets.reload()
  }

  const attach = async (selected, clear) => {
    if (!target) return
    setError(null)
    const body = { intake_ids: selected.map((item) => item.id) }
    const result = await write.run(paths.partitaWeighings(target), body, (idempotencyKey) => attachToOwnPartita(Number(target), body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.partite.attach_failed'))
      return
    }
    clear?.()
    notify.success(t('purchases.partite.attached', { number: result.data?.queue_number, kg: kgText(result.data?.olives_kg) }))
    free.reload()
    tickets.reload()
  }

  const ownColumns = [
    { field: 'queue_number', name: t('purchases.partite.number'), render: (value) => `#${value ?? '—'}` },
    { field: 'status', name: t('purchases.partite.status'), render: (status) => t(`queue.status.${status}`, { defaultValue: status }) },
    { field: 'olives_kg', name: t('purchases.partite.olives'), align: 'right', render: (value) => kgText(value) },
    { field: 'weighings', name: t('purchases.partite.weighings'), align: 'right', render: (weighings) => (weighings || []).length, sortable: (item) => (item.weighings || []).length },
    { field: 'batch', name: t('purchases.partite.tank'), sortable: false, render: (batch) => batch?.storage_tank?.code ?? '—' },
    { field: 'created_at', name: t('purchases.partite.created_at'), render: momentText },
  ]
  const freeColumns = [
    { field: 'id', name: t('purchases.intakes.number'), render: (id) => `#${id}` },
    { field: 'received_at', name: t('purchases.intakes.received_at'), render: momentText },
    { field: 'supplier', name: t('purchases.common.supplier'), render: (supplier, item) => (supplier ? partyText(supplier) : t(`purchases.intake_kinds.${item.kind}`)), sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'kg', name: t('purchases.intakes.kg'), align: 'right', render: intakeKgText },
    {
      field: 'is_organic', name: t('purchases.partite.provenance'), sortable: false,
      render: (organic, item) => (
        <Group gap={4} wrap="wrap">
          {organic && <StatusBadge tone="success">{t('purchases.partite.organic')}</StatusBadge>}
          {item.certification && <StatusBadge tone="secondary">{item.certification.toUpperCase()}</StatusBadge>}
        </Group>
      ),
    },
  ]
  const bulkActions = canWrite ? [
    {
      name: t('purchases.partite.create'), icon: IconCirclePlus, 'data-test-subj': 'own-partita-create', onClick: create,
      disabled: offline.disabled || write.busy, disabledReason: offline.disabled ? offline.reason : null,
    },
    ...(queued.length > 0 ? [{
      name: t('purchases.partite.attach'), icon: IconArrowMerge, 'data-test-subj': 'own-partita-attach', onClick: attach,
      disabled: offline.disabled || write.busy || !target, disabledReason: offline.disabled ? offline.reason : (!target ? t('purchases.partite.choose_target') : null),
    }] : []),
  ] : []

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">{t('purchases.partite.description')}</Text>
      <Stack gap="xs">
        <Title order={3} size="h5">{t('purchases.partite.own_title')}</Title>
        {activeOnly && <Text size="xs" c="dimmed" data-test-subj="own-partita-active-only">{t('purchases.partite.active_only')}</Text>}
        <Box data-test-subj="own-partita-table">
          <DataTable
            tableId="purchases-own-partite"
            loading={tickets.loading && !tickets.loaded}
            error={tickets.error && own.length === 0 ? errorText(tickets.error, 'purchases.partite.load_failed') : undefined}
            onRetry={tickets.reload}
            items={own}
            columns={ownColumns}
            rowHeader="queue_number"
            searchable={false}
            caption={t('purchases.partite.own_title')}
            noItemsMessage={t('purchases.partite.none')}
            rowProps={(item) => ({ 'data-test-subj': `own-partita-row-${item.id}` })}
          />
        </Box>
        <Group>
          <Button variant="subtle" rightSection={<IconArrowRight size={16} />} onClick={() => navigate('/queue')} data-test-subj="own-partita-queue-link">
            {t('purchases.partite.to_queue')}
          </Button>
        </Group>
      </Stack>
      <Stack gap="xs">
        <Group justify="space-between" align="flex-end" wrap="wrap">
          <Title order={3} size="h5">{t('purchases.partite.free_title')}</Title>
          {canWrite && queued.length > 0 && (
            <NativeSelect miw={220} label={t('purchases.partite.target')} value={target} onChange={(event) => setTarget(event.currentTarget.value)}
              data-test-subj="own-partita-target"
              data={[{ value: '', label: t('purchases.partite.choose_target') },
                ...queued.map((ticket) => ({ value: String(ticket.id), label: `#${ticket.queue_number} · ${kgText(ticket.olives_kg)}` }))]} />
          )}
        </Group>
        <ErrorAlert error={error} data-test-subj="own-partita-error" />
        <Box data-test-subj="own-free-table">
          <DataTable
            tableId="purchases-own-free"
            loading={free.loading && !free.loaded}
            error={free.error && free.items.length === 0 ? errorText(free.error, 'purchases.intakes.load_failed') : undefined}
            onRetry={free.reload}
            items={free.items}
            columns={freeColumns}
            rowHeader="id"
            bulkActions={bulkActions}
            caption={t('purchases.partite.free_title')}
            searchProps={{ placeholder: t('purchases.intakes.search') }}
            noItemsMessage={t('purchases.partite.no_free')}
            rowProps={(item) => ({ 'data-test-subj': `own-free-row-${item.id}` })}
          />
        </Box>
      </Stack>
    </Stack>
  )
}
