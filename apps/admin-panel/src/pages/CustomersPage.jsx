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

const FIELD_RULES = [
  { key: 'customer_number', label: 'Numero cliente', required: true, note: 'Autogenerato dal sistema se lasciato vuoto (intero incrementale).' },
  { key: 'full_name', label: 'Nome completo / Ragione sociale', required: true, note: 'Massimo 200 caratteri.' },
  { key: 'tax_code', label: 'Codice fiscale', required: false, note: '16 caratteri alfanumerici (A-Z, 0-9).' },
  { key: 'vat_number', label: 'Partita IVA', required: false, note: '11 cifre numeriche.' },
  { key: 'province', label: 'Provincia ISTAT', required: false, note: 'Codice 2-3 lettere maiuscole, es. MI.' },
  { key: 'comune_code', label: 'Codice comune', required: false, note: '3 caratteri (codice ISTAT comune).' },
  { key: 'country_code', label: 'Paese ISO2', required: false, note: '2 lettere, default IT.' },
  { key: 'conferitore', label: 'Conferitore', required: false, note: 'Valori ammessi: S, N, Y.' },
]

function normalizeTaxCode(value) {
  return (value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

function normalizeVat(value) {
  return (value || '').replace(/\D/g, '')
}

export default function CustomersPage({ user }) {
  const [customers, setCustomers] = useState([])
  const [selectedCustomers, setSelectedCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState(emptyForm)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [nextCustomerNumber, setNextCustomerNumber] = useState('')
  const [communeOptions, setCommuneOptions] = useState([])
  const [provinceOptions, setProvinceOptions] = useState([])
  const [countryOptions, setCountryOptions] = useState([])
  const [searchText, setSearchText] = useState('')
  const [filterProvince, setFilterProvince] = useState('')
  const [filterMember, setFilterMember] = useState('all')

  const canManage = user?.role === 'admin' || user?.role === 'office'

  useEffect(() => {
    fetchCustomers()
    fetchNextCustomerNumber()
  }, [])

  const citySuggestions = useMemo(() => {
    return Array.from(new Set(customers.map((c) => c.city).filter(Boolean))).slice(0, 200)
  }, [customers])

  const filteredCustomers = useMemo(() => {
    const text = searchText.trim().toLowerCase()
    return customers.filter((customer) => {
      const matchText = !text || [
        customer.customer_number,
        customer.full_name,
        customer.tax_code,
        customer.vat_number,
        customer.phone,
        customer.mobile,
        customer.city,
        customer.province,
        customer.badge,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(text)

      const matchProvince = !filterProvince || (customer.province || '').toUpperCase() === filterProvince.toUpperCase()
      const matchMember =
        filterMember === 'all' ||
        (filterMember === 'member' && customer.is_member) ||
        (filterMember === 'non_member' && !customer.is_member)

      return matchText && matchProvince && matchMember
    })
  }, [customers, searchText, filterProvince, filterMember])

  const fetchNextCustomerNumber = async () => {
    try {
      const config = getApiConfig()
      const response = await fetch(`${config.api.base}/customers/next-number/`, {
        credentials: 'include',
      })
      if (!response.ok) return
      const data = await response.json()
      setNextCustomerNumber(String(data?.next_customer_number || ''))
    } catch (err) {
      console.error('Failed to load next customer number:', err)
    }
  }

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
        customer_number: formData.customer_number.trim(),
        tax_code: normalizeTaxCode(formData.tax_code),
        vat_number: normalizeVat(formData.vat_number),
        province: (formData.province || '').trim().toUpperCase(),
        country_code: (formData.country_code || '').trim().toUpperCase(),
        comune_code: (formData.comune_code || '').trim().toUpperCase(),
        conferitore: (formData.conferitore || '').trim().toUpperCase(),
      }

      if (!payload.customer_number) {
        delete payload.customer_number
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
      setSelectedCustomers([])
      await fetchCustomers()
      await fetchNextCustomerNumber()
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
      await fetchNextCustomerNumber()
    } catch (err) {
      console.error('Failed to delete customer:', err)
    }
  }

  const toggleSelected = (id) => {
    setSelectedCustomers((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredCustomers.map((c) => c.id)
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedCustomers.includes(id))
    if (allSelected) {
      setSelectedCustomers((prev) => prev.filter((id) => !visibleIds.includes(id)))
      return
    }
    setSelectedCustomers((prev) => Array.from(new Set([...prev, ...visibleIds])))
  }

  const deleteSelectedCustomers = async () => {
    if (selectedCustomers.length === 0) return
    if (!confirm(`Eliminare ${selectedCustomers.length} clienti selezionati?`)) return

    try {
      const config = getApiConfig()
      await Promise.all(
        selectedCustomers.map((id) =>
          fetch(`${config.api.base}/customers/${id}/`, {
            method: 'DELETE',
            credentials: 'include',
            headers: getJsonHeaders({ includeCsrf: true }),
          })
        )
      )
      setSelectedCustomers([])
      await fetchCustomers()
      await fetchNextCustomerNumber()
    } catch (err) {
      console.error('Failed to delete selected customers:', err)
    }
  }

  const clearFilters = () => {
    setSearchText('')
    setFilterProvince('')
    setFilterMember('all')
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

      <div style={{
        backgroundColor: 'var(--surface-panel)',
        border: '1px solid var(--border-soft)',
        borderRadius: '10px',
        padding: '0.9rem 1rem',
        marginBottom: '1rem',
      }}>
        <h2 style={{ fontSize: '1rem', marginBottom: '0.65rem' }}>Regole campi e obbligatorieta'</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.55rem 0.9rem', fontSize: '0.88rem' }}>
          {FIELD_RULES.map((rule) => (
            <div key={rule.key}>
              <strong>{rule.label}</strong> {rule.required ? '(Obbligatorio)' : '(Opzionale)'} - {rule.note}
            </div>
          ))}
        </div>
      </div>

      <div style={{
        backgroundColor: 'var(--surface-panel)',
        border: '1px solid var(--border-soft)',
        borderRadius: '10px',
        padding: '0.9rem 1rem',
        marginBottom: '1rem',
        display: 'grid',
        gap: '0.75rem',
      }}>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr auto', gap: '0.75rem' }}>
          <input
            placeholder='Filtro libero: codice, nome, CF, P.IVA, telefono, citta, badge'
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <input
            placeholder='Filtro provincia (es. MI)'
            value={filterProvince}
            onChange={(e) => setFilterProvince(e.target.value.toUpperCase())}
            maxLength={3}
          />
          <select value={filterMember} onChange={(e) => setFilterMember(e.target.value)}>
            <option value='all'>Soci e non soci</option>
            <option value='member'>Solo soci</option>
            <option value='non_member'>Solo non soci</option>
          </select>
          <button
            type='button'
            onClick={clearFilters}
            style={{
              border: '1px solid var(--border-soft)',
              borderRadius: '8px',
              backgroundColor: 'var(--surface-bg)',
              cursor: 'pointer',
              padding: '0.5rem 0.75rem',
            }}
          >
            Reset filtri
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
          <div>
            Totale filtrati: <strong style={{ color: 'var(--text-primary)' }}>{filteredCustomers.length}</strong>
            {' '}su {customers.length} clienti
          </div>
          {canManage && (
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type='button'
                onClick={toggleSelectAllVisible}
                style={{
                  border: '1px solid var(--border-soft)',
                  borderRadius: '8px',
                  backgroundColor: 'var(--surface-bg)',
                  cursor: 'pointer',
                  padding: '0.45rem 0.75rem',
                }}
              >
                Seleziona visibili
              </button>
              <button
                type='button'
                onClick={deleteSelectedCustomers}
                disabled={selectedCustomers.length === 0}
                style={{
                  border: '1px solid #c0572c',
                  borderRadius: '8px',
                  backgroundColor: selectedCustomers.length === 0 ? '#efd8c1' : '#c0572c',
                  color: '#fff',
                  cursor: selectedCustomers.length === 0 ? 'not-allowed' : 'pointer',
                  padding: '0.45rem 0.75rem',
                }}
              >
                Elimina selezionati ({selectedCustomers.length})
              </button>
            </div>
          )}
        </div>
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
          <div style={{ display: 'grid', gap: '0.35rem' }}>
            <input
              placeholder={`Numero cliente (auto: ${nextCustomerNumber || '...'} )`}
              value={formData.customer_number}
              onChange={(e) => setFormData({ ...formData, customer_number: e.target.value.replace(/\D/g, '') })}
              inputMode='numeric'
            />
            <small style={{ color: 'var(--text-secondary)' }}>Lascia vuoto per autoassegnazione incrementale.</small>
          </div>
          <input placeholder='Nome completo *' value={formData.full_name} onChange={(e) => setFormData({ ...formData, full_name: e.target.value })} required style={{ gridColumn: 'span 2' }} />
          <input type='date' value={formData.birth_date} onChange={(e) => setFormData({ ...formData, birth_date: e.target.value })} />

          <input placeholder='Codice fiscale (16 char)' value={formData.tax_code} onChange={(e) => setFormData({ ...formData, tax_code: normalizeTaxCode(e.target.value) })} maxLength={16} />
          <input placeholder='Partita IVA (11 cifre)' value={formData.vat_number} onChange={(e) => setFormData({ ...formData, vat_number: normalizeVat(e.target.value) })} maxLength={11} />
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
                {canManage && <th style={{ padding: '0.75rem 1rem', textAlign: 'left', width: '42px' }}>Sel.</th>}
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Numero</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Nome</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>CF/P.IVA</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Comune/Prov.</th>
                <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Telefono</th>
                {canManage && <th style={{ padding: '0.75rem 1rem', textAlign: 'left' }}>Azioni</th>}
              </tr>
            </thead>
            <tbody>
              {filteredCustomers.map((customer) => (
                <tr key={customer.id} style={{ borderTop: '1px solid var(--border-soft)' }}>
                  {canManage && (
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <input
                        type='checkbox'
                        checked={selectedCustomers.includes(customer.id)}
                        onChange={() => toggleSelected(customer.id)}
                      />
                    </td>
                  )}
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

              {filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={canManage ? 7 : 5} style={{ textAlign: 'center', padding: '1rem', color: 'var(--text-secondary)' }}>
                    Nessun cliente trovato con i filtri correnti.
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
