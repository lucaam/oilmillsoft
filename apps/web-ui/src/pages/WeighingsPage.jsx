import React, { useState, useEffect, useMemo } from 'react'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { getApiConfig, getJsonHeaders } from '../config'
import { Plus, Trash2, CheckCircle, XCircle } from 'lucide-react'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'

import { useTranslation } from 'react-i18next';


const STATUS_BADGE = {
  validated:   { bg: '#d4edda', color: '#155724', label: 'Validata' },
  unvalidated: { bg: '#fff3cd', color: '#856404', label: 'Da validare' },
  no_customer: { bg: '#f8d7da', color: '#721c24', label: 'Senza cliente' },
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
        if (typeof onSaved === 'function') onSaved()
      } else {
        const d = await r.json().catch(() => ({}))
        alert(d.detail || 'Errore salvando prezzo')
      }
    } catch (e) {
      console.error(e)
      alert(e.message)
    } finally { setSaving(false) }
  }

  return (
    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
      <input type="number" step="0.01" min="0" value={price} onChange={(e) => handlePriceChange(e.target.value)} style={{ width: '90px', padding: '0.35rem', borderRadius: '6px', border: '1px solid var(--border-soft)' }} />
      <input type="number" step="0.01" min="0" value={total} onChange={(e) => handleTotalChange(e.target.value)} placeholder='Totale €' style={{ width: '100px', padding: '0.35rem', borderRadius: '6px', border: '1px solid var(--border-soft)' }} />
      <button type="button" onClick={save} disabled={saving} style={{ padding: '0.35rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-soft)', backgroundColor: '#fff', cursor: saving ? 'wait' : 'pointer' }}>{saving ? '...' : 'Salva'}</button>
    </div>
  )
}

const emptyManual = {
  customer_id: '', occurred_at: '', gross_kg: '', tare_kg: '', box_count: '1', tare_mode: 'default', tare_override_enabled: false, tare_confirmed: false, movement_type: '1',
}

