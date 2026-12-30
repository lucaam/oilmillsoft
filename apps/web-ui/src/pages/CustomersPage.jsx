import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActionIcon, Button, Group, TextInput, UnstyledButton } from '@mantine/core'
import { IconAlertTriangle, IconCheck, IconClock, IconPencil, IconPlus, IconRefresh, IconTrash, IconX } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../capabilities'
import useLayoutMode from '../hooks/useLayoutMode'
import { NetworkError, OfflineError, apiFetch, describeError, fetchAll, onDataChanged } from '../lib/api'
import { formatDate, formatTime } from '../lib/format'
import undoStore from '../lib/undoStore'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { useConnectivity } from '../offline/ConnectivityProvider'
import { idFromPath, registerOutboxEditor } from '../offline/operations'
import { saveSnapshot } from '../offline/readCache'
import { rememberCustomers, searchCustomers } from '../offline/sessionCache'
import { ConfirmModal, DataTable, ErrorAlert, Page, StatusBadge, notify } from '../ui'
import CustomerForm from './customers/CustomerForm'
import { fieldChange, outboxCustomers, withPendingChanges } from './customers/customerConflictFields'
import { INLINE_FIELDS, customerToForm, normalizeField, validateField } from './customers/customerValidation'
import useCustomerSave from './customers/useCustomerSave'
import { customerErrorText } from './customers/customerErrors'

// The customer registry: quality chips with their counts, search, Member / Supplier / Province,
// chips, filters, sort and page in the address (never the free text: names, CF, phones),
// "Modifica" as the one action of a row, the edit in a cell only on a desktop with a mouse,
// deletions online only and never undone (the "undo" recreated a different customer). Every save
// goes through the outbox with If-Match: online it is sent at once, offline it waits on this
// device for at most 24 h.

const UNREACHABLE = new Set([502, 503, 504])
const isUnreachable = (error) => error instanceof NetworkError || error instanceof OfflineError || UNREACHABLE.has(error?.status)
const SESSION_LIMIT = 20_000
const RELOAD_DEBOUNCE_MS = 300
const HIGHLIGHT = 'var(--app-selection)'
// when this page last read the whole registry (memory only): the date of a list shown while
// the server cannot be reached
let lastLoadedAt = null

const displayName = (customer) => customer.full_name || [customer.first_name, customer.last_name].filter(Boolean).join(' ')
const isCompany = (row) => Number(row.customer_type) === 2 || Boolean(row.vat_number)
// a company's business name is its full_name, which the server keeps apart from the names
const surnameOrCompany = (row) => (isCompany(row) ? row.full_name || row.last_name : row.last_name)
// C2 before C10 (the numbers are text: "C0010" < "C002" as text)
const naturalKey = (value) => String(value ?? '').replace(/\d+/g, (digits) => digits.padStart(12, '0'))

const qualityFlags = (customer) => ({
  missing_fiscal: !(customer.tax_code || customer.vat_number),
  missing_mobile: !customer.mobile,
  missing_email: !customer.email,
  needs_correction: Boolean(customer.data_quality?.needs_correction),
})

const SYNC_BADGES = {
  pending: { tone: 'warning', icon: IconClock, subj: 'row-sync-pending', key: 'customers.sync.pending' },
  conflict: { tone: 'danger', icon: IconAlertTriangle, subj: 'row-sync-conflict', key: 'customers.sync.conflict_badge' },
  failed: { tone: 'danger', icon: IconAlertTriangle, subj: 'row-sync-failed', key: 'customers.sync.failed' },
}

function SyncBadge({ state }) {
  const { t } = useTranslation()
  const badge = SYNC_BADGES[state]
  if (!badge) return null
  const Icon = badge.icon
  return <StatusBadge tone={badge.tone} leftSection={<Icon size={12} aria-hidden />} data-test-subj={badge.subj}>{t(badge.key)}</StatusBadge>
}

