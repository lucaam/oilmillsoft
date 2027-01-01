import { describe, expect, it } from 'vitest'
import { qualityIssues } from '../customerQuality'
import { FIELD_CODES, customerErrorText } from '../customerErrors'
import { ApiError } from '../../../lib/api'
import i18n from '../../../i18n'
import { DERIVED_FIELDS, EDIT_FIELDS, customerChanges, fieldChange, outboxCustomers, withPendingChanges } from '../customerConflictFields'
import {
  FORM_FIELDS,
  buildPayload,
  customerToForm,
  normalizeField,
  parseServerError,
  validateCustomer,
  validateField,
} from '../customerValidation'
import { messages } from '../../../locales'

const itLocale = messages('it')
const enLocale = messages('en')

const t = i18n.t.bind(i18n)

// C0001 of the seed, as the API sends it
const ROSSI = {
  id: 1, version: 3, customer_number: 'C0001', first_name: 'Mario', middle_name: '', last_name: 'Rossi', full_name: 'Mario Rossi',
  tax_code: 'RSSMRA80A01H501U', vat_number: '', phone: '', mobile: '+393331234567', email: '', birth_date: '1980-01-01',
  street_type: 'Via', street_name: 'Olivi', street_number: '1', street_snc: false, address: 'Via Olivi 1', residence: '',
  city: 'Bari', province: 'BA', postal_code: '70121', comune_code: '072006', country_code: 'IT',
  badge: '', conferitore: '', is_member: true, data_quality: { needs_correction: true, issues: ['missing_email'] },
}
const complete = { ...customerToForm(ROSSI), phone: '0801234567' }

describe('validateCustomer: the rules of the backend, before any request', () => {
  it('accepts the complete record of a person', () => {
    expect(validateCustomer(complete, t)).toEqual({})
  })

  it('refuses a tax code of 15 characters and a phone of 5 digits (F2)', () => {
    const errors = validateCustomer({ ...complete, tax_code: 'RSSMRA80A01H501', phone: '12345' }, t)
    expect(errors.tax_code).toBe(itLocale.customers.validation.tax_code_it)
    expect(errors.phone).toBe(itLocale.customers.validation.phone_invalid)
  })

  it('asks for at least a tax code or a VAT number, and a phone or a mobile', () => {
    const errors = validateCustomer({ ...complete, tax_code: '', phone: '', mobile: '' }, t)
    expect(errors._fiscal).toBe(itLocale.customers.validation.fiscal_required)
    expect(errors._phone).toBe(itLocale.customers.validation.phone_required)
  })

  it('names the wrong customer number and comune code with keys that exist (audit §6 i18n)', () => {
    const errors = validateCustomer({ ...complete, customer_number: 'C 01', comune_code: '1234567' }, t)
    expect(errors.customer_number).toBe(itLocale.customers.validation.customer_number)
    expect(errors.comune_code).toBe(itLocale.customers.validation.comune_code)
  })

  it('a foreign customer: no Italian lengths, a 2-3 letter province', () => {
    const errors = validateCustomer({ ...complete, country_code: 'DE', tax_code: 'X1', province: 'BAVARIA', postal_code: '80331' }, t)
    expect(errors.tax_code).toBeUndefined()
    expect(errors.province).toBe(itLocale.customers.validation.province_foreign)
    expect(errors.postal_code).toBeUndefined()
  })
})

describe('buildPayload and customerToForm', () => {
  it('normalizes as the server does and composes the address', () => {
    const payload = buildPayload({ ...complete, tax_code: 'rssmra80a01h501u', province: 'ba', street_snc: true, street_number: '', customer_number: '' })
    expect(payload).toMatchObject({ tax_code: 'RSSMRA80A01H501U', province: 'BA', street_number: 'SNC', address: 'Via Olivi SNC', full_name: 'Mario Rossi', birth_date: '1980-01-01' })
    expect(payload).not.toHaveProperty('customer_number') // empty: the server assigns it
  })

  it('the form of a record has every form field and turns nulls into empty fields', () => {
    const form = customerToForm({ ...ROSSI, email: null, birth_date: null, street_type: '' })
    expect(Object.keys(form).sort()).toEqual([...FORM_FIELDS].sort())
    expect(form).toMatchObject({ email: '', birth_date: '', street_type: 'Via', is_member: true })
  })

  it('opens a company saved with its name only in full_name with the name in «Cognome / Ragione sociale»', () => {
    const company = { ...ROSSI, first_name: '', middle_name: '', last_name: '', full_name: 'Società Agricola Olivi del Sud S.r.l.', customer_type: 2 }
    const form = customerToForm(company)
    expect(form.last_name).toBe('Società Agricola Olivi del Sud S.r.l.')
    expect(validateCustomer({ ...form, phone: '0801234567' }, t).last_name).toBeUndefined()
    // saving keeps the name
    expect(buildPayload(form).full_name).toBe('Società Agricola Olivi del Sud S.r.l.')
    // a person keeps the names it has
    expect(customerToForm(ROSSI).last_name).toBe(ROSSI.last_name)
  })
})

