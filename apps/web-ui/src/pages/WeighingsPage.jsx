import React, { useState, useEffect, useMemo, useRef } from 'react'
import moment from 'moment'
import 'moment/locale/it'
import { useNotificationContext } from '../notifications/NotificationProvider'
import undoStore from '../lib/undoStore'
import { apiFetch, describeError, onDataChanged } from '../lib/api'
import { formatDateTime, formatNumber, formatPricePerKg, formatTime, toNumber } from '../lib/format'
import useDialog from '../hooks/useDialog'
import DataTable from '../components/DataTable'
import CustomerComboBox from '../components/CustomerComboBox'
// Phase 2 slots (fase-2-funzioni-competitor.md §5.5): row actions, their modal or flyout, and
// what follows a weighing created by hand
import useReceiptActions from '../features/receipts/useReceiptActions'
import useProvenanceActions from '../features/provenance/useProvenanceActions'
// fase-2-pagamenti-e-limiti.md §2.8: the customer's credit and regulatory warnings (STAFF)
import CreditBadge from '../features/credits/CreditBadge'
import ComplianceBadges from '../features/compliance/ComplianceBadges'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiDatePicker,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPageTemplate,
  EuiRadioGroup,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'

import { useTranslation } from 'react-i18next'

// the Italian locale only registers the month names: dates are formatted per picker instance
moment.locale('en')

const STATUS_COLOR = { validated: 'success', unvalidated: 'warning', no_customer: 'danger' }

function weighingStatus(w) {
  if (!w.customer) return 'no_customer'
  if (w.is_validated) return 'validated'
  return 'unvalidated'
}

// manual, scale_device, forklift.log/forklift.backup, legacy imports (excel.*, csv.*, accdb)
function sourceKey(source) {
  if (!source) return null
  if (source === 'manual') return 'manual'
  if (source.startsWith('scale')) return 'scale'
  if (source.startsWith('forklift')) return 'forklift'
  return 'import'
}

// Kilos and euros go to the API as decimal strings, never floats.
const decimalText = (value) => String(value ?? '').trim().replace(',', '.')
const grams = (value) => formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })
// Prices per kg have up to 4 decimals (a price per quintal divided by 100): the API's "0.1500"
// is shown as "0.15", "0.1350" as "0.135"; never fewer than the cents.
const priceText = (value) => {
  if (value === null || value === undefined) return ''
  const match = /^(-?\d+)\.(\d{2})(\d*)$/.exec(String(value))
  return match ? `${match[1]}.${match[2]}${match[3].replace(/0+$/, '')}` : String(value)
}

// Bulk actions: every request is checked, the refused ones are reported (they used to vanish).
async function settleAll(requests) {
  const results = await Promise.allSettled(requests)
  return results.filter((result) => result.status === 'rejected').map((result) => result.reason)
}

