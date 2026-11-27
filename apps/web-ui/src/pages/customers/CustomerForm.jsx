import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCheckbox,
  EuiComboBox,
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
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiTab,
  EuiTabs,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import moment from 'moment'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { getCountryOptions } from '../../lib/countries'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import { getOutbox } from '../../offline/runtime'
// Phase 2 slots of the flyout of an existing customer (fase-2-funzioni-competitor.md §5.5,
// fase-2-pagamenti-e-limiti.md §2.8). Their packages fill them without editing this form.
import ConsentPanel from '../../features/notifications/ConsentPanel'
import CreditBadge from '../../features/credits/CreditBadge'
import CustomerAccountPanel, { customerAccountTab } from '../../features/credits/CustomerAccountPanel'
import CustomerCompliancePanel, { customerComplianceTab } from '../../features/compliance/CustomerCompliancePanel'
import CustomerStockPanel, { customerStockTab } from '../../features/stock/CustomerStockPanel'
import CustomerEInvoicePanel, { customerEInvoiceTab } from '../../features/einvoicing/CustomerEInvoicePanel'
import SianSubjectCodeField from '../../features/sian/SianSubjectCodeField'
import { customerChanges } from './customerConflictFields'
import {
  STREET_TYPES,
  buildPayload,
  customerToForm,
  emptyForm,
  isItalian,
  normalizeTaxCode,
  normalizeVat,
  parseServerError,
  validateCustomer,
} from './customerValidation'
import useCustomerSave from './useCustomerSave'

// Maps the validation model (required, error, hint) onto EuiFormRow.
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

