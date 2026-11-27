import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  EuiBadge,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import DataTable from '../../components/DataTable'
import undoStore from '../../lib/undoStore'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { attachToOwnPartita, createOwnPartita, errorText, loadIntakes, loadOwnTickets, paths } from './purchasesApi'
import { intakeKgText, kgText, momentText, partyText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

// "Partite conto proprio" (`purchases-tab-partite`): the own partite (account `own`, no customer:
// `own-partita-table`, rows `own-partita-row-<id>`), the completed and collected ones too
// (GET /queue-tickets/?account=own; a backend without the filter gives the active ones only, and
// `own-partita-active-only` says so), the newest first, with their state, olives and tank,
// and the intakes not yet in a partita (`own-free-table`, rows `own-free-row-<id>`): the selected
// ones become a new own partita (`own-partita-create`, purchases.write; one supplier per partita
// with the policy per_supplier: 409 own_partita_mixed_supplier) or join a queued one
// (`own-partita-target`, `own-partita-attach`). The creation registers the queue's undo (the event
// `queue.enqueued` of the answer) after an ok answer only. The milling, its tank and its B3 are
// the queue's (the board's "Completa").
export default function OwnPartiteTab({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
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
    addToast({ title: t('purchases.partite.created', { number, kg: kgText(result.data?.olives_kg) }), color: 'success' })
    // the queue's undo of the enqueue (services.queue.UNDOABLE_EVENTS), only after an ok answer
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
    addToast({ title: t('purchases.partite.attached', { number: result.data?.queue_number, kg: kgText(result.data?.olives_kg) }), color: 'success' })
    free.reload()
    tickets.reload()
  }

  const ownColumns = [
    { field: 'queue_number', name: t('purchases.partite.number'), render: (value) => `#${value ?? '—'}` },
    { field: 'status', name: t('purchases.partite.status'), render: (status) => t(`queue.status.${status}`, { defaultValue: status }) },
    { field: 'olives_kg', name: t('purchases.partite.olives'), render: (value) => kgText(value) },
    { field: 'weighings', name: t('purchases.partite.weighings'), render: (weighings) => (weighings || []).length, sortable: (item) => (item.weighings || []).length },
    { field: 'batch', name: t('purchases.partite.tank'), sortable: false, render: (batch) => batch?.storage_tank?.code ?? '—' },
    { field: 'created_at', name: t('purchases.partite.created_at'), render: momentText },
  ]
  const freeColumns = [
    { field: 'id', name: t('purchases.intakes.number'), render: (id) => `#${id}` },
    { field: 'received_at', name: t('purchases.intakes.received_at'), render: momentText },
    { field: 'supplier', name: t('purchases.common.supplier'), render: (supplier, item) => (supplier ? partyText(supplier) : t(`purchases.intake_kinds.${item.kind}`)), sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'kg', name: t('purchases.intakes.kg'), render: intakeKgText },
    {
      field: 'is_organic', name: t('purchases.partite.provenance'), sortable: false,
      render: (organic, item) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {organic && <EuiFlexItem grow={false}><EuiBadge color="success">{t('purchases.partite.organic')}</EuiBadge></EuiFlexItem>}
          {item.certification && <EuiFlexItem grow={false}><EuiBadge color="accent">{item.certification.toUpperCase()}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
  ]
  const bulkActions = canWrite ? [
    {
      name: t('purchases.partite.create'), icon: 'plusInCircle', 'data-test-subj': 'own-partita-create', onClick: create,
      disabled: offline.disabled || write.busy, disabledReason: offline.disabled ? offline.reason : null,
    },
    ...(queued.length > 0 ? [{
      name: t('purchases.partite.attach'), icon: 'merge', 'data-test-subj': 'own-partita-attach', onClick: attach,
      disabled: offline.disabled || write.busy || !target, disabledReason: offline.disabled ? offline.reason : (!target ? t('purchases.partite.choose_target') : null),
    }] : []),
  ] : []

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('purchases.partite.description')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiTitle size="xs"><h3>{t('purchases.partite.own_title')}</h3></EuiTitle>
      {activeOnly && <EuiText size="xs" color="subdued"><p data-test-subj="own-partita-active-only">{t('purchases.partite.active_only')}</p></EuiText>}
      <EuiSpacer size="s" />
      <div data-test-subj="own-partita-table">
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
      </div>
      <EuiButtonEmpty size="s" flush="left" iconType="sortRight" onClick={() => navigate('/queue')} data-test-subj="own-partita-queue-link">{t('purchases.partite.to_queue')}</EuiButtonEmpty>
      <EuiSpacer size="l" />
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('purchases.partite.free_title')}</h3></EuiTitle></EuiFlexItem>
        {canWrite && queued.length > 0 && (
          <EuiFlexItem grow={false} style={{ minWidth: 220 }}>
            <EuiFormRow label={t('purchases.partite.target')}>
              <EuiSelect value={target} onChange={(event) => setTarget(event.target.value)} data-test-subj="own-partita-target"
                options={[{ value: '', text: t('purchases.partite.choose_target') },
                  ...queued.map((ticket) => ({ value: String(ticket.id), text: `#${ticket.queue_number} · ${kgText(ticket.olives_kg)}` }))]} />
            </EuiFormRow>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      {error && <><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="own-partita-error" /><EuiSpacer size="s" /></>}
      <div data-test-subj="own-free-table">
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
      </div>
    </>
  )
}
