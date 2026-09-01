import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import { Plus, Trash2 } from 'lucide-react'
import PageSectionHeader from '../components/PageSectionHeader'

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

function fieldErrors(f, t) {
  const e = {}
  const tr = (key, opts) => (typeof t === 'function' ? t(key, opts) : (opts && opts.defaultValue) || '')
  const lastName = (f && f.last_name) ? String(f.last_name).trim() : ''
  const firstName = (f && f.first_name) ? String(f.first_name).trim() : ''
  const phone = (f && f.phone) ? String(f.phone).trim() : ''
  const mobile = (f && f.mobile) ? String(f.mobile).trim() : ''
  const email = (f && f.email) ? String(f.email) : ''
  const province = (f && f.province) ? String(f.province) : ''
  const country_code = (f && f.country_code) ? String(f.country_code) : ''
  const comune_code = (f && f.comune_code) ? String(f.comune_code) : ''
  const conferitore = (f && f.conferitore) ? String(f.conferitore) : ''

  if (!lastName)  e.last_name  = (tr('customers.form.last_name') || 'Cognome') + ' ' + (tr('validation.required', { defaultValue: 'obbligatorio' }) || 'obbligatorio')
  if (!firstName) e.first_name = tr('validation.required_first_name', { defaultValue: 'Nome obbligatorio' }) || 'Nome obbligatorio'
  const tax = normalizeTaxCode(f && f.tax_code)
  const vat = normalizeVat(f && f.vat_number)
  if (!tax && !vat)          e._fiscal   = 'Inserire almeno Codice Fiscale o Partita IVA'
  if (tax && tax.length !== 16) e.tax_code = 'Deve essere di 16 caratteri alfanumerici'
  if (vat && vat.length !== 11) e.vat_number = 'Deve essere di 11 cifre numeriche'
  if (!phone && !mobile) e._phone = 'Inserire almeno telefono o cellulare'
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) e.email = 'Email non valida'
  if (province && !/^[A-Z]{2,3}$/.test(province.toUpperCase())) e.province = '2-3 lettere maiuscole, es. MI'
  if (country_code && !/^[A-Z]{2}$/.test(country_code.toUpperCase())) e.country_code = '2 lettere ISO, es. IT'
  if (comune_code && !/^[A-Z0-9]{3}$/.test(comune_code.toUpperCase())) e.comune_code = '3 caratteri alfanumerici'
  if (conferitore && !['S','N','Y'].includes(conferitore.toUpperCase())) e.conferitore = 'Valori: S, N, Y'
  return e
}

// ─── FieldRow ──────────────────────────────────────────────────────────────

function FieldRow({ label, required, error, hint, children, span = 1 }) {
  return (
    <div className="ui-field" style={{ gridColumn: `span ${span}` }}>
      <label className="ui-field-label">
        {label}{required && <span className="ui-field-required">*</span>}
      </label>
      {children}
      {error
        ? <span className="ui-field-error">{error}</span>
        : hint && <span className="ui-field-hint">{hint}</span>}
    </div>
  )
}

function SectionTitle({ children }) {
  return (
    <div className="ui-form-section-title">
      <strong>{children}</strong>
    </div>
  )
}

// ─── main component ────────────────────────────────────────────────────────

