import React, { useState, useEffect, useMemo } from 'react'
import moment from 'moment'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import { apiFetch, onDataChanged } from '../lib/api'
import useDialog from '../hooks/useDialog'
import DataTable from '../components/DataTable'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiComboBox,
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

import { useTranslation } from 'react-i18next';


const STATUS_BADGE = {
  validated:   { color: 'success', label: 'Validata' },
  unvalidated: { color: 'warning', label: 'Da validare' },
  no_customer: { color: 'danger', label: 'Senza cliente' },
}

function weighingStatus(w) {
  if (!w.customer) return 'no_customer'
  if (w.is_validated) return 'validated'
  return 'unvalidated'
}

function PriceEditor({ weighing, onSaved }) {
  const netKg = Number(weighing.net_kg) || 0
  const initialPrice = weighing.applied_price_per_kg != null ? String(weighing.applied_price_per_kg) : ''
  const initialTotal = initialPrice !== '' && netKg > 0 ? String((Number(initialPrice) * netKg).toFixed(2)) : ''
  const [price, setPrice] = useState(initialPrice)
  const [total, setTotal] = useState(initialTotal)
  const [saving, setSaving] = useState(false)
  const config = getApiConfig()
  const { addToast } = useNotificationContext()

  // sync price -> total
  const handlePriceChange = (v) => {
    setPrice(v)
    const p = Number(v)
    if (!Number.isNaN(p) && netKg > 0) {
      setTotal(String((p * netKg).toFixed(2)))
    } else {
      setTotal('')
    }
  }

  // sync total -> price
  const handleTotalChange = (v) => {
    setTotal(v)
    const t = Number(v)
    if (!Number.isNaN(t) && netKg > 0) {
      const computedPrice = t / netKg
      setPrice(String(Number.isFinite(computedPrice) ? computedPrice.toFixed(2) : computedPrice))
    } else {
      setPrice('')
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      const payload = {}
      if (price !== '' && !Number.isNaN(Number(price))) payload.applied_price_per_kg = Number(price)
      else if (total !== '' && !Number.isNaN(Number(total)) && netKg > 0) payload.applied_price_per_kg = Number((Number(total) / netKg).toFixed(2))

      const r = await fetch(`${config.api.base}/weighings/${weighing.id}/`, {
        method: 'PATCH', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }), body: JSON.stringify(payload),
      })
      if (r.ok) {
        addToast({ title: 'Prezzo salvato', color: 'success' })
        if (typeof onSaved === 'function') onSaved()
      } else {
        const d = await r.json().catch(() => ({}))
        addToast({ title: d.detail || 'Errore salvando prezzo', color: 'danger' })
      }
    } catch (e) {
      console.error(e)
      addToast({ title: e.message, color: 'danger' })
    } finally { setSaving(false) }
  }

  return (
    <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
      <EuiFlexItem>
        <EuiFieldNumber compressed prepend="€/kg" aria-label="Prezzo al kg" step={0.01} min={0} value={price} onChange={(e) => handlePriceChange(e.target.value)} />
      </EuiFlexItem>
      <EuiFlexItem>
        <EuiFieldNumber compressed prepend="Tot €" aria-label="Totale" step={0.01} min={0} value={total} onChange={(e) => handleTotalChange(e.target.value)} placeholder="Totale €" />
      </EuiFlexItem>
      <EuiFlexItem grow={false}>
        <EuiButton size="s" onClick={save} isLoading={saving}>Salva</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
  )
}

