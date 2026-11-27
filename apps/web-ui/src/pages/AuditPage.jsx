import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiButton, EuiPageTemplate, EuiSpacer, EuiText } from '@elastic/eui'
import DataTable from '../components/DataTable'
import useDialog from '../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { apiFetch, describeError, onDataChanged } from '../lib/api'
import { formatDateTime, formatKg } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useOnlineOnly } from '../offline/OnlineOnly'

// The audit trail's event types the backend writes (services/*.py, signals.py, views, admin,
// management commands): a fixed list, so choosing one never shrinks the choice to the events
// loaded (audit §6, "il filtro che collassa"). A type the list does not know yet (a later
// package) is offered once seen. The list must match the backend's set:
// __tests__/fixtures/backend-audit-event-types.json and its test keep them in step.
export const AUDIT_EVENT_TYPES = [
  'customer.created', 'customer.updated', 'customer.deleted', 'customer.consent_changed',
  'customer.notification_requested', 'customer.payment_terms_changed', 'customer.reminders_opt_out_changed',
  'weighing.created', 'weighing.updated', 'weighing.edited', 'weighing.customer_assigned', 'weighing.validated',
  'weighing.invalidated', 'weighing.deleted', 'weighing.ingest_conflict', 'weighing.duplicate_removed',
  'weighing.provenance_changed', 'weighing.customer_document_changed',
  'cultivar.created', 'cultivar.updated', 'cultivar.deleted',
  'receipt.printed',
  'queue.created', 'queue.updated', 'queue.enqueued', 'queue.status_changed', 'queue.removed', 'queue.edited',
  'queue.advance', 'queue.advanced', 'queue.undo.enqueued', 'queue.undo.status_changed', 'queue.undo.removed',
  'queue.delivered', 'queue.delivery_undone',
  'milling.oil_recorded', 'milling.oil_corrected', 'milling.destination_changed',
  // ADM-1: compliance, legal thresholds, oil correction
  'compliance.milling_warned', 'compliance.override', 'compliance.exported', 'compliance.profile_changed',
  'compliance.campaign_changed', 'threshold.changed', 'policy.changed',
  'oil_correction.requested', 'oil_correction.approved', 'oil_correction.rejected', 'oil_correction.cancelled',
  // F6+ADM-2: delivery and molenda, stock
  'delivery.recorded', 'delivery.undone', 'stock.movement_recorded',
  // ADM-3: formats, bottling requests and runs (lots), delivery notes
  'packaging_format.created', 'packaging_format.updated', 'packaging_format.deleted',
  'bottling.order_created', 'bottling.order_updated', 'bottling.order_cancelled', 'bottling.order_closed',
  'bottling.order_reopened', 'bottling.run_recorded', 'bottling.run_reversed', 'bottling.run_labelled', 'ddt.issued', 'ddt.voided',
  'ddt.printed',
  // WP-PAG+ADM-5: credits, payments, fiscal documents, reconciliation
  'credit.opened', 'credit.amount_changed', 'credit.due_date_changed', 'credit.cancelled', 'credit.reminder_requested',
  'payment.recorded', 'payment.allocated', 'payment.unallocated', 'payment.document_linked', 'payment.voided',
  'fiscal_document.created', 'fiscal_document.linked', 'fiscal_document.unlinked', 'fiscal_document.voided',
  'fiscal_document.confirmed',
  'credits.exported',
  'reconciliation.item_opened', 'reconciliation.item_resolved', 'reconciliation.item_closed', 'reconciliation.exported',
  'reconciliation.scanned',
  // WP-NOT
  'staff.digest_sent',
  // ADM-6: by-products (articles, classification, stock movements, sales and their documents)
  'byproduct.product_created', 'byproduct.product_updated', 'byproduct.classified', 'byproduct.movement_recorded',
  'byproduct.sale_recorded', 'byproduct.sale_voided', 'byproduct.document_linked',
  // ADM-4: the SIAN register (drafts, review, confirmation, export, outcome, revisions, codes)
  'sian.draft_created', 'sian.draft_updated', 'sian.draft_cancelled', 'sian.draft_deleted', 'sian.draft_edited',
  'sian.confirmation_invalidated', 'sian.rettifica_created', 'sian.confirmed', 'sian.second_confirmed', 'sian.unconfirmed',
  'sian.discarded', 'sian.manual_recorded', 'sian.rebuilt', 'sian.exported', 'sian.file_downloaded', 'sian.uploaded',
  'sian.outcome_recorded', 'sian.outcome_imported', 'sian.code_changed', 'customer.sian_subject_changed',
  'sian.classification_recorded', 'sian.classification_reversed',
  // the domain fix of wave H (A-2, A-4, A-5)
  'sian.certification_recorded', 'sian.certification_voided', 'product_article.logo_attached', 'labels.lot_data_updated',
  // wave G (G0-8): the protected archive (the FIR and the reports of WG-S among its files)
  'archive.stored', 'archive.downloaded',
  // WG-S (wave G): the pomace, the vegetation water and the spreading
  'pomace.production_recorded', 'pomace.production_withdrawn', 'pomace.exit_recorded', 'pomace.opening_balance_recorded',
  'pomace.movement_reversed', 'pomace.ownership_changed', 'pomace.inventory_recorded', 'pomace.inventory_voided',
  'vegetation_water.movement_recorded', 'vegetation_water.movement_reversed', 'vegetation_water.production_withdrawn',
  'vegetation_water.container_created', 'vegetation_water.container_updated',
  'spreading.parcel_created', 'spreading.parcel_updated', 'spreading.notice_created', 'spreading.notice_updated',
  'spreading.notice_sent', 'spreading.notice_withdrawn', 'spreading.notice_printed', 'spreading.event_recorded',
  'spreading.event_voided', 'spreading.exported', 'spreading.ordinance_recorded', 'spreading.ordinance_revoked',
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
  // the mill's settings (security review of wave F, BASSO 8): the names of the fields changed only
  'settings.changed',
  // WG-H: the light HACCP (registers, entries, non-conformities, compliance documents)
  'haccp.register_changed', 'haccp.entry_recorded', 'haccp.entry_voided',
  'haccp.nc_opened', 'haccp.nc_updated', 'haccp.nc_closed', 'haccp.nc_verified',
  'haccp.document_recorded', 'haccp.document_voided',
  // WG-Q: the quality (laboratories and panels, samples,
  // analyses and certificates, the confirmations of the policy, the "a freddo", the lines, the
  // temperature readings, the tank sign)
  'quality.laboratory_created', 'quality.laboratory_updated', 'quality.panel_created', 'quality.panel_updated',
  'quality.sample_recorded', 'quality.sample_updated', 'quality.sample_voided', 'quality.analysis_recorded',
  'quality.analysis_voided', 'quality.certificate_attached', 'quality.override', 'quality.cold_evaluated',
  'quality.line_created', 'quality.line_updated', 'quality.reading_recorded', 'quality.reading_voided', 'quality.sign_printed',
  // WG-F: the e-invoices (drafts, generation, sending, SdI receipts, the ZIP, the courtesy copy), the
  // commercial documents of the cash register, the customer's billing data checked
  'einvoice.draft_created', 'einvoice.draft_updated', 'einvoice.draft_deleted', 'einvoice.generated', 'einvoice.regenerated',
  'einvoice.sent', 'einvoice.receipt_imported', 'einvoice.discarded', 'einvoice.courtesy_copy_delivered', 'einvoice.copy_printed',
  'einvoice.exported', 'rt_document.recorded', 'customer.einvoice_checked',
  // WH-E: the finished product (articles, label texts and templates, the prints and their PDFs, the
  // movements of the warehouse of the mill's lots)
  'product_article.created', 'product_article.updated', 'label_text.created', 'label_text.updated', 'label_text.verified',
  'label_template.created', 'label_template.updated', 'labels.printed', 'labels.pdf_generated',
  'finished_goods.movement_recorded', 'finished_goods.movement_reversed',
  // WH-P: the own account (contracts, the weighings' account, the olive intakes and their valuation, the own
  // partite and millings, the bulk oil bought and sold, the suppliers' documents and payments)
  'purchase.contract_created', 'purchase.contract_updated', 'purchase.contract_price_added',
  'purchase.contract_voided', 'purchase.contract_file_attached', 'purchase.weighing_account_set',
  'purchase.intake_recorded', 'purchase.intake_updated', 'purchase.intake_resynced', 'purchase.intake_voided',
  'purchase.intake_confirmed',
  'purchase.intake_priced', 'purchase.intake_approved', 'purchase.intake_approval_revoked',
  'purchase.partita_extended', 'purchase.own_milling_completed', 'purchase.oil_recorded', 'purchase.oil_voided',
  'purchase.document_recorded', 'purchase.document_voided', 'sale.recorded', 'sale.voided',
  'supplier_payment.recorded', 'supplier_payment.voided',
  // WH-B: the online booking (requests, the contact's code, confirmations, cancellations, check-in
  // and partita, no-shows, the retention; calendars, closures, the privacy information)
  'booking.created', 'booking.verified', 'booking.verification_failed', 'booking.code_resent', 'booking.verification_capped',
  'booking.confirmed',
  'booking.cancelled', 'booking.link_reissued', 'booking.checked_in', 'booking.converted', 'booking.reverted',
  'booking.no_show', 'booking.anonymized', 'booking_calendar.created', 'booking_calendar.updated',
  'booking_closure.created', 'booking_closure.deleted', 'privacy_notice.published',
  // WH-R: the counter (drafts, confirmations, the documents recorded later, the invoices asked, voids,
  // returns and restocks, the daily closes of the cash register)
  'retail.sale_drafted', 'retail.sale_cancelled', 'retail.sale_confirmed', 'retail.document_recorded', 'retail.invoice_requested',
  'retail.sale_voided', 'retail.sale_returned', 'retail.restocked', 'retail.daily_close_recorded', 'retail.daily_close_voided',
  // WH-C: the cooperative (the members' book and its documents, the shares, the commitments, the
  // members' deliveries and contributions, the settlement plans, the advances, the members' invoices,
  // the ristorni): ids, the member's number and amounts, never a name
  'cooperative.member_admitted', 'cooperative.member_updated', 'cooperative.member_exited',
  'cooperative.member_document_attached', 'cooperative.share_movement_recorded', 'cooperative.share_movement_voided',
  'cooperative.commitment_saved', 'cooperative.weighing_delivery_set', 'cooperative.delivery_defaulted',
  'cooperative.contribution_recorded', 'cooperative.plan_created', 'cooperative.plan_updated',
  'cooperative.plan_computed', 'cooperative.plan_approved', 'cooperative.plan_deleted', 'cooperative.advance_recorded',
  'cooperative.settlement_voided', 'cooperative.member_invoice_linked', 'cooperative.member_invoice_created', 'cooperative.ristorno_created',
  'cooperative.ristorno_allocated', 'cooperative.ristorno_approved', 'cooperative.ristorno_deleted',
  // no longer written, older events keep them: F8 replaced customer.notification_sent with
  // customer.notification_requested, F6+ADM-2 the tank movements with stock.movement_recorded
  'customer.notification_sent',
  'tank_movement.created', 'tank_movement.updated', 'tank_movement.deleted',
]
// undone through /queue-tickets/undo/ (services.queue.UNDOABLE_EVENTS)
const UNDOABLE_EVENTS = ['queue.enqueued', 'queue.status_changed', 'queue.removed']
const AUDIT_LIMIT = 120 // the latest events (of the chosen type, when one is chosen)
const RELOAD_DELAY_MS = 1000
// the server decides (an automatic removal or an event already undone is not undoable)
const isUndoable = (event) => Boolean(event.undoable) && UNDOABLE_EVENTS.includes(event.event_type)
const QUEUE_STATUSES = ['registered', 'accepted', 'queued', 'milling', 'completed', 'collected']

