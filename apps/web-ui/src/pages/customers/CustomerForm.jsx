import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Box, Button, Checkbox, Fieldset, Group, List, Loader, NativeSelect, Select, SimpleGrid, Stack, Switch, Tabs, Text, TextInput } from '@mantine/core'
import { IconWifiOff } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { getCountryOptions } from '../../lib/countries'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { getOutbox } from '../../offline/runtime'
import { DateField, ErrorAlert, FormDrawer, Notice } from '../../ui'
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
import { qualityIssues } from './customerQuality'
import CustomerMergeModal from './CustomerMergeModal'
import useCustomerSave from './useCustomerSave'
import { FIELD_CODES, customerErrorText } from './customerErrors'
import { loadOverview } from '../../features/cooperative/cooperativeApi'

const FORM_ID = 'customer-form'
const FORM_TAB = 'form'
// a group's error ("at least one of") is fixed in its first field
const GROUP_FIELD = Object.freeze({ _fiscal: 'tax_code', _phone: 'phone' })
const fieldId = (field) => `${FORM_ID}-${field}`
// the server already filtered the suggestions: the select must not filter them again
const KEEP_ALL = ({ options }) => options
const CURRENT_COMMUNE = '__current'
// the address search waits for the typing to pause: the server allows one search a second
const ADDRESS_DELAY_MS = 1000
const ADDRESS_LOOKUP_DOWN = new Set(['address_lookup_failed', 'address_lookup_unavailable'])
const retryAfterMs = (error) => (Number(error.headers?.get?.('Retry-After')) || 1) * 1000
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    reject(new DOMException('Aborted', 'AbortError'))
  }, { once: true })
})