function CustomerCell({ weighing, customers, busy, onAssign, onQuickCreate }) {
  const [draft, setDraft] = useState('')
  const current = draft || (weighing.customer?.id ? String(weighing.customer.id) : '')
  const options = customers.map((c) => ({ value: String(c.id), text: `${c.customer_number} - ${c.full_name}` }))

  return (
    <EuiFlexGroup direction="column" gutterSize="xs" responsive={false}>
      <EuiFlexItem grow={false}>
        {weighing.customer
          ? <EuiText size="s"><strong>{weighing.customer.customer_number}</strong> {weighing.customer.full_name}</EuiText>
          : <EuiText size="s" color="danger"><strong>Senza cliente</strong></EuiText>}
        <EuiText size="xs" color="subdued">Pesata #{weighing.id}</EuiText>
      </EuiFlexItem>
      {!weighing.is_validated && (
        <EuiFlexItem grow={false}>
          <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
            <EuiFlexItem grow={false}>
              <EuiSelect compressed value={current} onChange={(e) => setDraft(e.target.value)} hasNoInitialSelection={!current} options={options} aria-label="Cliente" />
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButton size="s" isDisabled={busy || !current} isLoading={busy} onClick={() => onAssign(weighing.id, current)}>
                {weighing.customer ? 'Aggiorna cliente' : 'Associa cliente'}
              </EuiButton>
            </EuiFlexItem>
            {!weighing.customer && (
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty size="s" isDisabled={busy} onClick={() => onQuickCreate(weighing.id)}>Nuovo cliente rapido</EuiButtonEmpty>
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
  const { t } = useTranslation()
  const { confirm, alert, dialog } = useDialog()
  const [weighings, setWeighings]       = useState([])
  const [customers, setCustomers]       = useState([])
  const [loading, setLoading]           = useState(true)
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
  const config    = getApiConfig()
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
    const t = setTimeout(() => {
      setHighlightedWeighingId(null)
      clearFocusTarget()
    }, 6000)
    return () => clearTimeout(t)
  }, [focusTarget, clearFocusTarget])

  // Event-driven refresh (realtime ids only) with a slow fallback poll while visible;
  // it used to poll every 8 s regardless.
  useEffect(() => {
    fetchWeighings()
    fetchCustomers()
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
      const r = await fetch(`${config.api.base}/weighings/?page=1&page_size=50`, { credentials: 'include' })
      const d = await r.json()
      const list = Array.isArray(d) ? d : d.results || []
      setWeighings(list)
      setLastUpdated(new Date())
    } catch (e) { console.error(e) } finally { setLoading(false) }
  }

  const fetchCustomers = async () => {
    try {
      const r = await fetch(`${config.api.base}/customers/?page_size=150`, { credentials: 'include' })
      const d = await r.json()
      setCustomers(Array.isArray(d) ? d : d.results || [])
    } catch (e) { console.error(e) }
  }

  const fetchSettings = async () => {
    setSettingsLoading(true)
    try {
      const r = await fetch(`${config.api.base}/weighing-settings/`, { credentials: 'include' })
      if (!r.ok) {
        throw new Error('Impossibile caricare le impostazioni di tara.')
      }
      const d = await r.json()
      setSettings({
        box_tare_kg: Number(d.box_tare_kg) || 5.5,
        single_box_weight_limit_kg: Number(d.single_box_weight_limit_kg) || 150.0,
      })
    } catch (e) {
      console.error(e)
    } finally {
      setSettingsLoading(false)
    }
  }

  const handleManualCreate = async (e) => {
    e.preventDefault(); setFormError('')
    if (!form.customer_id) { setFormError('Cliente obbligatorio.'); return }
    if (!form.occurred_at) { setFormError('Data/ora obbligatoria.'); return }
    if (!form.gross_kg || Number(form.gross_kg) <= 0) { setFormError('Peso lordo deve essere > 0.'); return }

    try {
      setSaving(true)
      const payload = {
        customer_id: Number(form.customer_id),
        occurred_at: form.occurred_at,
        gross_kg: Number(form.gross_kg),
        movement_type: Number(form.movement_type),
      }

      if (form.tare_mode === 'manual') {
        payload.tare_kg = Number(form.tare_kg) || Number(settings.box_tare_kg)
        payload.tare_confirmed = Boolean(form.tare_confirmed)
      } else if (userBoxCount) {
        // Only when the operator overrides it; otherwise the backend derives the number of
        // crates from the gross weight (sending 1 under-stated the tare on heavy loads).
        payload.box_count = userBoxCount
      }

      const r = await fetch(`${config.api.base}/weighings/manual/`, {
        method: 'POST', credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        setFormError(err?.detail || JSON.stringify(err) || 'Errore creazione pesata.')
        return
      }
      const data = await r.json().catch(() => null)
      if (data?.id) {
        undoStore.setLastAction({
          type: 'weighing_create',
          page: 'weighings',
          weighingId: data.id,
          description: `Elimina pesata ${data.id}`,
          undo: { endpoint: `/weighings/${data.id}/`, method: 'DELETE' },
        })
      }
      setForm(emptyManual); setShowForm(false); await fetchWeighings()
    } catch (e) { setFormError(e.message) } finally { setSaving(false) }
  }

  const handleValidate = async (id) => {
    setBusyId(id)
    try {
      const r = await fetch(`${config.api.base}/weighings/${id}/validate/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (r.ok) {
        undoStore.setLastAction({ type: 'weighing_validate', weighingId: id, page: 'weighings', description: `Annulla validazione pesata ${id}`, undo: { endpoint: `/weighings/${id}/invalidate/`, method: 'POST' } })
      }
      await fetchWeighings()
    } catch (e) { console.error(e) } finally { setBusyId(null) }
  }

  const handleInvalidate = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      const r = await fetch(`${config.api.base}/weighings/${id}/invalidate/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!r.ok) {
        // e.g. 403 after the 15-minute window (administrators only) or 409 partita in milling
        const err = await r.json().catch(() => ({}))
        setActionError(err?.detail || 'Impossibile annullare la validazione.')
      }
      await fetchWeighings()
    } catch (e) { console.error(e) } finally { setBusyId(null) }
  }

  // A customer's name unlock can be blocked by someone else's wrong guesses (the QR is on
  // the public TV): a new link clears it. The old QR stops working.
  const handleReissuePublicLink = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      await apiFetch(`/weighings/${id}/reissue-public-link/`, { method: 'POST' })
      addToast({ title: t('weighings_reissue.done'), color: 'success' })
    } catch (e) {
      setActionError(e?.message || t('weighings_reissue.error'))
    } finally { setBusyId(null) }
  }

  const handleDelete = async (id) => {
    if (!(await confirm('Eliminare questa pesata?', { title: 'Elimina pesata', confirmText: 'Elimina', danger: true }))) return
    setBusyId(id)
    try {
      const prev = weighings.find((w) => w.id === id) || null
      if (prev) {
        undoStore.setLastAction({
          type: 'weighing_delete',
          page: 'weighings',
          description: `Ricrea pesata ${id}`,
          undo: { endpoint: '/weighings/manual/', method: 'POST', body: {
            customer_id: prev.customer?.id || null,
            occurred_at: prev.occurred_at,
            gross_kg: prev.gross_kg,
            tare_kg: prev.tare_kg,
            movement_type: prev.movement_type,
          } },
        })
      }
      await fetch(`${config.api.base}/weighings/${id}/`, {
        method: 'DELETE', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      await fetchWeighings()
    } catch (e) { console.error(e) } finally { setBusyId(null) }
  }

  const handleEnqueueWeighing = async (id) => {
    setBusyId(id)
    setActionError('')
    try {
      const r = await fetch(`${config.api.base}/weighings/${id}/enqueue/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        setActionError(err?.detail || 'Errore inserimento in coda.')
      }
      await fetchWeighings()
    } catch (e) {
      console.error(e)
      setActionError(e.message)
    } finally {
      setBusyId(null)
    }
  }

  const handleAssignCustomer = async (weighingId, customerId) => {
    if (!customerId) {
      setActionError('Seleziona un cliente da associare alla pesata.')
      return
    }
    setAssignBusyId(weighingId)
    setActionError('')
    try {
      const r = await fetch(`${config.api.base}/weighings/${weighingId}/assign-customer/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ customer_id: Number(customerId) }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        setActionError(err?.detail || 'Associazione cliente non riuscita.')
        return
      }
      await fetchWeighings()
    } catch (e) {
      console.error(e)
      setActionError(e.message)
    } finally {
      setAssignBusyId(null)
    }
  }

  const handleQuickCreateAndAssign = async (weighingId, firstName, lastName) => {
    if (!firstName || !lastName) {
      setActionError('Nome e cognome sono obbligatori per creare un nuovo cliente.')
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
      const r = await fetch(`${config.api.base}/weighings/${weighingId}/assign-customer/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        setActionError(err?.detail || 'Creazione e associazione cliente non riuscita.')
        return
      }
      await Promise.all([fetchCustomers(), fetchWeighings()])
    } catch (e) {
      console.error(e)
      setActionError(e.message)
    } finally {
      setAssignBusyId(null)
    }
  }

  const handleUndoQueueTicket = async (queueTicketId) => {
    if (!queueTicketId) return
    setUndoBusyId(queueTicketId)
    setActionError('')
    try {
      const r = await fetch(`${config.api.base}/queue-tickets/undo/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ ticket_id: queueTicketId }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) {
        setActionError(data?.detail || 'Errore annullamento coda.')
      }
      await fetchWeighings()
    } catch (e) {
      console.error(e)
      setActionError(e.message)
    } finally {
      setUndoBusyId(null)
    }
  }

  const displayedWeighings = useMemo(() => weighings.map((w) => ({
    ...w,
    customer_label: w.customer ? `${w.customer.customer_number} ${w.customer.full_name}` : 'Senza cliente',
    price_value: Number(w.applied_price_per_kg || 0),
    status_key: weighingStatus(w),
    status_label: STATUS_BADGE[weighingStatus(w)].label,
  })), [weighings])

  const bulkValidate = async (selected, clearSelection) => {
    const targets = selected.filter((w) => weighingStatus(w) === 'unvalidated')
    if (targets.length === 0) { await alert('Nessuna delle pesate selezionate è da validare.', { title: 'Validazione' }); return }
    await Promise.all(targets.map((w) => fetch(`${config.api.base}/weighings/${w.id}/validate/`, { method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }) })))
    clearSelection()
    await fetchWeighings()
  }

  const bulkDelete = async (selected, clearSelection) => {
    if (!(await confirm(`Eliminare ${selected.length} pesate?`, { title: 'Elimina pesate', confirmText: 'Elimina', danger: true }))) return
    await Promise.all(selected.map((w) => fetch(`${config.api.base}/weighings/${w.id}/`, { method: 'DELETE', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }) })))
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
      name: 'Cliente',
      width: '28rem',
      minWidth: '18rem',
      render: (_value, weighing) => <CustomerCell weighing={weighing} customers={customers} busy={assignBusyId === weighing.id} onAssign={handleAssignCustomer} onQuickCreate={(id) => setQuickCreate({ weighingId: id, first: '', last: '' })} />,
    },
    { field: 'occurred_at', name: 'Data / Ora', dataType: 'date', width: '11rem', minWidth: '11rem', render: (value) => new Date(value).toLocaleString('it-IT') },
    { field: 'net_kg', name: 'Netto (kg)', dataType: 'number', width: '7rem', minWidth: '7rem', align: 'right', render: (value) => Number(value).toFixed(3) },
    { field: 'tare_kg', name: 'Tara (kg)', dataType: 'number', width: '7rem', minWidth: '7rem', align: 'right', render: (value) => value ? Number(value).toFixed(3) : '-' },
    { field: 'source', name: 'Fonte', width: '7rem', minWidth: '7rem' },
    { field: 'price_value', name: 'Prezzo/kg', dataType: 'number', width: '19rem', minWidth: '19rem', render: (_value, weighing) => canEditPrice(weighing) ? <PriceEditor weighing={weighing} onSaved={fetchWeighings} /> : `€ ${weighing.applied_price_per_kg ? Number(weighing.applied_price_per_kg).toFixed(2) : '0.00'}` },
    { field: 'status_label', name: 'Stato', width: '9rem', minWidth: '9rem', render: (_value, weighing) => { const badge = STATUS_BADGE[weighingStatus(weighing)]; return <EuiText size="xs"><EuiBadge color={badge.color}>{badge.label}</EuiBadge>{weighing.is_validated && weighing.validated_by_username && <><br />da {weighing.validated_by_username}</>}</EuiText> } },
  ]
  const weighingActions = canManage ? [
        { name: 'Valida', description: 'Valida pesata', type: 'icon', icon: 'check', color: 'success', isPrimary: true, available: (weighing) => weighingStatus(weighing) === 'unvalidated', enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleValidate(weighing.id) },
        { name: 'Inserisci in coda', description: 'Inserisci in coda', type: 'icon', icon: 'chevronSingleRight', color: 'success', isPrimary: true, available: (weighing) => weighingStatus(weighing) === 'validated' && weighing.queue_ticket_status !== 'queued', enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleEnqueueWeighing(weighing.id) },
        { name: 'Annulla coda', description: (weighing) => `Annulla inserimento in coda #${weighing.queue_ticket_number || weighing.queue_ticket_id}`, type: 'icon', icon: 'undo', color: 'warning', available: (weighing) => weighing.queue_ticket_id && weighing.queue_ticket_status === 'queued', enabled: (weighing) => undoBusyId !== weighing.queue_ticket_id, onClick: (weighing) => handleUndoQueueTicket(weighing.queue_ticket_id) },
        // the office (not the forklift); after 15 minutes the backend asks for an administrator
        { name: 'Annulla validazione', description: 'Annulla validazione', type: 'icon', icon: 'cross', color: 'warning', available: (weighing) => canPrice && weighingStatus(weighing) === 'validated', enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleInvalidate(weighing.id) },
        { name: t('weighings_reissue.action'), description: t('weighings_reissue.description'), type: 'icon', icon: 'refresh', 'data-test-subj': 'weighing-reissue-public-link', available: () => canPrice, enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleReissuePublicLink(weighing.id) },
        { name: 'Elimina', description: 'Elimina pesata', type: 'icon', icon: 'trash', color: 'danger', isPrimary: true, available: (weighing) => canDelete(weighing), enabled: (weighing) => busyId !== weighing.id, onClick: (weighing) => handleDelete(weighing.id) },
  ] : []

  const closeForm = () => { setShowForm(false); setForm(emptyManual); setFormError('') }
  const customerOptions = customers.map((c) => ({ value: c.id, label: `${c.customer_number} - ${c.full_name}` }))
  const occurredAt = form.occurred_at ? moment(form.occurred_at) : null

  return (
    <>
      {dialog}
      <EuiPageTemplate.Header
        pageTitle="Pesate"
        description={`Ultimo aggiornamento: ${lastUpdated ? lastUpdated.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '---'}`}
        rightSideItems={[
          ...(canManage ? [<EuiButton key="manual" fill iconType="plus" data-test-subj="manual-weighing-open" onClick={() => {
            setForm((current) => (current.occurred_at ? current : { ...current, occurred_at: moment().format('YYYY-MM-DDTHH:mm') }))
            setShowForm(true)
            setFormError('')
          }}>Pesata manuale</EuiButton>] : []),
          <EuiButton key="refresh" iconType="refresh" onClick={fetchWeighings} isLoading={loading}>Aggiorna</EuiButton>,
        ]}
      >
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          {Object.entries(STATUS_BADGE).map(([key, s]) => (
            <EuiFlexItem grow={false} key={key}>
              <EuiBadge color={s.color}>{s.label}: {counts[key]}</EuiBadge>
            </EuiFlexItem>
          ))}
          <EuiFlexItem grow={false}>
            <EuiBadge color="hollow">Totale: {weighings.length}</EuiBadge>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPageTemplate.Header>

      <EuiPageTemplate.Section>
        {actionError && (
          <>
            <EuiCallOut color="danger" iconType="error" title={actionError} />
            <EuiSpacer size="m" />
          </>
        )}
        <DataTable
          loading={loading}
          items={displayedWeighings}
          columns={weighingColumns}
          actions={weighingActions}
          selectable={canManage}
          bulkActions={canManage ? [
            { name: 'Valida selezionate', icon: 'check', color: 'success', onClick: bulkValidate },
            ...(canPrice ? [{ name: 'Elimina selezionate', icon: 'trash', color: 'danger', onClick: bulkDelete }] : []),
          ] : []}
          filters={[{
            type: 'field_value_selection',
            field: 'status_key',
            name: 'Stato',
            multiSelect: false,
            options: [
              { value: 'validated', name: t('weighings.filter_validated') },
              { value: 'unvalidated', name: t('weighings.filter_unvalidated') },
              { value: 'no_customer', name: t('weighings.filter_no_customer') },
            ],
          }]}
          rowHeader="customer_label"
          caption="Elenco pesate"
          searchPlaceholder="Cerca pesate: cliente, fonte..."
          initialSort={{ field: 'occurred_at', direction: 'desc' }}
          noItemsMessage="Nessuna pesata trovata."
          rowProps={(weighing) => ({
            'data-weighing-id': weighing.id,
            'data-test-subj': `weighing-row-${weighing.source_ref || weighing.id}`,
            isSelected: highlightedWeighingId === weighing.id,
          })}
        />
      </EuiPageTemplate.Section>

      {showForm && canManage && (
        <EuiFlyout onClose={closeForm} size="m" ownFocus aria-labelledby="manual-weighing-title">
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="m"><h2 id="manual-weighing-title">Inserimento pesata manuale</h2></EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            <EuiForm component="form" id="manual-weighing-form" onSubmit={handleManualCreate} isInvalid={Boolean(formError)} error={formError}>
              <EuiFormRow label="Cliente" fullWidth>
                <EuiComboBox
                  fullWidth
                  singleSelection={{ asPlainText: true }}
                  options={customerOptions}
                  selectedOptions={customerOptions.filter((option) => String(option.value) === String(form.customer_id))}
                  onChange={(selected) => setForm({ ...form, customer_id: selected[0]?.value ?? '' })}
                />
              </EuiFormRow>
              <EuiFlexGrid columns={2} gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label="Data e ora" fullWidth>
                    <EuiDatePicker
                      fullWidth
                      showTimeSelect
                      selected={occurredAt}
                      onChange={(date) => setForm({ ...form, occurred_at: date ? date.format('YYYY-MM-DDTHH:mm') : '' })}
                      dateFormat="DD/MM/YYYY HH:mm"
                      timeFormat="HH:mm"
                      locale="it"
                    />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label="Peso lordo" fullWidth>
                    <EuiFieldNumber fullWidth append="kg" min={0.001} step={0.001} value={form.gross_kg}
                      onChange={(e) => setForm({ ...form, gross_kg: e.target.value })} placeholder="120.000" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGrid>
              <EuiFormRow label="Metodo di calcolo tara" fullWidth>
                <EuiRadioGroup
                  options={[
                    { id: 'default', label: 'Calcola tara per cassoni' },
                    { id: 'manual', label: 'Inserisci tara manuale' },
                  ]}
                  idSelected={form.tare_mode}
                  onChange={(id) => setForm(id === 'default' ? { ...form, tare_mode: 'default', tare_override_enabled: false, tare_confirmed: false } : { ...form, tare_mode: 'manual' })}
                />
              </EuiFormRow>
              {form.tare_mode === 'default' ? (
                <EuiFlexGrid columns={2} gutterSize="m">
                  <EuiFlexItem>
                    <EuiFormRow label="Numero cassoni" fullWidth>
                      <EuiFieldNumber fullWidth min={1} step={1} value={form.box_count}
                        data-test-subj="manual-weighing-box-count"
                        onChange={(e) => setForm({ ...form, box_count: e.target.value })}
                        placeholder={`Automatico (${computedBoxCount})`} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFormRow label="Tara calcolata" fullWidth>
                      <EuiFieldText fullWidth append="kg" value={computedTare.toFixed(3)} readOnly />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGrid>
              ) : (
                <>
                  <EuiFormRow display="row" fullWidth>
                    <EuiSwitch
                      label="Sblocca tara manuale"
                      checked={form.tare_override_enabled}
                      onChange={(e) => setForm({ ...form, tare_override_enabled: e.target.checked })}
                    />
                  </EuiFormRow>
                  <EuiFormRow label="Tara manuale" fullWidth>
                    <EuiFieldNumber fullWidth append="kg" min={0} step={0.001} value={form.tare_kg}
                      disabled={!form.tare_override_enabled}
                      onChange={(e) => setForm({ ...form, tare_kg: e.target.value })}
                      placeholder={settings.box_tare_kg.toFixed(3)} />
                  </EuiFormRow>
                  <EuiFormRow fullWidth>
                    <EuiCheckbox
                      id="tare_confirmed"
                      checked={form.tare_confirmed}
                      onChange={(e) => setForm({ ...form, tare_confirmed: e.target.checked })}
                      disabled={!form.tare_override_enabled}
                      label="Confermo la tara manuale"
                    />
                  </EuiFormRow>
                </>
              )}
              <EuiFlexGrid columns={2} gutterSize="m">
                <EuiFlexItem>
                  <EuiFormRow label="Peso netto stimato" fullWidth>
                    <EuiFieldText fullWidth append="kg" value={netPreview !== '' ? netPreview.toFixed(3) : ''} readOnly />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label="Tipo movimento" fullWidth>
                    <EuiSelect
                      fullWidth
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
              <EuiFlexItem grow={false}><EuiButtonEmpty onClick={closeForm}>Annulla</EuiButtonEmpty></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiButton type="submit" form="manual-weighing-form" fill isLoading={saving}>Registra pesata</EuiButton></EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      {quickCreate && (
        <EuiModal onClose={() => setQuickCreate(null)} maxWidth={420}>
          <EuiModalHeader><EuiModalHeaderTitle>Nuovo cliente rapido</EuiModalHeaderTitle></EuiModalHeader>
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
              <EuiFormRow label="Nome">
                <EuiFieldText autoFocus required value={quickCreate.first} onChange={(e) => setQuickCreate({ ...quickCreate, first: e.target.value })} />
              </EuiFormRow>
              <EuiFormRow label="Cognome">
                <EuiFieldText required value={quickCreate.last} onChange={(e) => setQuickCreate({ ...quickCreate, last: e.target.value })} />
              </EuiFormRow>
            </EuiForm>
          </EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty onClick={() => setQuickCreate(null)}>Annulla</EuiButtonEmpty>
            <EuiButton type="submit" form="quick-customer-form" fill>Crea e associa</EuiButton>
          </EuiModalFooter>
        </EuiModal>
      )}
    </>
  )
}
