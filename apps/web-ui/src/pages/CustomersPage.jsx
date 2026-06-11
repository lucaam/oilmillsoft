import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import { Plus, Trash2 } from 'lucide-react'

// ─── helpers ───────────────────────────────────────────────────────────────

function normalizeTaxCode(v) { return (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '') }
function normalizeVat(v)     { return (v || '').replace(/\D/g, '') }

const STREET_TYPES = ['Via', 'Viale', 'Piazza', 'Corso', 'Largo', 'Vicolo', 'Lungomare',
  'Localita', 'Contrada', 'Frazione', 'Strada', 'Borgo', 'Rione', 'Altro']

const emptyForm = {
  customer_number: '',
  first_name: '', middle_name: '', last_name: '',
  birth_date: '', email: '',
  tax_code: '', vat_number: '',
  phone: '', mobile: '',
  street_type: 'Via', street_name: '', street_number: '', street_snc: false,
  residence: '',
  city: '', province: '', comune_code: '', country_code: 'IT',
  badge: '', conferitore: '', is_member: false,
}

// ─── per-field validation ──────────────────────────────────────────────────

function fieldErrors(f) {
  const e = {}
  if (!f.last_name.trim())  e.last_name  = 'Cognome / Ragione sociale obbligatorio'
  if (!f.first_name.trim()) e.first_name = 'Nome obbligatorio'
  const tax = normalizeTaxCode(f.tax_code)
  const vat = normalizeVat(f.vat_number)
  if (!tax && !vat)          e._fiscal   = 'Inserire almeno Codice Fiscale o Partita IVA'
  if (tax && tax.length !== 16) e.tax_code = 'Deve essere di 16 caratteri alfanumerici'
  if (vat && vat.length !== 11) e.vat_number = 'Deve essere di 11 cifre numeriche'
  if (!f.phone.trim() && !f.mobile.trim()) e._phone = 'Inserire almeno telefono o cellulare'
  if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = 'Email non valida'
  if (f.province && !/^[A-Z]{2,3}$/.test(f.province.toUpperCase())) e.province = '2-3 lettere maiuscole, es. MI'
  if (f.country_code && !/^[A-Z]{2}$/.test(f.country_code.toUpperCase())) e.country_code = '2 lettere ISO, es. IT'
  if (f.comune_code && !/^[A-Z0-9]{3}$/.test(f.comune_code.toUpperCase())) e.comune_code = '3 caratteri alfanumerici'
  if (f.conferitore && !['S','N','Y'].includes(f.conferitore.toUpperCase())) e.conferitore = 'Valori: S, N, Y'
  return e
}

// ─── FieldRow ──────────────────────────────────────────────────────────────

function FieldRow({ label, required, error, hint, children, span = 1 }) {
  return (
    <div style={{ gridColumn: `span ${span}`, display: 'grid', gap: '0.2rem' }}>
      <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
        {label}{required && <span style={{ color: 'var(--color-terracotta)', marginLeft: '0.25rem' }}>*</span>}
      </label>
      {children}
      {error
        ? <span style={{ fontSize: '0.74rem', color: 'var(--color-terracotta)', fontWeight: 600 }}>{error}</span>
        : hint && <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{hint}</span>}
    </div>
  )
}

function SectionTitle({ children }) {
  return (
    <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border-soft)', paddingTop: '0.6rem', marginTop: '0.1rem' }}>
      <strong style={{ fontSize: '0.95rem', color: 'var(--text-secondary)' }}>{children}</strong>
    </div>
  )
}

// ─── main component ────────────────────────────────────────────────────────

