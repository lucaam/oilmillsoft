import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiInlineEditText,
  EuiPageTemplate,
  EuiSpacer,
} from '@elastic/eui'
import { can } from '../capabilities'
import DataTable from '../components/DataTable'
import useDialog from '../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import { NetworkError, OfflineError, apiFetch, describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatDateTime, formatTime } from '../lib/format'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { idFromPath, registerOutboxEditor } from '../offline/operations'
import { saveSnapshot } from '../offline/readCache'
import { rememberCustomers, searchCustomers } from '../offline/sessionCache'
import CustomerForm from './customers/CustomerForm'
import { fieldChange, outboxCustomers, withPendingChanges } from './customers/customerConflictFields'
import { INLINE_FIELDS, customerToForm, normalizeField, validateField } from './customers/customerValidation'
import useCustomerSave from './customers/useCustomerSave'

// The customer registry (docs/specs/fase-2-ux-offline.md §2.3, WP7): the shared list pattern
// (quality chips with their counts, search, Member / Supplier / Province, columns, filters in
// the address), "Modifica" as the one action of a row, the edit in a cell only on a desktop
// with a mouse, deletions online only and never undone (owner decision UX-4: the "undo"
// recreated a different customer). Every save goes through the outbox with If-Match: online
// it is sent at once, offline it waits on this device for at most 24 h (§3.8).

const UNREACHABLE = new Set([502, 503, 504])
const isUnreachable = (error) => error instanceof NetworkError || error instanceof OfflineError || UNREACHABLE.has(error?.status)
const SESSION_LIMIT = 20_000
const RELOAD_DEBOUNCE_MS = 300
// when this page last read the whole registry (memory only): the date of a list shown while
// the server cannot be reached
let lastLoadedAt = null

const displayName = (customer) => customer.full_name || [customer.first_name, customer.last_name].filter(Boolean).join(' ')
// C2 before C10 (the numbers are text: "C0010" < "C002" as text)
const naturalKey = (value) => String(value ?? '').replace(/\d+/g, (digits) => digits.padStart(12, '0'))

const qualityFlags = (customer) => ({
  missing_fiscal: !(customer.tax_code || customer.vat_number),
  missing_mobile: !customer.mobile,
  missing_email: !customer.email,
  needs_correction: Boolean(customer.data_quality?.needs_correction),
})

function SyncBadge({ state }) {
  const { t } = useTranslation()
  if (state === 'pending') return <EuiBadge color="warning" iconType="clock" data-test-subj="row-sync-pending">{t('customers.sync.pending')}</EuiBadge>
  if (state === 'conflict') return <EuiBadge color="danger" iconType="alert" data-test-subj="row-sync-conflict">{t('customers.sync.conflict_badge')}</EuiBadge>
  if (state === 'failed') return <EuiBadge color="danger" iconType="error" data-test-subj="row-sync-failed">{t('customers.sync.failed')}</EuiBadge>
  return null
}

// One field edited in its cell (desktop with a mouse only): ✓ saves it, ✗ cancels. A value the
// rules or the server refuse keeps the field open with the reason under it.
function InlineField({ customer, field, label, revision, onSave }) {
  const [error, setError] = useState(null)
  const value = customer[field] ?? ''
  return (
    <EuiInlineEditText
      // keyed by the value: EuiInlineEditText reads it once, so a change made elsewhere (the
      // form, another office) stayed stale in the cell and the next edit started from it
      key={`${customer.id}:${field}:${value}:${customer.version ?? ''}:${revision}`}
      size="s"
      inputAriaLabel={label}
      defaultValue={String(value)}
      placeholder="-"
      isInvalid={Boolean(error)}
      onSave={async (next) => {
        const outcome = await onSave(customer, field, next)
        if (outcome === true) {
          setError(null)
          return true
        }
        setError(outcome)
        return false
      }}
      onCancel={() => setError(null)}
      readModeProps={{ 'data-test-subj': `customer-inline-${field}` }}
      editModeProps={{
        formRowProps: { error: error ? <span data-test-subj="customer-inline-error">{error}</span> : undefined },
        inputProps: { 'data-test-subj': `customer-inline-input-${field}`, onChange: () => setError(null) },
        saveButtonProps: { 'data-test-subj': 'customer-inline-save' },
        cancelButtonProps: { 'data-test-subj': 'customer-inline-cancel' },
      }}
    />
  )
}