const typeKey = (eventType) => eventType.replace(/\./g, '_')
export const eventTypeLabel = (t, eventType) => t(`audit.types.${typeKey(eventType)}`, { defaultValue: eventType })

// weighing kilos: a decimal string from the services, a number from older signal payloads
const kgText = (value) => (value === null || value === undefined || value === '' ? '' : formatKg(value, 3))
const statusText = (t, status) => (QUEUE_STATUSES.includes(status) ? t(`audit.statuses.${status}`) : (status || '?'))

export function describeAuditEvent(event, t) {
  const payload = event.payload || {}
  const number = payload.customer_number || ''
  const queue = payload.queue_number || payload.ticket_id || ''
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
      return t(`audit.events.${typeKey(event.event_type)}`, { queue, number })
    case 'queue.status_changed':
    case 'queue.advanced':
      return t('audit.events.queue_status_changed', { queue, from: statusText(t, payload.previous_status), to: statusText(t, payload.current_status) })
    case 'queue.advance':
      return t('audit.events.queue_advance', { count: payload.started_ids?.length || 0 })
    case 'queue.undo.enqueued':
      return t('audit.events.queue_undo_enqueued', { ticket: payload.ticket_id })
    case 'queue.undo.status_changed':
      return t('audit.events.queue_undo_status_changed', { ticket: payload.ticket_id, status: statusText(t, payload.current_status || payload.restored_status) })
    case 'queue.undo.removed':
      return t('audit.events.queue_undo_removed', { ticket: payload.ticket_id })
    case 'user.created':
    case 'user.deleted':
    case 'user.password_reset':
      return t(`audit.events.${typeKey(event.event_type)}`, { username: payload.username || '' })
    case 'user.role_changed':
      return t('audit.events.user_role_changed', { username: payload.username || '', from: payload.previous_role || '?', to: payload.new_role || '?' })
    case 'revenue.repriced':
      return t('audit.events.revenue_repriced', { number, count: payload.weighing_ids?.length || 0 })
    default:
      return eventTypeLabel(t, event.event_type)
  }
}