// The flyout of a new or an existing customer (docs/specs/fase-2-ux-offline.md WP7).
//   mode          'create' | 'edit'
//   original      edit: the customer as it was when the flyout opened. Its `version` is the
//                 If-Match of the save and its values are the starting point of the changes:
//                 a change made meanwhile by another office is never overwritten in silence
//                 (412, then the per-field merge of offline/operations.js and the ConflictModal)
//   liveCustomer  edit: the same customer as the list has it now (the slots show it)
//   initialForm   prefilled values (the outbox's "Modifica" of a refused operation)
//   replacesOpId  that refused operation: discarded once this save is accepted or queued
//   onSaved(result), onClose(), onChanged() (a slot changed the customer: reload the list)
// Online and offline alike the save goes through the outbox (useCustomerSave); offline the
// customer stays on this device for at most 24 h, only its filled or changed fields.
export default function CustomerForm({ user, mode, original, liveCustomer, initialForm, replacesOpId, onSaved, onClose, onChanged }) {
  const { t, i18n } = useTranslation()
  const { layout, touch: touchMode } = useLayoutMode()
  const { online } = useConnectivity()
  const save = useCustomerSave(user)
  const editing = mode === 'edit'
  const touchCss = touchMode ? TOUCH_TARGET : undefined

  const [form, setForm] = useState(() => initialForm || (editing ? customerToForm(original) : { ...emptyForm }))
  const [touched, setTouched] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [issues, setIssues] = useState([])
  const [saving, setSaving] = useState(false)
  const [nextNumber, setNextNumber] = useState('')
  const [communeOptions, setCommuneOptions] = useState([])
  const [communeLoading, setCommuneLoading] = useState(false)
  const [addressQuery, setAddressQuery] = useState('')
  const [addressSuggestions, setAddressSuggestions] = useState([])
  const [addressSearching, setAddressSearching] = useState(false)
  const [lookupError, setLookupError] = useState({})
  const communeTimer = useRef(null)
  const savingRef = useRef(false)

  const countryOptions = useMemo(() => getCountryOptions(i18n.language || 'it'), [i18n.language])
  const italian = isItalian(form.country_code)
  const errors = useMemo(() => validateCustomer(form, t), [form, t])
  const offlineAllowed = can(user, 'offline.customer_ops')
  // WH-P: the olive trader flag (STAFF); an existing customer shows it only once the server sends
  // the field, so a backend without it never gets a switch that would not be saved
  const traderShown = can(user, 'customers.manage') && (!editing || Object.prototype.hasOwnProperty.call(original ?? {}, 'is_olive_trader'))
  const saveBlocked = !online && !offlineAllowed

  // Tabs that features add to the flyout of an existing customer (fase-2-pagamenti-e-limiti.md
  // §2.8; amministrazione-sian-pacchetti.md §2 E0). Contract: customerAccountTab /
  // customerComplianceTab / customerStockTab / customerEInvoiceTab ({ user, customer }) ->
  // { id, labelKey, 'data-test-subj' } | null; the panel gets { customer, user, onChanged }.
  // With no tab the flyout is the form alone. While a tab is open the form stays mounted (what
  // was typed is kept) but hidden, and so is its save button.
  const slotCustomer = liveCustomer || original
  const customerTabs = editing && slotCustomer
    ? [
        { tab: customerAccountTab({ user, customer: slotCustomer }), Panel: CustomerAccountPanel },
        { tab: customerComplianceTab({ user, customer: slotCustomer }), Panel: CustomerCompliancePanel },
        { tab: customerStockTab({ user, customer: slotCustomer }), Panel: CustomerStockPanel },
        // wave G (WG-F): the customer's FatturaPA data (recipient code, PEC, fiscal regime) and their check
        { tab: customerEInvoiceTab({ user, customer: slotCustomer }), Panel: CustomerEInvoicePanel },
      ].filter((entry) => entry.tab)
    : []
  const [tabId, setTabId] = useState(null) // null: the form
  const activeTab = customerTabs.find((entry) => entry.tab.id === tabId)

  const label = (field) => t(`customers.fields.${field}`, { defaultValue: field })
  const err = (key) => ((touched[key] || submitted) ? errors[key] : undefined) || serverErrors[key]
  const touch = (key) => setTouched((previous) => ({ ...previous, [key]: true }))
  const set = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setServerErrors((previous) => (previous[key] ? { ...previous, [key]: undefined } : previous))
  }
  const subj = (field) => `customer-form-${field}`

  // the number the server assigns when the field stays empty: shown, never prefilled (two
  // operators would both submit it and the second save would fail)
  useEffect(() => {
    if (editing) return undefined
    const controller = new AbortController()
    apiFetch('/customers/next-number/', { signal: controller.signal })
      .then((data) => setNextNumber(data?.next_customer_number || ''))
      .catch(() => setNextNumber('')) // a hint only: without it the field says "assigned automatically"
    return () => controller.abort()
  }, [editing])

  useEffect(() => () => clearTimeout(communeTimer.current), [])

  useEffect(() => {
    if (!italian) {
      setAddressSuggestions([])
      return undefined
    }
    const query = addressQuery.trim()
    if (query.length < 5) {
      setAddressSuggestions([])
      return undefined
    }
    const controller = new AbortController()
    const handle = setTimeout(async () => {
      setAddressSearching(true)
      try {
        const data = await apiFetch(`/address/suggestions/?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        setAddressSuggestions(Array.isArray(data) ? data : [])
        setLookupError((previous) => ({ ...previous, address: null }))
      } catch (error) {
        if (error?.name === 'AbortError') return
        setAddressSuggestions([])
        setLookupError((previous) => ({ ...previous, address: describeError(error, t('customers.form.lookup_failed')) }))
      } finally {
        setAddressSearching(false)
      }
    }, 400)
    return () => {
      clearTimeout(handle)
      controller.abort()
    }
  }, [addressQuery, italian, t])

  const loadCommuneOptions = (search) => {
    clearTimeout(communeTimer.current)
    if ((search || '').trim().length < 2) {
      setCommuneOptions([])
      return
    }
    communeTimer.current = setTimeout(async () => {
      setCommuneLoading(true)
      try {
        const data = await apiFetch(`/istat/communes/?search=${encodeURIComponent(search)}`)
        setCommuneOptions(Array.isArray(data) ? data.slice(0, 20) : [])
        setLookupError((previous) => ({ ...previous, commune: null }))
      } catch (error) {
        setCommuneOptions([])
        setLookupError((previous) => ({ ...previous, commune: describeError(error, t('customers.form.lookup_failed')) }))
      } finally {
        setCommuneLoading(false)
      }
    }, 250)
  }

  const handleCountryChange = (code) => {
    setForm((previous) => ({
      ...previous,
      country_code: code,
      comune_code: '',
      province: isItalian(code) ? '' : previous.province,
      city: isItalian(code) === isItalian(previous.country_code) ? previous.city : '',
    }))
    setCommuneOptions([])
  }

  const applyCommune = (item) => {
    setForm((previous) => ({ ...previous, city: item.name, province: item.province, comune_code: item.code }))
    setCommuneOptions([])
  }

  const applyAddressSuggestion = (item) => {
    setForm((previous) => ({
      ...previous,
      street_type: STREET_TYPES.includes(item.street_type) ? item.street_type : previous.street_type,
      street_name: item.street_name || previous.street_name,
      street_number: item.street_number || previous.street_number,
      street_snc: item.street_number ? false : previous.street_snc,
      city: item.city || previous.city,
      postal_code: item.postal_code || previous.postal_code,
      province: item.province || previous.province,
      comune_code: item.comune_code || previous.comune_code,
    }))
    setAddressQuery('')
    setAddressSuggestions([])
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (savingRef.current || saveBlocked) return
    setSubmitted(true)
    setFormError('')
    setIssues([])
    if (Object.keys(errors).length) {
      setIssues(Object.entries(errors).map(([key, message]) => ({ key, label: label(key), text: message })))
      setFormError(t('customers.validation.fix_errors'))
      return
    }
    const payload = buildPayload(form)
    savingRef.current = true
    setSaving(true)
    try {
      let result
      if (editing) {
        const { changes, base } = customerChanges(original, payload)
        if (Object.keys(changes).length === 0) {
          if (replacesOpId) await getOutbox().discard(replacesOpId)
          onClose()
          return
        }
        result = await save.update(original, changes, base)
      } else {
        result = await save.create(payload)
      }
      if (!result) return // another save of this form is running
      if (replacesOpId) await getOutbox().discard(replacesOpId)
      onSaved(result)
    } catch (error) {
      if (error instanceof ApiError && error.status === 400 && error.data && typeof error.data === 'object') {
        const parsed = parseServerError(error.data, label)
        setServerErrors(parsed.fields)
        setIssues(parsed.issues)
        setFormError(parsed.message || (parsed.issues.length ? t('customers.validation.server_fields') : t('customers.validation.server_generic')))
      } else {
        setFormError(describeError(error, t('customers.validation.server_generic')))
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const close = () => {
    if (!savingRef.current) onClose()
  }

  return (
    <EuiFlyout
      aria-labelledby="customer-form-heading"
      size={layout === 'phone' ? 'fill' : 720}
      maxWidth="100%"
      onClose={close}
      ownFocus
      data-test-subj="customer-form"
    >
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s">
          <h2 id="customer-form-heading">
            {editing ? t('customers.form.edit_customer', { number: original?.customer_number || '—' }) : t('customers.form.new_customer')}
          </h2>
        </EuiTitle>
        {/* Slot (WP-PAG, fase-2-pagamenti-e-limiti.md §2.8): the customer's open or overdue
            credit next to the title. Contract { credit, customer, user, context: 'customer' };
            it decides its own visibility (credits.read) and renders an EuiBadge or nothing. */}
        {editing && slotCustomer && <CreditBadge customer={slotCustomer} credit={slotCustomer.customer_credit} user={user} context="customer" />}
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {customerTabs.length > 0 && (
          <>
            <EuiTabs size="s">
              <EuiTab isSelected={!activeTab} onClick={() => setTabId(null)} data-test-subj="customer-form-tab">{t('fase2.customer_form_tab')}</EuiTab>
              {customerTabs.map(({ tab }) => (
                <EuiTab key={tab.id} isSelected={activeTab?.tab.id === tab.id} onClick={() => setTabId(tab.id)} data-test-subj={tab['data-test-subj']}>{t(tab.labelKey)}</EuiTab>
              ))}
            </EuiTabs>
            <EuiSpacer size="m" />
          </>
        )}
        {/* Slots (WP-PAG+ADM-5 "Contabilità", ADM-1 "Conformità", ADM-2 "Conto deposito"): the content of the selected tab. */}
        {activeTab && <activeTab.Panel customer={slotCustomer} user={user} onChanged={onChanged} />}
        {!activeTab && !online && (
          <>
            <EuiCallOut
              color={saveBlocked ? 'danger' : 'warning'}
              iconType="offline"
              size="s"
              title={saveBlocked ? t('customers.form.offline_blocked') : t('customers.form.offline_notice')}
              data-test-subj="customer-form-offline"
            />
            <EuiSpacer size="m" />
          </>
        )}
        {formError && !activeTab && (
          <>
            <EuiCallOut color="danger" size="s" title={formError} data-test-subj="customer-form-error">
              {issues.length > 0 && (
                <ul>
                  {issues.map((issue) => <li key={issue.key}><strong>{issue.label}:</strong> {issue.text}</li>)}
                </ul>
              )}
            </EuiCallOut>
            <EuiSpacer size="m" />
          </>
        )}
        <EuiForm component="form" id="customer-form" onSubmit={handleSubmit} noValidate hidden={Boolean(activeTab)}>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('customers.form.registry_section')}</h3>} description={t('customers.form.registry_description')}>
            <Field
              label={t('customers.form.number_label')}
              error={err('customer_number')}
              hint={!editing && nextNumber ? t('customers.quality.next_number_hint', { number: nextNumber }) : t('customers.quality.auto_number_hint')}
            >
              <EuiFieldText fullWidth value={form.customer_number} maxLength={32} isInvalid={Boolean(err('customer_number'))} onBlur={() => touch('customer_number')}
                onChange={(e) => set('customer_number', e.target.value.trim())} placeholder={t('customers.placeholders.customer_number')} data-test-subj={subj('customer_number')} />
            </Field>
            <Field label={t('customers.form.last_name')} required error={err('last_name')}>
              <EuiFieldText fullWidth value={form.last_name} isInvalid={Boolean(err('last_name'))} onBlur={() => touch('last_name')}
                onChange={(e) => set('last_name', e.target.value)} placeholder={t('customers.placeholders.last_name')} data-test-subj={subj('last_name')} />
            </Field>
            <Field label={t('customers.form.first_name')} required={!form.vat_number} error={err('first_name')}>
              <EuiFieldText fullWidth value={form.first_name} isInvalid={Boolean(err('first_name'))} onBlur={() => touch('first_name')}
                onChange={(e) => set('first_name', e.target.value)} placeholder={t('customers.placeholders.first_name')} data-test-subj={subj('first_name')} />
            </Field>
            <Field label={t('customers.form.middle_name')}>
              <EuiFieldText fullWidth value={form.middle_name} onChange={(e) => set('middle_name', e.target.value)} placeholder={t('customers.placeholders.middle_name')} data-test-subj={subj('middle_name')} />
            </Field>
            <Field label={t('customers.form.birth_date')} error={err('birth_date')}>
              <EuiDatePicker
                fullWidth
                selected={form.birth_date ? moment(form.birth_date) : null}
                isInvalid={Boolean(err('birth_date'))}
                onBlur={() => touch('birth_date')}
                onChange={(date) => set('birth_date', date ? date.format('YYYY-MM-DD') : '')}
                dateFormat="DD/MM/YYYY"
                showYearDropdown
                data-test-subj={subj('birth_date')}
              />
            </Field>
          </EuiDescribedFormGroup>

          <EuiDescribedFormGroup
            fullWidth
            title={<h3>{t('customers.form.tax_section')}</h3>}
            description={(touched._fiscal || submitted) && errors._fiscal ? <EuiText size="s" color="danger">{errors._fiscal}</EuiText> : undefined}
          >
            <Field label={t('customers.form.tax_code')} error={err('tax_code')} hint={italian ? t('customers.form.tax_code_hint') : t('customers.form.tax_code_hint_foreign')}>
              <EuiFieldText fullWidth value={form.tax_code} maxLength={italian ? 16 : 20} isInvalid={Boolean(err('tax_code'))}
                onBlur={() => { touch('tax_code'); touch('_fiscal') }}
                onChange={(e) => set('tax_code', normalizeTaxCode(e.target.value))} placeholder={t('customers.placeholders.tax_code')} data-test-subj={subj('tax_code')} />
            </Field>
            <Field label={t('customers.form.vat_number')} error={err('vat_number')} hint={italian ? t('customers.form.vat_hint') : t('customers.form.vat_hint_foreign')}>
              <EuiFieldText fullWidth value={form.vat_number} maxLength={italian ? 11 : 20} isInvalid={Boolean(err('vat_number'))}
                onBlur={() => { touch('vat_number'); touch('_fiscal') }}
                onChange={(e) => set('vat_number', normalizeVat(e.target.value, form.country_code))}
                placeholder={italian ? t('customers.placeholders.vat_number') : t('customers.placeholders.vat_number_foreign')} data-test-subj={subj('vat_number')} />
            </Field>
          </EuiDescribedFormGroup>

          <EuiDescribedFormGroup
            fullWidth
            title={<h3>{t('customers.form.contact_section')}</h3>}
            description={(touched._phone || submitted) && errors._phone ? <EuiText size="s" color="danger">{errors._phone}</EuiText> : undefined}
          >
            <Field label={t('customers.form.phone')} error={err('phone')}>
              <EuiFieldText fullWidth type="tel" inputMode="tel" value={form.phone} isInvalid={Boolean(err('phone'))}
                onBlur={() => { touch('phone'); touch('_phone') }}
                onChange={(e) => set('phone', e.target.value)} placeholder={t('customers.placeholders.phone')} data-test-subj={subj('phone')} />
            </Field>
            <Field label={t('customers.form.mobile')} error={err('mobile')}>
              <EuiFieldText fullWidth type="tel" inputMode="tel" value={form.mobile} isInvalid={Boolean(err('mobile'))}
                onBlur={() => { touch('mobile'); touch('_phone') }}
                onChange={(e) => set('mobile', e.target.value)} placeholder={t('customers.placeholders.mobile')} data-test-subj={subj('mobile')} />
            </Field>
            <Field label={t('customers.form.email')} error={err('email')}>
              <EuiFieldText fullWidth type="email" inputMode="email" value={form.email} isInvalid={Boolean(err('email'))} onBlur={() => touch('email')}
                onChange={(e) => set('email', e.target.value)} placeholder={t('customers.placeholders.email')} data-test-subj={subj('email')} />
            </Field>
          </EuiDescribedFormGroup>

          <EuiDescribedFormGroup fullWidth title={<h3>{t('customers.form.address_section')}</h3>}>
            <Field label={t('customers.form.country_label')}>
              <EuiSelect fullWidth value={form.country_code} options={countryOptions} onChange={(e) => handleCountryChange(e.target.value)} data-test-subj={subj('country_code')} />
            </Field>

            {italian && online && (
              <Field label={t('customers.form.address_search_label')} hint={lookupError.address || t('customers.form.address_search_hint')}>
                <EuiComboBox
                  fullWidth
                  async
                  isLoading={addressSearching}
                  singleSelection={{ asPlainText: true }}
                  placeholder={t('customers.form.address_search_hint')}
                  options={addressSuggestions.map((item, index) => ({ label: item.display, value: index }))}
                  selectedOptions={[]}
                  onSearchChange={setAddressQuery}
                  onChange={(selected) => {
                    const chosen = addressSuggestions[selected[0]?.value]
                    if (chosen) applyAddressSuggestion(chosen)
                  }}
                  data-test-subj={subj('address_search')}
                />
              </Field>
            )}

            <Field label={t('customers.form.street_type')}>
              <EuiSelect fullWidth value={form.street_type} onChange={(e) => set('street_type', e.target.value)} options={STREET_TYPES.map((type) => ({ value: type, text: type }))} data-test-subj={subj('street_type')} />
            </Field>
            <Field label={t('customers.form.street_name')} required error={err('street_name')}>
              <EuiFieldText fullWidth value={form.street_name} isInvalid={Boolean(err('street_name'))} onBlur={() => touch('street_name')}
                onChange={(e) => set('street_name', e.target.value)} placeholder={t('customers.placeholders.street_name')} data-test-subj={subj('street_name')} />
            </Field>
            <Field label={t('customers.form.street_number')} required error={err('street_number')}>
              <EuiFieldText fullWidth value={form.street_snc ? '' : form.street_number} disabled={form.street_snc}
                isInvalid={Boolean(err('street_number'))} onBlur={() => touch('street_number')}
                onChange={(e) => set('street_number', e.target.value)} placeholder={t('customers.placeholders.street_number')} data-test-subj={subj('street_number')} />
            </Field>
            <EuiFormRow fullWidth>
              <EuiCheckbox id="customer-form-street-snc" checked={form.street_snc} onChange={(e) => set('street_snc', e.target.checked)} label={t('customers.form.street_snc')} data-test-subj={subj('street_snc')} />
            </EuiFormRow>
            <Field label={t('customers.form.residence')} hint={t('customers.form.residence_hint')}>
              <EuiFieldText fullWidth value={form.residence} onChange={(e) => set('residence', e.target.value)} placeholder={t('customers.placeholders.residence')} data-test-subj={subj('residence')} />
            </Field>

            {italian ? (
              <>
                <Field label={t('customers.form.city_label')} hint={lookupError.commune || (online ? undefined : t('customers.form.commune_offline'))}>
                  <EuiComboBox
                    fullWidth
                    async
                    isLoading={communeLoading}
                    singleSelection={{ asPlainText: true }}
                    placeholder={t('customers.form.commune_placeholder')}
                    options={communeOptions.map((commune) => ({ label: `${commune.name} (${commune.province})`, value: commune.code, commune }))}
                    selectedOptions={form.city ? [{ label: form.province ? `${form.city} (${form.province})` : form.city, value: form.comune_code }] : []}
                    onSearchChange={loadCommuneOptions}
                    onChange={(selected) => {
                      if (selected[0]?.commune) applyCommune(selected[0].commune)
                      else setForm((previous) => ({ ...previous, city: '', province: '', comune_code: '' }))
                    }}
                    data-test-subj={subj('city')}
                  />
                </Field>
                <Field label={t('customers.form.province_label')} hint={t('customers.form.province_from_commune')}>
                  <EuiFieldText fullWidth value={form.province} readOnly data-test-subj={subj('province')} />
                </Field>
                <Field label={t('customers.form.comune_code_label')} error={err('comune_code')} hint={t('customers.form.comune_code_from_commune')}>
                  <EuiFieldText fullWidth value={form.comune_code} readOnly data-test-subj={subj('comune_code')} />
                </Field>
                <Field label={t('customers.form.postal_code')} error={err('postal_code')} hint={t('customers.form.postal_code_hint')}>
                  <EuiFieldText fullWidth value={form.postal_code} maxLength={5} inputMode="numeric" isInvalid={Boolean(err('postal_code'))} onBlur={() => touch('postal_code')}
                    onChange={(e) => set('postal_code', e.target.value.replace(/\D/g, ''))} placeholder={t('customers.placeholders.postal_code')} data-test-subj={subj('postal_code')} />
                </Field>
              </>
            ) : (
              <>
                <Field label={t('customers.form.city_foreign')}>
                  <EuiFieldText fullWidth value={form.city} onChange={(e) => set('city', e.target.value)} data-test-subj={subj('city')} />
                </Field>
                <Field label={t('customers.form.region_foreign')} error={err('province')} hint={t('customers.form.region_foreign_hint')}>
                  <EuiFieldText fullWidth value={form.province} maxLength={3} isInvalid={Boolean(err('province'))} onBlur={() => touch('province')}
                    onChange={(e) => set('province', e.target.value.toUpperCase())} data-test-subj={subj('province')} />
                </Field>
                <Field label={t('customers.form.postal_code')} error={err('postal_code')}>
                  <EuiFieldText fullWidth value={form.postal_code} maxLength={10} isInvalid={Boolean(err('postal_code'))} onBlur={() => touch('postal_code')}
                    onChange={(e) => set('postal_code', e.target.value.toUpperCase())} data-test-subj={subj('postal_code')} />
                </Field>
              </>
            )}
          </EuiDescribedFormGroup>

          <EuiDescribedFormGroup fullWidth title={<h3>{t('customers.form.additional_section')}</h3>}>
            <Field label={t('customers.form.badge')}>
              <EuiFieldText fullWidth value={form.badge} onChange={(e) => set('badge', e.target.value)} data-test-subj={subj('badge')} />
            </Field>
            <Field label={t('customers.form.conferitore')} error={err('conferitore')}>
              <EuiSelect
                fullWidth
                value={form.conferitore}
                onChange={(e) => set('conferitore', e.target.value)}
                options={[
                  { value: '', text: '—' },
                  { value: 'S', text: t('customers.form.conferitore_s') },
                  { value: 'N', text: t('customers.form.conferitore_n') },
                  { value: 'Y', text: t('customers.form.conferitore_y') },
                ]}
                data-test-subj={subj('conferitore')}
              />
            </Field>
            <EuiFormRow fullWidth>
              <EuiSwitch label={t('customers.form.is_member')} checked={form.is_member} onChange={(e) => set('is_member', e.target.checked)} data-test-subj={subj('is_member')} />
            </EuiFormRow>
            {traderShown && (
              <EuiFormRow fullWidth helpText={t('customers.form.is_olive_trader_help')}>
                <EuiSwitch label={t('customers.form.is_olive_trader')} checked={form.is_olive_trader} onChange={(e) => set('is_olive_trader', e.target.checked)}
                  data-test-subj={subj('is_olive_trader')} />
              </EuiFormRow>
            )}
          </EuiDescribedFormGroup>
        </EuiForm>
        {/* Slot (WP-AVV, fase-2-funzioni-competitor.md F8 and §5.5): consent to the notices and
            the customer's language, existing customers only. Contract { customer, user,
            onChanged }; it decides its own visibility. Outside the form: its own save
            (notice-consent-save) must not submit the customer form. */}
        {editing && slotCustomer && !activeTab && <ConsentPanel customer={slotCustomer} user={user} onChanged={onChanged} />}
        {/* ADM-4: the customer's subject code at the SIAN (its own PUT, sian.edit), existing customers only */}
        {editing && slotCustomer && !activeTab && <SianSubjectCodeField customer={slotCustomer} user={user} />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={close} isDisabled={saving} data-test-subj="customer-form-cancel" css={touchCss}>{t('customers.form.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          {!activeTab && (
            <EuiFlexItem grow={false}>
              <EuiButton type="submit" form="customer-form" fill isLoading={saving} isDisabled={saveBlocked} data-test-subj="customer-form-save" css={touchCss}>
                {t('customers.form.save')}
              </EuiButton>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