// One field edited in its cell (desktop with a mouse only): ✓ saves it, ✗ cancels. A value the
// rules or the server refuse keeps the field open with the reason under it.
function InlineField({ customer, field, label, onSave }) {
  const { t } = useTranslation()
  const value = String(customer[field] ?? '')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const open = () => {
    setDraft(value)
    setError(null)
    setEditing(true)
  }
  const cancel = () => {
    setError(null)
    setEditing(false)
  }
  const save = async () => {
    if (busy) return
    setBusy(true)
    try {
      const outcome = await onSave(customer, field, draft)
      if (outcome === true) {
        setError(null)
        setEditing(false)
      } else {
        setError(outcome)
      }
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <UnstyledButton onClick={open} aria-label={`${label}: ${value || '-'}`} fz="sm" data-test-subj={`customer-inline-${field}`}>
        {value || '-'}
      </UnstyledButton>
    )
  }
  return (
    <Group gap={4} wrap="nowrap" align="flex-start">
      <TextInput
        size="xs"
        aria-label={label}
        value={draft}
        autoFocus
        error={error ? <span data-test-subj="customer-inline-error">{error}</span> : undefined}
        onChange={(event) => {
          setDraft(event.currentTarget.value)
          setError(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save()
          if (event.key === 'Escape') cancel()
        }}
        data-test-subj={`customer-inline-input-${field}`}
      />
      <ActionIcon variant="light" loading={busy} aria-label={t('customers.inline_save')} onClick={save} data-test-subj="customer-inline-save">
        <IconCheck size={16} />
      </ActionIcon>
      <ActionIcon variant="subtle" color="gray" aria-label={t('customers.inline_cancel')} onClick={cancel} data-test-subj="customer-inline-cancel">
        <IconX size={16} />
      </ActionIcon>
    </Group>
  )
}

export default function CustomersPage({ user }) {
  const { t } = useTranslation()
  const { focusTarget, clearFocusTarget } = useNotificationContext()
  const layout = useLayoutMode()
  const { online, items: outboxItems, resolveConflict } = useConnectivity()
  const save = useCustomerSave(user)
  const canManage = can(user, 'customers.manage')
  // a tap meant to scroll must not open an edit: in the cell only with a mouse on a desktop
  const inlineEditing = canManage && layout.layout === 'desktop' && !layout.touch

  const [customers, setCustomers] = useState([])
  const customersRef = useRef(customers)
  customersRef.current = customers
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [loadedAt, setLoadedAt] = useState(null)
  const [stale, setStale] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(null) // { rows, done }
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
      notify.warning(t('customers.sync.edit_missing', { number: item.label?.params?.customer ?? '—' }))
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
      notify.error(message)
      return message
    }
  }

  // ── delete (online only, no undo) ──
  const askDelete = (rows, done) => {
    const targets = rows.filter((row) => !row.provisional)
    if (deleting || targets.length === 0) return
    if (!online) {
      notify.warning(t('customers.delete_offline'))
      return
    }
    setConfirmDelete({ rows: targets, done })
  }
  const deleteCustomers = async () => {
    const { rows: targets, done } = confirmDelete
    setConfirmDelete(null)
    const single = targets.length === 1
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
        const reason = customerErrorText(failed[0].reason, 'customers.delete_failed')
        setActionError(single ? reason : t('customers.bulk_delete_failed', { count: failed.length, reason }))
      } else {
        notify.success(single ? t('customers.deleted', { number: targets[0].customer_number }) : t('customers.bulk_deleted', { count: deleted.length }))
      }
      done?.()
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
  const editable = (field, label, extra = {}) => ({
    field,
    name: label,
    ...extra,
    render: (value, row) => (inlineEditing && INLINE_FIELDS.includes(field) && !row.provisional && row.sync !== 'conflict'
      // keyed by the value: a change made elsewhere (the form, another office) starts a new edit from it
      ? <InlineField key={`${row.id}:${field}:${value ?? ''}:${row.version ?? ''}:${revisions[row.id] ?? 0}`} customer={row} field={field} label={label} onSave={saveInlineField} />
      : text(value)),
  })
  const surname = editable('last_name', t('customers.columns.last_name'), { mobileOptions: { show: false }, sortable: surnameOrCompany })
  const columns = [
    {
      field: 'customer_number',
      name: t('customers.columns.number'),
      hideable: false,
      // a customer not sent yet has no number: first, where the operator just saved it (an
      // empty value would sort last)
      sortable: (row) => (row.provisional ? '0' : naturalKey(row.customer_number)),
      // the card of a phone: "C0002 · Anna Maria De Luca" and the state of its sync
      render: (number, row) => (
        <Group gap="xs" wrap="wrap" component="span">
          <span>{layout.cards ? `${number || t('customers.sync.number_later')} · ${displayName(row) || '-'}` : (number || t('customers.sync.number_later'))}</span>
          {row.sync && <SyncBadge state={row.sync} />}
        </Group>
      ),
    },
    // a company's name is edited in the form: its cell would change the last name, not the name shown
    { ...surname, render: (value, row) => (isCompany(row) ? text(surnameOrCompany(row)) : surname.render(value, row)) },
    editable('first_name', t('customers.columns.first_name'), { mobileOptions: { show: false } }),
    { field: 'full_name', name: t('customers.columns.company'), defaultHidden: true, mobileOptions: { show: false }, render: (value, row) => (isCompany(row) ? text(value) : '-') },
    // personal identifiers and the address are one click away (Colonne), not on every screen
    editable('tax_code', t('customers.columns.tax_code'), { defaultHidden: true, mobileOptions: { show: false } }),
    editable('vat_number', t('customers.columns.vat_number'), { defaultHidden: true, mobileOptions: { show: false } }),
    { field: 'street_type', name: t('customers.columns.street_type'), defaultHidden: true, mobileOptions: { show: false }, render: text },
    editable('street_name', t('customers.columns.street_name'), { defaultHidden: true, mobileOptions: { show: false } }),
    editable('street_number', t('customers.columns.street_number'), { defaultHidden: true, mobileOptions: { show: false } }),
    editable('postal_code', t('customers.columns.postal_code'), { defaultHidden: true, mobileOptions: { show: false } }),
    { field: 'city', name: t('customers.columns.city'), render: text },
    { field: 'province', name: t('customers.columns.province'), defaultHidden: true, mobileOptions: { show: false }, render: text },
    editable('phone', t('customers.columns.phone')),
    editable('mobile', t('customers.columns.mobile')),
    editable('email', t('customers.columns.email')),
    { field: 'badge', name: t('customers.columns.badge'), defaultHidden: true, mobileOptions: { show: false }, render: text },
    { field: 'conferitore', name: t('customers.columns.conferitore'), defaultHidden: true, mobileOptions: { show: false }, render: text },
    { field: 'is_member', name: t('customers.columns.member'), defaultHidden: true, mobileOptions: { show: false }, render: (value) => (value ? t('customers.columns.yes') : t('customers.columns.no')) },
    { field: 'created_at', name: t('customers.columns.created_at'), dataType: 'date', defaultHidden: true, mobileOptions: { show: false }, render: (value) => (value ? formatDate(value) : '-') },
  ]

  // the one visible action of a row: resolve what conflicts, fix what was refused, else edit
  const primaryAction = (row) => {
    if (row.sync === 'conflict') {
      return { name: t('customers.sync.resolve'), icon: IconAlertTriangle, color: 'danger', onClick: () => resolveConflict(row.syncOpId), 'data-test-subj': 'customer-resolve' }
    }
    if (row.sync === 'failed') {
      const item = outboxById.get(row.syncOpId)
      if (!item?.request?.body) return null
      return { name: t('customers.sync.fix'), icon: IconPencil, color: 'danger', onClick: () => openFromOutbox(item), 'data-test-subj': 'customer-fix' }
    }
    if (row.provisional || !canManage) return null
    return { name: t('customers.edit'), icon: IconPencil, onClick: openEdit, 'data-test-subj': 'customer-edit' }
  }

  const deleteReason = online ? t('customers.delete_description') : t('offline.online_only.reason')
  // in the row, not in a menu: offline it shows itself disabled, with the reason
  const actions = canManage ? [{
    name: t('customers.delete'),
    description: deleteReason,
    type: layout.touch || layout.cards ? 'button' : 'icon',
    icon: IconTrash,
    color: 'danger',
    isPrimary: true,
    available: (row) => !row.provisional,
    enabled: () => online && !deleting,
    'data-test-subj': 'customer-delete',
    onClick: (row) => askDelete([row]),
  }] : undefined
  const bulkActions = canManage ? [{
    name: t('customers.delete_selected'),
    icon: IconTrash,
    color: 'danger',
    'data-test-subj': 'customers-bulk-delete',
    disabled: !online,
    disabledReason: online ? null : t('offline.online_only.reason'),
    onClick: (selected, clearSelection) => askDelete(selected, clearSelection),
  }] : []

  const liveCustomer = form?.mode === 'edit' ? customers.find((customer) => customer.id === form.original.id) : undefined
  const description = [
    t('customers.count', { count: customers.length }),
    loadedAt ? t('customers.updated_at', { time: formatTime(loadedAt) }) : null,
  ].filter(Boolean).join(' · ')

  return (
    <Page
      title={t('customers.title')}
      description={description}
      help="customers"
      actions={(
        <>
          <Button variant="default" leftSection={<IconRefresh size={16} />} loading={loading} onClick={() => fetchCustomers()} data-test-subj="customers-refresh">
            {t('customers.refresh')}
          </Button>
          {canManage && (
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={openCreate} data-test-subj="customers-new">{t('customers.form.new_customer')}</Button>
          )}
        </>
      )}
    >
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
      {confirmDelete && (
        <ConfirmModal
          danger
          title={confirmDelete.rows.length === 1
            ? t('customers.delete_confirm', { number: confirmDelete.rows[0].customer_number })
            : t('customers.bulk_delete_confirm', { count: confirmDelete.rows.length })}
          confirmLabel={t('customers.delete')}
          cancelLabel={t('customers.form.cancel')}
          onConfirm={deleteCustomers}
          onClose={() => setConfirmDelete(null)}
        >
          {t('customers.delete_hint')}
        </ConfirmModal>
      )}
      <ErrorAlert error={actionError} withCloseButton onClose={() => setActionError(null)} data-test-subj="customers-action-error" />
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
          bg: highlightedCustomerId === row.id ? HIGHLIGHT : undefined,
        })}
      />
    </Page>
  )
}
