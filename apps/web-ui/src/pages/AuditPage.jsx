import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Stack, Text } from '@mantine/core'
import { IconArrowBackUp, IconRefresh } from '@tabler/icons-react'
import { apiFetch, describeError, onDataChanged } from '../lib/api'
import { formatDate, formatDateTime, formatKg } from '../lib/format'
import { useOnlineOnly } from '../offline/OnlineOnly'
import { ConfirmModal, DataTable, Page, notify } from '../ui'
import { lotCodesText } from '../features/sian/sianApi'

// The audit trail's event types the backend writes (services, signals, views, admin, management
// commands), each with its label: the filter's choice when GET /audit-events/types/ (the types the
// role reads) cannot be read. The list must match the backend's set:
// __tests__/fixtures/backend-audit-event-types.json and its test keep them in step.
export const AUDIT_EVENT_TYPES = [
  'customer.created', 'customer.updated', 'customer.deleted', 'customer.consent_changed',
  'customer.notification_requested', 'customer.payment_terms_changed', 'customer.reminders_opt_out_changed', 'customer.merged',
  'weighing.created', 'weighing.updated', 'weighing.edited', 'weighing.customer_assigned', 'weighing.validated',
  'weighing.invalidated', 'weighing.deleted', 'weighing.ingest_conflict', 'weighing.duplicate_removed',
  'weighing.provenance_changed', 'weighing.customer_document_changed',
  'cultivar.created', 'cultivar.updated', 'cultivar.deleted',
  'receipt.printed',
  'queue.created', 'queue.updated', 'queue.enqueued', 'queue.status_changed', 'queue.removed', 'queue.edited',
  'queue.advance', 'queue.advanced', 'queue.undo.enqueued', 'queue.undo.status_changed', 'queue.undo.removed',
  'queue.weighings_attached', 'queue.undo.weighings_attached',
  'queue.delivered', 'queue.delivery_undone',
  'milling.oil_recorded', 'milling.oil_corrected', 'milling.destination_changed',
  'compliance.milling_warned', 'compliance.override', 'compliance.exported', 'compliance.profile_changed',
  'compliance.campaign_changed', 'threshold.changed', 'policy.changed',
  'oil_correction.requested', 'oil_correction.approved', 'oil_correction.rejected', 'oil_correction.cancelled',
  'delivery.recorded', 'delivery.undone', 'stock.movement_recorded',
  'packaging_format.created', 'packaging_format.updated', 'packaging_format.deleted',
  'bottling.order_created', 'bottling.order_updated', 'bottling.order_cancelled', 'bottling.order_closed',
  'bottling.order_reopened', 'bottling.run_recorded', 'bottling.run_reversed', 'bottling.run_labelled', 'bottling.lot_reclassified', 'ddt.issued', 'ddt.voided',
  'ddt.printed',
  'credit.opened', 'credit.amount_changed', 'credit.due_date_changed', 'credit.cancelled', 'credit.reminder_requested',
  'payment.recorded', 'payment.allocated', 'payment.unallocated', 'payment.document_linked', 'payment.voided',
  'fiscal_document.created', 'fiscal_document.linked', 'fiscal_document.unlinked', 'fiscal_document.voided',
  'fiscal_document.confirmed',
  'credits.exported',
  'reconciliation.item_opened', 'reconciliation.item_resolved', 'reconciliation.item_closed', 'reconciliation.exported',
  'reconciliation.scanned',
  'staff.digest_sent',
  'byproduct.product_created', 'byproduct.product_updated', 'byproduct.classified', 'byproduct.movement_recorded',
  'byproduct.sale_recorded', 'byproduct.sale_voided', 'byproduct.document_linked',
  'sian.draft_created', 'sian.draft_updated', 'sian.draft_cancelled', 'sian.draft_deleted', 'sian.draft_edited',
  'sian.confirmation_invalidated', 'sian.rettifica_created', 'sian.confirmed', 'sian.second_confirmed', 'sian.unconfirmed',
  'sian.discarded', 'sian.manual_recorded', 'sian.manual_withdrawn', 'sian.rebuilt', 'sian.exported', 'sian.file_downloaded', 'sian.uploaded',
  'sian.outcome_recorded', 'sian.outcome_imported', 'sian.code_changed', 'customer.sian_subject_changed',
  'sian.classification_recorded', 'sian.classification_reversed',
  'sian.certification_recorded', 'sian.certification_voided', 'product_article.logo_attached', 'labels.lot_data_updated',
  'archive.stored', 'archive.downloaded',
  'pomace.production_recorded', 'pomace.production_withdrawn', 'pomace.exit_recorded', 'pomace.opening_balance_recorded',
  'pomace.movement_reversed', 'pomace.ownership_changed', 'pomace.inventory_recorded', 'pomace.inventory_voided',
  'vegetation_water.movement_recorded', 'vegetation_water.movement_reversed', 'vegetation_water.production_withdrawn',
  'vegetation_water.container_created', 'vegetation_water.container_updated',
  'spreading.parcel_created', 'spreading.parcel_updated', 'spreading.notice_created', 'spreading.notice_updated',
  'spreading.notice_sent', 'spreading.notice_withdrawn', 'spreading.notice_printed', 'spreading.event_recorded',
  'spreading.event_voided', 'spreading.exported', 'spreading.ordinance_recorded', 'spreading.ordinance_revoked',
  'spreading.rule_set_created',
  'charges.line_added', 'charges.line_removed', 'charges.closed', 'charges.reopened',
  'price_list.created', 'price_list.updated', 'price_list.deleted',
  'price_list.item_added', 'price_list.item_updated', 'price_list.item_removed',
  'revenue.repriced',
  'notification_template.created', 'notification_template.updated',
  'tank.created', 'tank.updated', 'tank.deleted',
  'public_link.reissued', 'public_link.revoked', 'public.unlock', 'public.portal_unlocked', 'public.portal_locked',
  'user.created', 'user.role_changed', 'user.active_changed', 'user.password_reset', 'user.deleted',
  'sso.login', 'sso.link', 'sso.refused', 'sso.unlinked', 'sso.configured',
  'device.activated', 'device.deactivated',
  'settings.changed', 'settings.weighing_changed', 'scale_config.changed',
  'haccp.register_changed', 'haccp.entry_recorded', 'haccp.entry_voided',
  'haccp.nc_opened', 'haccp.nc_updated', 'haccp.nc_closed', 'haccp.nc_verified',
  'haccp.document_recorded', 'haccp.document_voided',
  'quality.laboratory_created', 'quality.laboratory_updated', 'quality.panel_created', 'quality.panel_updated',
  'quality.sample_recorded', 'quality.sample_updated', 'quality.sample_voided', 'quality.analysis_recorded',
  'quality.analysis_voided', 'quality.certificate_attached', 'quality.override', 'quality.cold_evaluated',
  'quality.line_created', 'quality.line_updated', 'quality.reading_recorded', 'quality.reading_voided', 'quality.sign_printed',
  'einvoice.draft_created', 'einvoice.draft_updated', 'einvoice.draft_deleted', 'einvoice.generated', 'einvoice.regenerated',
  'einvoice.sent', 'einvoice.receipt_imported', 'einvoice.discarded', 'einvoice.courtesy_copy_delivered', 'einvoice.copy_printed',
  'einvoice.exported', 'einvoice.series_start_set', 'einvoice.progressive_set', 'rt_document.recorded', 'customer.einvoice_checked',
  'product_article.created', 'product_article.updated', 'label_text.created', 'label_text.updated', 'label_text.verified',
  'label_template.created', 'label_template.updated', 'labels.printed', 'labels.pdf_generated',
  'finished_goods.movement_recorded', 'finished_goods.movement_reversed',
  'purchase.contract_created', 'purchase.contract_updated', 'purchase.contract_price_added',
  'purchase.contract_voided', 'purchase.contract_file_attached', 'purchase.weighing_account_set',
  'purchase.intake_recorded', 'purchase.intake_updated', 'purchase.intake_resynced', 'purchase.intake_voided',
  'purchase.intake_confirmed',
  'purchase.intake_priced', 'purchase.intake_approved', 'purchase.intake_approval_revoked',
  'purchase.partita_extended', 'purchase.own_milling_completed', 'purchase.oil_recorded', 'purchase.oil_voided',
  'purchase.document_recorded', 'purchase.document_voided', 'sale.recorded', 'sale.voided',
  'supplier_payment.recorded', 'supplier_payment.voided',
  'booking.created', 'booking.verified', 'booking.verification_failed', 'booking.code_resent', 'booking.verification_capped',
  'booking.confirmed',
  'booking.cancelled', 'booking.link_reissued', 'booking.checked_in', 'booking.converted', 'booking.reverted',
  'booking.no_show', 'booking.anonymized', 'booking_calendar.created', 'booking_calendar.updated',
  'booking_closure.created', 'booking_closure.deleted', 'privacy_notice.published',
  'retail.sale_drafted', 'retail.sale_cancelled', 'retail.sale_confirmed', 'retail.document_recorded', 'retail.invoice_requested',
  'retail.sale_voided', 'retail.sale_returned', 'retail.restocked', 'retail.daily_close_recorded', 'retail.daily_close_voided',
  'cooperative.member_admitted', 'cooperative.member_updated', 'cooperative.member_exited',
  'cooperative.member_document_attached', 'cooperative.share_movement_recorded', 'cooperative.share_movement_voided',
  'cooperative.commitment_saved', 'cooperative.weighing_delivery_set', 'cooperative.delivery_defaulted',
  'cooperative.contribution_recorded', 'cooperative.plan_created', 'cooperative.plan_updated',
  'cooperative.plan_computed', 'cooperative.plan_approved', 'cooperative.plan_deleted', 'cooperative.advance_recorded',
  'cooperative.settlement_voided', 'cooperative.member_invoice_linked', 'cooperative.member_invoice_created', 'cooperative.member_series_changed', 'cooperative.ristorno_created',
  'cooperative.ristorno_allocated', 'cooperative.ristorno_approved', 'cooperative.ristorno_deleted',
  'audit.regulatory_purged',
  // no longer written, older events keep them
  'customer.notification_sent',
  'tank_movement.created', 'tank_movement.updated', 'tank_movement.deleted',
]
// undone through /queue-tickets/undo/ (services.queue.UNDOABLE_EVENTS)
const UNDOABLE_EVENTS = ['queue.enqueued', 'queue.status_changed', 'queue.removed', 'queue.weighings_attached']
const AUDIT_LIMIT = 120 // the latest events (of the chosen type, when one is chosen)
const RELOAD_DELAY_MS = 1000
// the server decides (an automatic removal or an event already undone is not undoable)
const isUndoable = (event) => Boolean(event.undoable) && UNDOABLE_EVENTS.includes(event.event_type)
const QUEUE_STATUSES = ['registered', 'accepted', 'queued', 'milling', 'completed', 'collected']