describe('a field edited in its cell', () => {
  it('refuses its own wrong value, and a rule of its group only when this change breaks it', () => {
    expect(validateField(ROSSI, 'mobile', '12345', t)).toBe(itLocale.customers.validation.phone_invalid)
    // Rossi has no phone: clearing the mobile leaves him with no number at all
    expect(validateField(ROSSI, 'mobile', '', t)).toBe(itLocale.customers.validation.phone_required)
    // an e-mail on a record that already misses a phone is still a correction worth saving
    expect(validateField({ ...ROSSI, mobile: '' }, 'email', 'mario@example.com', t)).toBeNull()
    expect(validateField(ROSSI, 'email', 'non-una-email', t)).toBe(itLocale.customers.validation.email_invalid)
  })

  it('normalizes the tax code and the VAT number as the form does', () => {
    expect(normalizeField('tax_code', ' rssmra80a01h501u ', ROSSI)).toBe('RSSMRA80A01H501U')
    expect(normalizeField('vat_number', 'IT 123', { country_code: 'IT' })).toBe('123')
    expect(fieldChange(ROSSI, 'mobile', '+393331234567')).toEqual({ changes: {}, base: {} })
    expect(fieldChange(ROSSI, 'mobile', '+393330000000')).toEqual({ changes: { mobile: '+393330000000' }, base: { mobile: '+393331234567' } })
  })
})

describe('customerChanges: only what changed, with its starting value', () => {
  it('sends the changed fields only, never the composed address', () => {
    const payload = buildPayload({ ...customerToForm(ROSSI), mobile: '+393330000000', street_number: '2' })
    const { changes, base } = customerChanges(ROSSI, payload)
    expect(changes).toEqual({ mobile: '+393330000000', street_number: '2' })
    expect(base).toEqual({ mobile: '+393331234567', street_number: '1' })
    expect(DERIVED_FIELDS).toContain('address')
  })

  it('a field stored in another shape is not a change the user made', () => {
    const legacy = { ...ROSSI, province: 'ba', street_type: '', tax_code: 'rssmra80a01h501u', birth_date: null, email: null }
    const { changes } = customerChanges(legacy, buildPayload(customerToForm(legacy)))
    expect(changes).toEqual({})
  })

  it('a field that was null keeps null as its starting value (the undo of a birth date sends null, never "")', () => {
    const unset = { ...ROSSI, birth_date: null }
    const { changes, base } = customerChanges(unset, buildPayload({ ...customerToForm(unset), birth_date: '1975-05-04' }))
    expect(changes).toEqual({ birth_date: '1975-05-04' })
    expect(base).toEqual({ birth_date: null })
    expect(fieldChange(unset, 'birth_date', '1975-05-04')).toEqual({ changes: { birth_date: '1975-05-04' }, base: { birth_date: null } })
    // an empty text stays the empty text the server has
    expect(fieldChange(ROSSI, 'email', 'a@b.it').base).toEqual({ email: '' })
  })

  it('the full name goes with a change of the names, from the record as it was', () => {
    const { changes, base } = customerChanges(ROSSI, buildPayload({ ...customerToForm(ROSSI), first_name: 'Marco' }))
    expect(changes).toEqual({ first_name: 'Marco', full_name: 'Marco Rossi' })
    expect(base).toEqual({ first_name: 'Mario', full_name: 'Mario Rossi' })
  })

  it('nothing typed, nothing sent; an emptied number is not a change', () => {
    expect(customerChanges(ROSSI, buildPayload(customerToForm(ROSSI))).changes).toEqual({})
    expect(customerChanges(ROSSI, buildPayload({ ...customerToForm(ROSSI), customer_number: '' })).changes).toEqual({})
  })

  it('every field of an edit has a label for the conflict dialog, in Italian and in English', () => {
    for (const locale of [itLocale, enLocale]) {
      for (const field of EDIT_FIELDS) {
        const label = locale.customers.form[field] ?? locale.customers.fields[field]
        expect(typeof label, `${field}`).toBe('string')
      }
    }
  })
})

