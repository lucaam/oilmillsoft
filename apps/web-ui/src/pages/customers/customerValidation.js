// The customer form's model: the empty form, the form of
// an existing customer, the client-side rules (the same the backend applies, so a wrong tax
// code or phone never leaves the page) and the request body. Pure functions: the form, the
// cells of the table and the outbox editor share them.

export const STREET_TYPES = Object.freeze(['Via', 'Viale', 'Piazza', 'Corso', 'Largo', 'Vicolo', 'Lungomare',
  'Localita', 'Contrada', 'Frazione', 'Strada', 'Borgo', 'Rione', 'Altro'])

export const CONFERITORE_VALUES = Object.freeze(['S', 'N', 'Y'])

export const emptyForm = Object.freeze({
  customer_number: '',
  first_name: '', middle_name: '', last_name: '',
  birth_date: '', email: '',
  tax_code: '', vat_number: '',
  phone: '', mobile: '',
  street_type: 'Via', street_name: '', street_number: '', street_snc: false,
  residence: '',
  city: '', postal_code: '', province: '', comune_code: '', country_code: 'IT',
  badge: '', conferitore: '', is_member: false,
  // an olive trader, whose deliveries need the time of the first acquisition from the growers
  // (DM MASAF 18/9/2024); read and written by the STAFF
  is_olive_trader: false,
  // an operator of the oil sector buys bulk oil without a SIAN code (STAFF)
  is_oil_operator: false,
})

// Fields of the form, plus the two groups ("at least one of"): the keys of the errors.
export const FORM_FIELDS = Object.freeze(Object.keys(emptyForm))
export const GROUP_OF = Object.freeze({ tax_code: '_fiscal', vat_number: '_fiscal', phone: '_phone', mobile: '_phone' })

const PHONE_RE = /^\+?[0-9 ()./-]+$/
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const CUSTOMER_NUMBER_RE = /^[A-Za-z0-9._-]{1,32}$/

