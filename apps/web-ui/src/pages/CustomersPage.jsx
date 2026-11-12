import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getApiConfig, getJsonHeaders } from '../config'
import undoStore from '../lib/undoStore'
import { apiFetch } from '../lib/api'
import { getCountryOptions } from '../lib/countries'
import DataTable from '../components/DataTable'
import {
  EuiButton,
  EuiButtonGroup,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiComboBox,
  EuiConfirmModal,
  EuiDatePicker,
  EuiDescribedFormGroup,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiPopover,
  EuiSelect,
  EuiSelectable,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import moment from 'moment'

// ─── helpers ───────────────────────────────────────────────────────────────

const isItalian = (countryCode) => (countryCode || 'IT').toUpperCase() === 'IT'
const alnum = (v) => (v || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
const normalizeTaxCode = (v) => alnum(v)
const normalizeVat = (v, country) => (isItalian(country) ? (v || '').replace(/\D/g, '') : alnum(v))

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
  city: '', postal_code: '', province: '', comune_code: '', country_code: 'IT',
  badge: '', conferitore: '', is_member: false,
}

const FIELD_KEYS = [...Object.keys(emptyForm), '_fiscal', '_phone']
const PHONE_RE = /^\+?[0-9 ()./-]+$/

function phoneDigits(v) { return (v || '').replace(/\D/g, '') }

// ─── validation ────────────────────────────────────────────────────────────

function validateCustomer(f, t) {
  const e = {}
  const m = (key, def, opts) => t(`customers.validation.${key}`, { defaultValue: def, ...opts })
  const italian = isItalian(f.country_code)
  const lastName = (f.last_name || '').trim()
  const firstName = (f.first_name || '').trim()
  const tax = normalizeTaxCode(f.tax_code)
  const vat = normalizeVat(f.vat_number, f.country_code)
  const phone = (f.phone || '').trim()
  const mobile = (f.mobile || '').trim()
  const email = (f.email || '').trim()
  const province = (f.province || '').trim()

  if (!lastName) e.last_name = m('required', 'Campo obbligatorio')
  const number = (f.customer_number || '').trim()
  if (number && !/^[A-Za-z0-9._-]{1,32}$/.test(number)) e.customer_number = m('customer_number', "Ammessi solo lettere, cifre, '.', '-' e '_'")
  if ((f.comune_code || '').length > 6) e.comune_code = m('comune_code', 'Massimo 6 caratteri')
  if (!firstName && !vat) e.first_name = m('first_name_required', 'Obbligatorio per le persone fisiche (non necessario con P.IVA)')

  if (!tax && !vat) e._fiscal = m('fiscal_required', 'Inserire almeno Codice Fiscale o Partita IVA')
  if (italian) {
    // 16 characters for people, 11 digits for companies/organisations (numeric codice fiscale)
    if (tax && !(tax.length === 16 || /^\d{11}$/.test(tax))) e.tax_code = m('tax_code_it', 'Il codice fiscale deve avere 16 caratteri (persona) o 11 cifre (società)')
    if (vat && vat.length !== 11) e.vat_number = m('vat_it', 'La partita IVA deve avere 11 cifre')
  } else {
    if (tax && tax.length > 20) e.tax_code = m('tax_code_foreign', 'Massimo 20 caratteri')
    if (vat && vat.length > 20) e.vat_number = m('vat_foreign', 'Massimo 20 caratteri')
  }

  if (!phone && !mobile) e._phone = m('phone_required', 'Inserire almeno telefono o cellulare')
  ;[['phone', phone], ['mobile', mobile]].forEach(([key, value]) => {
    if (!value) return
    const digits = phoneDigits(value)
    if (!PHONE_RE.test(value) || digits.length < 8 || digits.length > 15) e[key] = m('phone_invalid', 'Numero non valido (8-15 cifre)')
  })
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) e.email = m('email_invalid', 'Email non valida')

  if (f.birth_date) {
    const d = new Date(f.birth_date)
    if (Number.isNaN(d.getTime()) || d > new Date() || d.getFullYear() < 1900) e.birth_date = m('birth_date_invalid', 'Data di nascita non valida')
  }

  if (!(f.street_name || '').trim()) e.street_name = m('required', 'Campo obbligatorio')
  if (!f.street_snc && !(f.street_number || '').trim()) e.street_number = m('street_number_required', 'Indicare il numero civico oppure SNC')

  if (!italian && province && !/^[A-Za-z]{2,3}$/.test(province)) e.province = m('province_foreign', '2-3 lettere')
  const postal = (f.postal_code || '').trim()
  if (postal && italian && !/^\d{5}$/.test(postal)) e.postal_code = m('postal_code_it', 'Il CAP deve avere 5 cifre')
  if (f.conferitore && !['S', 'N', 'Y'].includes(f.conferitore)) e.conferitore = m('conferitore', 'Valori ammessi: S, N, Y')
  return e
}