const typeKey = (eventType) => eventType.replace(/\./g, '_')
export const eventTypeLabel = (t, eventType) => t(`audit.types.${typeKey(eventType)}`, { defaultValue: eventType })

// the event's reason, a person's (an edit's, a void's) or a service's («Molitura completata» on a
// SIAN draft): never a code the services put there ("weighing.invalidated")
const MACHINE_CODE = /^[a-z0-9]+([._][a-z0-9]+)+$/
export const eventReason = (event) => {
  const reason = typeof event.payload?.reason === 'string' ? event.payload.reason.trim() : ''
  return reason && !MACHINE_CODE.test(reason) ? reason : ''
}

// weighing kilos: a decimal string from the services, a number from older signal payloads
const kgText = (value) => (value === null || value === undefined || value === '' ? '' : formatKg(value, 3))
const statusText = (t, status) => (QUEUE_STATUSES.includes(status) ? t(`audit.statuses.${status}`) : (status || '?'))

export function describeAuditEvent(event, t) {
  const payload = event.payload || {}
  const number = payload.customer_number || ''
  // the partita by its number; an older event of a partita removed since has none, and says so
  // (never its database id, which would read as a number)
  const queue = payload.queue_number || null
  const partita = (key) => (queue ? key : `${key}_removed`)
  switch (event.event_type) {
    case 'customer.created':
    case 'customer.updated':
      return t(`audit.events.${typeKey(event.event_type)}`, { number })
    case 'weighing.created':
    case 'weighing.validated':
      return t(`audit.events.${typeKey(event.event_type)}`, { number, kg: kgText(payload.net_kg) })
    case 'weighing.updated':
    case 'weighing.deleted':
    case 'weighing.invalidated':
    case 'weighing.customer_assigned':
      return t(`audit.events.${typeKey(event.event_type)}`, { number, id: payload.weighing_id ?? payload.id ?? '' })
    case 'weighing.edited':
      return t('audit.events.weighing_edited', { id: payload.weighing_id ?? '', fields: (payload.fields || []).join(', ') })
    case 'queue.enqueued':
    case 'queue.removed':
      return t(partita(`audit.events.${typeKey(event.event_type)}`), { queue, number })
    case 'queue.status_changed':
    case 'queue.advanced':
      return t(partita('audit.events.queue_status_changed'), { queue, from: statusText(t, payload.previous_status), to: statusText(t, payload.current_status) })
    case 'queue.advance': {
      const count = payload.started_ids?.length || 0
      if (!payload.completed_id && !payload.completed_queue_number) return t('audit.events.queue_advance', { count })
      const completed = payload.completed_queue_number || null
      const key = count ? 'audit.events.queue_advance_completed' : 'audit.events.queue_advance_completed_only'
      return t(completed ? key : `${key}_removed`, { count, queue: completed })
    }
    case 'queue.undo.enqueued':
    case 'queue.undo.removed':
    case 'queue.edited':
      return t(partita(`audit.events.${typeKey(event.event_type)}`), { queue })
    case 'queue.undo.status_changed':
      return t(partita('audit.events.queue_undo_status_changed'), { queue, status: statusText(t, payload.current_status) })
    case 'queue.weighings_attached':
      return t(partita('audit.events.queue_weighings_attached'), { queue, number, count: payload.weighing_ids?.length || 0 })
    case 'queue.undo.weighings_attached':
      return t(partita('audit.events.queue_undo_weighings_attached'), { queue, count: payload.weighing_ids?.length || 0 })
    case 'user.created':
    case 'user.deleted':
    case 'user.password_reset':
      return t(`audit.events.${typeKey(event.event_type)}`, { username: payload.username || '' })
    case 'user.role_changed':
      return t('audit.events.user_role_changed', { username: payload.username || '', from: payload.previous_role || '?', to: payload.new_role || '?' })
    case 'revenue.repriced':
      return t('audit.events.revenue_repriced', { number, count: payload.weighing_ids?.length || 0 })
    case 'audit.regulatory_purged':
      return t('audit.events.regulatory_purged', { count: payload.deleted ?? 0, before: formatDate(payload.before), years: payload.older_than_years ?? '' })
    case 'sian.classification_reversed': {
      // the lots it left in its category, to review (an older event has none)
      const lots = Array.isArray(payload.lots_not_restored) ? payload.lots_not_restored : []
      if (lots.length === 0) return eventTypeLabel(t, event.event_type)
      return t('audit.events.sian_classification_reversed_lots', { count: lots.length, lots: lotCodesText(t, lots) })
    }
    case 'cooperative.member_series_changed':
      return t(payload.is_active ? 'audit.events.member_series_on' : 'audit.events.member_series_off', { series: payload.series || 'AS' })
    default:
      return eventTypeLabel(t, event.event_type)
  }
}