export default function CustomersPage({ user }) {
  const { t } = useTranslation()
  const [customers, setCustomers]                 = useState([])
  const [count, setCount]                         = useState(0)
  const [page, setPage]                           = useState(1)
  const [pageSize, setPageSize]                   = useState(25)
  const [selectedCustomers, setSelectedCustomers] = useState([])
  const [loading, setLoading]                     = useState(true)
  const [showForm, setShowForm]                   = useState(false)
  const [formData, setFormData]                   = useState(emptyForm)
  const [touched, setTouched]                     = useState({})
  const [saving, setSaving]                       = useState(false)
  const [formSubmitError, setFormSubmitError]     = useState('')
  const [addressValidation, setAddressValidation] = useState(null)
  const [nextCustomerNumber, setNextCustomerNumber] = useState('')
  const [communeOptions, setCommuneOptions]       = useState([])
  const [addressQuery, setAddressQuery]           = useState('')
  const [addressSuggestions, setAddressSuggestions] = useState([])
  const [addressSearching, setAddressSearching]   = useState(false)
  const [searchText, setSearchText]               = useState('')
  const [filterProvince, setFilterProvince]       = useState('')
  const [filterMember, setFilterMember]           = useState('all')
  const [orderBy, setOrderBy]                     = useState('customer_number')
  const [orderDirection, setOrderDirection]       = useState('asc')
  const [editingCustomerId, setEditingCustomerId] = useState(null)
  const [editValues, setEditValues]               = useState({})
  const [editError, setEditError]                 = useState('')
  const [editSaving, setEditSaving]               = useState(false)
  const [columnPanelOpen, setColumnPanelOpen]     = useState(false)
  const [reloadKey, setReloadKey]                 = useState(0)
  const [isClientPaging, setIsClientPaging]       = useState(false)

  const config    = getApiConfig()
  const canManage = ['superuser', 'admin', 'office'].includes(user?.role)
  const errors    = useMemo(() => fieldErrors(formData, t), [formData, t])
  const editErrors = useMemo(() => fieldErrors(editValues, t), [editValues, t])

  const defaultVisibleColumns = {
    customer_number: true,
    last_name: false,
    first_name: true,
    tax_code_vat: true,
    street_address: true,
    city_province: true,
    phone: true,
    email: true,
    badge: false,
    conferitore: false,
    is_member: false,
    created_at: false,
  }

  const [visibleColumns, setVisibleColumns] = useState(defaultVisibleColumns)

  const [localSearch, setLocalSearch] = useState('')
  const [quickFilterKey, setQuickFilterKey] = useState(null)
  const [showOnlySelected, setShowOnlySelected] = useState(false)

  const touch = (key) => setTouched((t) => ({ ...t, [key]: true }))
  const err   = (key) => touched[key] ? errors[key] : undefined
  const set   = (key, val) => setFormData((d) => ({ ...d, [key]: val }))

  useEffect(() => {
    const handle = setTimeout(() => { loadAddressSuggestions(addressQuery) }, 400)
    return () => clearTimeout(handle)
  }, [addressQuery])

  useEffect(() => {
    const initialSize = window.innerHeight >= 900 ? 50 : 25
    setPageSize(initialSize)
  }, [])

  useEffect(() => {
    if (!isClientPaging) fetchCustomers()
  }, [page, pageSize, searchText, filterProvince, filterMember, orderBy, orderDirection, isClientPaging])

  const fetchCustomers = async (forceAll = false) => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (searchText.trim()) params.set('search', searchText.trim())
      if (filterProvince.trim()) params.set('province', filterProvince.trim().toUpperCase())
      if (filterMember === 'member') params.set('is_member', 'true')
      if (filterMember === 'non_member') params.set('is_member', 'false')

      // If forceAll or quick filters / selection view is active, fetch a large page
      // so we can paginate client-side and avoid empty pages.
      const clientMode = forceAll || quickFilterKey || showOnlySelected
      if (clientMode) {
        params.set('page', 1)
        params.set('page_size', 100000)
      } else {
        params.set('page', page)
        params.set('page_size', pageSize)
      }

      if (orderBy) {
        params.set('ordering', `${orderDirection === 'desc' ? '-' : ''}${orderBy}`)
      }

      const r = await fetch(`${config.api.base}/customers/?${params.toString()}`, { credentials: 'include' })
      const d = await r.json()
      const list = Array.isArray(d) ? d : d.results || []
      setCustomers(list)
      setCount(d.count ?? (Array.isArray(d) ? d.length : list.length))
      setSelectedCustomers([])
      setIsClientPaging(Boolean(clientMode))
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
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

  const loadAddressSuggestions = async (query) => {
    if ((query || '').trim().length < 5) { setAddressSuggestions([]); return }
    try {
      setAddressSearching(true)
      const r = await fetch(`${config.api.base}/address/suggestions/?q=${encodeURIComponent(query)}`, { credentials: 'include' })
      if (!r.ok) { setAddressSuggestions([]); return }
      const d = await r.json()
      setAddressSuggestions(Array.isArray(d) ? d : [])
    } catch (e) {
      console.error(e)
      setAddressSuggestions([])
    } finally {
      setAddressSearching(false)
    }
  }

  const handleSort = (field) => {
    if (orderBy === field) {
      setOrderDirection((dir) => dir === 'asc' ? 'desc' : 'asc')
    } else {
      setOrderBy(field)
      setOrderDirection('asc')
    }
    setPage(1)
  }

  const visibleColumnIds = Object.keys(visibleColumns).filter((id) => visibleColumns[id])
  const pageCount = Math.max(1, Math.ceil(count / pageSize))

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
        first_name:   formData.first_name.trim(),
        middle_name:  formData.middle_name.trim(),
        last_name:    formData.last_name.trim(),
        birth_date:   formData.birth_date || null,
        email:        formData.email.trim(),
        tax_code:     normalizeTaxCode(formData.tax_code),
        vat_number:   normalizeVat(formData.vat_number),
        phone:        formData.phone.trim(),
        mobile:       formData.mobile.trim(),
        address,
        street_type:  formData.street_type,
        street_name:  formData.street_name.trim(),
        street_number: streetNum,
        street_snc:   formData.street_snc,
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
      const data = await r.json().catch(() => null)
      setAddressValidation(data?.extra?.address_validation || null)
      if (data?.id) {
        undoStore.setLastAction({
          type: 'customer_create',
          customerId: data.id,
          page: 'customers',
          description: `Elimina cliente creato ${data.id}`,
          undo: { endpoint: `/customers/${data.id}/`, method: 'DELETE' },
        })
      }
      setFormData(emptyForm); setTouched({}); setShowForm(false); setSelectedCustomers([])
      setAddressQuery(''); setAddressSuggestions([])
      await fetchCustomers(); await fetchNextCustomerNumber()
      setReloadKey(k => k + 1)
    } catch (e) { setFormSubmitError(e.message) } finally { setSaving(false) }
  }

  const handleDeleteCustomer = async (id) => {
    if (!confirm('Eliminare questo cliente?')) return
    try {
      const prev = customers.find((c) => c.id === id) || null
      if (prev) {
        undoStore.setLastAction({
          type: 'customer_delete',
          page: 'customers',
          description: `Ricrea cliente ${prev.id} - ${prev.full_name}`,
          undo: { endpoint: '/customers/', method: 'POST', body: {
            customer_number: prev.customer_number,
            first_name: prev.first_name,
            middle_name: prev.middle_name,
            last_name: prev.last_name,
            full_name: prev.full_name,
            tax_code: prev.tax_code,
            vat_number: prev.vat_number,
            phone: prev.phone,
            mobile: prev.mobile,
            address: prev.address,
            street_type: prev.street_type,
            street_name: prev.street_name,
            street_number: prev.street_number,
            street_snc: prev.street_snc,
            residence: prev.residence,
            city: prev.city,
            province: prev.province,
            comune_code: prev.comune_code,
            country_code: prev.country_code,
            badge: prev.badge,
            conferitore: prev.conferitore,
            is_member: prev.is_member,
          } }
        })
      }
      const r = await fetch(`${config.api.base}/customers/${id}/`, {
        method: 'DELETE', credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!r.ok) {
        const errData = await r.json().catch(() => ({}))
        alert(errData?.detail || 'Errore durante la cancellazione del cliente')
        return
      }
      await fetchCustomers(); await fetchNextCustomerNumber()
      setReloadKey(k => k + 1)
    } catch (e) { console.error(e) }
  }

  const deleteSelectedCustomers = async () => {
    if (!selectedCustomers.length) return
    if (!confirm(`Eliminare ${selectedCustomers.length} clienti selezionati?`)) return
    try {
      const results = await Promise.allSettled(selectedCustomers.map((id) =>
        fetch(`${config.api.base}/customers/${id}/`, {
          method: 'DELETE', credentials: 'include',
          headers: getJsonHeaders({ includeCsrf: true }),
        }).then(async (r) => ({ ok: r.ok, id, body: await r.json().catch(() => null) }))
      ))
      const failed = results.filter((r) => r.status === 'fulfilled' && !r.value.ok)
      if (failed.length) {
        const msgs = failed.map((f) => `#${f.value.id}: ${f.value.body?.detail || 'errore'}`).join('\n')
        alert(`Alcune cancellazioni sono fallite:\n${msgs}`)
      }
      setSelectedCustomers([]); await fetchCustomers(); await fetchNextCustomerNumber()
      setReloadKey(k => k + 1)
    } catch (e) { console.error(e) }
  }

  const toggleSelected = (id) => setSelectedCustomers((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id])
  const toggleSelectAll = () => {
    const ids = customers.map((c) => c.id)
    const allSel = ids.length > 0 && ids.every((id) => selectedCustomers.includes(id))
    setSelectedCustomers((p) => allSel ? p.filter((id) => !ids.includes(id)) : Array.from(new Set([...p, ...ids])))
  }

  const applyCommune = (item) => {
    setFormData((d) => ({ ...d, city: item.name, province: item.province, comune_code: item.code }))
    setTouched((t) => ({ ...t, city: true, province: true, comune_code: true }))
    setCommuneOptions([])
  }

  const applyAddressSuggestion = (item) => {
    setFormData((d) => ({
      ...d,
      street_type: item.street_type || d.street_type,
      street_name: item.street_name || d.street_name,
      street_number: item.street_number || d.street_number,
      street_snc: item.street_number ? false : d.street_snc,
      city: item.city || d.city,
      province: item.province || d.province,
      comune_code: item.comune_code || d.comune_code,
    }))
    setTouched((t) => ({ ...t, street_name: true, city: true, province: true, comune_code: true }))
    setAddressQuery('')
    setAddressSuggestions([])
  }

  const handleEditCustomer = (customer) => {
    const values = {
      customer_number: customer.customer_number || '',
      first_name: customer.first_name || '',
      middle_name: customer.middle_name || '',
      last_name: customer.last_name || '',
      tax_code: customer.tax_code || '',
      vat_number: customer.vat_number || '',
      phone: customer.phone || '',
      mobile: customer.mobile || '',
      email: customer.email || '',
      street_type: customer.street_type || 'Via',
      street_name: customer.street_name || '',
      street_number: customer.street_number || '',
      street_snc: customer.street_snc || false,
      residence: customer.residence || '',
      city: customer.city || '',
      province: customer.province || '',
      comune_code: customer.comune_code || '',
      country_code: customer.country_code || 'IT',
      badge: customer.badge || '',
      conferitore: customer.conferitore || '',
      is_member: customer.is_member || false,
      birth_date: customer.birth_date || '',
    }
    setEditingCustomerId(customer.id)
    setEditValues(values)
    setFormData(values)
    setShowForm(true)
    setEditError('')
  }

  const handleEditChange = (key, value) => setEditValues((prev) => ({ ...prev, [key]: value }))
  const handleCancelEdit = () => {
    setEditingCustomerId(null)
    setEditValues({})
    setEditError('')
  }

  const handleSaveEdit = async (id) => {
    if (!window.confirm('Confermare il salvataggio delle modifiche al cliente?')) return
    const curErrors = fieldErrors(formData)
    if (Object.keys(curErrors).length) {
      setEditError('Correggi i campi evidenziati prima di salvare.')
      setTouched(Object.fromEntries(Object.keys(formData).map((k) => [k, true])))
      return
    }
    setEditError('')
    try {
      setEditSaving(true)
      const streetNum = formData.street_snc ? 'SNC' : (formData.street_number || '').trim()
      const payload = {
        customer_number: formData.customer_number,
        first_name: (formData.first_name || '').trim(),
        middle_name: (formData.middle_name || '').trim(),
        last_name: (formData.last_name || '').trim(),
        birth_date: formData.birth_date || null,
        email: (formData.email || '').trim(),
        tax_code: normalizeTaxCode(formData.tax_code),
        vat_number: normalizeVat(formData.vat_number),
        phone: (formData.phone || '').trim(),
        mobile: (formData.mobile || '').trim(),
        street_type: formData.street_type,
        street_name: (formData.street_name || '').trim(),
        street_number: streetNum,
        street_snc: formData.street_snc,
        residence: (formData.residence || '').trim(),
        city: (formData.city || '').trim(),
        province: (formData.province || '').trim().toUpperCase(),
        comune_code: (formData.comune_code || '').trim().toUpperCase(),
        country_code: (formData.country_code || '').trim().toUpperCase() || 'IT',
        badge: (formData.badge || '').trim(),
        conferitore: (formData.conferitore || '').trim().toUpperCase(),
        is_member: !!formData.is_member,
      }
      const r = await fetch(`${config.api.base}/customers/${id}/`, {
        method: 'PATCH', credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })
      if (!r.ok) {
        const errData = await r.json().catch(() => ({}))
        setEditError(errData?.detail || JSON.stringify(errData) || 'Errore salvataggio.')
        return
      }
      const updatedCustomer = await r.json().catch(() => null)
      setAddressValidation(updatedCustomer?.extra?.address_validation || null)
      // store undo information: previous customer snapshot
      const prev = customers.find((c) => c.id === id) || null
      if (prev) {
        const prevBody = {
          customer_number: prev.customer_number,
          first_name: prev.first_name,
          middle_name: prev.middle_name,
          last_name: prev.last_name,
          full_name: prev.full_name,
          tax_code: prev.tax_code,
          vat_number: prev.vat_number,
          phone: prev.phone,
          mobile: prev.mobile,
          address: prev.address,
          street_type: prev.street_type,
          street_name: prev.street_name,
          street_number: prev.street_number,
          street_snc: prev.street_snc,
          residence: prev.residence,
          city: prev.city,
          province: prev.province,
          comune_code: prev.comune_code,
          country_code: prev.country_code,
          badge: prev.badge,
          conferitore: prev.conferitore,
          is_member: prev.is_member,
        }
        undoStore.setLastAction({
          type: 'customer_edit',
          page: 'customers',
          description: `Ripristina cliente ${id}`,
          undo: { endpoint: `/customers/${id}/`, method: 'PATCH', body: prevBody },
        })
      }
      await fetchCustomers()
      setEditingCustomerId(null)
      setEditValues({})
      setFormData(emptyForm)
      setShowForm(false)
    } catch (e) {
      setEditError(e.message)
    } finally {
      setEditSaving(false)
    }
  }

  const handleColumnToggle = (columnId) => {
    setVisibleColumns((prev) => ({ ...prev, [columnId]: !prev[columnId] }))
  }

  const handlePageSizeChange = (size) => {
    setPageSize(size)
    setPage(1)
  }

  const onSearchChange = (value) => {
    setSearchText(value)
    setPage(1)
  }

  const onFilterProvinceChange = (value) => {
    setFilterProvince(value)
    setPage(1)
  }

  const onFilterMemberChange = (value) => {
    setFilterMember(value)
    setPage(1)
  }

  useEffect(() => {
    // When quick filters or show-only-selected toggle change we want to
    // fetch the whole set and paginate client-side so pages are filled
    // according to the filtered result count.
    setPage(1)
    if (quickFilterKey || showOnlySelected) {
      fetchCustomers(true)
    } else {
      // revert to server-side paging
      setIsClientPaging(false)
      fetchCustomers(false)
    }
  }, [quickFilterKey, showOnlySelected])

  const columnConfig = [
    { id: 'customer_number', label: 'Numero', sortable: true },
    { id: 'last_name', label: t('customers.columns.last_name') || t('customers.form.last_name'), sortable: true },
    { id: 'first_name', label: 'Nome', sortable: true },
    { id: 'tax_code_vat', label: 'CF / P.IVA', sortable: false },
    { id: 'street_address', label: 'Indirizzo', sortable: false },
    { id: 'city_province', label: 'Comune / Prov.', sortable: true },
    { id: 'phone', label: 'Telefono', sortable: false },
    { id: 'email', label: 'Email', sortable: false },
    { id: 'badge', label: 'Badge', sortable: false },
    { id: 'conferitore', label: 'Conf.', sortable: false },
    { id: 'is_member', label: 'Socio', sortable: false },
    { id: 'created_at', label: 'Creato', sortable: true },
  ]

  const QUICK_FILTERS = [
    { key: 'missing_tax', label: 'Senza CF/P.IVA', predicate: (r) => !(r.tax_code || r.vat_number) },
    { key: 'missing_mobile', label: 'Senza cellulare', predicate: (r) => !r.mobile },
    { key: 'missing_email', label: 'Senza email', predicate: (r) => !r.email },
    {
      key: 'needs_correction',
      label: 'Da correggere',
      predicate: (r) => {
        if (r?.data_quality && typeof r.data_quality.needs_correction === 'boolean') {
          return r.data_quality.needs_correction
        }
        return !(r.tax_code || r.vat_number) || !r.mobile || !r.email
      },
    },
  ]

  const applyClientSearch = (rows, q) => {
    if (!q || !q.trim()) return rows
    const parts = q.toLowerCase().trim().split(/\s+/)
    return rows.filter((r) => {
      const hay = [r.full_name, r.first_name, r.last_name, r.tax_code, r.vat_number, r.phone, r.mobile, r.email, r.city, r.province, r.badge, r.conferitore]
        .filter(Boolean).join(' ').toLowerCase()
      return parts.every((p) => hay.indexOf(p) !== -1)
    })
  }

  const filteredByQuick = (rows, key) => {
    if (!key) return rows
    const f = QUICK_FILTERS.find((x) => x.key === key)
    return f ? rows.filter(f.predicate) : rows
  }

  const cellStyles = {
    name: { display: 'flex', flexDirection: 'column', gap: '0.12rem' },
    nameMain: { fontWeight: 700, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
    nameSub: { fontSize: '0.78rem', color: 'var(--text-secondary)' },
    monospace: { fontFamily: 'Inter, ui-monospace, SFMono-Regular, Menlo, Monaco, monospace' },
    ellipsis: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '260px' },
  }

  const renderCell = (customer, columnId) => {
    switch (columnId) {
      case 'customer_number': return customer.customer_number || '-'
      case 'last_name': {
        // Only display explicit surname; companies leave this column empty
        if (customer.vat_number) return <div style={cellStyles.ellipsis}>-</div>
        return customer.last_name ? <div style={cellStyles.ellipsis}>{customer.last_name}</div> : <div style={cellStyles.ellipsis}>-</div>
      }
      case 'first_name': {
        if (customer.vat_number) {
          return (
            <div style={cellStyles.name}>
              <span style={cellStyles.nameMain}>{customer.full_name || '-'}</span>
              <span style={cellStyles.nameSub}>Azienda</span>
            </div>
          )
        }
        if (customer.first_name) {
          return (
            <div style={cellStyles.name}>
              <span style={cellStyles.nameMain}>{customer.first_name}</span>
              {customer.last_name ? <span style={cellStyles.nameSub}>{customer.last_name}</span> : null}
            </div>
          )
        }
        const fullname = (customer.full_name || '').trim()
        return fullname ? <div style={cellStyles.ellipsis}>{fullname}</div> : <div style={cellStyles.ellipsis}>-</div>
      }
      case 'tax_code_vat': return customer.tax_code || customer.vat_number || '-'
      case 'street_address': return <div style={cellStyles.ellipsis}>{[customer.street_type, customer.street_name, customer.street_number].filter(Boolean).join(' ') || customer.address || '-'}</div>
      case 'city_province': return <div style={cellStyles.ellipsis}>{[customer.city, customer.province].filter(Boolean).join(' ') || '-'}</div>
      case 'phone': return <div style={cellStyles.ellipsis}>{customer.phone || customer.mobile || '-'}</div>
      case 'email': return customer.email || '-'
      case 'badge': return customer.badge || '-'
      case 'conferitore': return customer.conferitore || '-'
      case 'is_member': return customer.is_member ? 'Sì' : 'No'
      case 'created_at': return customer.created_at ? new Date(customer.created_at).toLocaleDateString('it-IT') : '-'
      default: return '-'
    }
  }

  const sortingIcon = (field) => {
    if (orderBy !== field) return '▾'
    return orderDirection === 'asc' ? '▴' : '▾'
  }

  // Precompute filtered counts used by footer and client-side paging logic
  const _afterQuick = filteredByQuick(customers, quickFilterKey)
  const _afterSearch = applyClientSearch(_afterQuick, localSearch)
  const totalFilteredCount = _afterSearch.length
  const clientPageCount = Math.max(1, Math.ceil(totalFilteredCount / pageSize))
  const totalItemsDisplay = isClientPaging ? totalFilteredCount : count
  const currentPageCount = isClientPaging ? clientPageCount : pageCount

  return (
    <div className='customers-page' style={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <PageSectionHeader
        title={t('customers.title')}
        subtitle={`${totalItemsDisplay} elementi disponibili`}
        actions={(
          <div style={{ display: 'flex', gap: '0.75rem' }}>
          <button type="button" onClick={() => setColumnPanelOpen((v) => !v)} className='ui-btn'>
            Colonne
          </button>
          {canManage && (
            <button onClick={() => { setShowForm(!showForm); setTouched({}); setFormSubmitError('') }}
              className='ui-btn ui-btn-primary'>
              <Plus size={18} /> {showForm ? t('customers.form.close_form') : t('customers.form.new_customer')}
            </button>
          )}
        </div>
        )}
      />

      {addressValidation?.warning && (
        <div style={{ backgroundColor: '#fff7ed', color: '#9a3412', border: '1px solid #fdba74', borderRadius: '10px', padding: '0.85rem', marginBottom: '1rem' }}>
          {addressValidation.warning}
          {addressValidation.suggestions?.length > 0 && (
            <div style={{ marginTop: '0.35rem' }}>Suggerimenti trovati: {addressValidation.suggestions.join(' | ')}</div>
          )}
        </div>
      )}

      {columnPanelOpen && (
        <div className='ui-card' style={{ marginBottom: '1rem' }}>
          <strong style={{ display: 'block', marginBottom: '0.75rem' }}>Seleziona colonne visibili</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
            {columnConfig.map((column) => (
              <label key={column.id} style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center', cursor: 'pointer', fontSize: '0.88rem' }}>
                <input type="checkbox" checked={visibleColumns[column.id]} onChange={() => handleColumnToggle(column.id)}
                  style={{ width: '16px', height: '16px', margin: 0, accentColor: 'var(--color-terracotta)' }} />
                <span>{column.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {showForm && canManage && (
        <form onSubmit={(e) => { e.preventDefault(); if (editingCustomerId) { handleSaveEdit(editingCustomerId) } else { handleAddCustomer(e) } }}
          className="ui-form-card"
          style={{ marginBottom: '1.5rem', maxHeight: '70vh', overflowY: 'auto', flexShrink: 0 }}>
          <strong style={{ gridColumn: '1 / -1', fontSize: '1.05rem' }}>{editingCustomerId ? t('customers.form.edit_customer') : t('customers.form.new_customer')}</strong>

          <FieldRow label={t('customers.form.number_label')} hint={t('customers.form.number_hint', { next: nextCustomerNumber || '...' })}>
            <input value={formData.customer_number} inputMode="numeric"
              onChange={(e) => set('customer_number', e.target.value.replace(/\D/g, ''))}
              placeholder={`Es. ${nextCustomerNumber || '1'}`} />
          </FieldRow>
          <FieldRow label={t('customers.form.last_name')} required error={err('last_name')}>
            <input value={formData.last_name} onBlur={() => touch('last_name')}
              onChange={(e) => set('last_name', e.target.value)} placeholder="Rossi" />
          </FieldRow>
          <FieldRow label={t('customers.form.first_name')} required error={err('first_name')}>
            <input value={formData.first_name} onBlur={() => touch('first_name')}
              onChange={(e) => set('first_name', e.target.value)} placeholder="Mario" />
          </FieldRow>
          <FieldRow label={t('customers.form.middle_name')} hint="Opzionale">
            <input value={formData.middle_name} onChange={(e) => set('middle_name', e.target.value)} placeholder="Carlo" />
          </FieldRow>
          <FieldRow label="Data di nascita" hint="Opzionale">
            <input type="date" value={formData.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
          </FieldRow>

          <SectionTitle>{t('customers.form.tax_section', 'Dati fiscali (almeno uno)')}</SectionTitle>

          <FieldRow label={t('customers.form.tax_code')} hint="16 char alfanumerici" error={err('tax_code') || (touched._fiscal ? errors._fiscal : undefined)}>
            <input value={formData.tax_code} maxLength={16} onBlur={() => { touch('tax_code'); touch('_fiscal') }}
              onChange={(e) => set('tax_code', normalizeTaxCode(e.target.value))} placeholder="RSSMRA80A01H501U" />
          </FieldRow>
          <FieldRow label={t('customers.form.vat_number')} hint="11 cifre" error={err('vat_number')}>
            <input value={formData.vat_number} maxLength={11} onBlur={() => { touch('vat_number'); touch('_fiscal') }}
              onChange={(e) => set('vat_number', normalizeVat(e.target.value))} placeholder="01234567890" />
          </FieldRow>

          <SectionTitle>{t('customers.form.contact_section', 'Contatti (almeno uno tra telefono e cellulare)')}</SectionTitle>

          <FieldRow label={t('customers.form.phone')} error={touched._phone ? errors._phone : undefined} hint="Es. 02 1234567">
            <input value={formData.phone} onBlur={() => touch('_phone')}
              onChange={(e) => set('phone', e.target.value)} placeholder="+39 02 1234567" />
          </FieldRow>
          <FieldRow label={t('customers.form.mobile')}>
            <input value={formData.mobile} onBlur={() => touch('_phone')}
              onChange={(e) => set('mobile', e.target.value)} placeholder="+39 333 1234567" />
          </FieldRow>
          <FieldRow label={t('customers.form.email')} error={err('email')} hint="Opzionale" span={2}>
            <input type="email" value={formData.email} onBlur={() => touch('email')}
              onChange={(e) => set('email', e.target.value)} placeholder="mario.rossi@email.it" />
          </FieldRow>

          <SectionTitle>{t('customers.form.address_section', 'Indirizzo postale')}</SectionTitle>

          <FieldRow label={t('customers.form.address_search_label', 'Cerca indirizzo')} hint={t('customers.form.address_search_hint', 'Es. Via Roma 1, Collegno')} span={2}>
            <input value={addressQuery}
              onChange={(e) => setAddressQuery(e.target.value)}
              placeholder="Via Roma 1, Collegno" />
            {addressSearching && <div style={{ marginTop: '0.3rem', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('customers.form.address_search_loading', 'Ricerca in corso...')}</div>}
            {!addressSearching && addressSuggestions.length > 0 && (
              <div style={{ marginTop: '0.3rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                {addressSuggestions.map((item, idx) => (
                  <button type="button" key={idx} onClick={() => applyAddressSuggestion(item)}
                    style={{ textAlign: 'left', border: '1px solid var(--border-soft)', borderRadius: '8px', padding: '0.4rem 0.6rem', backgroundColor: 'var(--surface-panel)', cursor: 'pointer', fontSize: '0.82rem' }}>
                    {item.display}
                  </button>
                ))}
              </div>
            )}
          </FieldRow>

          <FieldRow label={t('customers.form.street_type')}>
            <select value={formData.street_type} onChange={(e) => set('street_type', e.target.value)}>
              {STREET_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </FieldRow>
          <FieldRow label={t('customers.form.street_name')} span={2}>
            <input value={formData.street_name} onChange={(e) => set('street_name', e.target.value)} placeholder="Garibaldi" />
          </FieldRow>
          <FieldRow label={t('customers.form.street_number')} hint={formData.street_snc ? 'SNC attivo' : 'Es. 12 oppure 12/A'}>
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

          <SectionTitle>{t('customers.form.commune_section', 'Comune / ISTAT — si compila automaticamente dal comune')}</SectionTitle>

          <FieldRow label={t('customers.form.city_label', 'Comune / Città')} span={2} hint={t('customers.form.commune_hint')}>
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
          <FieldRow label={t('customers.form.province_label', 'Provincia ISTAT')} error={err('province')} hint={t('customers.form.province_hint')}>
            <input value={formData.province} readOnly style={{ backgroundColor: '#f5ede0', cursor: 'default' }} placeholder="MI" />
          </FieldRow>
          <FieldRow label={t('customers.form.comune_code_label', 'Codice comune')} error={err('comune_code')} hint="Autofill da comune (read-only)">
            <input value={formData.comune_code} readOnly style={{ backgroundColor: '#f5ede0', cursor: 'default' }} placeholder="F205" />
          </FieldRow>
          <FieldRow label={t('customers.form.country_label', 'Paese ISO')} error={err('country_code')} hint={t('customers.form.country_hint')}>
            <input value={formData.country_code} readOnly style={{ backgroundColor: '#f5ede0', cursor: 'default' }} placeholder="IT" />
          </FieldRow>

          <SectionTitle>{t('customers.form.additional_section', 'Dati aggiuntivi')}</SectionTitle>

          <FieldRow label={t('customers.form.badge')}>
            <input value={formData.badge} onChange={(e) => set('badge', e.target.value)} />
          </FieldRow>
          <FieldRow label={t('customers.form.conferitore')} hint="S / N / Y" error={err('conferitore')}>
            <input value={formData.conferitore} maxLength={1} onBlur={() => touch('conferitore')}
              onChange={(e) => set('conferitore', e.target.value.toUpperCase())} placeholder="S" />
          </FieldRow>
          <FieldRow label={t('customers.form.is_member')}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', height: '38px', cursor: 'pointer' }}>
              <input type="checkbox" checked={formData.is_member} onChange={(e) => set('is_member', e.target.checked)} />
              Socio
            </label>
          </FieldRow>

          {formSubmitError && (
            <div style={{ gridColumn: '1 / -1', color: 'var(--color-terracotta)', fontWeight: 600, fontSize: '0.9rem' }}>{formSubmitError}</div>
          )}

          <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.75rem' }}>
            <button type="submit" disabled={saving || editSaving}
              style={{ backgroundColor: 'var(--color-terracotta)', color: '#fff', padding: '0.6rem 1.5rem', borderRadius: '8px', border: 'none', cursor: (saving || editSaving) ? 'wait' : 'pointer', fontWeight: 700 }}>
              {(saving || editSaving) ? t('customers.form.saving') : (editingCustomerId ? t('customers.form.save') : t('customers.form.save'))}
            </button>
            <button type="button" onClick={() => { setShowForm(false); setFormData(emptyForm); setTouched({}); setEditingCustomerId(null); setEditValues({}); setEditError(''); setAddressQuery(''); setAddressSuggestions([]) }}
              style={{ backgroundColor: 'var(--surface-bg)', padding: '0.6rem 1rem', borderRadius: '8px', border: '1px solid var(--border-soft)', cursor: 'pointer' }}>
              {t('customers.form.cancel')}
            </button>
          </div>
        </form>
      )}

      {/* legacy filters removed in favor of UnifiedTable search/quick-filters */}


      <div style={{ backgroundColor: 'var(--surface-panel)', borderRadius: '10px', border: '1px solid var(--border-soft)', padding: '0.5rem', maxWidth: '100%', display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>
        <div className='ui-filter-bar' style={{ marginBottom: '0.5rem', flex: '0 0 auto' }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input placeholder="Cerca..." value={localSearch} onChange={(e) => { setLocalSearch(e.target.value); setSearchText(e.target.value); setPage(1) }}
                style={{ minWidth: 180, padding: '0.4rem 0.6rem', border: '1px solid var(--border-soft)', borderRadius: 8, fontSize: '0.95rem' }} />
              <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                {QUICK_FILTERS.map((q) => (
                  <button key={q.key} type="button" onClick={() => setQuickFilterKey((k) => k === q.key ? null : q.key)}
                    style={{ border: 'none', borderRadius: 999, padding: '0.22rem 0.6rem', backgroundColor: quickFilterKey === q.key ? 'var(--color-terracotta)' : 'var(--surface-bg)', color: quickFilterKey === q.key ? '#fff' : 'var(--text-primary)', cursor: 'pointer', boxShadow: quickFilterKey === q.key ? '0 1px 0 rgba(0,0,0,0.06)' : 'none', fontSize: '0.9rem' }}>
                    {q.label}
                  </button>
                ))}
              </div>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <button onClick={toggleSelectAll} className='ui-btn' style={{ padding: '0.25rem 0.5rem' }}>{selectedCustomers.length ? 'Deseleziona tutti' : 'Seleziona tutti'}</button>
                <button type="button" onClick={() => setShowOnlySelected((s) => { setPage(1); return !s })}
                  className='ui-btn' style={{ padding: '0.25rem 0.5rem', background: showOnlySelected ? 'var(--surface-strong)' : 'var(--surface-bg)' }}>{showOnlySelected ? 'Mostra tutti' : 'Mostra selezionati'}</button>
                {canManage && <button onClick={deleteSelectedCustomers} disabled={!selectedCustomers.length} className='ui-btn ui-btn-danger' style={{ padding: '0.25rem 0.5rem', backgroundColor: selectedCustomers.length ? '#c0572c' : 'var(--surface-bg)', borderColor: selectedCustomers.length ? '#c0572c' : 'var(--border-soft)', color: selectedCustomers.length ? '#fff' : 'var(--text-primary)' }}>Elimina selezionati</button>}
                <label style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                  Mostra
                  <select value={pageSize} onChange={(e) => handlePageSizeChange(Number(e.target.value))} style={{ padding: '0.25rem 0.4rem', minWidth: 64, border: '1px solid var(--border-soft)', borderRadius: 6, background: 'white' }}>
                    {[25,50,100,150].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
              </div>
          </div>
        </div>

        {/* Edit panel removed: unified create/edit form above is used for both modes */}

        <div style={{ flex: '1 1 auto', minHeight: 0, overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '860px', fontSize: '0.85rem' }}>
            <thead style={{ backgroundColor: 'var(--surface-strong)', borderBottom: '1px solid var(--border-soft)', position: 'sticky', top: 0, zIndex: 2 }}>
            <tr>
              <th style={{ padding: '0.45rem 0.6rem', textAlign: 'left', width: 36 }}></th>
              {visibleColumnIds.map((colId) => {
                const cfg = columnConfig.find((c) => c.id === colId) || { label: colId }
                return (
                  <th key={colId} style={{ padding: '0.45rem 0.6rem', textAlign: 'left', cursor: cfg.sortable ? 'pointer' : 'default', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                    onClick={() => cfg.sortable && handleSort(colId)}>
                    {cfg.label} {cfg.sortable && <span style={{ fontSize: '0.75rem' }}>{sortingIcon(colId)}</span>}
                  </th>
                )
              })}
              {canManage && <th style={{ padding: '0.45rem 0.6rem', textAlign: 'left' }}>Azioni</th>}
            </tr>
          </thead>
          <tbody>
            {(() => {
                // Apply quick filters and local search on the currently-loaded list
                let afterQuick = filteredByQuick(customers, quickFilterKey)
                let displayedCustomers = applyClientSearch(afterQuick, localSearch)
                if (showOnlySelected) {
                  if (!selectedCustomers.length) {
                    return (
                      <tr><td colSpan={visibleColumnIds.length + (canManage ? 2 : 1)} style={{ padding: '0.6rem', textAlign: 'center', color: 'var(--text-secondary)' }}>Nessun cliente selezionato</td></tr>
                    )
                  }
                  displayedCustomers = displayedCustomers.filter((c) => selectedCustomers.includes(c.id))
                }

                // If we're client-paging, slice the filtered list according to page/pageSize
                const totalFiltered = displayedCustomers.length
                const start = (page - 1) * pageSize
                const end = start + pageSize
                const pageRows = isClientPaging ? displayedCustomers.slice(start, end) : displayedCustomers

                if (pageRows && pageRows.length) {
                  return pageRows.map((c) => (
                    <tr key={c.id} style={{ borderTop: '1px solid var(--border-soft)', opacity: c ? 1 : 0.6 }}>
                      <td style={{ padding: '0.45rem 0.6rem' }}>
                        <input type="checkbox" checked={selectedCustomers.includes(c.id)} onChange={() => toggleSelected(c.id)} />
                      </td>
                      {visibleColumnIds.map((colId) => (
                        <td key={colId} style={{ padding: '0.45rem 0.6rem', wordBreak: 'break-word', overflowWrap: 'anywhere', maxWidth: 200 }}>{renderCell(c, colId)}</td>
                      ))}
                      {canManage && (
                        <td style={{ padding: '0.45rem 0.6rem' }}>
                          <div style={{ display: 'flex', gap: '0.3rem' }}>
                            <button type="button" onClick={() => handleEditCustomer(c)}
                              style={{ border: '1px solid var(--border-soft)', borderRadius: '6px', padding: '0.2rem 0.4rem', backgroundColor: 'var(--surface-bg)', cursor: 'pointer', color: 'var(--color-terracotta)', fontSize: '0.85rem' }}>
                              Modifica
                            </button>
                            <button type="button" onClick={() => handleDeleteCustomer(c.id)}
                              style={{ border: '1px solid #c0572c', borderRadius: '6px', padding: '0.2rem 0.4rem', backgroundColor: '#c0572c', color: '#fff', cursor: 'pointer' }}>
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                }

                return (
                  <tr><td colSpan={visibleColumnIds.length + (canManage ? 2 : 1)} style={{ padding: '0.6rem', textAlign: 'center', color: 'var(--text-secondary)' }}>{totalFiltered ? 'Nessun cliente in questa pagina' : 'Nessun cliente'}</td></tr>
                )
              })()}
          </tbody>
        </table>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
          <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>{totalItemsDisplay} elementi</div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
                style={{ border: '1px solid var(--border-soft)', borderRadius: 6, padding: '0.35rem 0.6rem', background: 'var(--surface-bg)', cursor: page <= 1 ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.6 : 1 }}>Prev</button>
              <span style={{ fontSize: '0.95rem', color: 'var(--text-secondary)' }}>Pagina {page} / {currentPageCount}</span>
              <button onClick={() => setPage((p) => Math.min(currentPageCount, p + 1))} disabled={page >= currentPageCount}
                style={{ border: '1px solid var(--border-soft)', borderRadius: 6, padding: '0.35rem 0.6rem', background: 'var(--surface-bg)', cursor: page >= currentPageCount ? 'not-allowed' : 'pointer', opacity: page >= currentPageCount ? 0.6 : 1 }}>Next</button>
            </div>
        </div>
      </div>
    </div>
  )
}