export const isItalian = (countryCode) => (countryCode || 'IT').toUpperCase() === 'IT'
const alnum = (value) => (value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const normalizeTaxCode = (value) => alnum(value)
export const normalizeVat = (value, country) => (isItalian(country) ? (value || '').replace(/\D/g, '') : alnum(value))
const phoneDigits = (value) => (value || '').replace(/\D/g, '')
const text = (value) => (value === null || value === undefined ? '' : String(value))

// The errors of a form: { field | _fiscal | _phone: message }. `t` is i18next's.
export function validateCustomer(form, t) {
  const errors = {}
  const message = (key) => t(`customers.validation.${key}`)
  const italian = isItalian(form.country_code)
  const tax = normalizeTaxCode(form.tax_code)
  const vat = normalizeVat(form.vat_number, form.country_code)
  const phone = text(form.phone).trim()
  const mobile = text(form.mobile).trim()
  const email = text(form.email).trim()
  const province = text(form.province).trim()
  const number = text(form.customer_number).trim()

  if (!text(form.last_name).trim()) errors.last_name = message('required')
  if (number && !CUSTOMER_NUMBER_RE.test(number)) errors.customer_number = message('customer_number')
  if (text(form.comune_code).length > 6) errors.comune_code = message('comune_code')
  if (!text(form.first_name).trim() && !vat) errors.first_name = message('first_name_required')

  if (!tax && !vat) errors._fiscal = message('fiscal_required')
  if (italian) {
    // 16 characters for people, 11 digits for companies and organisations (numeric CF)
    if (tax && !(tax.length === 16 || /^\d{11}$/.test(tax))) errors.tax_code = message('tax_code_it')
    if (vat && vat.length !== 11) errors.vat_number = message('vat_it')
  } else {
    if (tax && tax.length > 20) errors.tax_code = message('tax_code_foreign')
    if (vat && vat.length > 20) errors.vat_number = message('vat_foreign')
  }

  if (!phone && !mobile) errors._phone = message('phone_required')
  for (const [key, value] of [['phone', phone], ['mobile', mobile]]) {
    if (!value) continue
    const digits = phoneDigits(value)
    if (!PHONE_RE.test(value) || digits.length < 8 || digits.length > 15) errors[key] = message('phone_invalid')
  }
  if (email && !EMAIL_RE.test(email)) errors.email = message('email_invalid')

  if (form.birth_date) {
    const date = new Date(form.birth_date)
    if (Number.isNaN(date.getTime()) || date > new Date() || date.getFullYear() < 1900) errors.birth_date = message('birth_date_invalid')
  }

  if (!text(form.street_name).trim()) errors.street_name = message('required')
  if (!form.street_snc && !text(form.street_number).trim()) errors.street_number = message('street_number_required')

  if (!italian && province && !/^[A-Za-z]{2,3}$/.test(province)) errors.province = message('province_foreign')
  const postal = text(form.postal_code).trim()
  if (postal && italian && !/^\d{5}$/.test(postal)) errors.postal_code = message('postal_code_it')
  if (form.conferitore && !CONFERITORE_VALUES.includes(form.conferitore)) errors.conferitore = message('conferitore')
  return errors
}

// The body the backend expects from a form (normalized as the server would; `address` and
// `full_name` composed, the server recomputes them as well).
export function buildPayload(form) {
  const italian = isItalian(form.country_code)
  const streetNumber = form.street_snc ? 'SNC' : text(form.street_number).trim()
  const first = text(form.first_name).trim()
  const middle = text(form.middle_name).trim()
  const last = text(form.last_name).trim()
  const payload = {
    first_name: first,
    middle_name: middle,
    last_name: last,
    full_name: [first, middle, last].filter(Boolean).join(' '),
    birth_date: form.birth_date || null,
    email: text(form.email).trim(),
    tax_code: normalizeTaxCode(form.tax_code),
    vat_number: normalizeVat(form.vat_number, form.country_code),
    phone: text(form.phone).trim(),
    mobile: text(form.mobile).trim(),
    address: [form.street_type, text(form.street_name).trim(), streetNumber].filter(Boolean).join(' '),
    street_type: form.street_type,
    street_name: text(form.street_name).trim(),
    street_number: streetNumber,
    street_snc: Boolean(form.street_snc),
    residence: text(form.residence).trim(),
    city: text(form.city).trim(),
    province: text(form.province).trim().toUpperCase(),
    comune_code: italian ? text(form.comune_code).trim().toUpperCase() : '',
    postal_code: text(form.postal_code).trim(),
    country_code: text(form.country_code || 'IT').toUpperCase(),
    badge: text(form.badge).trim(),
    conferitore: text(form.conferitore).trim().toUpperCase(),
    is_member: Boolean(form.is_member),
    is_olive_trader: Boolean(form.is_olive_trader),
    is_oil_operator: Boolean(form.is_oil_operator),
  }
  const number = text(form.customer_number).trim()
  if (number) payload.customer_number = number
  return payload
}

// The form of a customer as the server sends it (or of an outbox body laid over it).
export function customerToForm(customer = {}) {
  const form = { ...emptyForm }
  for (const field of FORM_FIELDS) {
    const value = customer[field]
    if (value === undefined || value === null) continue
    form[field] = typeof emptyForm[field] === 'boolean' ? Boolean(value) : String(value)
  }
  // a company saved with its name only in full_name (no first, middle or last name): the name goes
  // in «Cognome / Ragione sociale», never an empty required field; saving composes full_name from it
  if (!form.last_name && !form.first_name && !form.middle_name && customer.full_name) form.last_name = String(customer.full_name)
  if (!form.street_type) form.street_type = 'Via'
  if (!form.country_code) form.country_code = 'IT'
  // a number "SNC" is the checkbox, not text in the field
  if (form.street_snc && form.street_number.toUpperCase() === 'SNC') form.street_number = ''
  return form
}

// One field of an existing customer edited in its cell: the error that refuses the new value,
// or null. The field's own rule always applies; the rules of its group ("at least a phone or a
// mobile") and the required fields only when this very change breaks them (an old record that
// already misses a phone can still get its e-mail corrected).
export const INLINE_FIELDS = Object.freeze(['last_name', 'first_name', 'tax_code', 'vat_number', 'street_name', 'street_number', 'postal_code', 'phone', 'mobile', 'email'])

export function normalizeField(field, value, customer = {}) {
  const raw = text(value).trim()
  if (field === 'tax_code') return normalizeTaxCode(raw)
  if (field === 'vat_number') return normalizeVat(raw, customer.country_code)
  if (field === 'postal_code' && isItalian(customer.country_code)) return raw.replace(/\s/g, '')
  return raw
}

export function validateField(customer, field, value, t) {
  const before = validateCustomer(customerToForm(customer), t)
  const after = validateCustomer(customerToForm({ ...customer, [field]: value }), t)
  if (after[field]) return after[field]
  const group = GROUP_OF[field]
  if (group && after[group] && !before[group]) return after[group]
  return null
}

// A 400 of the backend: messages per form field, the list for the callout (with the field's
// label) and what is not about one field. `label(field)` names a field.
export function parseServerError(data, label) {
  const fields = {}
  const issues = []
  const general = []
  if (data && typeof data === 'object') {
    for (const [key, value] of Object.entries(data)) {
      if (key === 'code') continue
      const message = Array.isArray(value) ? value.join(' ') : String(value)
      if (key === 'detail' || key === 'non_field_errors') {
        general.push(message)
        continue
      }
      if (FORM_FIELDS.includes(key)) fields[key] = message
      issues.push({ key, label: label(key), text: message })
    }
  }
  return { fields, issues, message: general.join(' ') }
}