export default function CustomersPage({ user }) {
  const { t } = useTranslation()
  const { addToast, focusTarget, clearFocusTarget } = useNotificationContext()
  const layout = useLayoutMode()
  const { online, items: outboxItems, resolveConflict } = useConnectivity()
  const { confirm, dialog } = useDialog()
  const save = useCustomerSave(user)
  const canManage = can(user, 'customers.manage')
  // a tap meant to scroll must not open an edit: in the cell only with a mouse on a desktop
  const inlineEditing = canManage && layout.layout === 'desktop' && !layout.touch
  const touchCss = layout.touch ? TOUCH_TARGET : undefined

  const [customers, setCustomers] = useState([])
  const customersRef = useRef(customers)
  customersRef.current = customers
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [loadedAt, setLoadedAt] = useState(null)
  const [stale, setStale] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [form, setForm] = useState(null) // { mode, original, initialForm, replacesOpId, key }
  const [revisions, setRevisions] = useState({})
  // a notification about a customer: search the registry for it and highlight the row
  const [searchQuery, setSearchQuery] = useState(undefined)
  const [highlightedCustomerId, setHighlightedCustomerId] = useState(null)

  // ── data ──
  const loadSeq = useRef(0)
  const fetchCustomers = useCallback(async ({ quiet = false } = {}) => {
    const seq = ++loadSeq.current
    if (!quiet) setLoading(true)
    try {
      const list = await fetchAll('/customers/')
      if (seq !== loadSeq.current) return
      const at = new Date().toISOString()
      lastLoadedAt = at
      setCustomers(list)
      setLoadedAt(at)
      setLoadError(null)
      setStale(null)
      // names only in memory (the picker finds them offline); on disk the index of ids and
      // numbers (offline/projections.js customer_index)
      rememberCustomers(list)
      saveSnapshot('customer_index', list)
    } catch (error) {
      if (seq !== loadSeq.current || error?.name === 'AbortError') return
      if (isUnreachable(error) && lastLoadedAt) {
        // the server cannot be reached: what is on screen stays, or the customers this page
        // read in this session (memory only), with the time they are from
        const shown = customersRef.current.length ? customersRef.current : searchCustomers('', { limit: SESSION_LIMIT })
        if (shown.length) {
          setCustomers(shown)
          setStale(lastLoadedAt)
          setLoadError(null)
          return
        }
      }
      setLoadError(describeError(error, t('customers.load_error')))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    fetchCustomers()
    // another office, the weighing area or this device's outbox changed a customer, or the
    // connection came back (resync): reload (the events carry ids only)
    let timer = null
    const unsubscribe = onDataChanged(['customer.'], () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => fetchCustomers({ quiet: true }), RELOAD_DEBOUNCE_MS)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      loadSeq.current += 1 // an answer still on its way is dropped
    }
  }, [fetchCustomers])

  // ── what the outbox still has to send about customers ──
  const { byCustomer, creations } = useMemo(() => outboxCustomers(outboxItems), [outboxItems])
  const outboxById = useMemo(() => new Map((outboxItems || []).map((item) => [item.id, item])), [outboxItems])
  // an operation of this device settled (sent, discarded): the server has news
  const waiting = byCustomer.size + creations.length
  const previousWaiting = useRef(waiting)
  useEffect(() => {
    if (waiting < previousWaiting.current) fetchCustomers({ quiet: true })
    previousWaiting.current = waiting
  }, [waiting, fetchCustomers])

  useEffect(() => {
    if (!focusTarget || focusTarget.type !== 'customer') return undefined
    const target = customers.find((customer) => customer.id === focusTarget.id)
    if (!target) return undefined // not loaded yet: the refresh brings it
    setSearchQuery(target.customer_number || target.full_name || '')
    setHighlightedCustomerId(target.id)
    const timer = window.setTimeout(() => {
      setHighlightedCustomerId(null)
      setSearchQuery(undefined) // a later notification for the same customer applies again
      clearFocusTarget()
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [focusTarget, customers, clearFocusTarget])

  // ── the flyout ──
  const serverRecord = (id) => customersRef.current.find((customer) => customer.id === id) || null
  const openCreate = () => setForm({ mode: 'create', key: Date.now() })
  const openEdit = (row) => {
    const original = serverRecord(row.id)
    if (!original) return
    // the changes still waiting on this device are in the form too (they go out with this save)
    setForm({ mode: 'edit', original, initialForm: customerToForm(row), key: Date.now() })
  }
  // "Modifica" of an operation the server refused (outbox panel, or the row): the form again,
  // prefilled with what was sent; saving it replaces that operation
  const openFromOutbox = (item) => {
    const body = item?.request?.body
    if (!body) return
    if (item.type === 'customer.create') {
      setForm({ mode: 'create', initialForm: customerToForm(body), replacesOpId: item.id, key: Date.now() })
      return
    }
    const original = serverRecord(Number(idFromPath(item.request.path)))
    if (!original) {
      addToast({ title: t('customers.sync.edit_missing', { number: item.label?.params?.customer ?? '—' }), color: 'warning' })
      return
    }
    setForm({ mode: 'edit', original, initialForm: customerToForm({ ...original, ...body }), replacesOpId: item.id, key: Date.now() })
  }
  const openFromOutboxRef = useRef(openFromOutbox)
  openFromOutboxRef.current = openFromOutbox
  useEffect(() => {
    const editor = (item) => openFromOutboxRef.current(item)
    const stopCreate = registerOutboxEditor('customer.create', editor)
    const stopUpdate = registerOutboxEditor('customer.update', editor)
    return () => {
      stopCreate()
      stopUpdate()
    }
  }, [])

  const onFormSaved = (result) => {
    setForm(null)
    if (result?.ok) fetchCustomers({ quiet: true })
  }

  // ── a cell ──
  const saveInlineField = async (row, field, typed) => {
    const next = normalizeField(field, typed, row)
    const refusal = validateField(row, field, next, t)
    if (refusal) return refusal
    if (!Object.keys(fieldChange(row, field, next).changes).length) return true
    const original = serverRecord(row.id)
    if (!original) return t('customers.inline_failed')
    // the starting value is the server's: the If-Match version is the one it has
    // null stays null (a birth_date never set): an undo sending '' would be refused (400)
    const base = { [field]: original[field] === undefined ? null : original[field] }
    try {
      const result = await save.update(original, { [field]: next }, base)
      if (!result) return t('customers.inline_busy')
      setRevisions((previous) => ({ ...previous, [row.id]: (previous[row.id] ?? 0) + 1 }))
      if (result.ok) fetchCustomers({ quiet: true })
      return true
    } catch (error) {
      const message = describeError(error, t('customers.inline_failed'))
      addToast({ title: message, color: 'danger' })
      return message
    }
  }

  // ── delete (online only, no undo) ──
  const deleteCustomers = async (rows) => {
    const targets = rows.filter((row) => !row.provisional)
    if (deleting || targets.length === 0) return false
    if (!online) {
      addToast({ title: t('customers.delete_offline'), color: 'warning' })
      return false
    }
    const single = targets.length === 1
    const confirmed = await confirm(t('customers.delete_hint'), {
      title: single ? t('customers.delete_confirm', { number: targets[0].customer_number }) : t('customers.bulk_delete_confirm', { count: targets.length }),
      confirmText: t('customers.delete'),
      cancelText: t('customers.form.cancel'),
      danger: true,
    })
    if (!confirmed) return false
    setDeleting(true)
    setActionError(null)
    try {
      const results = await Promise.allSettled(targets.map((row) => apiFetch(`/customers/${row.id}/`, { method: 'DELETE' })))
      const deleted = targets.filter((_, index) => results[index].status === 'fulfilled').map((row) => row.id)
      const failed = results.filter((result) => result.status === 'rejected')
      // an undo about a customer that is gone has nothing left to do
      const last = undoStore.getLastAction()
      if (last?.customerId && deleted.includes(last.customerId)) undoStore.clearLastAction()
      if (failed.length) {
        const reason = describeError(failed[0].reason, t('customers.delete_failed'))
        setActionError(single ? reason : t('customers.bulk_delete_failed', { count: failed.length, reason }))
      } else {
        addToast({ title: single ? t('customers.deleted', { number: targets[0].customer_number }) : t('customers.bulk_deleted', { count: deleted.length }), color: 'success' })
      }
      return true
    } finally {
      setDeleting(false)
      fetchCustomers({ quiet: true })
    }
  }

  // ── rows: the server's, with what this device still has to send ──
  const items = useMemo(() => {
    const rows = customers.map((customer) => {
      const entry = byCustomer.get(customer.id)
      const shown = withPendingChanges(customer, entry)
      return { ...shown, ...qualityFlags(shown), needs_correction: Boolean(customer.data_quality?.needs_correction), sync: entry?.state ?? null, syncOpId: entry?.opId ?? null }
    })
    // new customers not sent yet: their number comes with the answer
    const provisional = creations.map(({ opId, state, fields }) => ({
      ...fields,
      ...qualityFlags(fields),
      needs_correction: false,
      id: `op:${opId}`,
      customer_number: fields.customer_number || '',
      provisional: true,
      sync: state,
      syncOpId: opId,
    }))
    return [...provisional, ...rows]
  }, [customers, byCustomer, creations])

  const provinceOptions = useMemo(() => [...new Set(customers.map((customer) => customer.province).filter(Boolean))].sort(), [customers])

  const quickFilters = useMemo(() => [
    { id: 'all', label: t('customers.quality.all'), clause: null },
    { id: 'missing_fiscal', label: t('customers.quality.missing_fiscal'), clause: 'is:missing_fiscal' },
    { id: 'missing_mobile', label: t('customers.quality.missing_mobile'), clause: 'is:missing_mobile' },
    { id: 'missing_email', label: t('customers.quality.missing_email'), clause: 'is:missing_email' },
    { id: 'needs_correction', label: t('customers.quality.needs_correction'), clause: 'is:needs_correction' },
  ], [t])

  const filters = useMemo(() => [
    { type: 'field_value_selection', field: 'is_member', name: t('customers.columns.member'), multiSelect: false, options: [{ name: t('customers.filters.members'), value: true }, { name: t('customers.filters.non_members'), value: false }] },
    { type: 'field_value_selection', field: 'conferitore', name: t('customers.columns.conferitore'), multiSelect: false, options: [{ name: t('customers.columns.yes'), value: 'S' }, { name: t('customers.columns.no'), value: 'N' }, { name: 'Y', value: 'Y' }] },
    { type: 'field_value_selection', field: 'province', name: t('customers.columns.province'), multiSelect: false, searchThreshold: 10, options: provinceOptions.map((province) => ({ name: province, value: province })) },
  ], [t, provinceOptions])

  const text = (value) => value || '-'
  // a field of the row, editable in its cell where that is allowed
  const editable = (field, label, minWidth, extra = {}) => ({
    field,
    name: label,
    minWidth,
    ...extra,
    render: (value, row) => (inlineEditing && INLINE_FIELDS.includes(field) && !row.provisional && row.sync !== 'conflict'
      ? <InlineField customer={row} field={field} label={label} revision={revisions[row.id] ?? 0} onSave={saveInlineField} />
      : text(value)),
  })
  const isCompany = (row) => Number(row.customer_type) === 2 || Boolean(row.vat_number)
  const columns = [
    {
      field: 'customer_number',
      name: t('customers.columns.number'),
      hideable: false,
      minWidth: '7rem',
      sortable: (row) => naturalKey(row.customer_number),
      render: (number, row) => (
        <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>{number || t('customers.sync.number_later')}</EuiFlexItem>
          {row.sync && <EuiFlexItem grow={false}><SyncBadge state={row.sync} /></EuiFlexItem>}
        </EuiFlexGroup>
      ),
      // the card: "C0002 · Anna Maria De Luca" and the state of its sync
      mobileOptions: {
        header: false,
        enlarge: true,
        render: (row) => (
          <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap>
            <EuiFlexItem grow={false}>{`${row.customer_number || t('customers.sync.number_later')} · ${displayName(row) || '-'}`}</EuiFlexItem>
            {row.sync && <EuiFlexItem grow={false}><SyncBadge state={row.sync} /></EuiFlexItem>}
          </EuiFlexGroup>
        ),
      },
    },
    editable('last_name', t('customers.columns.last_name'), '9rem', { mobileOptions: { show: false } }),
    editable('first_name', t('customers.columns.first_name'), '8rem', { mobileOptions: { show: false } }),
    { field: 'full_name', name: t('customers.columns.company'), minWidth: '10rem', mobileOptions: { show: false }, render: (value, row) => (isCompany(row) ? text(value) : '-') },
    // personal identifiers and the address are one click away (Colonne), not on every screen
    editable('tax_code', t('customers.columns.tax_code'), '11rem', { defaultHidden: true, mobileOptions: { show: false } }),
    editable('vat_number', t('customers.columns.vat_number'), '9rem', { defaultHidden: true, mobileOptions: { show: false } }),
    { field: 'street_type', name: t('customers.columns.street_type'), minWidth: '6rem', defaultHidden: true, mobileOptions: { show: false }, render: text },
    editable('street_name', t('customers.columns.street_name'), '10rem', { defaultHidden: true, mobileOptions: { show: false } }),
    editable('street_number', t('customers.columns.street_number'), '5rem', { defaultHidden: true, mobileOptions: { show: false } }),
    editable('postal_code', t('customers.columns.postal_code'), '5.5rem', { defaultHidden: true, mobileOptions: { show: false } }),
    { field: 'city', name: t('customers.columns.city'), minWidth: '8rem', render: text },
    { field: 'province', name: t('customers.columns.province'), minWidth: '4.5rem', mobileOptions: { show: false }, render: text },
    editable('phone', t('customers.columns.phone'), '9rem'),
    editable('mobile', t('customers.columns.mobile'), '9rem'),
    editable('email', t('customers.columns.email'), '13rem'),
    { field: 'badge', name: t('customers.columns.badge'), defaultHidden: true, mobileOptions: { show: false }, render: text },
    { field: 'conferitore', name: t('customers.columns.conferitore'), defaultHidden: true, mobileOptions: { show: false }, render: text },
    { field: 'is_member', name: t('customers.columns.member'), mobileOptions: { show: false }, render: (value) => (value ? t('customers.columns.yes') : t('customers.columns.no')) },
    { field: 'created_at', name: t('customers.columns.created_at'), dataType: 'date', defaultHidden: true, mobileOptions: { show: false }, render: (value) => (value ? formatDateTime(value, { dateStyle: 'short' }) : '-') },
  ]

  // the one visible action of a row: resolve what conflicts, fix what was refused, else edit
  const primaryAction = (row) => {
    if (row.sync === 'conflict') {
      return { name: t('customers.sync.resolve'), icon: 'alert', color: 'danger', onClick: () => resolveConflict(row.syncOpId), 'data-test-subj': 'customer-resolve' }
    }
    if (row.sync === 'failed') {
      const item = outboxById.get(row.syncOpId)
      if (!item?.request?.body) return null
      return { name: t('customers.sync.fix'), icon: 'pencil', color: 'danger', onClick: () => openFromOutbox(item), 'data-test-subj': 'customer-fix' }
    }
    if (row.provisional || !canManage) return null
    return { name: t('customers.edit'), icon: 'pencil', onClick: openEdit, 'data-test-subj': 'customer-edit' }
  }

  const deleteReason = online ? t('customers.delete_description') : t('offline.online_only.reason')
  const actions = canManage ? [{
    name: t('customers.delete'),
    description: deleteReason,
    type: layout.touch || layout.cards ? 'button' : 'icon',
    icon: 'trash',
    color: 'danger',
    available: (row) => !row.provisional,
    enabled: () => online && !deleting,
    'data-test-subj': 'customer-delete',
    onClick: (row) => deleteCustomers([row]),
  }] : undefined
  const bulkActions = canManage ? [{
    name: t('customers.delete_selected'),
    icon: 'trash',
    color: 'danger',
    'data-test-subj': 'customers-bulk-delete',
    disabled: !online,
    disabledReason: online ? null : t('offline.online_only.reason'),
    onClick: async (selected, clearSelection) => {
      if (await deleteCustomers(selected)) clearSelection()
    },
  }] : []

  const liveCustomer = form?.mode === 'edit' ? customers.find((customer) => customer.id === form.original.id) : undefined
  const description = [
    t('customers.count', { count: customers.length }),
    loadedAt ? t('customers.updated_at', { time: formatTime(loadedAt) }) : null,
  ].filter(Boolean).join(' · ')

  return (
    <>
      {dialog}
      {form && canManage && (
        <CustomerForm
          key={form.key}
          user={user}
          mode={form.mode}
          original={form.original}
          liveCustomer={liveCustomer}
          initialForm={form.initialForm}
          replacesOpId={form.replacesOpId}
          onSaved={onFormSaved}
          onClose={() => setForm(null)}
          onChanged={() => fetchCustomers({ quiet: true })}
        />
      )}

      <EuiPageTemplate.Header
        pageTitle={t('customers.title')}
        description={description}
        rightSideItems={[
          ...(canManage ? [<EuiButton key="new" fill iconType="plus" data-test-subj="customers-new" onClick={openCreate} css={touchCss}>{t('customers.form.new_customer')}</EuiButton>] : []),
          <EuiButton key="refresh" iconType="refresh" isLoading={loading} onClick={() => fetchCustomers()} data-test-subj="customers-refresh" css={touchCss}>{t('customers.refresh')}</EuiButton>,
        ]}
      />

      <EuiPageTemplate.Section>
        {actionError && (
          <>
            <EuiCallOut color="danger" iconType="error" title={actionError} onDismiss={() => setActionError(null)} data-test-subj="customers-action-error" />
            <EuiSpacer size="m" />
          </>
        )}
        <DataTable
          tableId="customers"
          // chips, filters, sort and page in the address; never the free text (names, CF, phones)
          urlState
          items={items}
          columns={columns}
          quickFilters={quickFilters}
          filters={filters}
          primaryAction={primaryAction}
          actions={actions}
          bulkActions={bulkActions}
          rowHeader="customer_number"
          loading={loading}
          error={loadError}
          onRetry={() => fetchCustomers()}
          stale={stale}
          caption={t('customers.caption')}
          searchProps={{ placeholder: t('customers.search'), 'aria-label': t('customers.search') }}
          searchQuery={searchQuery}
          noItemsMessage={t('customers.none')}
          initialSort={{ field: 'customer_number', direction: 'asc' }}
          rowProps={(row) => ({
            'data-customer-id': row.provisional ? undefined : row.id,
            'data-test-subj': row.provisional ? 'customer-row-provisional' : `customer-row-${row.customer_number}`,
            isSelected: highlightedCustomerId === row.id,
          })}
        />
      </EuiPageTemplate.Section>
    </>
  )
}