function buildPayload(f) {
  const italian = isItalian(f.country_code)
  const streetNumber = f.street_snc ? 'SNC' : (f.street_number || '').trim()
  const first = (f.first_name || '').trim()
  const middle = (f.middle_name || '').trim()
  const last = (f.last_name || '').trim()
  return {
    first_name: first,
    middle_name: middle,
    last_name: last,
    full_name: [first, middle, last].filter(Boolean).join(' '),
    birth_date: f.birth_date || null,
    email: (f.email || '').trim(),
    tax_code: normalizeTaxCode(f.tax_code),
    vat_number: normalizeVat(f.vat_number, f.country_code),
    phone: (f.phone || '').trim(),
    mobile: (f.mobile || '').trim(),
    address: [f.street_type, (f.street_name || '').trim(), streetNumber].filter(Boolean).join(' '),
    street_type: f.street_type,
    street_name: (f.street_name || '').trim(),
    street_number: streetNumber,
    street_snc: Boolean(f.street_snc),
    residence: (f.residence || '').trim(),
    city: (f.city || '').trim(),
    province: (f.province || '').trim().toUpperCase(),
    comune_code: italian ? (f.comune_code || '').trim().toUpperCase() : '',
    postal_code: (f.postal_code || '').trim(),
    country_code: (f.country_code || 'IT').toUpperCase(),
    badge: (f.badge || '').trim(),
    conferitore: (f.conferitore || '').trim().toUpperCase(),
    is_member: Boolean(f.is_member),
  }
}

function customerSnapshot(c) {
  return {
    customer_number: c.customer_number,
    first_name: c.first_name, middle_name: c.middle_name, last_name: c.last_name, full_name: c.full_name,
    tax_code: c.tax_code, vat_number: c.vat_number, phone: c.phone, mobile: c.mobile,
    address: c.address, street_type: c.street_type, street_name: c.street_name,
    street_number: c.street_number, street_snc: c.street_snc, residence: c.residence,
    city: c.city, postal_code: c.postal_code, province: c.province, comune_code: c.comune_code, country_code: c.country_code,
    badge: c.badge, conferitore: c.conferitore, is_member: c.is_member,
  }
}

function customerToForm(c) {
  return {
    ...emptyForm,
    customer_number: c.customer_number || '',
    first_name: c.first_name || '', middle_name: c.middle_name || '', last_name: c.last_name || '',
    birth_date: c.birth_date || '', email: c.email || '',
    tax_code: c.tax_code || '', vat_number: c.vat_number || '',
    phone: c.phone || '', mobile: c.mobile || '',
    street_type: c.street_type || 'Via', street_name: c.street_name || '',
    street_number: c.street_number || '', street_snc: Boolean(c.street_snc),
    residence: c.residence || '',
    city: c.city || '', postal_code: c.postal_code || '', province: c.province || '', comune_code: c.comune_code || '',
    country_code: c.country_code || 'IT',
    badge: c.badge || '', conferitore: c.conferitore || '', is_member: Boolean(c.is_member),
  }
}

const FIELD_LABELS = {
  customer_number: 'Numero cliente', first_name: 'Nome', middle_name: 'Secondo nome', last_name: 'Cognome / Ragione sociale', full_name: 'Nome completo',
  birth_date: 'Data di nascita', email: 'Email', tax_code: 'Codice fiscale', vat_number: 'Partita IVA', phone: 'Telefono', mobile: 'Cellulare',
  street_type: 'Tipo via', street_name: 'Via', street_number: 'Civico', residence: 'Residenza', city: 'Comune', postal_code: 'CAP',
  province: 'Provincia', comune_code: 'Codice comune', country_code: 'Paese', badge: 'Badge', conferitore: 'Conferitore', address: 'Indirizzo',
  _fiscal: 'Dati fiscali', _phone: 'Contatti',
}

function parseServerError(data) {
  const fields = {}
  const issues = []
  const general = []
  if (data && typeof data === 'object') {
    Object.entries(data).forEach(([key, value]) => {
      const text = Array.isArray(value) ? value.join(' ') : String(value)
      if (key in emptyForm) fields[key] = text
      if (key in FIELD_LABELS) issues.push({ key, label: FIELD_LABELS[key], text })
      else if (key === 'detail' || key === 'non_field_errors') general.push(text)
      else general.push(`${key}: ${text}`)
    })
  }
  return { fields, issues, message: general.join(' ') }
}

// ─── form layout primitives ────────────────────────────────────────────────

// Maps the validation model (required/error/hint) onto EuiFormRow props.
function Field({ label, required, error, hint, children }) {
  return (
    <EuiFormRow
      label={label ? `${label}${required ? ' *' : ''}` : undefined}
      isInvalid={Boolean(error)}
      error={error}
      helpText={!error ? hint : undefined}
      fullWidth
    >
      {children}
    </EuiFormRow>
  )
}

// ─── main component ────────────────────────────────────────────────────────

const QUALITY_FILTERS = [
  { key: 'all', predicate: () => true },
  { key: 'missing_fiscal', predicate: (customer) => !(customer.tax_code || customer.vat_number) },
  { key: 'missing_mobile', predicate: (customer) => !customer.mobile },
  { key: 'missing_email', predicate: (customer) => !customer.email },
  { key: 'needs_correction', predicate: (customer) => Boolean(customer.data_quality?.needs_correction) },
]

