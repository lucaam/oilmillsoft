import React, { useEffect, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import DataTable from '../components/DataTable'
import { formatDateTime } from '../lib/format'
import { useNotificationContext } from '../notifications/NotificationProvider'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiEmptyPrompt,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiPageTemplate,
  EuiSelect,
  EuiSpacer,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next';


const undoableEvents = ['queue.enqueued', 'queue.status_changed', 'queue.removed']

const renderAuditDescription = (event, t) => {
  const payload = event.payload || {}
  switch (event.event_type) {
    case 'customer.created':
      return t('audit.events.customer_created', { number: payload.customer_number || '', name: payload.full_name || '' })
    case 'customer.updated':
      return t('audit.events.customer_updated', { number: payload.customer_number || '', name: payload.full_name || '' })
    case 'customer.deleted':
      return t('audit.events.customer_deleted', { number: payload.customer_number || '', name: payload.full_name || '' })
    case 'weighing.created':
      return t('audit.events.weighing_created', { number: payload.customer_number || '', kg: payload.net_kg ?? '' })
    case 'weighing.updated':
      return t('audit.events.weighing_updated', { number: payload.customer_number || '' })
    case 'weighing.deleted':
      return t('audit.events.weighing_deleted', { number: payload.customer_number || '' })
    case 'weighing.validated':
      return t('audit.events.weighing_validated', { number: payload.customer_number || '', kg: payload.net_kg ?? '' })
    case 'queue.enqueued':
      return t('audit.events.queue_enqueued', { queue: payload.queue_number || payload.ticket_id, number: payload.customer_number || '' })
    case 'queue.status_changed':
      return t('audit.events.queue_status_changed', { from: payload.previous_status || '??', to: payload.current_status || '??' })
    case 'queue.removed':
      return t('audit.events.queue_removed', { queue: payload.queue_number || payload.ticket_id, number: payload.customer_number || '' })
    case 'queue.advance':
      return t('audit.events.queue_advance', { count: payload.started_ids?.length || 0 })
    case 'queue.undo.enqueued':
      return t('audit.events.queue_undo_enqueued', { ticket: payload.ticket_id })
    case 'queue.undo.status_changed':
      return t('audit.events.queue_undo_status_changed', { ticket: payload.ticket_id, status: payload.current_status || payload.restored_status })
    case 'queue.undo.removed':
      return t('audit.events.queue_undo_removed', { ticket: payload.ticket_id })
    default:
      return event.event_type
  }
}

export default function AuditPage({ user }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [filterType, setFilterType] = useState('all')

  useEffect(() => {
    fetchEvents()
  }, [filterType])

  const fetchEvents = async () => {
    setLoading(true)
    setError('')
    try {
      const config = getApiConfig()
      const url = new URL(`${config.api.base}/audit-events/`, window.location.origin)
      url.searchParams.set('limit', '120')
      if (filterType !== 'all') {
        url.searchParams.set('event_type', filterType)
      }
      const response = await fetch(url.toString(), { credentials: 'include' })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.detail || 'Impossibile caricare i movimenti.')
      }
      const data = await response.json()
      setEvents(Array.isArray(data) ? data : [])
    } catch (err) {
      console.error('Audit fetch failed:', err)
      setError(err.message || 'Errore durante il caricamento.')
    } finally {
      setLoading(false)
    }
  }

  const handleUndo = async (eventId) => {
    setBusyId(eventId)
    setError('')
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/queue-tickets/undo/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ event_id: eventId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.detail || 'Impossibile annullare l evento.')
      }
      addToast({ title: t('audit.undo'), text: 'Evento annullato', color: 'success' })
      await fetchEvents()
    } catch (err) {
      console.error('Undo failed:', err)
      addToast({ title: err.message || 'Errore durante l annullamento.', color: 'danger' })
    } finally {
      setBusyId(null)
    }
  }

  // the server decides (an automatic removal or an already undone event is not undoable)
  const isUndoable = (event) => Boolean(event.undoable) && undoableEvents.includes(event.event_type)
  const undoableQueueEvents = events.filter(isUndoable)
  const types = Array.from(new Set(['all', ...events.map((e) => e.event_type)])).sort()

  const auditItems = events.map((event) => ({
    ...event,
    description: renderAuditDescription(event, t),
    operator: event.actor_username || event.payload?.performed_by || '',
  }))

  const handleBulkUndo = async (selected, clearSelection) => {
    for (const event of selected.filter(isUndoable)) {
      await handleUndo(event.id)
    }
    clearSelection()
  }

  const auditColumns = [
    { field: 'description', name: t('audit.event', { defaultValue: 'Evento' }), minWidth: '24rem' },
    { field: 'operator', name: t('audit.operator', { defaultValue: 'Operatore' }), render: (value) => value || '-' },
    { field: 'created_at', name: t('audit.date', { defaultValue: 'Data' }), dataType: 'date', render: (value) => formatDateTime(value, { dateStyle: 'short', timeStyle: 'medium' }) },
  ]
  const auditActions = [{ name: t('audit.undo'), description: t('audit.undo'), type: 'icon', icon: 'undo', available: isUndoable, enabled: () => busyId === null, onClick: (event) => handleUndo(event.id) }]

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={t('audit.title')}
        description={t('audit.subtitle')}
        rightSideItems={[<EuiButton key="refresh" iconType="refresh" onClick={fetchEvents} isLoading={loading}>{t('audit.refresh')}</EuiButton>]}
      />
      <EuiPageTemplate.Section>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" title={error} />
            <EuiSpacer size="m" />
          </>
        )}

        <EuiFlexGroup justifyContent="spaceBetween" alignItems="flexEnd" wrap>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('audit.filter_label')}>
              <EuiSelect
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                options={[{ value: 'all', text: t('audit.all_events') }, ...types.filter((type) => type !== 'all').map((eventType) => ({ value: eventType, text: eventType }))]}
              />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFlexGroup gutterSize="s" responsive={false}>
              <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('audit.total_events', { count: events.length })}</EuiBadge></EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiBadge color={undoableQueueEvents.length ? 'success' : 'default'}>
                  {undoableQueueEvents.length > 0 ? t('audit.undoable_count', { count: undoableQueueEvents.length }) : t('audit.undoable_none')}
                </EuiBadge>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlexItem>
        </EuiFlexGroup>

        <EuiSpacer size="m" />

        {!loading && events.length === 0 ? (
          <EuiEmptyPrompt iconType="listCheck" titleSize="xs" title={<h3>{t('audit.none_found')}</h3>} />
        ) : (
          <DataTable
            loading={loading}
            items={auditItems}
            columns={auditColumns}
            actions={auditActions}
            bulkActions={[{ name: t('audit.undo'), icon: 'undo', color: 'warning', onClick: handleBulkUndo }]}
            rowHeader="description"
            caption={t('audit.title')}
            searchPlaceholder="Cerca eventi"
            initialSort={{ field: 'created_at', direction: 'desc' }}
          />
        )}
      </EuiPageTemplate.Section>
    </>
  )
}