// The flyout of a new or an existing customer.
//   mode          'create' | 'edit'
//   original      edit: the customer as it was when the flyout opened. Its `version` is the
//                 If-Match of the save and its values are the starting point of the changes: a
//                 change made meanwhile by another office is never overwritten in silence (412,
//                 then the per-field merge of offline/operations.js and the ConflictModal)
//   liveCustomer  edit: the same customer as the list has it now (the tabs show it)
//   initialForm   prefilled values (the outbox's "Modifica" of a refused operation)
//   replacesOpId  that refused operation: discarded once this save is accepted or queued
//   onSaved(result), onClose(), onChanged() (a tab changed the customer: reload the list)
// Online and offline alike the save goes through the outbox (useCustomerSave); offline the
// customer stays on this device for at most 24 h, only its filled or changed fields.
export default function CustomerForm({ user, mode, original, liveCustomer, initialForm, replacesOpId, onSaved, onClose, onChanged }) {
  const { t, i18n } = useTranslation()
  const { online } = useConnectivity()
  const save = useCustomerSave(user)
  const editing = mode === 'edit'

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
  // the installer may turn the address lookup off: the search field goes, the fields stay
  const [addressLookupOff, setAddressLookupOff] = useState(false)
  const [addressSearching, setAddressSearching] = useState(false)
  const [lookupError, setLookupError] = useState({})
  const communeTimer = useRef(null)
  const savingRef = useRef(false)
  const formRef = useRef(null)

  const countryOptions = useMemo(() => getCountryOptions(i18n.language || 'it').map((option) => ({ value: option.value, label: option.text })), [i18n.language])
  const italian = isItalian(form.country_code)
  const errors = useMemo(() => validateCustomer(form, t), [form, t])
  const offlineAllowed = can(user, 'offline.customer_ops')
  // the flags of the STAFF (olive trader, oil operator): an existing customer shows one only once
  // the server sends its field, so a backend without it never gets a control that would not be saved
  const staffFlagShown = (field) => can(user, 'customers.manage') && (!editing || Object.prototype.hasOwnProperty.call(original ?? {}, field))
  const saveBlocked = !online && !offlineAllowed

  // The tabs the features add to an existing customer, each ({ user, customer }) -> { id,
  // labelKey, 'data-test-subj' } | null; the panel gets { customer, user, onChanged }. While a tab
  // is open the form stays mounted (what was typed is kept) but hidden, and so is its save.
  const slotCustomer = liveCustomer || original
  const customerTabs = editing && slotCustomer
    ? [
        { tab: customerAccountTab({ user, customer: slotCustomer }), Panel: CustomerAccountPanel },
        { tab: customerComplianceTab({ user, customer: slotCustomer }), Panel: CustomerCompliancePanel },
        { tab: customerStockTab({ user, customer: slotCustomer }), Panel: CustomerStockPanel },
        { tab: customerEInvoiceTab({ user, customer: slotCustomer }), Panel: CustomerEInvoicePanel },
      ].filter((entry) => entry.tab)
    : []
  // what the server finds wrong in the record, and what is only missing (data_quality.issues)
  const quality = editing ? qualityIssues(slotCustomer) : { corrections: [], warnings: [] }
  const issueText = (codes) => codes.map((code) => t(`customers.quality.issues.${code}`, { defaultValue: code })).join(', ')
  const [merging, setMerging] = useState(false)
  const canMerge = editing && Boolean(original?.id) && can(user, 'customers.merge')
  const [tabId, setTabId] = useState(FORM_TAB)
  const activeTab = customerTabs.find((entry) => entry.tab.id === tabId)

  const label = (field) => t(`customers.fields.${field}`, { defaultValue: field })
  const err = (key) => ((touched[key] || submitted) ? errors[key] : undefined) || serverErrors[key]
  const touch = (key) => setTouched((previous) => ({ ...previous, [key]: true }))
  const set = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setServerErrors((previous) => (previous[key] ? { ...previous, [key]: undefined } : previous))
  }
  const subj = (field) => `customer-form-${field}`
  const groupError = (key) => ((touched[key] || submitted) && errors[key] ? errors[key] : null)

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

  // with the cooperative on, the members' book decides who is a member: the server refuses the
  // switch (409 member_book_managed), the form says so before. Without the overview, the server's
  // refusal still shows under the field. Offline it is not read, so the switch waits for the network.
  const [memberBook, setMemberBook] = useState(false)
  useEffect(() => {
    if (!online || !can(user, 'customers.manage')) return undefined
    const controller = new AbortController()
    loadOverview({ signal: controller.signal }).then((overview) => setMemberBook(overview?.enabled === true)).catch(() => {})
    return () => controller.abort()
  }, [online, user])

  useEffect(() => {
    const query = addressQuery.trim()
    if (!italian || addressLookupOff || query.length < 5) {
      setAddressSuggestions([])
      return undefined
    }
    const controller = new AbortController()
    const path = `/address/suggestions/?q=${encodeURIComponent(query)}`
    const handle = setTimeout(async () => {
      setAddressSearching(true)
      try {
        let data
        try {
          data = await apiFetch(path, { signal: controller.signal })
        } catch (error) {
          // the installation's one search a second (Nominatim's policy): once more after Retry-After
          if (!(error instanceof ApiError && error.code === 'address_lookup_busy')) throw error
          await pause(retryAfterMs(error), controller.signal)
          data = await apiFetch(path, { signal: controller.signal })
        }
        setAddressSuggestions(Array.isArray(data) ? data : [])
        setLookupError((previous) => ({ ...previous, address: null }))
      } catch (error) {
        if (error?.name === 'AbortError') return
        setAddressSuggestions([])
        if (error instanceof ApiError && error.code === 'address_lookup_busy') return // still busy: the next keystroke searches again
        // the service does not answer, or cannot be used now (503 address_lookup_unavailable): typed by hand
        if (error instanceof ApiError && ADDRESS_LOOKUP_DOWN.has(error.code)) {
          setLookupError((previous) => ({ ...previous, address: customerErrorText(error, 'customers.form.lookup_failed') }))
          return
        }
        if (error instanceof ApiError && error.code === 'address_lookup_disabled') setAddressLookupOff(true)
        else setLookupError((previous) => ({ ...previous, address: describeError(error, t('customers.form.lookup_failed')) }))
      } finally {
        setAddressSearching(false)
      }
    }, ADDRESS_DELAY_MS)
    return () => {
      clearTimeout(handle)
      controller.abort()
    }
  }, [addressQuery, italian, addressLookupOff, t])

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

  // the focus on the first field in error, in the order of the form, once its error is on screen
  const focusFirstError = (keys) => {
    const ids = new Set(keys.map((key) => fieldId(GROUP_FIELD[key] ?? key)))
    Array.from(formRef.current?.elements ?? []).find((element) => ids.has(element.id) && !element.disabled)?.focus()
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (savingRef.current || saveBlocked) return
    setSubmitted(true)
    setFormError('')
    setIssues([])
    if (Object.keys(errors).length) {
      flushSync(() => {
        setIssues(Object.entries(errors).map(([key, message]) => ({ key, label: label(key), text: message })))
        setFormError(t('customers.validation.fix_errors'))
      })
      focusFirstError(Object.keys(errors))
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
      if (error instanceof ApiError && FIELD_CODES[error.code]) {
        const field = error.data?.field || FIELD_CODES[error.code]
        const text = customerErrorText(error, 'customers.validation.server_generic')
        flushSync(() => {
          setServerErrors({ [field]: text })
          setIssues([{ key: field, label: label(field), text }])
          setFormError(t('customers.validation.server_fields'))
        })
        focusFirstError([field])
      } else if (error instanceof ApiError && error.status === 400 && error.data && typeof error.data === 'object') {
        const parsed = parseServerError(error.data, label)
        flushSync(() => {
          setServerErrors(parsed.fields)
          setIssues(parsed.issues)
          setFormError(parsed.message || (parsed.issues.length ? t('customers.validation.server_fields') : t('customers.validation.server_generic')))
        })
        focusFirstError(Object.keys(parsed.fields))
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

  const text = (field, extra = {}) => (
    <TextInput
      id={fieldId(field)}
      value={form[field]}
      error={err(field)}
      onBlur={() => touch(field)}
      onChange={(event) => set(field, event.currentTarget.value)}
      data-test-subj={subj(field)}
      {...extra}
    />
  )

  const addressOptions = addressSuggestions.map((item, index) => ({ value: String(index), label: item.display }))
  const communeData = communeOptions.map((commune) => ({ value: commune.code, label: `${commune.name} (${commune.province})` }))
  const communeValue = form.comune_code || (form.city ? CURRENT_COMMUNE : null)
  const communeLabel = form.province ? `${form.city} (${form.province})` : form.city
  if (communeValue && !communeData.some((option) => option.value === communeValue)) communeData.unshift({ value: communeValue, label: communeLabel })

  const title = (
    <Group gap="xs" wrap="wrap" component="span">
      <span id="customer-form-heading">
        {editing ? t('customers.form.edit_customer', { number: original?.customer_number || '—' }) : t('customers.form.new_customer')}
      </span>
      {editing && slotCustomer && <CreditBadge customer={slotCustomer} credit={slotCustomer.customer_credit} user={user} context="customer" />}
    </Group>
  )

  return (
    <FormDrawer
      title={title}
      size="lg"
      onClose={close}
      busy={saving}
      footer={(
        <Group justify="space-between">
          <Group gap="sm">
            <Button variant="default" onClick={close} disabled={saving} data-test-subj="customer-form-cancel">{t('customers.form.cancel')}</Button>
            {canMerge && !activeTab && (
              <OnlineOnly showReason={false}>
                <Button variant="subtle" onClick={() => setMerging(true)} disabled={saving} data-test-subj="customer-form-merge-open">{t('customers.merge.open')}</Button>
              </OnlineOnly>
            )}
          </Group>
          {!activeTab && (
            <Button variant="filled" type="submit" form={FORM_ID} loading={saving} disabled={saveBlocked} data-test-subj="customer-form-save">
              {t('customers.form.save')}
            </Button>
          )}
        </Group>
      )}
      data-test-subj="customer-form"
    >
      {customerTabs.length > 0 && (
        <Tabs value={activeTab ? tabId : FORM_TAB} onChange={(value) => setTabId(value || FORM_TAB)} keepMounted={false}>
          <Tabs.List>
            <Tabs.Tab value={FORM_TAB} data-test-subj="customer-form-tab">{t('customers.form_tab')}</Tabs.Tab>
            {customerTabs.map(({ tab }) => (
              <Tabs.Tab key={tab.id} value={tab.id} data-test-subj={tab['data-test-subj']}>{t(tab.labelKey)}</Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
      )}
      {activeTab && <activeTab.Panel customer={slotCustomer} user={user} onChanged={onChanged} />}
      {!activeTab && !online && (
        saveBlocked
          ? <ErrorAlert error={t('customers.form.offline_blocked')} icon={<IconWifiOff size={18} />} data-test-subj="customer-form-offline" />
          : <Notice tone="warning" icon={<IconWifiOff size={18} />} title={t('customers.form.offline_notice')} data-test-subj="customer-form-offline" />
      )}
      {(quality.corrections.length > 0 || quality.warnings.length > 0) && !activeTab && (
        <Stack gap="xs" data-test-subj="customer-form-quality">
          {quality.corrections.length > 0 && (
            <Notice tone="warning" title={t('customers.quality.corrections_title')} data-test-subj="customer-form-quality-corrections">
              {issueText(quality.corrections)}
            </Notice>
          )}
          {quality.warnings.length > 0 && (
            <Notice tone="info" title={t('customers.quality.warnings_title')} data-test-subj="customer-form-quality-warnings">
              {issueText(quality.warnings)}
            </Notice>
          )}
        </Stack>
      )}
      {formError && !activeTab && (
        <ErrorAlert error={formError} data-test-subj="customer-form-error">
          {issues.length > 0 && (
            <List size="sm" mt={4}>
              {issues.map((issue) => <List.Item key={issue.key}><strong>{issue.label}:</strong> {issue.text}</List.Item>)}
            </List>
          )}
        </ErrorAlert>
      )}
      <Box component="form" id={FORM_ID} ref={formRef} onSubmit={handleSubmit} noValidate hidden={Boolean(activeTab)}>
        <Stack gap="md">
          <Fieldset legend={t('customers.form.registry_section')}>
            <Stack gap="sm">
              <Text size="sm" c="dimmed">{t('customers.form.registry_description')}</Text>
              {text('customer_number', {
                label: t('customers.form.number_label'),
                maxLength: 32,
                description: !editing && nextNumber ? t('customers.quality.next_number_hint', { number: nextNumber }) : t('customers.quality.auto_number_hint'),
                onChange: (event) => set('customer_number', event.currentTarget.value.trim()),
              })}
              {text('last_name', { label: t('customers.form.last_name'), withAsterisk: true })}
              {text('first_name', { label: t('customers.form.first_name'), withAsterisk: !form.vat_number })}
              {text('middle_name', { label: t('customers.form.middle_name') })}
              <DateField
                id={fieldId('birth_date')}
                label={t('customers.form.birth_date')}
                value={form.birth_date || ''}
                error={err('birth_date')}
                onBlur={() => touch('birth_date')}
                onChange={(day) => set('birth_date', day || '')}
                data-test-subj={subj('birth_date')}
              />
            </Stack>
          </Fieldset>

          <Fieldset legend={t('customers.form.tax_section')}>
            <Stack gap="sm">
              {groupError('_fiscal') && <Text size="sm" c="red">{groupError('_fiscal')}</Text>}
              {text('tax_code', {
                label: t('customers.form.tax_code'),
                description: italian ? t('customers.form.tax_code_hint') : t('customers.form.tax_code_hint_foreign'),
                maxLength: italian ? 16 : 20,
                onBlur: () => { touch('tax_code'); touch('_fiscal') },
                onChange: (event) => set('tax_code', normalizeTaxCode(event.currentTarget.value)),
              })}
              {text('vat_number', {
                label: t('customers.form.vat_number'),
                description: italian ? t('customers.form.vat_hint') : t('customers.form.vat_hint_foreign'),
                maxLength: italian ? 11 : 20,
                onBlur: () => { touch('vat_number'); touch('_fiscal') },
                onChange: (event) => set('vat_number', normalizeVat(event.currentTarget.value, form.country_code)),
              })}
            </Stack>
          </Fieldset>

          <Fieldset legend={t('customers.form.contact_section')}>
            <Stack gap="sm">
              {groupError('_phone') && <Text size="sm" c="red">{groupError('_phone')}</Text>}
              {text('phone', {
                label: t('customers.form.phone'), type: 'tel', inputMode: 'tel',
                onBlur: () => { touch('phone'); touch('_phone') },
              })}
              {text('mobile', {
                label: t('customers.form.mobile'), type: 'tel', inputMode: 'tel',
                onBlur: () => { touch('mobile'); touch('_phone') },
              })}
              {text('email', { label: t('customers.form.email'), type: 'email', inputMode: 'email' })}
            </Stack>
          </Fieldset>

          <Fieldset legend={t('customers.form.address_section')}>
            <Stack gap="sm">
              <NativeSelect label={t('customers.form.country_label')} data={countryOptions} value={form.country_code}
                onChange={(event) => handleCountryChange(event.currentTarget.value)} data-test-subj={subj('country_code')} />
              {italian && online && !addressLookupOff && (
                <Select
                  label={t('customers.form.address_search_label')}
                  description={lookupError.address || t('customers.form.address_search_hint')}
                  searchable
                  filter={KEEP_ALL}
                  data={addressOptions}
                  value={null}
                  searchValue={addressQuery}
                  onSearchChange={setAddressQuery}
                  rightSection={addressSearching ? <Loader size="xs" /> : undefined}
                  onChange={(index) => {
                    const chosen = index === null ? null : addressSuggestions[Number(index)]
                    if (chosen) applyAddressSuggestion(chosen)
                  }}
                  data-test-subj={subj('address_search')}
                />
              )}
              <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                <NativeSelect label={t('customers.form.street_type')} data={STREET_TYPES} value={form.street_type}
                  onChange={(event) => set('street_type', event.currentTarget.value)} data-test-subj={subj('street_type')} />
                {text('street_name', { label: t('customers.form.street_name'), withAsterisk: true })}
                {text('street_number', {
                  label: t('customers.form.street_number'),
                  withAsterisk: true,
                  value: form.street_snc ? '' : form.street_number,
                  disabled: form.street_snc,
                })}
              </SimpleGrid>
              <Checkbox label={t('customers.form.street_snc')} checked={form.street_snc} onChange={(event) => set('street_snc', event.currentTarget.checked)}
                data-test-subj={subj('street_snc')} />
              <TextInput label={t('customers.form.residence')} description={t('customers.form.residence_hint')} value={form.residence}
                onChange={(event) => set('residence', event.currentTarget.value)} data-test-subj={subj('residence')} />
              {italian ? (
                <>
                  <Select
                    id={fieldId('city')}
                    label={t('customers.form.city_label')}
                    description={lookupError.commune || (online ? undefined : t('customers.form.commune_offline'))}
                    placeholder={t('customers.form.commune_placeholder')}
                    searchable
                    clearable
                    filter={KEEP_ALL}
                    data={communeData}
                    value={communeValue}
                    onSearchChange={(search) => { if (search !== communeLabel) loadCommuneOptions(search) }}
                    rightSection={communeLoading ? <Loader size="xs" /> : undefined}
                    onChange={(code) => {
                      const commune = communeOptions.find((item) => item.code === code)
                      if (commune) applyCommune(commune)
                      else if (!code) setForm((previous) => ({ ...previous, city: '', province: '', comune_code: '' }))
                    }}
                    data-test-subj={subj('city')}
                  />
                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                    <TextInput label={t('customers.form.province_label')} description={t('customers.form.province_from_commune')} value={form.province} readOnly
                      data-test-subj={subj('province')} />
                    <TextInput id={fieldId('comune_code')} label={t('customers.form.comune_code_label')} description={t('customers.form.comune_code_from_commune')}
                      value={form.comune_code} error={err('comune_code')} readOnly data-test-subj={subj('comune_code')} />
                    {text('postal_code', {
                      label: t('customers.form.postal_code'),
                      description: t('customers.form.postal_code_hint'),
                      maxLength: 5,
                      inputMode: 'numeric',
                      onChange: (event) => set('postal_code', event.currentTarget.value.replace(/\D/g, '')),
                    })}
                  </SimpleGrid>
                </>
              ) : (
                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                  <TextInput label={t('customers.form.city_foreign')} value={form.city} onChange={(event) => set('city', event.currentTarget.value)}
                    data-test-subj={subj('city')} />
                  {text('province', {
                    label: t('customers.form.region_foreign'),
                    description: t('customers.form.region_foreign_hint'),
                    maxLength: 3,
                    onChange: (event) => set('province', event.currentTarget.value.toUpperCase()),
                  })}
                  {text('postal_code', {
                    label: t('customers.form.postal_code'),
                    maxLength: 10,
                    onChange: (event) => set('postal_code', event.currentTarget.value.toUpperCase()),
                  })}
                </SimpleGrid>
              )}
            </Stack>
          </Fieldset>

          <Fieldset legend={t('customers.form.additional_section')}>
            <Stack gap="sm">
              <TextInput label={t('customers.form.badge')} value={form.badge} onChange={(event) => set('badge', event.currentTarget.value)} data-test-subj={subj('badge')} />
              <NativeSelect
                id={fieldId('conferitore')}
                label={t('customers.form.conferitore')}
                data={[
                  { value: '', label: '—' },
                  { value: 'S', label: t('customers.form.conferitore_s') },
                  { value: 'N', label: t('customers.form.conferitore_n') },
                  { value: 'Y', label: t('customers.form.conferitore_y') },
                ]}
                value={form.conferitore}
                error={err('conferitore')}
                onChange={(event) => set('conferitore', event.currentTarget.value)}
                data-test-subj={subj('conferitore')}
              />
              <Switch id={fieldId('is_member')} label={t('customers.form.is_member')} checked={form.is_member} onChange={(event) => set('is_member', event.currentTarget.checked)}
                disabled={memberBook || !online}
                description={memberBook ? t('customers.form.is_member_book') : !online ? t('customers.form.is_member_offline') : undefined}
                error={err('is_member')} data-test-subj={subj('is_member')} />
              {staffFlagShown('is_olive_trader') && (
                <Switch label={t('customers.form.is_olive_trader')} description={t('customers.form.is_olive_trader_help')} checked={form.is_olive_trader}
                  onChange={(event) => set('is_olive_trader', event.currentTarget.checked)} data-test-subj={subj('is_olive_trader')} />
              )}
              {staffFlagShown('is_oil_operator') && (
                <Checkbox label={t('customers.form.is_oil_operator')} description={t('customers.form.is_oil_operator_help')} checked={form.is_oil_operator}
                  onChange={(event) => set('is_oil_operator', event.currentTarget.checked)} data-test-subj={subj('is_oil_operator')} />
              )}
            </Stack>
          </Fieldset>
        </Stack>
      </Box>
      {merging && (
        <CustomerMergeModal
          customer={original}
          onClose={() => setMerging(false)}
          onMerged={() => {
            setMerging(false)
            onChanged?.()
            onClose()
          }}
        />
      )}
      {/* outside the form: their own saves must not submit the customer */}
      {editing && slotCustomer && !activeTab && <ConsentPanel customer={slotCustomer} user={user} onChanged={onChanged} />}
      {editing && slotCustomer && !activeTab && <SianSubjectCodeField customer={slotCustomer} user={user} />}
    </FormDrawer>
  )
}