export default function CustomersPage({ user }) {
  // Quick filters on the registry quality (lost in the EUI migration); "da correggere" uses
  // the server's data_quality report (checksums, missing address, ...).
  const [qualityFilter, setQualityFilter] = useState('all')
  const [nextNumber, setNextNumber] = useState('')
  const { t, i18n } = useTranslation()
  const config = getApiConfig()
  const canManage = ['superuser', 'admin', 'office'].includes(user?.role)

  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [tableError, setTableError] = useState('')
  const [selectedCustomers, setSelectedCustomers] = useState([])
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [columnPanelOpen, setColumnPanelOpen] = useState(false)
  const [visibleColumns, setVisibleColumns] = useState({
    customer_number: true, last_name: false, first_name: true, tax_code_vat: true, street_address: true,
    city_province: true, phone: true, email: true, badge: false, conferitore: false, is_member: false, created_at: false,
  })

  const [showForm, setShowForm] = useState(false)
  const [editingCustomerId, setEditingCustomerId] = useState(null)
  const [formData, setFormData] = useState(emptyForm)
  const [touched, setTouched] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState({})
  const [formSubmitError, setFormSubmitError] = useState('')
  const [formIssues, setFormIssues] = useState([])
  const [saving, setSaving] = useState(false)
  const [addressValidation, setAddressValidation] = useState(null)
  const [communeOptions, setCommuneOptions] = useState([])
  const [communeLoading, setCommuneLoading] = useState(false)
  const [addressQuery, setAddressQuery] = useState('')
  const [addressSuggestions, setAddressSuggestions] = useState([])
  const [addressSearching, setAddressSearching] = useState(false)
  const communeTimer = useRef(null)

  const countryOptions = useMemo(() => getCountryOptions(i18n.language || 'it'), [i18n.language])
  const italian = isItalian(formData.country_code)
  const errors = useMemo(() => validateCustomer(formData, t), [formData, t])

  const err = (key) => ((touched[key] || submitted) ? errors[key] : undefined) || serverErrors[key]
  const touch = (key) => setTouched((prev) => ({ ...prev, [key]: true }))
  const set = (key, value) => {
    setFormData((prev) => ({ ...prev, [key]: value }))
    setServerErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev))
  }

  // ── data loading ──
  const fetchCustomers = async () => {
    setLoading(true)
    setTableError('')
    try {
      const pageSize = 50
      const first = await fetch(`${config.api.base}/customers/?page=1&page_size=${pageSize}`, { credentials: 'include' })
      if (!first.ok) throw new Error(t('customers.load_error', { defaultValue: 'Impossibile caricare i clienti.' }))
      const firstData = await first.json()
      let list = Array.isArray(firstData) ? firstData : firstData.results || []
      const total = firstData.count ?? list.length
      if (!Array.isArray(firstData) && total > list.length) {
        const pages = Math.ceil(total / pageSize)
        const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, index) => (
          fetch(`${config.api.base}/customers/?page=${index + 2}&page_size=${pageSize}`, { credentials: 'include' }).then((r) => r.json())
        )))
        list = list.concat(rest.flatMap((pageData) => pageData.results || []))
      }
      setCustomers(list)
      setSelectedCustomers([])
    } catch (e) {
      console.error(e)
      setTableError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchCustomers() }, [])

  useEffect(() => {
    if (!italian) { setAddressSuggestions([]); return undefined }
    const handle = setTimeout(() => loadAddressSuggestions(addressQuery), 400)
    return () => clearTimeout(handle)
  }, [addressQuery, italian])

  const loadCommuneOptions = (search) => {
    clearTimeout(communeTimer.current)
    if ((search || '').trim().length < 2) { setCommuneOptions([]); return }
    communeTimer.current = setTimeout(async () => {
      setCommuneLoading(true)
      try {
        const r = await fetch(`${config.api.base}/istat/communes/?search=${encodeURIComponent(search)}`, { credentials: 'include' })
        if (!r.ok) return
        const d = await r.json()
        setCommuneOptions(Array.isArray(d) ? d.slice(0, 20) : [])
      } catch (e) { console.error(e) } finally { setCommuneLoading(false) }
    }, 250)
  }

  const loadAddressSuggestions = async (query) => {
    if ((query || '').trim().length < 5) { setAddressSuggestions([]); return }
    try {
      setAddressSearching(true)
      const r = await fetch(`${config.api.base}/address/suggestions/?q=${encodeURIComponent(query)}`, { credentials: 'include' })
      const d = r.ok ? await r.json() : []
      setAddressSuggestions(Array.isArray(d) ? d : [])
    } catch (e) {
      console.error(e)
      setAddressSuggestions([])
    } finally {
      setAddressSearching(false)
    }
  }

  // ── form actions ──
  const resetForm = () => {
    setShowForm(false)
    setFormData(emptyForm)
    setTouched({})
    setSubmitted(false)
    setServerErrors({})
    setFormSubmitError('')
    setFormIssues([])
    setEditingCustomerId(null)
    setAddressQuery('')
    setAddressSuggestions([])
    setCommuneOptions([])
  }

  const openCreate = () => {
    resetForm()
    setShowForm(true)
    // the number the server will assign if the field stays empty: shown, not prefilled (two
    // operators would both submit it and the second save would fail)
    setNextNumber('')
    apiFetch('/customers/next-number/').then((data) => setNextNumber(data?.next_customer_number || '')).catch(() => {})
  }

  const openEdit = (customer) => {
    resetForm()
    setFormData(customerToForm(customer))
    setEditingCustomerId(customer.id)
    setShowForm(true)
  }

  const handleCountryChange = (code) => {
    setFormData((prev) => ({
      ...prev,
      country_code: code,
      comune_code: '',
      province: isItalian(code) ? '' : prev.province,
      city: isItalian(code) === isItalian(prev.country_code) ? prev.city : '',
    }))
    setCommuneOptions([])
  }

  const applyCommune = (item) => {
    setFormData((d) => ({ ...d, city: item.name, province: item.province, comune_code: item.code }))
    setCommuneOptions([])
  }

  const applyAddressSuggestion = (item) => {
    setFormData((d) => ({
      ...d,
      street_type: STREET_TYPES.includes(item.street_type) ? item.street_type : d.street_type,
      street_name: item.street_name || d.street_name,
      street_number: item.street_number || d.street_number,
      street_snc: item.street_number ? false : d.street_snc,
      city: item.city || d.city,
      postal_code: item.postal_code || d.postal_code,
      province: item.province || d.province,
      comune_code: item.comune_code || d.comune_code,
    }))
    setAddressQuery('')
    setAddressSuggestions([])
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setSubmitted(true)
    setFormSubmitError('')
    setFormIssues([])
    if (Object.keys(errors).length) {
      setFormIssues(Object.entries(errors).map(([key, text]) => ({ key, label: FIELD_LABELS[key] || key, text })))
      setFormSubmitError(t('customers.validation.fix_errors', { defaultValue: 'Correggi questi campi prima di salvare:' }))
      return
    }
    const editing = editingCustomerId
    const payload = buildPayload(formData)
    if (!editing && formData.customer_number.trim()) payload.customer_number = formData.customer_number.trim()
    if (editing) payload.customer_number = formData.customer_number

    setSaving(true)
    try {
      const r = await fetch(`${config.api.base}/customers/${editing ? `${editing}/` : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify(payload),
      })
      if (!r.ok) {
        const parsed = parseServerError(await r.json().catch(() => ({})))
        setServerErrors(parsed.fields)
        setFormIssues(parsed.issues)
        setFormSubmitError(parsed.message || (parsed.issues.length ? t('customers.validation.server_fields', { defaultValue: 'Il server ha rifiutato questi campi:' }) : t('customers.validation.server_generic', { defaultValue: 'Salvataggio non riuscito: risposta inattesa dal server.' })))
        return
      }
      const data = await r.json().catch(() => null)
      setAddressValidation(data?.extra?.address_validation || null)
      if (editing) {
        const prev = customers.find((c) => c.id === editing)
        if (prev) {
          undoStore.setLastAction({
            type: 'customer_edit', page: 'customers', description: `Ripristina cliente ${editing}`,
            undo: { endpoint: `/customers/${editing}/`, method: 'PATCH', body: customerSnapshot(prev) },
          })
        }
      } else if (data?.id) {
        undoStore.setLastAction({
          type: 'customer_create', customerId: data.id, page: 'customers', description: `Elimina cliente creato ${data.id}`,
          undo: { endpoint: `/customers/${data.id}/`, method: 'DELETE' },
        })
      }
      resetForm()
      await fetchCustomers()
    } catch (error) {
      setFormSubmitError(error.message)
    } finally {
      setSaving(false)
    }
  }

  // ── delete ──
  const deleteCustomerNow = async (id) => {
    try {
      const prev = customers.find((c) => c.id === id) || null
      if (prev) {
        undoStore.setLastAction({
          type: 'customer_delete', page: 'customers', description: `Ricrea cliente ${prev.id} - ${prev.full_name}`,
          undo: { endpoint: '/customers/', method: 'POST', body: customerSnapshot(prev) },
        })
      }
      const r = await fetch(`${config.api.base}/customers/${id}/`, {
        method: 'DELETE', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
      })
      if (!r.ok) {
        const errData = await r.json().catch(() => ({}))
        setTableError(errData?.detail || 'Errore durante la cancellazione del cliente')
        return
      }
      await fetchCustomers()
    } catch (e) { console.error(e) }
  }

  const deleteSelectedCustomersNow = async (customerIds) => {
    try {
      const results = await Promise.allSettled(customerIds.map((id) =>
        fetch(`${config.api.base}/customers/${id}/`, {
          method: 'DELETE', credentials: 'include', headers: getJsonHeaders({ includeCsrf: true }),
        }).then(async (r) => ({ ok: r.ok, id, body: await r.json().catch(() => null) }))
      ))
      const failed = results.filter((r) => r.status === 'fulfilled' && !r.value.ok)
      if (failed.length) {
        setTableError(`Alcune cancellazioni sono fallite: ${failed.map((f) => `#${f.value.id}: ${f.value.body?.detail || 'errore'}`).join('; ')}`)
      }
      await fetchCustomers()
    } catch (e) { console.error(e) }
  }

  // ── table ──
  const columnConfig = [
    { id: 'customer_number', field: 'customer_number', label: 'Numero' },
    { id: 'last_name', field: 'last_name', label: t('customers.columns.last_name') },
    { id: 'first_name', field: 'first_name', label: 'Nome' },
    { id: 'tax_code_vat', field: 'tax_code', label: 'CF / P.IVA' },
    { id: 'street_address', field: 'street_name', label: 'Indirizzo' },
    { id: 'city_province', field: 'city', label: 'Comune / Prov.' },
    { id: 'phone', field: 'phone', label: 'Telefono' },
    { id: 'email', field: 'email', label: 'Email' },
    { id: 'badge', field: 'badge', label: 'Badge' },
    { id: 'conferitore', field: 'conferitore', label: 'Conf.' },
    { id: 'is_member', field: 'is_member', label: 'Socio' },
    { id: 'created_at', field: 'created_at', label: 'Creato' },
  ]

  const renderCell = (customer, columnId) => {
    switch (columnId) {
      case 'customer_number': return customer.customer_number || '-'
      case 'last_name': return customer.vat_number ? '-' : (customer.last_name || '-')
      case 'first_name':
        if (customer.vat_number) return <EuiText size="s">{customer.full_name || '-'}<br /><EuiText size="xs" color="subdued" component="span">Azienda</EuiText></EuiText>
        if (customer.first_name) return <EuiText size="s">{customer.first_name}{customer.last_name && <><br /><EuiText size="xs" color="subdued" component="span">{customer.last_name}</EuiText></>}</EuiText>
        return (customer.full_name || '').trim() || '-'
      case 'tax_code_vat': return customer.tax_code || customer.vat_number || '-'
      case 'street_address': return [customer.street_type, customer.street_name, customer.street_number].filter(Boolean).join(' ') || customer.address || '-'
      case 'city_province': return [customer.city, customer.province].filter(Boolean).join(' ') || '-'
      case 'phone': return customer.phone || customer.mobile || '-'
      case 'email': return customer.email || '-'
      case 'badge': return customer.badge || '-'
      case 'conferitore': return customer.conferitore || '-'
      case 'is_member': return customer.is_member ? 'Sì' : 'No'
      case 'created_at': return customer.created_at ? new Date(customer.created_at).toLocaleDateString('it-IT') : '-'
      default: return '-'
    }
  }

  const tableColumns = columnConfig.filter((column) => visibleColumns[column.id]).map((column) => ({
    field: column.field,
    name: column.label,
    sortable: true,
    dataType: column.id === 'created_at' ? 'date' : undefined,
    truncateText: column.id === 'street_address' || column.id === 'email',
    render: (_value, customer) => renderCell(customer, column.id),
  }))
  if (canManage) {
    tableColumns.push({
      name: 'Azioni',
      width: '6rem',
      actions: [
        { name: 'Modifica', description: 'Modifica cliente', type: 'icon', icon: 'pencil', onClick: openEdit },
        { name: 'Elimina', description: 'Elimina cliente', type: 'icon', icon: 'trash', color: 'danger', onClick: (customer) => setConfirmDelete({ type: 'single', customerId: customer.id }) },
      ],
    })
  }

  const provinceOptions = [...new Set(customers.map((c) => c.province).filter(Boolean))].sort()

  return (
    <>
      {confirmDelete && (
        <EuiConfirmModal
          title={confirmDelete.type === 'bulk' ? `Eliminare ${confirmDelete.customerIds.length} clienti?` : 'Eliminare questo cliente?'}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => {
            const next = confirmDelete
            setConfirmDelete(null)
            if (next.type === 'bulk') await deleteSelectedCustomersNow(next.customerIds)
            else await deleteCustomerNow(next.customerId)
          }}
          cancelButtonText="Annulla"
          confirmButtonText="Elimina"
          defaultFocusedButton="confirm"
          buttonColor="danger"
        >
          <p>L'operazione non può essere annullata automaticamente.</p>
        </EuiConfirmModal>
      )}

      <EuiPageTemplate.Header
        pageTitle={t('customers.title')}
        description={`${customers.length} elementi disponibili`}
        rightSideItems={[
          ...(canManage ? [<EuiButton key="new" fill iconType="plus" onClick={openCreate}>{t('customers.form.new_customer')}</EuiButton>] : []),
          <EuiPopover
            key="columns"
            isOpen={columnPanelOpen}
            closePopover={() => setColumnPanelOpen(false)}
            panelPaddingSize="none"
            anchorPosition="downRight"
            button={<EuiButton iconType="tableDensityNormal" onClick={() => setColumnPanelOpen((v) => !v)}>Colonne</EuiButton>}
          >
            <EuiSelectable
              aria-label="Seleziona colonne visibili"
              options={columnConfig.map((column) => ({ key: column.id, label: column.label, checked: visibleColumns[column.id] ? 'on' : undefined }))}
              onChange={(options) => setVisibleColumns(Object.fromEntries(options.map((option) => [option.key, option.checked === 'on'])))}
              listProps={{ bordered: false }}
            >
              {(list) => list}
            </EuiSelectable>
          </EuiPopover>,
        ]}
      />

      <EuiPageTemplate.Section>
      {tableError && (
        <>
          <EuiCallOut color="danger" iconType="error" title={tableError} onDismiss={() => setTableError('')} />
          <EuiSpacer size="m" />
        </>
      )}

      {addressValidation?.warning && (
        <>
          <EuiCallOut color="warning" iconType="warning" title={addressValidation.warning} onDismiss={() => setAddressValidation(null)}>
            {addressValidation.suggestions?.length > 0 && <p>Suggerimenti trovati: {addressValidation.suggestions.join(' | ')}</p>}
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}

      {showForm && canManage && (
        <EuiFlyout aria-labelledby="customer-form-heading" size={720} maxWidth="100%" onClose={resetForm} ownFocus>
          <EuiFlyoutHeader hasBorder>
            <EuiTitle size="s">
              <h2 id="customer-form-heading">{editingCustomerId ? t('customers.form.edit_customer') : t('customers.form.new_customer')}</h2>
            </EuiTitle>
          </EuiFlyoutHeader>
          <EuiFlyoutBody>
            {formSubmitError && (
              <>
                <EuiCallOut color="danger" size="s" title={formSubmitError}>
                  {formIssues.length > 0 && (
                    <ul>
                      {formIssues.map((issue) => <li key={issue.key}><strong>{issue.label}:</strong> {issue.text}</li>)}
                    </ul>
                  )}
                </EuiCallOut>
                <EuiSpacer size="m" />
              </>
            )}
            <EuiForm component="form" id="customer-form" onSubmit={handleSubmit} noValidate>
              <EuiDescribedFormGroup fullWidth title={<h3>Anagrafica</h3>} description="Dati identificativi del cliente.">
                <Field label={t('customers.form.number_label', 'Numero cliente')} error={err('customer_number')}
                  hint={!editingCustomerId && nextNumber ? t('customers.quality.next_number_hint', { number: nextNumber }) : t('customers.quality.auto_number_hint')}>
                  <EuiFieldText fullWidth value={formData.customer_number} maxLength={32} isInvalid={Boolean(err('customer_number'))} onBlur={() => touch('customer_number')}
                    onChange={(e) => set('customer_number', e.target.value.trim())} placeholder="C0001" />
                </Field>
                <Field label={t('customers.form.last_name')} required error={err('last_name')}>
                  <EuiFieldText fullWidth value={formData.last_name} isInvalid={Boolean(err('last_name'))} onBlur={() => touch('last_name')}
                    onChange={(e) => set('last_name', e.target.value)} placeholder="Rossi" />
                </Field>
                <Field label={t('customers.form.first_name')} required={!formData.vat_number} error={err('first_name')}>
                  <EuiFieldText fullWidth value={formData.first_name} isInvalid={Boolean(err('first_name'))} onBlur={() => touch('first_name')}
                    onChange={(e) => set('first_name', e.target.value)} placeholder="Mario" />
                </Field>
                <Field label={t('customers.form.middle_name')}>
                  <EuiFieldText fullWidth value={formData.middle_name} onChange={(e) => set('middle_name', e.target.value)} placeholder="Carlo" />
                </Field>
                <Field label={t('customers.form.birth_date', { defaultValue: 'Data di nascita' })} error={err('birth_date')}>
                  <EuiDatePicker
                    fullWidth
                    selected={formData.birth_date ? moment(formData.birth_date) : null}
                    isInvalid={Boolean(err('birth_date'))}
                    onBlur={() => touch('birth_date')}
                    onChange={(date) => set('birth_date', date ? date.format('YYYY-MM-DD') : '')}
                    dateFormat="DD/MM/YYYY"
                    showYearDropdown
                  />
                </Field>

              </EuiDescribedFormGroup>
              <EuiDescribedFormGroup
                fullWidth
                title={<h3>{t('customers.form.tax_section', 'Dati fiscali (almeno uno)')}</h3>}
                description={(touched._fiscal || submitted) && errors._fiscal ? <EuiText size="s" color="danger">{errors._fiscal}</EuiText> : undefined}
              >
                <Field label={t('customers.form.tax_code')} error={err('tax_code')} hint={italian ? '16 caratteri (persona) o 11 cifre (società)' : 'Identificativo fiscale estero (facoltativo)'}>
                  <EuiFieldText fullWidth value={formData.tax_code} maxLength={italian ? 16 : 20} isInvalid={Boolean(err('tax_code'))}
                    onBlur={() => { touch('tax_code'); touch('_fiscal') }}
                    onChange={(e) => set('tax_code', normalizeTaxCode(e.target.value))} placeholder="RSSMRA80A01H501U" />
                </Field>
                <Field label={t('customers.form.vat_number')} error={err('vat_number')} hint={italian ? '11 cifre' : 'Partita IVA / VAT ID estero (con prefisso paese)'}>
                  <EuiFieldText fullWidth value={formData.vat_number} maxLength={italian ? 11 : 20} isInvalid={Boolean(err('vat_number'))}
                    onBlur={() => { touch('vat_number'); touch('_fiscal') }}
                    onChange={(e) => set('vat_number', normalizeVat(e.target.value, formData.country_code))} placeholder={italian ? '01234567890' : 'DE123456789'} />
                </Field>

              </EuiDescribedFormGroup>
              <EuiDescribedFormGroup
                fullWidth
                title={<h3>{t('customers.form.contact_section', 'Contatti (almeno uno tra telefono e cellulare)')}</h3>}
                description={(touched._phone || submitted) && errors._phone ? <EuiText size="s" color="danger">{errors._phone}</EuiText> : undefined}
              >
                <Field label={t('customers.form.phone')} error={err('phone')}>
                  <EuiFieldText fullWidth type="tel" value={formData.phone} isInvalid={Boolean(err('phone'))}
                    onBlur={() => { touch('phone'); touch('_phone') }}
                    onChange={(e) => set('phone', e.target.value)} placeholder="+39 02 1234567" />
                </Field>
                <Field label={t('customers.form.mobile')} error={err('mobile')}>
                  <EuiFieldText fullWidth type="tel" value={formData.mobile} isInvalid={Boolean(err('mobile'))}
                    onBlur={() => { touch('mobile'); touch('_phone') }}
                    onChange={(e) => set('mobile', e.target.value)} placeholder="+39 333 1234567" />
                </Field>
                <Field label={t('customers.form.email')} error={err('email')}>
                  <EuiFieldText fullWidth type="email" value={formData.email} isInvalid={Boolean(err('email'))} onBlur={() => touch('email')}
                    onChange={(e) => set('email', e.target.value)} placeholder="mario.rossi@email.it" />
                </Field>

              </EuiDescribedFormGroup>
              <EuiDescribedFormGroup fullWidth title={<h3>{t('customers.form.address_section', 'Indirizzo postale')}</h3>}>
                <Field label={t('customers.form.country_label', 'Paese')}>
                  <EuiSelect fullWidth value={formData.country_code} options={countryOptions} onChange={(e) => handleCountryChange(e.target.value)} />
                </Field>

                {italian && (
                  <Field label={t('customers.form.address_search_label', 'Cerca indirizzo')} hint={t('customers.form.address_search_hint', 'Es. Via Roma 1, Collegno')}>
                    <EuiComboBox
                      fullWidth
                      async
                      isLoading={addressSearching}
                      singleSelection={{ asPlainText: true }}
                      placeholder={t('customers.form.address_search_hint', 'Es. Via Roma 1, Collegno')}
                      options={addressSuggestions.map((item, index) => ({ label: item.display, value: index }))}
                      selectedOptions={[]}
                      onSearchChange={setAddressQuery}
                      onChange={(selected) => {
                        const chosen = addressSuggestions[selected[0]?.value]
                        if (chosen) applyAddressSuggestion(chosen)
                      }}
                    />
                  </Field>
                )}

                <Field label={t('customers.form.street_type')}>
                  <EuiSelect fullWidth value={formData.street_type} onChange={(e) => set('street_type', e.target.value)} options={STREET_TYPES.map((s) => ({ value: s, text: s }))} />
                </Field>
                <Field label={t('customers.form.street_name')} required error={err('street_name')}>
                  <EuiFieldText fullWidth value={formData.street_name} isInvalid={Boolean(err('street_name'))} onBlur={() => touch('street_name')}
                    onChange={(e) => set('street_name', e.target.value)} placeholder="Garibaldi" />
                </Field>
                <Field label={t('customers.form.street_number')} required error={err('street_number')}>
                  <EuiFieldText fullWidth value={formData.street_snc ? '' : formData.street_number} disabled={formData.street_snc}
                    isInvalid={Boolean(err('street_number'))} onBlur={() => touch('street_number')}
                    onChange={(e) => set('street_number', e.target.value)} placeholder="12 oppure 12/A" />
                </Field>
                <EuiFormRow fullWidth>
                  <EuiCheckbox id="street_snc" checked={formData.street_snc} onChange={(e) => set('street_snc', e.target.checked)} label="Senza numero civico (SNC)" />
                </EuiFormRow>
                <Field label="Residenza anagrafica" hint="Solo se diversa dall'indirizzo postale">
                  <EuiFieldText fullWidth value={formData.residence} onChange={(e) => set('residence', e.target.value)} placeholder="Via Roma 1, 00100 Roma" />
                </Field>

                {italian ? (
                  <>
                    <Field label={t('customers.form.city_label', 'Comune')}>
                      <EuiComboBox
                        fullWidth
                        async
                        isLoading={communeLoading}
                        singleSelection={{ asPlainText: true }}
                        placeholder="Cerca il comune..."
                        options={communeOptions.map((c) => ({ label: `${c.name} (${c.province})`, value: c.code, commune: c }))}
                        selectedOptions={formData.city ? [{ label: formData.province ? `${formData.city} (${formData.province})` : formData.city, value: formData.comune_code }] : []}
                        onSearchChange={loadCommuneOptions}
                        onChange={(selected) => {
                          if (selected[0]?.commune) applyCommune(selected[0].commune)
                          else setFormData((d) => ({ ...d, city: '', province: '', comune_code: '' }))
                        }}
                      />
                    </Field>
                    <Field label={t('customers.form.province_label', 'Provincia')} hint="Compilata dal comune">
                      <EuiFieldText fullWidth value={formData.province} readOnly />
                    </Field>
                    <Field label={t('customers.form.comune_code_label', 'Codice comune')} error={err('comune_code')} hint="Compilato dal comune">
                      <EuiFieldText fullWidth value={formData.comune_code} readOnly />
                    </Field>
                    <Field label={t('customers.form.postal_code')} error={err('postal_code')} hint={t('customers.form.postal_code_hint')}>
                      <EuiFieldText fullWidth value={formData.postal_code} maxLength={5} isInvalid={Boolean(err('postal_code'))} onBlur={() => touch('postal_code')}
                        onChange={(e) => set('postal_code', e.target.value.replace(/\D/g, ''))} placeholder="10093" />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label={t('customers.form.city_foreign', 'Città')}>
                      <EuiFieldText fullWidth value={formData.city} onChange={(e) => set('city', e.target.value)} />
                    </Field>
                    <Field label={t('customers.form.region_foreign', 'Provincia / Stato (sigla)')} error={err('province')} hint="Facoltativo, 2-3 lettere">
                      <EuiFieldText fullWidth value={formData.province} maxLength={3} isInvalid={Boolean(err('province'))} onBlur={() => touch('province')}
                        onChange={(e) => set('province', e.target.value.toUpperCase())} />
                    </Field>
                    <Field label={t('customers.form.postal_code')} error={err('postal_code')}>
                      <EuiFieldText fullWidth value={formData.postal_code} maxLength={10} isInvalid={Boolean(err('postal_code'))} onBlur={() => touch('postal_code')}
                        onChange={(e) => set('postal_code', e.target.value.toUpperCase())} />
                    </Field>
                  </>
                )}

              </EuiDescribedFormGroup>
              <EuiDescribedFormGroup fullWidth title={<h3>{t('customers.form.additional_section', 'Dati aggiuntivi')}</h3>}>
                <Field label={t('customers.form.badge')}>
                  <EuiFieldText fullWidth value={formData.badge} onChange={(e) => set('badge', e.target.value)} />
                </Field>
                <Field label={t('customers.form.conferitore')} error={err('conferitore')}>
                  <EuiSelect fullWidth value={formData.conferitore} onChange={(e) => set('conferitore', e.target.value)} options={[
                    { value: '', text: '—' },
                    { value: 'S', text: 'Sì (S)' },
                    { value: 'N', text: 'No (N)' },
                    { value: 'Y', text: 'Yes (Y)' },
                  ]} />
                </Field>
                <EuiFormRow fullWidth>
                  <EuiSwitch label="Socio" checked={formData.is_member} onChange={(e) => set('is_member', e.target.checked)} />
                </EuiFormRow>
              </EuiDescribedFormGroup>
            </EuiForm>
          </EuiFlyoutBody>
          <EuiFlyoutFooter>
            <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty onClick={resetForm}>{t('customers.form.cancel')}</EuiButtonEmpty>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiButton type="submit" form="customer-form" fill isLoading={saving}>{t('customers.form.save')}</EuiButton>
              </EuiFlexItem>
            </EuiFlexGroup>
          </EuiFlyoutFooter>
        </EuiFlyout>
      )}

      <EuiButtonGroup
        legend={t('customers.quality.legend')}
        type="single"
        idSelected={qualityFilter}
        onChange={(id) => setQualityFilter(id)}
        options={QUALITY_FILTERS.map((filter) => ({ id: filter.key, label: t(`customers.quality.${filter.key}`), 'data-test-subj': `customers-quality-${filter.key}` }))}
        buttonSize="compressed"
      />
      <EuiSpacer size="s" />
      <DataTable
        items={customers.filter(QUALITY_FILTERS.find((filter) => filter.key === qualityFilter)?.predicate || (() => true))}
        columns={tableColumns}
        rowHeader={tableColumns[0]?.field}
        loading={loading}
        caption="Elenco clienti"
        searchPlaceholder="Cerca clienti"
        noItemsMessage="Nessun cliente"
        initialSort={{ field: 'customer_number', direction: 'asc' }}
        selectable={canManage}
        bulkActions={canManage ? [{ name: 'Elimina selezionati', icon: 'trash', color: 'danger', onClick: (selected) => setConfirmDelete({ type: 'bulk', customerIds: selected.map((c) => c.id) }) }] : []}
        filters={[
          { type: 'field_value_selection', field: 'is_member', name: 'Socio', multiSelect: false, options: [{ name: 'Soci', value: true }, { name: 'Non soci', value: false }] },
          { type: 'field_value_selection', field: 'conferitore', name: 'Conferitore', multiSelect: false, options: [{ name: 'Sì', value: 'S' }, { name: 'No', value: 'N' }, { name: 'Y', value: 'Y' }] },
          { type: 'field_value_selection', field: 'province', name: 'Provincia', multiSelect: false, searchThreshold: 10, options: provinceOptions.map((province) => ({ name: province, value: province })) },
        ]}
      />
      </EuiPageTemplate.Section>
    </>
  )
}