describe('outboxCustomers: what the list shows of the operations still on this device', () => {
  const update = (id, state, body, opId) => ({ id: opId, type: 'customer.update', resource: `customer:${id}`, state, displayState: state, request: { body } })

  it('the changes still waiting show in the row; a conflict outranks them', () => {
    const { byCustomer, creations } = outboxCustomers([
      update(1, 'pending', { mobile: '+39333' }, 'a'),
      update(1, 'blocked', { email: 'm@example.com' }, 'b'),
      update(2, 'conflict', { phone: '080' }, 'c'),
      update(2, 'pending', { email: 'x@example.com' }, 'd'),
      update(3, 'done', { phone: '1' }, 'e'),
      { id: 'f', type: 'customer.create', resource: 'customer:op:f', state: 'pending', request: { body: { last_name: 'Nuovo' } } },
      { id: 'g', type: 'queue.set_status', resource: 'ticket:4', state: 'pending', request: { body: {} } },
    ])
    expect(byCustomer.get(1)).toMatchObject({ state: 'pending', opId: 'b', changes: { mobile: '+39333', email: 'm@example.com' } })
    expect(byCustomer.get(2)).toMatchObject({ state: 'conflict', opId: 'c' })
    expect(byCustomer.has(3)).toBe(false)
    expect(creations).toEqual([expect.objectContaining({ opId: 'f', state: 'pending', fields: { last_name: 'Nuovo' } })])
    expect(withPendingChanges(ROSSI, byCustomer.get(1))).toMatchObject({ mobile: '+39333', email: 'm@example.com', last_name: 'Rossi' })
  })
})

describe('parseServerError', () => {
  it('splits the messages per field from the general ones', () => {
    const label = (field) => `L:${field}`
    const parsed = parseServerError({ email: ['Indirizzo non valido.'], address: ['Indirizzo mancante.'], non_field_errors: ['Nome obbligatorio.'], code: 'x' }, label)
    expect(parsed.fields).toEqual({ email: 'Indirizzo non valido.' })
    expect(parsed.issues).toEqual([
      { key: 'email', label: 'L:email', text: 'Indirizzo non valido.' },
      { key: 'address', label: 'L:address', text: 'Indirizzo mancante.' },
    ])
    expect(parsed.message).toBe('Nome obbligatorio.')
  })
})

describe('qualityIssues: what is wrong, apart from what is only missing', () => {
  it('reads the codes of today and the objects with a severity alike', () => {
    expect(qualityIssues({ data_quality: { issues: ['invalid_tax_code', 'missing_email', 'missing_mobile'] } }))
      .toEqual({ corrections: ['invalid_tax_code'], warnings: ['missing_email', 'missing_mobile'] })
    expect(qualityIssues({ data_quality: { issues: [{ code: 'missing_address', severity: 'correction' }, { code: 'missing_email', severity: 'warning' }] } }))
      .toEqual({ corrections: ['missing_address'], warnings: ['missing_email'] })
    expect(qualityIssues({})).toEqual({ corrections: [], warnings: [] })
  })
})

describe('customerErrorText: the refusals about a customer', () => {
  const refusal = (code, extra = {}) => new ApiError('x', 409, { detail: 'testo del server', code, ...extra })
  it('translates the codes and their lists of records', () => {
    expect(customerErrorText(refusal('member_book_managed', { field: 'is_member' }), 'customers.delete_failed'))
      .toBe('Con la cooperativa attiva lo stato di socio si cambia dal libro soci.')
    expect(FIELD_CODES.member_book_managed).toBe('is_member')
    expect(customerErrorText(new ApiError('x', 409, { detail: '', code: 'customer_in_use', related: ['weighings', 'payments'] }), 'customers.delete_failed'))
      .toBe('Il cliente ha registrazioni collegate e non si può eliminare: pesate, incassi.')
    expect(customerErrorText(refusal('merge_blocked', { blockers: ['sian_operations', 'member', 'nuova_relazione'] }), 'customers.delete_failed'))
      .toBe('Il doppione non si può unire, perché ha a suo nome: operazioni SIAN, libro soci, nuova relazione.')
    expect(customerErrorText(new ApiError('Errore del server', 500, { detail: 'Errore del server' }), 'customers.delete_failed')).toBe('Errore del server')
  })
})
