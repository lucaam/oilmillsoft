import React, { useEffect, useMemo, useState } from 'react'
import { getApiConfig, getJsonHeaders } from '../config'
import { Plus, Trash2 } from 'lucide-react'

const emptyForm = {
  customer_number: '',
  full_name: '',
  tax_code: '',
  vat_number: '',
  phone: '',
  mobile: '',
  address: '',
  residence: '',
  city: '',
  province: '',
  comune_code: '',
  country_code: 'IT',
  birth_date: '',
  badge: '',
  conferitore: '',
  is_member: false,
}

function normalizeTaxCode(value) {
  return (value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function normalizeVat(value) {
  return (value || '').replace(/\D/g, '')
}

export default function CustomersPage({ user }) {
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState(emptyForm)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [communeOptions, setCommuneOptions] = useState([])
  const [provinceOptions, setProvinceOptions] = useState([])
  const [countryOptions, setCountryOptions] = useState([])

  const canManage = user?.role === 'admin' || user?.role === 'office'

  useEffect(() => {
    fetchCustomers()
  }, [])

  const citySuggestions = useMemo(() => {
    return Array.from(new Set(customers.map((c) => c.city).filter(Boolean))).slice(0, 200)
  }, [customers])

  const loadCommuneOptions = async (search = '') => {
    const query = (search || '').trim()
    if (query.length < 2) {
      setCommuneOptions([])
      return
    }
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/istat/communes/?search=${encodeURIComponent(query)}`, { credentials: 'include' })
      if (!response.ok) return
      const data = await response.json()
      setCommuneOptions(Array.isArray(data) ? data.slice(0, 10) : [])
    } catch (error) {
      console.error('Failed to load communes:', error)
    }
  }

  const fetchCustomers = async () => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/customers/`, {
        credentials: 'include',
      })
      const data = await response.json()
      setCustomers(Array.isArray(data) ? data : data.results || [])
    } catch (err) {
      console.error('Failed to load customers:', err)
    } finally {
      setLoading(false)
    }
  }

  const loadProvinceOptions = async (search = '') => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/istat/provinces/?search=${encodeURIComponent(search)}`, { credentials: 'include' })
      if (!response.ok) return
      const data = await response.json()
      setProvinceOptions(Array.isArray(data) ? data.slice(0, 20) : [])
    } catch (error) {
      console.error('Failed to load provinces:', error)
    }
  }

  const loadCountryOptions = async (search = '') => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/istat/countries/?search=${encodeURIComponent(search)}`, { credentials: 'include' })
      if (!response.ok) return
      const data = await response.json()
      setCountryOptions(Array.isArray(data) ? data.slice(0, 20) : [])
    } catch (error) {
      console.error('Failed to load countries:', error)
    }
  }

  const validateForm = () => {
    if (!formData.customer_number.trim()) return 'Numero cliente obbligatorio.'
    if (!formData.full_name.trim()) return 'Nome cliente obbligatorio.'

    const tax = normalizeTaxCode(formData.tax_code)
    const vat = normalizeVat(formData.vat_number)
    const province = (formData.province || '').trim().toUpperCase()
    const country = (formData.country_code || '').trim().toUpperCase()
    const comuneCode = (formData.comune_code || '').trim().toUpperCase()

    if (tax && tax.length !== 16) return 'Codice fiscale non valido: deve avere 16 caratteri alfanumerici.'
    if (vat && vat.length !== 11) return 'Partita IVA non valida: deve avere 11 cifre.'
    if (province && !/^[A-Z]{2,3}$/.test(province)) return 'Provincia non valida: usare codice ISTAT provincia (2-3 lettere).' 
    if (country && !/^[A-Z]{2}$/.test(country)) return 'Paese non valido: usare codice ISO a 2 lettere.'
    if (comuneCode && !/^[A-Z0-9]{3}$/.test(comuneCode)) return 'Codice comune non valido: usare 3 caratteri.'

    return ''
  }

  const handleAddCustomer = async (e) => {
    e.preventDefault()
    setFormError('')

    const validationError = validateForm()
    if (validationError) {
      setFormError(validationError)
      return
    }

    try {
      setSaving(true)
      const config = getApiConfig()
      const payload = {
        ...formData,
        tax_code: normalizeTaxCode(formData.tax_code),
        vat_number: normalizeVat(formData.vat_number),
        province: (formData.province || '').trim().toUpperCase(),
        country_code: (formData.country_code || '').trim().toUpperCase(),
        comune_code: (formData.comune_code || '').trim().toUpperCase(),
        conferitore: (formData.conferitore || '').trim().toUpperCase(),
      }

      const response = await fetch(`${config.api.base}/customers/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        setFormError(error?.detail || JSON.stringify(error) || 'Errore salvataggio cliente.')
        return
      }

      setFormData(emptyForm)
      setShowForm(false)
      await fetchCustomers()
    } catch (err) {
      setFormError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteCustomer = async (id) => {
    if (!confirm('Sei sicuro di voler eliminare questo cliente?')) return
    try {
      const config = getApiConfig()
      await fetch(`${config.api.base}/customers/${id}/`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      await fetchCustomers()
    } catch (err) {
      console.error('Failed to delete customer:', err)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.875rem', fontWeight: 'bold' }}>Clienti</h1>
        {canManage && (
          <button
            onClick={() => {
              setShowForm(!showForm)
              setFormError('')
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              backgroundColor: 'var(--color-terracotta)',
              color: 'white',
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <Plus size={20} /> Aggiungi Cliente Completo
          </button>
        )}
      </div>

      {showForm && canManage && (
        <form onSubmit={handleAddCustomer} style={{
          backgroundColor: 'var(--surface-panel)',
          padding: '1rem',
          borderRadius: '10px',
          border: '1px solid var(--border-soft)',
          marginBottom: '1.5rem',
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '0.65rem',
        }}>
          <input placeholder='Numero cliente *' value={formData.customer_number} onChange={(e) => setFormData({ ...formData, customer_number: e.target.value })} required />
          <input placeholder='Nome completo *' value={formData.full_name} onChange={(e) => setFormData({ ...formData, full_name: e.target.value })} required style={{ gridColumn: 'span 2' }} />
          <input type='date' value={formData.birth_date} onChange={(e) => setFormData({ ...formData, birth_date: e.target.value })} />

          <input placeholder='Codice fiscale' value={formData.tax_code} onChange={(e) => setFormData({ ...formData, tax_code: normalizeTaxCode(e.target.value) })} maxLength={16} />
          <input placeholder='Partita IVA' value={formData.vat_number} onChange={(e) => setFormData({ ...formData, vat_number: normalizeVat(e.target.value) })} maxLength={11} />
          <input placeholder='Telefono' value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} />
          <input placeholder='Cellulare' value={formData.mobile} onChange={(e) => setFormData({ ...formData, mobile: e.target.value })} />

          <input placeholder='Indirizzo' value={formData.address} onChange={(e) => setFormData({ ...formData, address: e.target.value })} style={{ gridColumn: 'span 2' }} />
          <input placeholder='Residenza' value={formData.residence} onChange={(e) => setFormData({ ...formData, residence: e.target.value })} />
          <input
            list='city-options'
            placeholder="Comune / Citta'"
            value={formData.city}
            onChange={(e) => {
              const next = e.target.value
              setFormData({ ...formData, city: next })
              loadCommuneOptions(next)
            }}
          />
          <datalist id='city-options'>
            {citySuggestions.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>

          {communeOptions.length > 0 && (
            <div style={{ gridColumn: '1 / -1', border: '1px solid var(--border-soft)', borderRadius: '8px', padding: '0.5rem', backgroundColor: '#fffaf0' }}>
              <div style={{ marginBottom: '0.4rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Suggerimenti comuni ISTAT:</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {communeOptions.map((item) => (
                  <button
                    type='button'
                    key={`${item.code}-${item.name}`}
                    onClick={() => {
                      setFormData({
                        ...formData,
                        city: item.name,
                        province: item.province,
                        comune_code: item.code,
                      })
                      setCommuneOptions([])
                      loadProvinceOptions(item.province)
                    }}
                    style={{
                      border: '1px solid var(--border-soft)',
                      borderRadius: '999px',
                      padding: '0.25rem 0.6rem',
                      backgroundColor: 'var(--surface-panel)',
                      cursor: 'pointer',
                    }}
                  >
                    {item.name} ({item.province}) [{item.code}]
                  </button>
                ))}
              </div>
            </div>
          )}

          <input
            list='province-options'
            placeholder='Provincia ISTAT (es. MI)'
            value={formData.province}
            onFocus={() => loadProvinceOptions(formData.province)}
            onChange={(e) => {
              const next = e.target.value.toUpperCase()
              setFormData({ ...formData, province: next })
              loadProvinceOptions(next)
            }}
          />
          <datalist id='province-options'>
            {provinceOptions.map((item) => (
              <option key={item.code} value={item.code}>{item.name}</option>
            ))}
          </datalist>

          <input placeholder='Codice comune (3 char)' value={formData.comune_code} maxLength={3} onChange={(e) => setFormData({ ...formData, comune_code: e.target.value.toUpperCase() })} />

          <input
            list='country-options'
            placeholder='Paese ISTAT ISO2 (es. IT)'
            value={formData.country_code}
            onFocus={() => loadCountryOptions(formData.country_code)}
            onChange={(e) => {
              const next = e.target.value.toUpperCase()
              setFormData({ ...formData, country_code: next })
              loadCountryOptions(next)
            }}
          />
          <datalist id='country-options'>
            {countryOptions.map((item) => (
              <option key={item.code} value={item.code}>{item.name}</option>
            ))}
          </datalist>

          <input placeholder='Badge' value={formData.badge} onChange={(e) => setFormData({ ...formData, badge: e.target.value })} />
          <input placeholder='Conferitore (S/N/Y)' value={formData.conferitore} maxLength={1} onChange={(e) => setFormData({ ...formData, conferitore: e.target.value.toUpperCase() })} />

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', gridColumn: 'span 2' }}>
            <input type='checkbox' checked={formData.is_member} onChange={(e) => setFormData({ ...formData, is_member: e.target.checked })} />
            Socio
          </label>

          {formError && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--color-terracotta)', fontWeight: 600 }}>{formError}</div>
          )}

          <button
            type='submit'
            disabled={saving}
            style={{
              gridColumn: '1 / -1',
              backgroundColor: 'var(--color-terracotta)',
              color: 'white',
              padding: '0.6rem',
              borderRadius: '8px',
              border: 'none',
              cursor: saving ? 'wait' : 'pointer',
            }}
          >
            {saving ? 'Salvataggio...' : 'Salva cliente'}
          </button>
        </form>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', paddingTop: '3rem' }}>Caricamento...</div>
      ) : (
        <div style={{
          backgroundColor: 'var(--surface-panel)',
          borderRadius: '8px',
          border: '1px solid var(--border-soft)',
          overflow: 'hidden',
        }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: 'var(--surface-strong)', borderBottom: '1px solid var(--border-soft)' }}>
              <tr>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Numero</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Nome</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>CF/P.IVA</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Comune/Prov.</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Telefono</th>
                {canManage && <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Azioni</th>}
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id} style={{ borderTop: '1px solid var(--border-soft)' }}>
                  <td style={{ padding: '0.75rem 1rem' }}>{customer.customer_number}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{customer.full_name}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{customer.tax_code || customer.vat_number || '-'}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{[customer.city, customer.province].filter(Boolean).join(' ') || '-'}</td>
                  <td style={{ padding: '0.75rem 1rem' }}>{customer.phone || customer.mobile || '-'}</td>
                  {canManage && (
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <button onClick={() => handleDeleteCustomer(customer.id)} style={{ color: '#dc2626', cursor: 'pointer', border: 'none', background: 'none' }}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
