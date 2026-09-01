import React, { useState, useEffect, useMemo } from 'react'
import { useNotificationContext } from '../notifications/NotificationProvider'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import PageSectionHeader from '../components/PageSectionHeader'
import TableShell from '../components/TableShell'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiFieldText,
  EuiFieldNumber,
  EuiFieldSearch,
  EuiSelect,
  EuiFormRow,
  EuiForm,
  EuiRadioGroup,
  EuiCheckbox,
  EuiBadge,
  EuiCallOut,
  EuiFlexGroup,
  EuiFlexItem,
  EuiText,
  EuiSpacer,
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
    <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
      <EuiFlexItem grow={false} css={{ width: 90 }}>
        <EuiFieldNumber compressed step={0.01} min={0} value={price} onChange={(e) => handlePriceChange(e.target.value)} />
      </EuiFlexItem>
      <EuiFlexItem grow={false} css={{ width: 100 }}>
        <EuiFieldNumber compressed step={0.01} min={0} value={total} onChange={(e) => handleTotalChange(e.target.value)} placeholder='Totale €' />
      </EuiFlexItem>
      <EuiFlexItem grow={false}>
        <EuiButton size="s" onClick={save} isLoading={saving}>Salva</EuiButton>
      </EuiFlexItem>
    </EuiFlexGroup>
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
          <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false}>
            <EuiFlexItem grow={false}>
              <EuiButton size="s" onClick={fetchWeighings} isLoading={loading}>Aggiorna</EuiButton>
            </EuiFlexItem>
            {canManage && (
              <EuiFlexItem grow={false}>
                <EuiButton size="s" fill iconType="plus" onClick={() => { setShowForm(!showForm); setFormError('') }}>
                  {showForm ? 'Chiudi form' : 'Pesata manuale'}
                </EuiButton>
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        )}
      />

      <EuiSpacer size="s" />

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

      <EuiSpacer size="m" />

      {showForm && canManage && (
        <>
          <EuiForm component="form" onSubmit={handleManualCreate}>
            <EuiText size="s"><strong>Inserimento pesata manuale</strong></EuiText>
            <EuiSpacer size="s" />
            <EuiFlexGroup wrap gutterSize="m">
              <EuiFlexItem css={{ minWidth: 320 }}>
                <EuiFormRow label="Cliente *">
                  <EuiSelect
                    value={form.customer_id}
                    onChange={(e) => setForm({ ...form, customer_id: e.target.value })}
                    hasNoInitialSelection={!form.customer_id}
                    options={customers.map((c) => ({ value: c.id, text: `${c.customer_number} - ${c.full_name}` }))}
                    required
                  />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Data e ora *">
                  <input type="datetime-local" value={form.occurred_at} required
                    onChange={(e) => setForm({ ...form, occurred_at: e.target.value })}
                    style={{ width: '100%', height: 40, borderRadius: 6, border: '1px solid #d3dae6', padding: '0 0.5rem' }} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Peso lordo (kg) *">
                  <EuiFieldNumber min={0.001} step={0.001} value={form.gross_kg}
                    onChange={(e) => setForm({ ...form, gross_kg: e.target.value })} placeholder="120.000" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: '100%' }}>
                <EuiFormRow label="Metodo di calcolo tara">
                  <EuiRadioGroup
                    options={[
                      { id: 'default', label: 'Calcola tara per cassoni' },
                      { id: 'manual', label: 'Inserisci tara manuale' },
                    ]}
                    idSelected={form.tare_mode}
                    onChange={(id) => setForm(id === 'default' ? { ...form, tare_mode: 'default', tare_override_enabled: false, tare_confirmed: false } : { ...form, tare_mode: 'manual' })}
                  />
                </EuiFormRow>
              </EuiFlexItem>
              {form.tare_mode === 'default' ? (
                <>
                  <EuiFlexItem css={{ minWidth: 220 }}>
                    <EuiFormRow label="Numero cassoni">
                      <EuiFieldNumber min={1} step={1} value={form.box_count}
                        onChange={(e) => setForm({ ...form, box_count: e.target.value })} placeholder="1" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 220 }}>
                    <EuiFormRow label="Tara calcolata (kg)">
                      <EuiFieldText value={computedTare.toFixed(3)} disabled />
                    </EuiFormRow>
                  </EuiFlexItem>
                </>
              ) : (
                <>
                  <EuiFlexItem css={{ minWidth: 220 }}>
                    <EuiFormRow label="Tara manuale (kg)">
                      <EuiFieldNumber min={0} step={0.001} value={form.tare_kg}
                        disabled={!form.tare_override_enabled}
                        onChange={(e) => setForm({ ...form, tare_kg: e.target.value })}
                        placeholder={settings.box_tare_kg.toFixed(3)} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem css={{ minWidth: 320 }}>
                    <EuiFormRow label="&nbsp;">
                      <EuiFlexGroup gutterSize="m" alignItems="center" responsive={false}>
                        <EuiFlexItem grow={false}>
                          <EuiButton size="s" onClick={() => setForm({ ...form, tare_override_enabled: !form.tare_override_enabled })}>
                            {form.tare_override_enabled ? 'Blocca modifica' : 'Sblocca tara manuale'}
                          </EuiButton>
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiCheckbox
                            id="tare_confirmed"
                            checked={form.tare_confirmed}
                            onChange={(e) => setForm({ ...form, tare_confirmed: e.target.checked })}
                            disabled={!form.tare_override_enabled}
                            label="Confermo la tara manuale"
                          />
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </EuiFormRow>
                  </EuiFlexItem>
                </>
              )}
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Peso netto stimato (kg)">
                  <EuiFieldText value={netPreview !== '' ? netPreview.toFixed(3) : ''} disabled />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem css={{ minWidth: 220 }}>
                <EuiFormRow label="Tipo movimento">
                  <EuiSelect
                    value={form.movement_type}
                    onChange={(e) => setForm({ ...form, movement_type: e.target.value })}
                    options={[
                      { value: '1', text: t('weighings.type_entry') },
                      { value: '2', text: t('weighings.type_exit') },
                    ]}
                  />
                </EuiFormRow>
              </EuiFlexItem>
              {formError && (
                <EuiFlexItem css={{ minWidth: '100%' }}>
                  <EuiCallOut color="danger" size="s" title={formError} />
                </EuiFlexItem>
              )}
              <EuiFlexItem css={{ minWidth: '100%' }}>
                <EuiFlexGroup gutterSize="s">
                  <EuiFlexItem grow={false}>
                    <EuiButton type="submit" fill isLoading={saving}>Registra pesata</EuiButton>
                  </EuiFlexItem>
                  <EuiFlexItem grow={false}>
                    <EuiButtonEmpty onClick={() => { setShowForm(false); setForm(emptyManual); setFormError('') }}>Annulla</EuiButtonEmpty>
                  </EuiFlexItem>
                </EuiFlexGroup>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiForm>
          <EuiSpacer size="l" />
        </>
      )}

      <EuiFlexGroup gutterSize="s" css={{ marginBottom: '0.5rem' }}>
        <EuiFlexItem grow={2}>
          <EuiFieldSearch placeholder="Filtro: codice cliente, nome, fonte" compressed
            value={searchText} onChange={(e) => { setSearchText(e.target.value); setPage(1) }} />
        </EuiFlexItem>
        <EuiFlexItem grow={1}>
          <EuiSelect
            compressed
            value={filterStatus}
            onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
            options={[
              { value: 'all', text: t('common.all_states') },
              { value: 'validated', text: t('weighings.filter_validated') },
              { value: 'unvalidated', text: t('weighings.filter_unvalidated') },
              { value: 'no_customer', text: t('weighings.filter_no_customer') },
            ]}
          />
        </EuiFlexItem>
      </EuiFlexGroup>

      <EuiFlexGroup gutterSize="s" justifyContent="flexEnd" alignItems="center" css={{ marginBottom: '0.5rem' }}>
        <EuiFlexItem grow={false}>
          <EuiSelect
            compressed
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1) }}
            options={[25, 50, 100, 150].map((size) => ({ value: size, text: String(size) }))}
          />
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButtonEmpty size="s" onClick={() => setPage((value) => Math.max(1, value - 1))} isDisabled={page <= 1}>Prev</EuiButtonEmpty>
        </EuiFlexItem>
        <EuiFlexItem grow={false}><EuiText size="s">Pagina {page}/{pageCount}</EuiText></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiButtonEmpty size="s" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} isDisabled={page >= pageCount}>Next</EuiButtonEmpty>
        </EuiFlexItem>
      </EuiFlexGroup>

      {actionError && (
        <>
          <EuiCallOut color="danger" title={actionError} />
          <EuiSpacer size="m" />
        </>
      )}
      {loading ? (
        <EuiText textAlign="center"><p>Caricamento...</p></EuiText>
      ) : (
        <TableShell>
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
                              <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false} css={{ marginTop: '0.35rem' }}>
                                <EuiFlexItem grow={false} css={{ minWidth: 220 }}>
                                  <EuiSelect
                                    compressed
                                    value={draftCustomerByWeighing[w.id] ?? w.customer?.id ?? ''}
                                    onChange={(e) => setDraftCustomerByWeighing((prev) => ({ ...prev, [w.id]: e.target.value }))}
                                    hasNoInitialSelection={!(draftCustomerByWeighing[w.id] ?? w.customer?.id)}
                                    options={customers.map((c) => ({ value: c.id, text: `${c.customer_number} - ${c.full_name}` }))}
                                  />
                                </EuiFlexItem>
                                <EuiFlexItem grow={false}>
                                  <EuiButton
                                    size="s"
                                    isDisabled={assignBusyId === w.id}
                                    isLoading={assignBusyId === w.id}
                                    onClick={() => handleAssignCustomer(w.id, draftCustomerByWeighing[w.id] ?? w.customer?.id)}
                                  >
                                    Aggiorna cliente
                                  </EuiButton>
                                </EuiFlexItem>
                              </EuiFlexGroup>
                            )}
                          </span>
                        )
                        : (
                          <div style={{ display: 'grid', gap: '0.35rem' }}>
                            <EuiText size="s" color="danger"><strong>{t('weighings.filter_no_customer')}</strong></EuiText>
                            {!w.is_validated && (
                              <EuiFlexGroup gutterSize="xs" alignItems="center" wrap responsive={false}>
                                <EuiFlexItem grow={false} css={{ minWidth: 220 }}>
                                  <EuiSelect
                                    compressed
                                    value={draftCustomerByWeighing[w.id] || ''}
                                    onChange={(e) => setDraftCustomerByWeighing((prev) => ({ ...prev, [w.id]: e.target.value }))}
                                    hasNoInitialSelection={!draftCustomerByWeighing[w.id]}
                                    options={customers.map((c) => ({ value: c.id, text: `${c.customer_number} - ${c.full_name}` }))}
                                  />
                                </EuiFlexItem>
                                <EuiFlexItem grow={false}>
                                  <EuiButton
                                    size="s"
                                    isDisabled={assignBusyId === w.id}
                                    isLoading={assignBusyId === w.id}
                                    onClick={() => handleAssignCustomer(w.id, draftCustomerByWeighing[w.id])}
                                  >
                                    Associa cliente
                                  </EuiButton>
                                </EuiFlexItem>
                                <EuiFlexItem grow={false}>
                                  <EuiButtonEmpty
                                    size="s"
                                    isDisabled={assignBusyId === w.id}
                                    onClick={() => handleQuickCreateAndAssign(w.id)}
                                  >
                                    Nuovo cliente rapido
                                  </EuiButtonEmpty>
                                </EuiFlexItem>
                              </EuiFlexGroup>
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
                      <EuiBadge color={badge.color}>{badge.label}</EuiBadge>
                      {w.is_validated && w.validated_by_username && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                          da {w.validated_by_username}
                        </div>
                      )}
                    </td>
                    {canManage && (
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <EuiFlexGroup gutterSize="xs" responsive={false}>
                          {st === 'unvalidated' && (
                            <EuiFlexItem grow={false}>
                              <EuiButtonIcon iconType="check" color="success" display="fill" title="Valida" aria-label="Valida" isDisabled={busy} onClick={() => handleValidate(w.id)} />
                            </EuiFlexItem>
                          )}
                          {st === 'validated' && (!w.queue_ticket_id || w.queue_ticket_status !== 'queued') && (
                            <EuiFlexItem grow={false}>
                              <EuiButton
                                size="s"
                                color="success"
                                title="Inserisci in coda"
                                isDisabled={busy || (w.queue_ticket_status === 'queued' || (w.queue_ticket_id != null && undoBusyId === w.queue_ticket_id))}
                                onClick={() => handleEnqueueWeighing(w.id)}
                              >
                                Enqueue
                              </EuiButton>
                            </EuiFlexItem>
                          )}
                          {w.queue_ticket_id && w.queue_ticket_status === 'queued' && (
                            <EuiFlexItem grow={false}>
                              <EuiButton
                                size="s"
                                color="warning"
                                title="Annulla inserimento in coda"
                                isDisabled={busy || undoBusyId === w.queue_ticket_id}
                                isLoading={undoBusyId === w.queue_ticket_id}
                                onClick={() => handleUndoQueueTicket(w.queue_ticket_id)}
                              >
                                {`Annulla coda #${w.queue_ticket_number || w.queue_ticket_id}`}
                              </EuiButton>
                            </EuiFlexItem>
                          )}
                          {st === 'validated' && (
                            <EuiFlexItem grow={false}>
                              <EuiButtonIcon iconType="cross" color="warning" display="fill" title="Annulla validazione" aria-label="Annulla validazione" isDisabled={busy} onClick={() => handleInvalidate(w.id)} />
                            </EuiFlexItem>
                          )}
                          <EuiFlexItem grow={false}>
                            <EuiButtonIcon iconType="trash" color="danger" display="fill" title="Elimina" aria-label="Elimina" isDisabled={busy} onClick={() => handleDelete(w.id)} />
                          </EuiFlexItem>
                        </EuiFlexGroup>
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
        </TableShell>
      )}
    </div>
  )
}