// The activity log: chip Undoable, filters Event type (the types the role reads, from the server,
// also sent to it: the latest 120 events of that type, not only those among the latest 120) and
// Operator; Undo as the row's primary action, online only.
export default function AuditPage() {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastLoaded, setLastLoaded] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [serverType, setServerType] = useState(null)
  const [confirmBulk, setConfirmBulk] = useState(null) // { events, clearSelection } while asking
  // operators and types seen in this visit: the options only grow
  const [seenOperators, setSeenOperators] = useState([])
  const [seenTypes, setSeenTypes] = useState([])
  // the event types the role reads (GET /audit-events/types/); the fixed list when they cannot be read
  const [types, setTypes] = useState(null)
  const controllerRef = useRef(null)
  const serverTypeRef = useRef(null)
  const busyRef = useRef(false)

  const fetchEvents = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: String(AUDIT_LIMIT) })
      if (serverTypeRef.current) params.set('event_type', serverTypeRef.current)
      const data = await apiFetch(`/audit-events/?${params}`, { signal: controller.signal })
      const list = Array.isArray(data) ? data : []
      setEvents(list)
      setLastLoaded(new Date())
      setError('')
      const operators = list.map((event) => event.actor_username).filter(Boolean)
      setSeenOperators((previous) => {
        const next = [...new Set([...previous, ...operators])].sort()
        return next.length === previous.length ? previous : next
      })
      const seen = list.map((event) => event.event_type).filter(Boolean)
      setSeenTypes((previous) => {
        const next = [...new Set([...previous, ...seen])].sort()
        return next.length === previous.length ? previous : next
      })
    } catch (err) {
      if (err?.name === 'AbortError') return
      // what was on screen stays, marked with its time: never "no events"
      setError(describeError(err, t('audit.load_failed')))
    } finally {
      if (controllerRef.current === controller) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    const controller = new AbortController()
    apiFetch('/audit-events/types/', { signal: controller.signal })
      .then((list) => setTypes(Array.isArray(list) ? list : AUDIT_EVENT_TYPES))
      .catch((err) => { if (err?.name !== 'AbortError') setTypes(AUDIT_EVENT_TYPES) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    fetchEvents()
    let timer = null
    const scheduleReload = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(fetchEvents, RELOAD_DELAY_MS)
    }
    const stop = onDataChanged(['customer.', 'weighing.', 'queue.'], scheduleReload)
    return () => {
      stop()
      window.clearTimeout(timer)
      controllerRef.current?.abort()
    }
  }, [fetchEvents])

  // the event type chosen in the table also filters on the server
  const onQueryChange = useCallback(({ filters }) => {
    const value = filters.event_type?.[0] ?? null
    if (value === serverTypeRef.current) return
    serverTypeRef.current = value
    setServerType(value)
    fetchEvents()
  }, [fetchEvents])

  const undoEvent = async (event) => {
    try {
      await apiFetch('/queue-tickets/undo/', { method: 'POST', body: { event_id: event.id } })
      return null
    } catch (err) {
      return err
    }
  }

  const handleUndo = async (event) => {
    if (busyRef.current || offline.disabled) return
    busyRef.current = true
    setBusyId(event.id)
    try {
      const failure = await undoEvent(event)
      if (failure) notify.error(failure, t('audit.undo_failed'))
      else notify.success(t('audit.undone'), describeAuditEvent(event, t))
      await fetchEvents()
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  const askBulkUndo = (selected, clearSelection) => {
    const undoable = selected.filter(isUndoable)
    if (busyRef.current) return
    if (offline.disabled) {
      notify.warning(t('audit.undo_offline'))
      return
    }
    if (undoable.length === 0) {
      notify.warning(t('audit.bulk_none'))
      return
    }
    setConfirmBulk({ events: undoable, clearSelection })
  }

  const runBulkUndo = async ({ events: undoable, clearSelection }) => {
    setConfirmBulk(null)
    busyRef.current = true
    try {
      // newest first, one at a time: each undo checks the state the previous one left
      const ordered = [...undoable].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      let failed = 0
      let firstFailure = null
      for (const event of ordered) {
        setBusyId(event.id)
        const failure = await undoEvent(event)
        if (failure) {
          failed += 1
          firstFailure ??= failure
        }
      }
      if (failed > 0) notify.error(t('audit.bulk_failed', { count: failed }), null, { message: describeError(firstFailure, t('audit.undo_failed')) })
      else notify.success(t('audit.bulk_done', { count: ordered.length }))
      clearSelection()
      await fetchEvents()
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  const items = useMemo(() => events.map((event) => ({
    ...event,
    description: describeAuditEvent(event, t),
    type_label: eventTypeLabel(t, event.event_type),
    operator: event.actor_username || event.payload?.performed_by || '',
    reason: eventReason(event),
    undoable_now: isUndoable(event),
  })), [events, t])

  const typeOptions = useMemo(() => [...new Set([...(types ?? []), ...seenTypes])]
    .map((eventType) => ({ value: eventType, name: eventTypeLabel(t, eventType) })), [types, seenTypes, t])
  const operatorOptions = useMemo(() => seenOperators.map((operator) => ({ value: operator, name: operator })), [seenOperators])

  const columns = [
    {
      field: 'description',
      name: t('audit.event'),
      hideable: false,
      mobileOptions: { header: false, enlarge: true },
      // «Pesata aggiornata C0001» needs no «Pesata aggiornata» under it, «Partita n. 7 in coda» its type
      render: (description, row) => {
        const typed = row.type_label && !String(description).startsWith(row.type_label)
        if (!typed && !row.reason) return description
        return (
          <Stack gap={0}>
            <span>{description}</span>
            {typed && <Text size="xs" c="dimmed" data-test-subj="audit-event-type">{row.type_label}</Text>}
            {row.reason && (
              <Text size="xs" c="dimmed" data-test-subj="audit-event-reason">{t('audit.reason', { reason: row.reason })}</Text>
            )}
          </Stack>
        )
      },
    },
    { id: 'type', field: 'type_label', name: t('audit.type'), defaultHidden: true },
    { field: 'operator', name: t('audit.operator'), render: (value) => value || '—' },
    { field: 'created_at', name: t('audit.date'), dataType: 'date', render: (value) => formatDateTime(value, { dateStyle: 'short', timeStyle: 'medium' }) },
  ]

  const primaryAction = (event) => (isUndoable(event) ? {
    name: t('audit.undo'),
    icon: IconArrowBackUp,
    color: 'warning',
    isDisabled: offline.disabled || busyId !== null,
    isLoading: busyId === event.id,
    onClick: handleUndo,
    'data-test-subj': 'audit-undo',
  } : null)

  return (
    <Page
      title={t('nav.audit')}
      description={t('audit.subtitle')}
      help="audit"
      actions={(
        <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={fetchEvents} loading={loading} data-test-subj="audit-refresh">
          {t('audit.refresh')}
        </Button>
      )}
    >
      {serverType && (
        <Text size="sm" c="dimmed" data-test-subj="audit-server-filter">{t('audit.server_filter', { type: eventTypeLabel(t, serverType), count: AUDIT_LIMIT })}</Text>
      )}
      {offline.disabled && <Text size="sm" c="dimmed" data-test-subj="audit-undo-offline-reason">{t('audit.undo_offline')}</Text>}
      <DataTable
        tableId="audit"
        urlState
        loading={loading}
        error={error || undefined}
        onRetry={fetchEvents}
        stale={error && events.length > 0 ? lastLoaded : undefined}
        items={items}
        columns={columns}
        primaryAction={primaryAction}
        quickFilters={[{ id: 'undoable', label: t('audit.chip_undoable'), clause: 'is:undoable_now' }]}
        filters={[
          { type: 'field_value_selection', field: 'event_type', name: t('audit.filter_type'), multiSelect: false, searchThreshold: 8, options: typeOptions },
          { type: 'field_value_selection', field: 'operator', name: t('audit.operator'), multiSelect: false, searchThreshold: 8, options: operatorOptions },
        ]}
        onQueryChange={onQueryChange}
        bulkActions={[{ name: t('audit.undo'), icon: IconArrowBackUp, color: 'warning', 'data-test-subj': 'audit-bulk-undo', onClick: askBulkUndo, disabled: offline.disabled, disabledReason: offline.reason }]}
        rowHeader="description"
        caption={t('nav.audit')}
        searchProps={{ placeholder: t('audit.search') }}
        initialSort={{ field: 'created_at', direction: 'desc' }}
        noItemsMessage={t('audit.none_found')}
        rowProps={(event) => ({ 'data-test-subj': `audit-row-${event.id}` })}
      />
      {confirmBulk && (
        <ConfirmModal
          danger
          title={t('audit.bulk_title')}
          confirmLabel={t('audit.undo')}
          onConfirm={() => runBulkUndo(confirmBulk)}
          onClose={() => setConfirmBulk(null)}
        >
          {t('audit.bulk_confirm', { count: confirmBulk.events.length })}
        </ConfirmModal>
      )}
    </Page>
  )
}