export default function CustomersPage({ user }) {
  const [customers, setCustomers]                 = useState([])
  const [selectedCustomers, setSelectedCustomers] = useState([])
  const [loading, setLoading]                     = useState(true)
  const [showForm, setShowForm]                   = useState(false)
  const [formData, setFormData]                   = useState(emptyForm)
  const [touched, setTouched]                     = useState({})
  const [saving, setSaving]                       = useState(false)
  const [formSubmitError, setFormSubmitError]     = useState('')
  const [nextCustomerNumber, setNextCustomerNumber] = useState('')
  const [communeOptions, setCommuneOptions]       = useState([])
  const [searchText, setSearchText]               = useState('')
  const [filterProvince, setFilterProvince]       = useState('')
  const [filterMember, setFilterMember]           = useState('all')

  const config    = getApiConfig()
  const canManage = user?.role === 'admin' || user?.role === 'office'
  const errors    = useMemo(() => fieldErrors(formData), [formData])

  const touch = (key) => setTouched((t) => ({ ...t, [key]: true }))
  const err   = (key) => touched[key] ? errors[key] : undefined
  const set   = (key, val) => setFormData((d) => ({ ...d, [key]: val }))

  // fetches
  useEffect(() => { fetchCustomers(); fetchNextCustomerNumber() }, [])

  const fetchCustomers = async () => {
    try {
      const r = await fetch(`${config.api.base}/customers/`, { credentials: 'include' })
      const d = await r.json()
      setCustomers(Array.isArray(d) ? d : d.results || [])
    } catch (e) { console.error(e) } finally { setLoading(false) }
  }

  const fetchNextCustomerNumber = async () => {
    try {
      const r = await fetch(`${config.api.base}/customers/next-number/`, { credentials: 'include' })
      if (!r.ok) return
      const d = await r.json()
      setNextCustomerNumber(String(d?.next_customer_number || ''))
    } catch (e) { console.error(e) }
  }

  const loadCommuneOptions = async (search = '') => {
    if ((search || '').trim().length < 2) { setCommuneOptions([]); return }
    try {
      const r = await fetch(`${config.api.base}/istat/communes/?search=${encodeURIComponent(search)}`, { credentials: 'include' })
      if (!r.ok) return
      const d = await r.json()
      setCommuneOptions(Array.isArray(d) ? d.slice(0, 10) : [])
    } catch (e) { console.error(e) }
  }

  // filtered list
  const filteredCustomers = useMemo(() => {
    const txt = searchText.trim().toLowerCase()
    return customers.filter((c) => {
      const matchText = !txt || [c.customer_number, c.full_name, c.tax_code, c.vat_number,
        c.phone, c.mobile, c.city, c.province, c.badge, c.email].filter(Boolean).join(' ').toLowerCase().includes(txt)
      const matchProv = !filterProvince || (c.province || '').toUpperCase() === filterProvince.toUpperCase()
      const matchMem  = filterMember === 'all' || (filterMember === 'member' ? c.is_member : !c.is_member)
      return matchText && matchProv && matchMem
    })
  }, [customers, searchText, filterProvince, filterMember])

  // save
  const handleAddCustomer = async (e) => {
    e.preventDefault()
    const allKeys = [...Object.keys(emptyForm), '_fiscal', '_phone']
    setTouched(Object.fromEntries(allKeys.map((k) => [k, true])))
    if (Object.keys(errors).length) {
      setFormSubmitError('Correggi i campi evidenziati prima di salvare.')
      return
    }
    setFormSubmitError('')
    try {
      setSaving(true)
      const streetNum = formData.street_snc ? 'SNC' : formData.street_number.trim()
      const address   = [formData.street_type, formData.street_name, streetNum].filter(Boolean).join(' ')
      const full_name = [formData.first_name.trim(), formData.middle_name.trim(), formData.last_name.trim()].filter(Boolean).join(' ')
      const payload = {
        full_name,
        birth_date:   formData.birth_date || null,
        email:        formData.email.trim(),
        tax_code:     normalizeTaxCode(formData.tax_code),
        vat_number:   normalizeVat(formData.vat_number),
        phone:        formData.phone.trim(),
        mobile:       formData.mobile.trim(),
        address,
        residence:    formData.residence.trim(),
        city:         formData.city.trim(),
        province:     formData.province.trim().toUpperCase(),
        comune_code:  formData.comune_code.trim().toUpperCase(),
        country_code: formData.country_code.trim().toUpperCase() || 'IT',
        badge:        formData.badge.trim(),
        conferitore:  formData.conferitore.trim().toUpperCase(),
        is_member:    formData.is_member,
      }
      if (formData.customer_number.trim()) payload.customer_number = formData.customer_number.trim()

      const r = await fetch(`${config.api.base}/customers/`, {
        method: 'POST', credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })
      if (!r.ok) {
        const errData = await r.json().catch(() => ({}))
        setFormSubmitError(errData?.detail || JSON.stringify(errData) || 'Errore salvataggio.')
        return
      }
      setFormData(emptyForm); setTouched({}); setShowForm(false); setSelectedCustomers([])
      await fetchCustomers(); await fetchNextCustomerNumber()
    } catch (e) { setFormSubmitError(e.message) } finally { setSaving(false) }
  }

  const handleDeleteCustomer = async (id) => {
    if (!confirm('Eliminare questo cliente?')) return
    try {
      await fetch(`${config.api.base}/customers/${id}/`, {
        method: 'DELETE', credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      await fetchCustomers(); await fetchNextCustomerNumber()
    } catch (e) { console.error(e) }
  }

  const deleteSelectedCustomers = async () => {
    if (!selectedCustomers.length) return
    if (!confirm(`Eliminare ${selectedCustomers.length} clienti selezionati?`)) return
    try {
      await Promise.all(selectedCustomers.map((id) =>
        fetch(`${config.api.base}/customers/${id}/`, {
          method: 'DELETE', credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
        })
      ))
      setSelectedCustomers([]); await fetchCustomers(); await fetchNextCustomerNumber()
    } catch (e) { console.error(e) }
  }

  const toggleSelected = (id) => setSelectedCustomers((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id])
  const toggleSelectAll = () => {
    const ids = filteredCustomers.map((c) => c.id)
    const allSel = ids.length > 0 && ids.every((id) => selectedCustomers.includes(id))
    setSelectedCustomers((p) => allSel ? p.filter((id) => !ids.includes(id)) : Array.from(new Set([...p, ...ids])))
  }

  const applyCommune = (item) => {
    setFormData((d) => ({ ...d, city: item.name, province: item.province, comune_code: item.code }))
    setTouched((t) => ({ ...t, city: true, province: true, comune_code: true }))
    setCommuneOptions([])
  }

  // ─── render ───────────────────────────────────────────────────────────────

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Clienti</h1>
        {canManage && (
          <button onClick={() => { setShowForm(!showForm); setTouched({}); setFormSubmitError('') }}
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', backgroundColor: 'var(--color-terracotta)', color: '#fff', padding: '0.5rem 1rem', borderRadius: '8px', border: 'none', cursor: 'pointer' }}>
            <Plus size={18} /> {showForm ? 'Chiudi form' : 'Nuovo cliente'}
          </button>
        )}
      </div>

      {/* ── creation form ── */}
      {showForm && canManage && (
        <form onSubmit={handleAddCustomer} style={{
          backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)',
          borderRadius: '12px', padding: '1.25rem', marginBottom: '1.5rem',
          display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.85rem 1rem',
        }}>
          <strong style={{ gridColumn: '1 / -1', fontSize: '1.05rem' }}>Nuovo cliente</strong>

          <FieldRow label="Numero cliente" hint={`Vuoto = auto (prossimo: ${nextCustomerNumber || '...'})`}>
            <input value={formData.customer_number} inputMode="numeric"
              onChange={(e) => set('customer_number', e.target.value.replace(/\D/g, ''))}
              placeholder={`Es. ${nextCustomerNumber || '1'}`} />
          </FieldRow>
          <FieldRow label="Cognome / Ragione sociale" required error={err('last_name')}>
            <input value={formData.last_name} onBlur={() => touch('last_name')}
              onChange={(e) => set('last_name', e.target.value)} placeholder="Rossi" />
          </FieldRow>
          <FieldRow label="Nome" required error={err('first_name')}>
            <input value={formData.first_name} onBlur={() => touch('first_name')}
              onChange={(e) => set('first_name', e.target.value)} placeholder="Mario" />
          </FieldRow>
          <FieldRow label="Secondo nome" hint="Opzionale">
            <input value={formData.middle_name} onChange={(e) => set('middle_name', e.target.value)} placeholder="Carlo" />
          </FieldRow>
          <FieldRow label="Data di nascita" hint="Opzionale">
            <input type="date" value={formData.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
          </FieldRow>

          <SectionTitle>Dati fiscali (almeno uno)</SectionTitle>

          <FieldRow label="Codice fiscale" hint="16 char alfanumerici" error={err('tax_code') || (touched._fiscal ? errors._fiscal : undefined)}>
            <input value={formData.tax_code} maxLength={16} onBlur={() => { touch('tax_code'); touch('_fiscal') }}
              onChange={(e) => set('tax_code', normalizeTaxCode(e.target.value))} placeholder="RSSMRA80A01H501U" />
          </FieldRow>
          <FieldRow label="Partita IVA" hint="11 cifre" error={err('vat_number')}>
            <input value={formData.vat_number} maxLength={11} onBlur={() => { touch('vat_number'); touch('_fiscal') }}
              onChange={(e) => set('vat_number', normalizeVat(e.target.value))} placeholder="01234567890" />
          </FieldRow>

          <SectionTitle>Contatti (almeno uno tra telefono e cellulare)</SectionTitle>

          <FieldRow label="Telefono" error={touched._phone ? errors._phone : undefined} hint="Es. 02 1234567">
            <input value={formData.phone} onBlur={() => touch('_phone')}
              onChange={(e) => set('phone', e.target.value)} placeholder="+39 02 1234567" />
          </FieldRow>
          <FieldRow label="Cellulare">
            <input value={formData.mobile} onBlur={() => touch('_phone')}
              onChange={(e) => set('mobile', e.target.value)} placeholder="+39 333 1234567" />
          </FieldRow>
          <FieldRow label="Email" error={err('email')} hint="Opzionale" span={2}>
            <input type="email" value={formData.email} onBlur={() => touch('email')}
              onChange={(e) => set('email', e.target.value)} placeholder="mario.rossi@email.it" />
          </FieldRow>

          <SectionTitle>Indirizzo postale</SectionTitle>

          <FieldRow label="Toponimo">
            <select value={formData.street_type} onChange={(e) => set('street_type', e.target.value)}>
              {STREET_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </FieldRow>
          <FieldRow label="Nome via / strada" span={2}>
            <input value={formData.street_name} onChange={(e) => set('street_name', e.target.value)} placeholder="Garibaldi" />
          </FieldRow>
          <FieldRow label="Numero civico" hint={formData.street_snc ? 'SNC attivo' : 'Es. 12 oppure 12/A'}>
            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              <input value={formData.street_snc ? '' : formData.street_number} disabled={formData.street_snc}
                onChange={(e) => set('street_number', e.target.value)} placeholder="12" style={{ flex: 1 }} />
              <label style={{ display: 'flex', gap: '0.3rem', alignItems: 'center', fontSize: '0.84rem', whiteSpace: 'nowrap', cursor: 'pointer' }}>
                <input type="checkbox" checked={formData.street_snc} onChange={(e) => set('street_snc', e.target.checked)} />
                SNC
              </label>
            </div>
          </FieldRow>
          <FieldRow label="Residenza anagrafica" hint="Se diversa dall'indirizzo postale" span={2}>
            <input value={formData.residence} onChange={(e) => set('residence', e.target.value)}
              placeholder="Via Roma 1, 00100 Roma" />
          </FieldRow>

          <SectionTitle>Comune / ISTAT — si compila automaticamente dal comune</SectionTitle>

          <FieldRow label="Comune / Città" span={2} hint="Digita per suggerimenti ISTAT automatici">
            <input value={formData.city}
              onChange={(e) => { set('city', e.target.value); loadCommuneOptions(e.target.value) }}
              placeholder="Roma, Milano..." />
            {communeOptions.length > 0 && (
              <div style={{ marginTop: '0.3rem', display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {communeOptions.map((item) => (
                  <button type="button" key={item.code} onClick={() => applyCommune(item)}
                    style={{ border: '1px solid var(--border-soft)', borderRadius: '999px', padding: '0.18rem 0.6rem', backgroundColor: 'var(--surface-panel)', cursor: 'pointer', fontSize: '0.8rem' }}>
                    {item.name} ({item.province}) [{item.code}]
                  </button>
                ))}
              </div>
            )}
          </FieldRow>
          <FieldRow label="Provincia ISTAT" error={err('province')} hint="Autofill da comune (read-only)">
            <input value={formData.province} readOnly style={{ backgroundColor: '#f5ede0', cursor: 'default' }} placeholder="MI" />
          </FieldRow>
          <FieldRow label="Codice comune" error={err('comune_code')} hint="Autofill da comune (read-only)">
            <input value={formData.comune_code} readOnly style={{ backgroundColor: '#f5ede0', cursor: 'default' }} placeholder="F205" />
          </FieldRow>
          <FieldRow label="Paese ISO" error={err('country_code')} hint="Autofill da comune — default IT">
            <input value={formData.country_code} readOnly style={{ backgroundColor: '#f5ede0', cursor: 'default' }} placeholder="IT" />
          </FieldRow>

          <SectionTitle>Dati aggiuntivi</SectionTitle>

          <FieldRow label="Badge">
            <input value={formData.badge} onChange={(e) => set('badge', e.target.value)} />
          </FieldRow>
          <FieldRow label="Conferitore" hint="S / N / Y" error={err('conferitore')}>
            <input value={formData.conferitore} maxLength={1} onBlur={() => touch('conferitore')}
              onChange={(e) => set('conferitore', e.target.value.toUpperCase())} placeholder="S" />
          </FieldRow>
          <FieldRow label="Socio">
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', height: '38px', cursor: 'pointer' }}>
              <input type="checkbox" checked={formData.is_member} onChange={(e) => set('is_member', e.target.checked)} />
              Socio
            </label>
          </FieldRow>

          {formSubmitError && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--color-terracotta)', fontWeight: 600, fontSize: '0.9rem' }}>{formSubmitError}</div>
          )}

          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.75rem' }}>
            <button type="submit" disabled={saving}
              style={{ backgroundColor: 'var(--color-terracotta)', color: '#fff', padding: '0.6rem 1.5rem', borderRadius: '8px', border: 'none', cursor: saving ? 'wait' : 'pointer', fontWeight: 700 }}>
              {saving ? 'Salvataggio...' : 'Salva cliente'}
            </button>
            <button type="button" onClick={() => { setShowForm(false); setFormData(emptyForm); setTouched({}) }}
              style={{ backgroundColor: 'var(--surface-bg)', padding: '0.6rem 1rem', borderRadius: '8px', border: '1px solid var(--border-soft)', cursor: 'pointer' }}>
              Annulla
            </button>
          </div>
        </form>
      )}

      {/* ── filters ── */}
      <div style={{ backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '10px', padding: '0.85rem 1rem', marginBottom: '1rem', display: 'grid', gap: '0.75rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: '0.75rem' }}>
          <input placeholder="Filtro: codice, nome, CF, P.IVA, telefono, email, città"
            value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          <input placeholder="Prov. es. MI" value={filterProvince} maxLength={3}
            onChange={(e) => setFilterProvince(e.target.value.toUpperCase())} />
          <select value={filterMember} onChange={(e) => setFilterMember(e.target.value)}>
            <option value="all">Soci e non soci</option>
            <option value="member">Solo soci</option>
            <option value="non_member">Solo non soci</option>
          </select>
          <button type="button" onClick={() => { setSearchText(''); setFilterProvince(''); setFilterMember('all') }}
            style={{ border: '1px solid var(--border-soft)', borderRadius: '8px', backgroundColor: 'var(--surface-bg)', cursor: 'pointer', padding: '0.5rem 0.75rem' }}>
            Reset
          </button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
          <div>Filtrati: <strong style={{ color: 'var(--text-primary)' }}>{filteredCustomers.length}</strong> / {customers.length}</div>
          {canManage && (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" onClick={toggleSelectAll}
                style={{ border: '1px solid var(--border-soft)', borderRadius: '8px', backgroundColor: 'var(--surface-bg)', cursor: 'pointer', padding: '0.4rem 0.75rem' }}>
                Seleziona visibili
              </button>
              <button type="button" disabled={!selectedCustomers.length} onClick={deleteSelectedCustomers}
                style={{ border: '1px solid #c0572c', borderRadius: '8px', backgroundColor: selectedCustomers.length ? '#c0572c' : '#efd8c1', color: '#fff', cursor: selectedCustomers.length ? 'pointer' : 'not-allowed', padding: '0.4rem 0.75rem' }}>
                Elimina selezionati ({selectedCustomers.length})
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── table ── */}
      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{ backgroundColor: 'var(--surface-panel)', borderRadius: '10px', border: '1px solid var(--border-soft)', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: 'var(--surface-strong)', borderBottom: '1px solid var(--border-soft)' }}>
              <tr>
                {canManage && <th style={{ padding: '0.75rem 1rem', width: '40px' }}></th>}
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Numero</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Nome</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>CF / P.IVA</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Comune / Prov.</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Telefono</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Email</th>
                {canManage && <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Azioni</th>}
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.map((c) => (
                <tr key={c.id} style={{ borderTop: '1px solid var(--border-soft)' }}>
                  {canManage && (
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <input type="checkbox" checked={selectedCustomers.includes(c.id)} onChange={() => toggleSelected(c.id)} />
                    </td>
                  )}
                  <td style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{c.customer_number}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{c.full_name}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{c.tax_code || c.vat_number || '-'}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{[c.city, c.province].filter(Boolean).join(' ') || '-'}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{c.phone || c.mobile || '-'}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{c.email || '-'}</td>
                  {canManage && (
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <button onClick={() => handleDeleteCustomer(c.id)}
                        style={{ color: '#c0572c', cursor: 'pointer', border: 'none', background: 'none' }}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 8 : 6} style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-secondary)' }}>
                    Nessun cliente trovato.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