export default function WeighingsPage({ user }) {
  const { t } = useTranslation()
  const [weighings, setWeighings]       = useState([])
  const [customers, setCustomers]       = useState([])
  const [loading, setLoading]           = useState(true)
  const [lastUpdated, setLastUpdated]   = useState(null)
  const [showForm, setShowForm]         = useState(false)
  const [form, setForm]                 = useState(emptyManual)
  const [formError, setFormError]       = useState('')
  const [actionError, setActionError]   = useState('')
  const [saving, setSaving]             = useState(false)
  const [busyId, setBusyId]             = useState(null)
  const [assignBusyId, setAssignBusyId] = useState(null)
  const [undoBusyId, setUndoBusyId]     = useState(null)
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchText, setSearchText]     = useState('')
  const [page, setPage]                 = useState(1)
  const [pageSize, setPageSize]         = useState(25)
  const [draftCustomerByWeighing, setDraftCustomerByWeighing] = useState({})
  const [settings, setSettings]         = useState({ box_tare_kg: 5.5, single_box_weight_limit_kg: 150.0 })
  const [settingsLoading, setSettingsLoading] = useState(true)
  const config    = getApiConfig()
  const canManage = ['superuser', 'admin', 'office', 'forklift'].includes(user?.role)
  const { focusTarget, clearFocusTarget } = useNotificationContext()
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

  useEffect(() => {
    fetchWeighings()
    fetchCustomers()
    fetchSettings()

    const interval = setInterval(fetchWeighings, 8000)
    return () => clearInterval(interval)
  }, [])

  const fetchWeighings = async () => {
    try {
      const r = await fetch(`${config.api.base}/weighings/`, { credentials: 'include' })
      const d = await r.json()
      setWeighings(Array.isArray(d) ? d : d.results || [])
      setLastUpdated(new Date())
    } catch (e) { console.error(e) } finally { setLoading(false) }
  }

  const fetchCustomers = async () => {
    try {
      const r = await fetch(`${config.api.base}/customers/`, { credentials: 'include' })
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
      } else {
        payload.box_count = Number(form.box_count) || 1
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
    try {
      await fetch(`${config.api.base}/weighings/${id}/invalidate/`, {
        method: 'POST', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      await fetchWeighings()
    } catch (e) { console.error(e) } finally { setBusyId(null) }
  }

  const handleDelete = async (id) => {
    if (!confirm('Eliminare questa pesata?')) return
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

  const handleQuickCreateAndAssign = async (weighingId) => {
    const firstName = (window.prompt('Nome cliente') || '').trim()
    const lastName = (window.prompt('Cognome cliente') || '').trim()
    if (!firstName || !lastName) {
      setActionError('Nome e cognome sono obbligatori per creare un nuovo cliente.')
      return
    }

    setAssignBusyId(weighingId)
    setActionError('')
    try {
      const payload = {
        create_customer: {
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`.trim(),
          mobile: '',
          email: '',
          street_type: 'Via',
          street_name: 'Da completare',
          street_number: 'SNC',
          street_snc: true,
          city: 'Roma',
          province: 'RM',
          country_code: 'IT',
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

  const filtered = useMemo(() => {
    const txt = searchText.trim().toLowerCase()
    return weighings.filter((w) => {
      const st = weighingStatus(w)
      const matchStatus = filterStatus === 'all' || st === filterStatus
      const matchText = !txt || [w.customer?.customer_number, w.customer?.full_name, w.source, w.source_ref]
        .filter(Boolean).join(' ').toLowerCase().includes(txt)
      return matchStatus && matchText
    })
  }, [weighings, filterStatus, searchText])

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const displayedWeighings = filtered.slice((page - 1) * pageSize, page * pageSize)

  const counts = useMemo(() => {
    const c = { validated: 0, unvalidated: 0, no_customer: 0 }
    weighings.forEach((w) => { c[weighingStatus(w)]++ })
    return c
  }, [weighings])

  const grossWeight = Number(form.gross_kg)
  const boxCount = Number(form.box_count) || 1
  const computedBoxCount = grossWeight > 0
    ? grossWeight <= settings.single_box_weight_limit_kg
      ? 1
      : Math.ceil(grossWeight / settings.single_box_weight_limit_kg)
    : 1
  const computedTare = form.tare_mode === 'manual'
    ? Number(form.tare_kg || settings.box_tare_kg)
    : boxCount * settings.box_tare_kg
  const netPreview = grossWeight > 0 ? Math.max(grossWeight - computedTare, 0) : ''

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>
      <PageSectionHeader
        title='Pesate'
        subtitle={`Ultimo aggiornamento: ${lastUpdated ? lastUpdated.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '---'}`}
        actions={(
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
          <button type="button" onClick={fetchWeighings} disabled={loading} className='ui-btn'>
            Aggiorna
          </button>
          {canManage && (
            <button onClick={() => { setShowForm(!showForm); setFormError('') }}
              className='ui-btn ui-btn-primary'>
              <Plus size={18} /> {showForm ? 'Chiudi form' : 'Pesata manuale'}
            </button>
          )}
        </div>
        )}
      />

      <div className='ui-badge-row' style={{ marginBottom: '0.5rem' }}>
        {Object.entries(STATUS_BADGE).map(([key, s]) => (
          <div key={key} className='ui-badge-pill' style={{ backgroundColor: s.bg, color: s.color }}>
            {s.label}: {counts[key]}
          </div>
        ))}
        <div className='ui-badge-pill' style={{ backgroundColor: 'var(--surface-panel)', color: 'var(--text-primary)' }}>
          Totale: {weighings.length}
        </div>
      </div>

      {showForm && canManage && (
        <form onSubmit={handleManualCreate} className='ui-form-card ui-form-grid' style={{ marginBottom: '1.5rem', gap: '0.8rem 1rem' }}>
          <strong style={{ gridColumn: '1 / -1' }}>Inserimento pesata manuale</strong>
          <div style={{ display: 'grid', gap: '0.25rem', gridColumn: 'span 2' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Cliente <span style={{ color: 'var(--color-terracotta)' }}>*</span>
            </label>
            <select value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} required>
              <option value="">{t('common.select_customer')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.customer_number} - {c.full_name}</option>
              ))}
            </select>
          </div>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Data e ora <span style={{ color: 'var(--color-terracotta)' }}>*</span>
            </label>
            <input type="datetime-local" value={form.occurred_at} required
              onChange={(e) => setForm({ ...form, occurred_at: e.target.value })} />
          </div>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Peso lordo (kg) <span style={{ color: 'var(--color-terracotta)' }}>*</span>
            </label>
            <input type="number" min="0.001" step="0.001" value={form.gross_kg}
              onChange={(e) => setForm({ ...form, gross_kg: e.target.value })} placeholder="120.000" />
          </div>
          <div style={{ display: 'grid', gap: '0.35rem', gridColumn: 'span 2' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Metodo di calcolo tara
            </label>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                <input type="radio" name="tare_mode" value="default" checked={form.tare_mode === 'default'}
                  onChange={() => setForm({ ...form, tare_mode: 'default', tare_override_enabled: false, tare_confirmed: false })} />
                Calcola tara per cassoni
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                <input type="radio" name="tare_mode" value="manual" checked={form.tare_mode === 'manual'}
                  onChange={() => setForm({ ...form, tare_mode: 'manual' })} />
                Inserisci tara manuale
              </label>
            </div>
          </div>
          {form.tare_mode === 'default' ? (
            <>
              <div style={{ display: 'grid', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  Numero cassoni
                </label>
                <input type="number" min="1" step="1" value={form.box_count}
                  onChange={(e) => setForm({ ...form, box_count: e.target.value })} placeholder="1" />
              </div>
              <div style={{ display: 'grid', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  Tara calcolata (kg)
                </label>
                <input type="text" value={computedTare.toFixed(3)} disabled style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: 'var(--surface-bg)' }} />
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'grid', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                  Tara manuale (kg)
                </label>
                <input type="number" min="0" step="0.001" value={form.tare_kg}
                  disabled={!form.tare_override_enabled}
                  onChange={(e) => setForm({ ...form, tare_kg: e.target.value })}
                  placeholder={settings.box_tare_kg.toFixed(3)} />
              </div>
              <div style={{ display: 'grid', gap: '0.25rem' }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>&nbsp;</label>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                  <button type="button"
                    onClick={() => setForm({ ...form, tare_override_enabled: !form.tare_override_enabled })}
                    style={{ padding: '0.65rem 0.95rem', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: form.tare_override_enabled ? '#f8fafc' : '#fff', cursor: 'pointer' }}>
                    {form.tare_override_enabled ? 'Blocca modifica' : 'Sblocca tara manuale'}
                  </button>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={form.tare_confirmed}
                      onChange={(e) => setForm({ ...form, tare_confirmed: e.target.checked })} disabled={!form.tare_override_enabled} />
                    Confermo la tara manuale
                  </label>
                </div>
              </div>
            </>
          )}
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              Peso netto stimato (kg)
            </label>
            <input type="text" value={netPreview !== '' ? netPreview.toFixed(3) : ''} disabled
              style={{ padding: '0.75rem', borderRadius: '10px', border: '1px solid var(--border-soft)', backgroundColor: 'var(--surface-bg)' }} />
          </div>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Tipo movimento</label>
            <select value={form.movement_type} onChange={(e) => setForm({ ...form, movement_type: e.target.value })}>
              <option value="1">{t('weighings.type_entry')}</option>
              <option value="2">{t('weighings.type_exit')}</option>
            </select>
          </div>
          {formError && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--color-terracotta)', fontWeight: 600 }}>{formError}</div>
          )}
          <div className='ui-form-actions'>
            <button type="submit" disabled={saving} className='ui-btn ui-btn-primary'>
              {saving ? 'Salvataggio...' : 'Registra pesata'}
            </button>
            <button type="button" onClick={() => { setShowForm(false); setForm(emptyManual); setFormError('') }} className='ui-btn'>
              Annulla
            </button>
          </div>
        </form>
      )}

      <div className='ui-filter-bar' style={{ marginBottom: '0.5rem', gridTemplateColumns: '2fr 1fr' }}>
        <input placeholder="Filtro: codice cliente, nome, fonte"
          value={searchText} onChange={(e) => { setSearchText(e.target.value); setPage(1) }} />
        <select value={filterStatus} onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}>
          <option value="all">{t('common.all_states')}</option>
          <option value="validated">{t('weighings.filter_validated')}</option>
          <option value="unvalidated">{t('weighings.filter_unvalidated')}</option>
          <option value="no_customer">{t('weighings.filter_no_customer')}</option>
        </select>
      </div>

      <div className='ui-filter-bar' style={{ justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
        <label>Mostra <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1) }}>{[25, 50, 100, 150].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
        <button type='button' className='ui-btn' onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>Prev</button>
        <span>Pagina {page}/{pageCount}</span>
        <button type='button' className='ui-btn' onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={page >= pageCount}>Next</button>
      </div>

      {actionError && (
        <div className='ui-alert ui-alert-danger' style={{ marginBottom: '1rem' }}>
          {actionError}
        </div>
      )}
      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div className="panel-table" style={{ marginTop: '0.5rem', flex: '1 1 auto', minHeight: 0 }}>
          <div className="panel-body" style={{ flex: '1 1 auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead style={{ backgroundColor: 'var(--surface-strong)', borderBottom: '1px solid var(--border-soft)' }}>
              <tr>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Cliente</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Data / Ora</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Netto (kg)</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Tara (kg)</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Fonte</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Prezzo/kg</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Stato</th>
                {canManage && <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Azioni</th>}
              </tr>
            </thead>
            <tbody>
              {displayedWeighings.map((w) => {
                const st = weighingStatus(w)
                const badge = STATUS_BADGE[st]
                const busy = busyId === w.id
                return (
                  <tr key={w.id} data-weighing-id={w.id} style={{ borderTop: '1px solid var(--border-soft)', opacity: busy ? 0.6 : 1, backgroundColor: highlightedWeighingId === w.id ? '#fffbeb' : 'transparent', transition: 'background-color 0.25s ease' }}>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      {w.customer
                        ? (
                          <span>
                            <strong>{w.customer.customer_number}</strong> {w.customer.full_name}
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>Pesata #{w.id}</div>
                            {!w.is_validated && (
                              <div style={{ marginTop: '0.35rem', display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                <select
                                  value={draftCustomerByWeighing[w.id] ?? w.customer?.id ?? ''}
                                  onChange={(e) => setDraftCustomerByWeighing((prev) => ({ ...prev, [w.id]: e.target.value }))}
                                  style={{ minWidth: 220 }}
                                >
                                  <option value="">Seleziona cliente</option>
                                  {customers.map((c) => (
                                    <option key={c.id} value={c.id}>{c.customer_number} - {c.full_name}</option>
                                  ))}
                                </select>
                                <button
                                  type='button'
                                  disabled={assignBusyId === w.id}
                                  onClick={() => handleAssignCustomer(w.id, draftCustomerByWeighing[w.id] ?? w.customer?.id)}
                                  className='ui-btn'
                                  style={{ padding: '0.3rem 0.55rem' }}
                                >
                                  {assignBusyId === w.id ? 'Salvataggio...' : 'Aggiorna cliente'}
                                </button>
                              </div>
                            )}
                          </span>
                        )
                        : (
                          <div style={{ display: 'grid', gap: '0.35rem' }}>
                            <span style={{ color: '#c0572c', fontWeight: 600 }}>{t('weighings.filter_no_customer')}</span>
                            {!w.is_validated && (
                              <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                                <select
                                  value={draftCustomerByWeighing[w.id] || ''}
                                  onChange={(e) => setDraftCustomerByWeighing((prev) => ({ ...prev, [w.id]: e.target.value }))}
                                  style={{ minWidth: 220 }}
                                >
                                  <option value="">Seleziona cliente</option>
                                  {customers.map((c) => (
                                    <option key={c.id} value={c.id}>{c.customer_number} - {c.full_name}</option>
                                  ))}
                                </select>
                                <button
                                  type='button'
                                  disabled={assignBusyId === w.id}
                                  onClick={() => handleAssignCustomer(w.id, draftCustomerByWeighing[w.id])}
                                  className='ui-btn'
                                  style={{ padding: '0.3rem 0.55rem' }}
                                >
                                  {assignBusyId === w.id ? 'Salvataggio...' : 'Associa cliente'}
                                </button>
                                <button
                                  type='button'
                                  disabled={assignBusyId === w.id}
                                  onClick={() => handleQuickCreateAndAssign(w.id)}
                                  className='ui-btn'
                                  style={{ padding: '0.3rem 0.55rem' }}
                                >
                                  Nuovo cliente rapido
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                    </td>
                    <td style={{ padding: '0.75rem 1rem', fontSize: '0.875rem' }}>
                      {new Date(w.occurred_at).toLocaleString('it-IT')}
                    </td>
                    <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{parseFloat(w.net_kg).toFixed(3)}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>{w.tare_kg ? parseFloat(w.tare_kg).toFixed(3) : '-'}</td>
                    <td style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{w.source}</td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      {canManage ? (
                        <PriceEditor weighing={w} onSaved={fetchWeighings} />
                      ) : (
                        <div style={{ fontWeight: 600 }}>€ {w.applied_price_per_kg ? Number(w.applied_price_per_kg).toFixed(2) : '0.00'}</div>
                      )}
                    </td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <span style={{ backgroundColor: badge.bg, color: badge.color, borderRadius: '999px', padding: '0.2rem 0.65rem', fontWeight: 600, fontSize: '0.8rem', whiteSpace: 'nowrap' }}>
                        {badge.label}
                      </span>
                      {w.is_validated && w.validated_by_username && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                          da {w.validated_by_username}
                        </div>
                      )}
                    </td>
                    {canManage && (
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          {st === 'unvalidated' && (
                            <button type="button" title="Valida" disabled={busy} onClick={() => handleValidate(w.id)}
                              style={{ border: '1px solid #c3e6cb', borderRadius: '6px', padding: '0.25rem 0.55rem', backgroundColor: '#d4edda', cursor: busy ? 'wait' : 'pointer', color: '#155724' }}>
                              <CheckCircle size={15} />
                            </button>
                          )}
                          {st === 'validated' && (!w.queue_ticket_id || w.queue_ticket_status !== 'queued') && (
                            <button type="button" title="Inserisci in coda" disabled={busy || (w.queue_ticket_status === 'queued' || (w.queue_ticket_id != null && undoBusyId === w.queue_ticket_id))} onClick={() => handleEnqueueWeighing(w.id)}
                              style={{ border: '1px solid #38a169', borderRadius: '6px', padding: '0.25rem 0.55rem', backgroundColor: '#d4edda', cursor: busy || (w.queue_ticket_id != null && undoBusyId === w.queue_ticket_id) ? 'wait' : 'pointer', color: '#1f7a25' }}>
                              Enqueue
                            </button>
                          )}
                          {w.queue_ticket_id && w.queue_ticket_status === 'queued' && (
                            <button type="button" title="Annulla inserimento in coda" disabled={busy || undoBusyId === w.queue_ticket_id} onClick={() => handleUndoQueueTicket(w.queue_ticket_id)}
                              style={{ border: '1px solid #f59e0b', borderRadius: '6px', padding: '0.25rem 0.55rem', backgroundColor: '#fef3c7', cursor: busy || undoBusyId === w.queue_ticket_id ? 'wait' : 'pointer', color: '#92400e' }}>
                              {undoBusyId === w.queue_ticket_id ? 'Annullando...' : `Annulla coda #${w.queue_ticket_number || w.queue_ticket_id}`}
                            </button>
                          )}
                          {st === 'validated' && (
                            <button type="button" title="Annulla validazione" disabled={busy} onClick={() => handleInvalidate(w.id)}
                              style={{ border: '1px solid #ffc107', borderRadius: '6px', padding: '0.25rem 0.55rem', backgroundColor: '#fff3cd', cursor: busy ? 'wait' : 'pointer', color: '#856404' }}>
                              <XCircle size={15} />
                            </button>
                          )}
                          <button type="button" title="Elimina" disabled={busy} onClick={() => handleDelete(w.id)}
                            style={{ border: '1px solid #c0572c', borderRadius: '6px', padding: '0.25rem 0.55rem', backgroundColor: '#c0572c', color: '#fff', cursor: busy ? 'wait' : 'pointer' }}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 9 : 8} style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-secondary)' }}>
                    Nessuna pesata trovata.
                  </td>
                </tr>
              )}
            </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