export function PriceEditor({ weighing, onSaved }) {
  const { t } = useTranslation()
  const netKg = toNumber(weighing.net_kg) || 0
  const initialPrice = priceText(weighing.applied_price_per_kg)
  const initialTotal = initialPrice !== '' && netKg > 0 ? String((Number(initialPrice) * netKg).toFixed(2)) : ''
  const [price, setPrice] = useState(initialPrice)
  const [total, setTotal] = useState(initialTotal)
  const [saving, setSaving] = useState(false)
  const { addToast } = useNotificationContext()

  // sync price -> total
  const handlePriceChange = (value) => {
    setPrice(value)
    const parsed = Number(value)
    if (!Number.isNaN(parsed) && netKg > 0) {
      setTotal(String((parsed * netKg).toFixed(2)))
    } else {
      setTotal('')
    }
  }

  // sync total -> price
  const handleTotalChange = (value) => {
    setTotal(value)
    const parsed = Number(value)
    if (!Number.isNaN(parsed) && netKg > 0) {
      const computedPrice = parsed / netKg
      setPrice(String(Number.isFinite(computedPrice) ? computedPrice.toFixed(2) : computedPrice))
    } else {
      setPrice('')
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      const payload = {}
      if (price !== '' && !Number.isNaN(Number(price))) payload.applied_price_per_kg = decimalText(price)
      else if (total !== '' && !Number.isNaN(Number(total)) && netKg > 0) payload.applied_price_per_kg = (Number(total) / netKg).toFixed(2)

      await apiFetch(`/weighings/${weighing.id}/`, { method: 'PATCH', body: payload })
      addToast({ title: t('weighings.price_saved'), color: 'success' })
      if (typeof onSaved === 'function') onSaved()
    } catch (error) {
      addToast({ title: describeError(error, t('weighings.price_save_failed')), color: 'danger' })
    } finally { setSaving(false) }
  }

  return (
    <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
      <EuiFlexItem>
        <EuiFieldNumber compressed prepend="€/kg" aria-label={t('weighings.price_per_kg')} data-test-subj="weighing-price" step={0.0001} min={0} value={price} onChange={(e) => handlePriceChange(e.target.value)} />
      </EuiFlexItem>
      <EuiFlexItem>
        <EuiFieldNumber compressed prepend={t('weighings.total_prefix')} aria-label={t('weighings.total')} data-test-subj="weighing-total" step={0.01} min={0} value={total} onChange={(e) => handleTotalChange(e.target.value)} placeholder={t('weighings.total_placeholder')} />
      </EuiFlexItem>
      <EuiFlexItem grow={false}>
        <EuiButton size="s" onClick={save} isLoading={saving} data-test-subj="weighing-price-save">{t('weighings.save')}</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

function CustomerCell({ weighing, user, busy, onAssign, onQuickCreate }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const current = draft || (weighing.customer?.id ? String(weighing.customer.id) : '')

  return (
    <EuiFlexGroup direction="column" gutterSize="xs" responsive={false}>
      <EuiFlexItem grow={false}>
        {weighing.customer
          ? <EuiText size="s"><strong>{weighing.customer.customer_number}</strong> {weighing.customer.full_name}</EuiText>
          : <EuiText size="s" color="danger"><strong>{t('weighings.status_no_customer')}</strong></EuiText>}
        {weighing.customer && (
          <>
            <CreditBadge credit={weighing.customer_credit} user={user} context="weighing" />
            <ComplianceBadges compliance={weighing.compliance} user={user} context="weighing" />
          </>
        )}
        <EuiText size="xs" color="subdued">{t('weighings.weighing_number', { id: weighing.id })}</EuiText>
      </EuiFlexItem>
      {!weighing.is_validated && (
        <EuiFlexItem grow={false}>
          <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
            <EuiFlexItem grow={false}>
              <CustomerComboBox compressed fullWidth={false} value={current} onChange={(id) => setDraft(id ? String(id) : '')} aria-label={t('weighings.customer')} data-test-subj="weighing-assign-customer" />
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButton size="s" isDisabled={busy || !current} isLoading={busy} data-test-subj="weighing-assign" onClick={() => onAssign(weighing.id, current)}>
                {weighing.customer ? t('weighings.change_customer') : t('weighings.assign_customer')}
              </EuiButton>
            </EuiFlexItem>
            {!weighing.customer && (
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty size="s" isDisabled={busy} data-test-subj="weighing-quick-customer" onClick={() => onQuickCreate(weighing.id)}>{t('weighings.quick_customer')}</EuiButtonEmpty>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )
}

const emptyManual = {
  customer_id: '', occurred_at: '', gross_kg: '', tare_kg: '', box_count: '', tare_mode: 'default', tare_override_enabled: false, tare_confirmed: false, movement_type: '1',
}

export default function WeighingsPage({ user }) {
  const { t, i18n } = useTranslation()
  const { confirm, alert, dialog } = useDialog()
  const [weighings, setWeighings]       = useState([])
  const [loading, setLoading]           = useState(true)
  const [loadError, setLoadError]       = useState('')
  const [lastUpdated, setLastUpdated]   = useState(null)
  const [showForm, setShowForm]         = useState(false)
  const [form, setForm]                 = useState(emptyManual)
  // Crates entered by the operator; empty = derive them from the gross weight (backend rule).
  const parsedBoxCount = Number.parseInt(form.box_count, 10)
  const userBoxCount = Number.isFinite(parsedBoxCount) && parsedBoxCount >= 1 ? parsedBoxCount : null
  const [formError, setFormError]       = useState('')
  const [actionError, setActionError]   = useState('')
  const [saving, setSaving]             = useState(false)
  const [busyId, setBusyId]             = useState(null)
  const [assignBusyId, setAssignBusyId] = useState(null)
  const [undoBusyId, setUndoBusyId]     = useState(null)
  const [quickCreate, setQuickCreate]   = useState(null)
  const [settings, setSettings]         = useState({ box_tare_kg: 5.5, single_box_weight_limit_kg: 150.0 })
  const [settingsLoading, setSettingsLoading] = useState(true)
  const canManage = ['superuser', 'admin', 'office', 'forklift'].includes(user?.role)
  // Same rules as the backend: prices and deletions belong to the office; deleting a
  // validated weighing is reserved to administrators.
  const canPrice = ['superuser', 'admin', 'office'].includes(user?.role)
  // A validated weighing is billed: administrators only edit or delete it (the backend
  // enforces the same rules and audits every change).
  const canDeleteValidated = ['superuser', 'admin'].includes(user?.role)
  const canEditPrice = (weighing) => canPrice && (!weighing.is_validated || canDeleteValidated)
  const canDelete = (weighing) => canPrice && (!weighing.is_validated || canDeleteValidated)
  const { focusTarget, clearFocusTarget, addToast } = useNotificationContext()
  const [highlightedWeighingId, setHighlightedWeighingId] = useState(null)
  // The page shows the latest 50; a search also asks the server, so older weighings are found.
  const searchTerm = useRef('')
  const searchTimer = useRef(null)
  // only the latest request may fill the table (an older search answering late used to)
  const requestSeq = useRef(0)
  const handleSearchChange = (text) => {
    searchTerm.current = text.trim()
    window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => fetchWeighings(), 300)
  }
  useEffect(() => () => window.clearTimeout(searchTimer.current), [])

  useEffect(() => {
    if (!focusTarget || focusTarget.type !== 'weighing') return
    const id = focusTarget.id
    setHighlightedWeighingId(id)
    setTimeout(() => {
      const el = document.querySelector(`[data-weighing-id="${id}"]`)
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    }, 100)
    const timer = setTimeout(() => {
      setHighlightedWeighingId(null)
      clearFocusTarget()
    }, 6000)
    return () => clearTimeout(timer)
  }, [focusTarget, clearFocusTarget])

  // Event-driven refresh (realtime ids only) with a slow fallback poll while visible;
  // it used to poll every 8 s regardless.
  useEffect(() => {
    fetchWeighings()
    fetchSettings()

    let reloadTimer = null
    const scheduleReload = () => {
      clearTimeout(reloadTimer)
      reloadTimer = setTimeout(fetchWeighings, 300)
    }
    const unsubscribe = onDataChanged(['weighing.', 'queue.'], scheduleReload)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchWeighings()
    }, 30000)
    return () => {
      unsubscribe()
      clearTimeout(reloadTimer)
      clearInterval(interval)
    }
  }, [])

  const fetchWeighings = async () => {
    try {
      const term = searchTerm.current
      const seq = ++requestSeq.current
      const data = await apiFetch(term ? `/weighings/?search=${encodeURIComponent(term)}&page_size=200` : '/weighings/?page=1&page_size=50')
      if (seq !== requestSeq.current) return
      setWeighings(Array.isArray(data) ? data : data?.results || [])
      setLastUpdated(new Date())
      setLoadError('')
    } catch (error) {
      // the list stays as it was; the failure is shown instead of a silently stale page
      setLoadError(describeError(error, t('weighings.load_failed')))
    } finally { setLoading(false) }
  }

  // F4 receipts and F2 provenance: row actions, their modal or flyout, and the weighing just
  // created by hand. Each decides its own visibility.
  const receiptActions = useReceiptActions({ user, onChanged: fetchWeighings })
  const provenanceActions = useProvenanceActions({ user, onChanged: fetchWeighings })
  // The weighing just created by hand: first the provenance (its flyout), then the receipt,
  // which prints the provenance. A feature that fails never makes the creation look failed.
  const announceWeighingCreated = async (weighing) => {
    for (const feature of [provenanceActions, receiptActions]) {
      try {
        await feature.onWeighingCreated(weighing)
      } catch (featureError) {
        console.error(featureError)
      }
    }
  }

  const fetchSettings = async () => {
    setSettingsLoading(true)
    try {
      const data = await apiFetch('/weighing-settings/')
      setSettings({
        box_tare_kg: toNumber(data?.box_tare_kg) || 5.5,
        single_box_weight_limit_kg: toNumber(data?.single_box_weight_limit_kg) || 150.0,
      })
    } catch {
      // the tare preview keeps the defaults; the backend computes the real tare anyway
    } finally {
      setSettingsLoading(false)
    }
  }

  const handleManualCreate = async (e) => {
    e.preventDefault(); setFormError('')
    if (!form.customer_id) { setFormError(t('weighings.customer_required')); return }
    if (!form.occurred_at) { setFormError(t('weighings.date_required')); return }
    if (!form.gross_kg || Number(form.gross_kg) <= 0) { setFormError(t('weighings.gross_required')); return }

    try {
      setSaving(true)
      const payload = {
        customer_id: Number(form.customer_id),
        occurred_at: form.occurred_at,
        gross_kg: decimalText(form.gross_kg),
        movement_type: Number(form.movement_type),
      }

      if (form.tare_mode === 'manual') {
        payload.tare_kg = decimalText(form.tare_kg) || String(settings.box_tare_kg)
        payload.tare_confirmed = Boolean(form.tare_confirmed)
      } else if (userBoxCount) {
        // Only when the operator overrides it; otherwise the backend derives the number of
        // crates from the gross weight (sending 1 under-stated the tare on heavy loads).
        payload.box_count = userBoxCount
      }

      const data = await apiFetch('/weighings/manual/', { method: 'POST', body: payload })
      if (data?.id) {
        undoStore.setLastAction({
          type: 'weighing_create',
          page: 'weighings',
          weighingId: data.id,
          description: t('weighings.undo_create', { id: data.id }),
          undo: { endpoint: `/weighings/${data.id}/`, method: 'DELETE' },
        })
      }
      setForm(emptyManual); setShowForm(false)
      // not awaited: the list refreshes while a flyout or a modal may stay open
      if (data?.id) announceWeighingCreated(data)
      await fetchWeighings()
    } catch (error) {
      setFormError(describeError(error, t('weighings.create_failed')))
    } finally { setSaving(false) }
  }

  const handleValidate = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      await apiFetch(`/weighings/${id}/validate/`, { method: 'POST' })
      // the undo (invalidation) is the office's: the forklift would always get a 403
      if (canPrice) {
        undoStore.setLastAction({ type: 'weighing_validate', weighingId: id, page: 'weighings', description: t('weighings_lifecycle.undo_validation', { id }), undo: { endpoint: `/weighings/${id}/invalidate/`, method: 'POST' } })
      }
    } catch (error) {
      // a refused validation (e.g. no customer yet) used to be ignored
      setActionError(describeError(error, t('weighings.validate_failed')))
    } finally {
      await fetchWeighings()
      setBusyId(null)
    }
  }

  const handleInvalidate = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      await apiFetch(`/weighings/${id}/invalidate/`, { method: 'POST' })
    } catch (error) {
      // e.g. 403 after the 15-minute window (administrators only) or 409 partita in milling
      setActionError(describeError(error, t('weighings.invalidate_failed')))
    } finally {
      await fetchWeighings()
      setBusyId(null)
    }
  }

  // A customer's name unlock can be blocked by someone else's wrong guesses (the QR is on
  // the public TV): a new link clears it. The old QR stops working.
  const handleReissuePublicLink = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      await apiFetch(`/weighings/${id}/reissue-public-link/`, { method: 'POST' })
      addToast({ title: t('weighings_reissue.done'), color: 'success' })
    } catch (error) {
      setActionError(describeError(error, t('weighings_reissue.error')))
    } finally { setBusyId(null) }
  }

  const handleDelete = async (id) => {
    if (!(await confirm(t('weighings.delete_confirm'), { title: t('weighings.delete_title'), confirmText: t('weighings.delete'), danger: true }))) return
    setBusyId(id)
    setActionError('')
    try {
      // No "recreate" undo: it made a new, different weighing (the deletion is audited, with
      // a snapshot of the deleted one, for the office).
      await apiFetch(`/weighings/${id}/`, { method: 'DELETE' })
      await fetchWeighings()
    } catch (error) {
      setActionError(describeError(error, t('weighings_lifecycle.delete_error')))
    } finally { setBusyId(null) }
  }

  const handleEnqueueWeighing = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      await apiFetch(`/weighings/${id}/enqueue/`, { method: 'POST' })
    } catch (error) {
      setActionError(describeError(error, t('weighings.enqueue_failed')))
    } finally {
      await fetchWeighings()
      setBusyId(null)
    }
  }

  const handleAssignCustomer = async (weighingId, customerId) => {
    if (!customerId) {
      setActionError(t('weighings.select_customer'))
      return
    }
    setAssignBusyId(weighingId)
    setActionError('')
    try {
      await apiFetch(`/weighings/${weighingId}/assign-customer/`, { method: 'POST', body: { customer_id: Number(customerId) } })
      await fetchWeighings()
    } catch (error) {
      setActionError(describeError(error, t('weighings.assign_failed')))
    } finally {
      setAssignBusyId(null)
    }
  }

  const handleQuickCreateAndAssign = async (weighingId, firstName, lastName) => {
    if (!firstName || !lastName) {
      setActionError(t('weighings.quick_customer_names_required'))
      return
    }

    setAssignBusyId(weighingId)
    setActionError('')
    try {
      const payload = {
        // Quick creation at the weighing area: name only, the office completes the record
        // later (flagged as "da correggere" instead of storing a fake address).
        create_customer: {
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`.trim(),
          country_code: 'IT',
          quick_create: true,
        },
      }
      await apiFetch(`/weighings/${weighingId}/assign-customer/`, { method: 'POST', body: payload })
      await fetchWeighings()
    } catch (error) {
      setActionError(describeError(error, t('weighings.quick_customer_failed')))
    } finally {
      setAssignBusyId(null)
    }
  }

  const handleUndoQueueTicket = async (queueTicketId) => {
    if (!queueTicketId) return
    setUndoBusyId(queueTicketId)
    setActionError('')
    try {
      // "Annulla coda" = take the partita out of the queue (it was the generic undo of the
      // ticket's LAST operation, which could put a requeued partita back into milling)
      await apiFetch(`/queue-tickets/${queueTicketId}/remove/`, { method: 'POST' })
      await fetchWeighings()
    } catch (error) {
      setActionError(describeError(error, t('weighings_lifecycle.unqueue_error')))
    } finally {
      setUndoBusyId(null)
    }
  }

  const statusLabel = (key) => t(`weighings.status_${key}`)
  const displayedWeighings = useMemo(() => weighings.map((w) => ({
    ...w,
    customer_label: w.customer ? `${w.customer.customer_number} ${w.customer.full_name}` : t('weighings.status_no_customer'),
    price_value: toNumber(w.applied_price_per_kg) || 0,
    status_key: weighingStatus(w),
    status_label: t(`weighings.status_${weighingStatus(w)}`),
  })), [weighings, t])

  const reportFailures = (failures, titleKey) => {
    if (failures.length === 0) return
    addToast({ title: t(titleKey, { count: failures.length }), text: describeError(failures[0], t('weighings.request_failed')), color: 'danger' })
  }

  const bulkValidate = async (selected, clearSelection) => {
    const targets = selected.filter((w) => weighingStatus(w) === 'unvalidated')
    if (targets.length === 0) { await alert(t('weighings.bulk_validate_none'), { title: t('weighings.bulk_validate_title') }); return }
    reportFailures(await settleAll(targets.map((w) => apiFetch(`/weighings/${w.id}/validate/`, { method: 'POST' }))), 'weighings.bulk_validate_failed')
    clearSelection()
    await fetchWeighings()
  }

  const bulkDelete = async (selected, clearSelection) => {
    if (!(await confirm(t('weighings.bulk_delete_confirm', { count: selected.length }), { title: t('weighings.bulk_delete_title'), confirmText: t('weighings.delete'), danger: true }))) return
    reportFailures(await settleAll(selected.map((w) => apiFetch(`/weighings/${w.id}/`, { method: 'DELETE' }))), 'weighings.bulk_delete_failed')
    clearSelection()
    await fetchWeighings()
  }

  const counts = useMemo(() => {
    const c = { validated: 0, unvalidated: 0, no_customer: 0 }
    weighings.forEach((w) => { c[weighingStatus(w)]++ })
    return c
  }, [weighings])

  const grossWeight = Number(form.gross_kg)
  const computedBoxCount = grossWeight > 0
    ? grossWeight <= settings.single_box_weight_limit_kg
      ? 1
      : Math.ceil(grossWeight / settings.single_box_weight_limit_kg)
    : 1
  const effectiveBoxCount = userBoxCount || computedBoxCount
  const computedTare = form.tare_mode === 'manual'
    ? Number(form.tare_kg || settings.box_tare_kg)
    : effectiveBoxCount * settings.box_tare_kg
  const netPreview = grossWeight > 0 ? Math.max(grossWeight - computedTare, 0) : ''
  const weighingColumns = [
    {
      field: 'customer_label',
      name: t('weighings.customer'),
      width: '28rem',
      minWidth: '18rem',
      render: (_value, weighing) => <CustomerCell weighing={weighing} user={user} busy={assignBusyId === weighing.id} onAssign={handleAssignCustomer} onQuickCreate={(id) => setQuickCreate({ weighingId: id, first: '', last: '' })} />,
    },
    { field: 'occurred_at', name: t('weighings.occurred_at'), dataType: 'date', width: '11rem', minWidth: '11rem', render: (value) => formatDateTime(value) },
    { field: 'net_kg', name: t('weighings.net_kg'), dataType: 'number', width: '7rem', minWidth: '7rem', align: 'right', render: (value) => grams(value) },
    { field: 'tare_kg', name: t('weighings.tare_kg'), dataType: 'number', width: '7rem', minWidth: '7rem', align: 'right', render: (value) => (value ? grams(value) : '-') },
    { field: 'source', name: t('weighings.source'), width: '7rem', minWidth: '7rem', render: (value) => (sourceKey(value) ? t(`public_weighing.source_${sourceKey(value)}`) : '-') },
    { field: 'price_value', name: t('weighings.price_column'), dataType: 'number', width: '19rem', minWidth: '19rem', render: (_value, weighing) => (canEditPrice(weighing) ? <PriceEditor weighing={weighing} onSaved={fetchWeighings} /> : formatPricePerKg(weighing.applied_price_per_kg ?? 0)) },
    { field: 'status_label', name: t('weighings.status'), width: '9rem', minWidth: '9rem', render: (_value, weighing) => { const key = weighingStatus(weighing); return <EuiText size="xs"><EuiBadge color={STATUS_COLOR[key]}>{statusLabel(key)}</EuiBadge>{weighing.is_validated && weighing.validated_by_username && <><br />{t('weighings.validated_by', { username: weighing.validated_by_username })}</>}</EuiText> } },
  ]
  const weighingActions = [...(canManage ? [
        { name: t('weighings.validate'), description: t('weighings.validate_description'), type: 'icon', icon: 'check', color: 'success', isPrimary: true, 'data-test-subj': 'weighing-validate', available: (weighing) => weighingStatus(weighing) === 'unvalidated', enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleValidate(weighing.id) },
        { name: t('weighings.enqueue'), description: t('weighings.enqueue'), type: 'icon', icon: 'chevronSingleRight', color: 'success', isPrimary: true, 'data-test-subj': 'weighing-enqueue', available: (weighing) => weighingStatus(weighing) === 'validated' && weighing.queue_ticket_status !== 'queued', enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleEnqueueWeighing(weighing.id) },
        { name: t('weighings.unqueue'), description: (weighing) => t('weighings.unqueue_description', { number: weighing.queue_ticket_number || weighing.queue_ticket_id }), type: 'icon', icon: 'undo', color: 'warning', 'data-test-subj': 'weighing-unqueue', available: (weighing) => weighing.queue_ticket_id && weighing.queue_ticket_status === 'queued', enabled: (weighing) => undoBusyId !== weighing.queue_ticket_id, onClick: (weighing) => handleUndoQueueTicket(weighing.queue_ticket_id) },
        // the office (not the forklift); after 15 minutes the backend asks for an administrator
        { name: t('weighings.invalidate'), description: t('weighings.invalidate'), type: 'icon', icon: 'cross', color: 'warning', 'data-test-subj': 'weighing-invalidate', available: (weighing) => canPrice && weighingStatus(weighing) === 'validated', enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleInvalidate(weighing.id) },
        { name: t('weighings_reissue.action'), description: t('weighings_reissue.description'), type: 'icon', icon: 'refresh', 'data-test-subj': 'weighing-reissue-public-link', available: () => canPrice, enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleReissuePublicLink(weighing.id) },
        { name: t('weighings.delete'), description: t('weighings.delete_title'), type: 'icon', icon: 'trash', color: 'danger', isPrimary: true, 'data-test-subj': 'weighing-delete', available: (weighing) => canDelete(weighing), enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleDelete(weighing.id) },
  ] : []), ...receiptActions.actions, ...provenanceActions.actions]

  const closeForm = () => { setShowForm(false); setForm(emptyManual); setFormError('') }
  const occurredAt = form.occurred_at ? moment(form.occurred_at) : null
  const pickerLocale = i18n.language === 'it' ? 'it' : 'en'

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle={t('nav.weighings')}
        description={t('weighings.last_update', { time: lastUpdated ? formatTime(lastUpdated, { seconds: true }) : '---' })}
        rightSideItems={[
          ...(canManage ? [<EuiButton key="manual" fill iconType="plus" data-test-subj="manual-weighing-open" onClick={() => {
            setForm((current) => (current.occurred_at ? current : { ...current, occurred_at: moment().format('YYYY-MM-DDTHH:mm') }))
            setShowForm(true)
            setFormError('')
          }}>{t('weighings.manual_open')}</EuiButton>] : []),
          <EuiButton key="refresh" iconType="refresh" data-test-subj="weighings-refresh" onClick={fetchWeighings} isLoading={loading}>{t('weighings.refresh')}</EuiButton>,
        ]}
      >
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          {Object.entries(STATUS_COLOR).map(([key, color]) => (
            <EuiFlexItem grow={false} key={key}>
              <EuiBadge color={color} data-test-subj={`weighings-count-${key}`}>{statusLabel(key)}: {counts[key]}</EuiBadge>
            </EuiFlexItem>
          ))}
          <EuiFlexItem grow={false}>
            <EuiBadge color="hollow">{t('weighings.total_count', { count: weighings.length })}</EuiBadge>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPageTemplate.Header>

      <EuiPageTemplate.Section>
        {(loadError || actionError) && (
          <>
            <EuiCallOut color="danger" iconType="error" title={actionError || loadError} data-test-subj="weighings-error" />
            <EuiSpacer size="m" />
          </>
        )}
        <DataTable
          tableId="weighings"
          loading={loading}
          items={displayedWeighings}
          columns={weighingColumns}
          actions={weighingActions}
          selectable={canManage}
          bulkActions={canManage ? [
            { name: t('weighings.bulk_validate'), icon: 'check', color: 'success', 'data-test-subj': 'weighings-bulk-validate', onClick: bulkValidate },
            ...(canPrice ? [{ name: t('weighings.bulk_delete'), icon: 'trash', color: 'danger', 'data-test-subj': 'weighings-bulk-delete', onClick: bulkDelete }] : []),
          ] : []}
          filters={[{
            type: 'field_value_selection',
            field: 'status_key',
            name: t('weighings.status'),
            multiSelect: false,
            options: [
              { value: 'validated', name: t('weighings.filter_validated') },
              { value: 'unvalidated', name: t('weighings.filter_unvalidated') },
              { value: 'no_customer', name: t('weighings.filter_no_customer') },
            ],
          }]}
          rowHeader="customer_label"
          onSearchChange={handleSearchChange}
          caption={t('weighings.caption')}
          searchPlaceholder={t('weighings.search')}
          initialSort={{ field: 'occurred_at', direction: 'desc' }}
          noItemsMessage={t('weighings.none')}
          rowProps={(weighing) => ({
            'data-weighing-id': weighing.id,
            'data-test-subj': `weighing-row-${weighing.source_ref || weighing.id}`,
            isSelected: highlightedWeighingId === weighing.id,
          })}
        />
      </EuiPageTemplate.Section>

      {showForm && canManage && (
        <EuiFlyout onClose={closeForm} size="m" ownFocus aria-labelledby="manual-weighing-title" data-test-subj="manual-weighing-flyout">
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="manual-weighing-title">{t('weighings.manual_title')}</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="manual-weighing-form" onSubmit={handleManualCreate} isInvalid={Boolean(formError)} error={formError}>
              <EuiFormRow label={t('weighings.customer')} fullWidth>
                <CustomerComboBox value={form.customer_id} onChange={(id) => setForm({ ...form, customer_id: id })} data-test-subj="manual-weighing-customer" />
              </EuiFormRow>
              <EuiFlexGrid columns={2} gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label={t('weighings.date_time')} fullWidth>
                    <EuiDatePicker
                      fullWidth
                      showTimeSelect
                      data-test-subj="manual-weighing-date"
                      selected={occurredAt}
                      onChange={(date) => setForm({ ...form, occurred_at: date ? date.format('YYYY-MM-DDTHH:mm') : '' })}
                      dateFormat="DD/MM/YYYY HH:mm"
                      timeFormat="HH:mm"
                      locale={pickerLocale}
                    />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('weighings.gross')} fullWidth>
                    <EuiFieldNumber fullWidth append="kg" min={0.001} step={0.001} value={form.gross_kg}
                      data-test-subj="manual-weighing-gross"
                      onChange={(e) => setForm({ ...form, gross_kg: e.target.value })} placeholder="120.000" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGrid>
              <EuiFormRow label={t('weighings.tare_method')} fullWidth>
                <EuiRadioGroup
                  data-test-subj="manual-weighing-tare-mode"
                  options={[
                    { id: 'default', label: t('weighings.tare_by_crates') },
                    { id: 'manual', label: t('weighings.tare_manual') },
                  ]}
                  idSelected={form.tare_mode}
                  onChange={(id) => setForm(id === 'default' ? { ...form, tare_mode: 'default', tare_override_enabled: false, tare_confirmed: false } : { ...form, tare_mode: 'manual' })}
                />
              </EuiFormRow>
              {form.tare_mode === 'default' ? (
                <EuiFlexGrid columns={2} gutterSize="m">
                  <EuiFlexItem>
                    <EuiFormRow label={t('weighings.box_count')} fullWidth>
                      <EuiFieldNumber fullWidth min={1} step={1} value={form.box_count}
                        data-test-subj="manual-weighing-box-count"
                        onChange={(e) => setForm({ ...form, box_count: e.target.value })}
                        placeholder={t('weighings.box_count_auto', { count: computedBoxCount })} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFormRow label={t('weighings.computed_tare')} fullWidth>
                      <EuiFieldText fullWidth append="kg" value={computedTare.toFixed(3)} readOnly data-test-subj="manual-weighing-tare-preview" />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGrid>
              ) : (
                <>
                  <EuiFormRow display="row" fullWidth>
                    <EuiSwitch
                      data-test-subj="manual-weighing-tare-unlock"
                      label={t('weighings.tare_unlock')}
                      checked={form.tare_override_enabled}
                      onChange={(e) => setForm({ ...form, tare_override_enabled: e.target.checked })}
                    />
                  </EuiFormRow>
                  <EuiFormRow label={t('weighings.manual_tare')} fullWidth>
                    <EuiFieldNumber fullWidth append="kg" min={0} step={0.001} value={form.tare_kg}
                      data-test-subj="manual-weighing-tare"
                      disabled={!form.tare_override_enabled}
                      onChange={(e) => setForm({ ...form, tare_kg: e.target.value })}
                      placeholder={settings.box_tare_kg.toFixed(3)} />
                  </EuiFormRow>
                  <EuiFormRow fullWidth>
                    <EuiCheckbox
                      id="tare_confirmed"
                      data-test-subj="manual-weighing-tare-confirmed"
                      checked={form.tare_confirmed}
                      onChange={(e) => setForm({ ...form, tare_confirmed: e.target.checked })}
                      disabled={!form.tare_override_enabled}
                      label={t('weighings.tare_confirm')}
                    />
                  </EuiFormRow>
                </>
              )}
              <EuiFlexGrid columns={2} gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label={t('weighings.net_preview')} fullWidth>
                    <EuiFieldText fullWidth append="kg" value={netPreview !== '' ? netPreview.toFixed(3) : ''} readOnly data-test-subj="manual-weighing-net-preview" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('weighings.movement_type')} fullWidth>
                    <EuiSelect
                      fullWidth
                      data-test-subj="manual-weighing-movement-type"
                      value={form.movement_type}
                      onChange={(e) => setForm({ ...form, movement_type: e.target.value })}
                      options={[
                        { value: '1', text: t('weighings.type_entry') },
                        { value: '2', text: t('weighings.type_exit') },
                      ]}
                    />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGrid>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiButtonEmpty data-test-subj="manual-weighing-cancel" onClick={closeForm}>{t('common.cancel')}</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="manual-weighing-form" fill isLoading={saving || settingsLoading} data-test-subj="manual-weighing-submit">{t('weighings.manual_submit')}</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      {quickCreate && (
        <EuiModal onClose={() => setQuickCreate(null)} maxWidth={420}>
          <EuiModalHeader><EuiModalHeaderTitle>{t('weighings.quick_customer')}</EuiModalHeaderTitle></EuiModalHeader>
          <EuiModalBody>
            <EuiForm
              component="form"
              id="quick-customer-form"
              onSubmit={async (e) => {
                e.preventDefault()
                const { weighingId, first, last } = quickCreate
                setQuickCreate(null)
                await handleQuickCreateAndAssign(weighingId, first.trim(), last.trim())
              }}
            >
              <EuiFormRow label={t('users.first_name')}>
                <EuiFieldText autoFocus required data-test-subj="quick-customer-first-name" value={quickCreate.first} onChange={(e) => setQuickCreate({ ...quickCreate, first: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label={t('users.last_name')}>
                <EuiFieldText required data-test-subj="quick-customer-last-name" value={quickCreate.last} onChange={(e) => setQuickCreate({ ...quickCreate, last: e.target.value })} />
              </EuiFormRow>
            </EuiForm>
          </EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty data-test-subj="quick-customer-cancel" onClick={() => setQuickCreate(null)}>{t('common.cancel')}</EuiButtonEmpty>
            <EuiButton type="submit" form="quick-customer-form" fill data-test-subj="quick-customer-submit">{t('weighings.quick_customer_submit')}</EuiButton>
          </EuiModalFooter>
        </EuiModal>
      )}
      {receiptActions.element}
      {provenanceActions.element}
    </>
  )
}