// Movements (docs/specs/fase-2-ux-offline.md §2.3, WP8): chip Undoable, filters Event type (the
// fixed list above, also sent to the server: the latest 120 events of that type, not only those
// among the latest 120) and Operator; Undo as the row's primary action, online only (§3.1).
export default function AuditPage() {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lastLoaded, setLastLoaded] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [serverType, setServerType] = useState(null)
  // operators and unknown types seen in this visit: the options only grow
  const [seenOperators, setSeenOperators] = useState([])
  const [seenTypes, setSeenTypes] = useState([])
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
      const unknown = list.map((event) => event.event_type).filter((type) => type && !AUDIT_EVENT_TYPES.includes(type))
      setSeenTypes((previous) => {
        const next = [...new Set([...previous, ...unknown])].sort()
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
  const onQueryChange = useCallback(({ clauses }) => {
    const clause = clauses.find((candidate) => candidate.type === 'field' && candidate.field === 'event_type' && candidate.match !== 'must_not')
    const value = clause && !Array.isArray(clause.value) ? String(clause.value) : null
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
      if (failure) addToast({ title: describeError(failure, t('audit.undo_failed')), color: 'danger' })
      else addToast({ title: t('audit.undone'), text: describeAuditEvent(event, t), color: 'success' })
      await fetchEvents()
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  const handleBulkUndo = async (selected, clearSelection) => {
    const undoable = selected.filter(isUndoable)
    if (busyRef.current) return
    if (offline.disabled) {
      addToast({ title: t('audit.undo_offline'), color: 'warning' })
      return
    }
    if (undoable.length === 0) {
      addToast({ title: t('audit.bulk_none'), color: 'warning' })
      return
    }
    if (!(await confirm(t('audit.bulk_confirm', { count: undoable.length }), { title: t('audit.bulk_title'), confirmText: t('audit.undo'), danger: true }))) return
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
      if (failed > 0) addToast({ title: t('audit.bulk_failed', { count: failed }), text: describeError(firstFailure, t('audit.undo_failed')), color: 'danger' })
      else addToast({ title: t('audit.bulk_done', { count: ordered.length }), color: 'success' })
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
    undoable_now: isUndoable(event),
  })), [events, t])

  const typeOptions = useMemo(() => [...AUDIT_EVENT_TYPES, ...seenTypes].map((eventType) => ({ value: eventType, name: eventTypeLabel(t, eventType) })), [seenTypes, t])
  const operatorOptions = useMemo(() => seenOperators.map((operator) => ({ value: operator, name: operator })), [seenOperators])

  const columns = [
    { field: 'description', name: t('audit.event'), hideable: false, mobileOptions: { header: false, enlarge: true } },
    { id: 'type', field: 'type_label', name: t('audit.type') },
    { field: 'operator', name: t('audit.operator'), render: (value) => value || '—' },
    { field: 'created_at', name: t('audit.date'), dataType: 'date', render: (value) => formatDateTime(value, { dateStyle: 'short', timeStyle: 'medium' }) },
  ]

  const primaryAction = (event) => (isUndoable(event) ? {
    name: t('audit.undo'),
    icon: 'undo',
    color: 'warning',
    isDisabled: offline.disabled || busyId !== null,
    isLoading: busyId === event.id,
    onClick: handleUndo,
    'data-test-subj': 'audit-undo',
  } : null)

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('audit.title')}
        description={t('audit.subtitle')}
        rightSideItems={[
          <EuiButton key="refresh" iconType="refresh" size={touch ? 'm' : 's'} css={touch ? TOUCH_TARGET : undefined} data-test-subj="audit-refresh" onClick={fetchEvents} isLoading={loading}>
            {t('audit.refresh')}
          </EuiButton>,
        ]}
      />
      <EuiPageTemplate.Section>
        {serverType && (
          <EuiText size="s" color="subdued" data-test-subj="audit-server-filter"><p>{t('audit.server_filter', { type: eventTypeLabel(t, serverType), count: AUDIT_LIMIT })}</p></EuiText>
        )}
        {offline.disabled && (
          <EuiText size="s" color="subdued" data-test-subj="audit-undo-offline-reason"><p>{t('audit.undo_offline')}</p></EuiText>
        )}
        {(serverType || offline.disabled) && <EuiSpacer size="s" />}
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
          bulkActions={[{ name: t('audit.undo'), icon: 'undo', color: 'warning', 'data-test-subj': 'audit-bulk-undo', onClick: handleBulkUndo, disabled: offline.disabled, disabledReason: offline.reason }]}
          rowHeader="description"
          caption={t('audit.title')}
          searchProps={{ placeholder: t('audit.search') }}
          initialSort={{ field: 'created_at', direction: 'desc' }}
          noItemsMessage={t('audit.none_found')}
          rowProps={(event) => ({ 'data-test-subj': `audit-row-${event.id}` })}
        />
      </EuiPageTemplate.Section>
    </>
  )
}
