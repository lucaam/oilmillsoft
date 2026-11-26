import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiDescribedFormGroup,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError } from '../../lib/api'
import { millToday } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { FISCAL_REGIME_RE, SDI_CODE_RE, decimalText, isEmail, loadCodeTables } from './einvoicingApi'

// The mill's FatturaPA data (CedentePrestatore, docs/specs/parere-ondata-g.md §3.3, G0-6) in the
// settings, next to its legal data (MillLegalDataPanel: legal name, VAT number, tax code): the
// fiscal regime (RFxx, required to issue), the seat in the file's own fields (street, number, CAP,
// comune, province, country: `registered_office` is a free text for the prints), the REA block
// (office, number, share capital, sole shareholder, liquidation: with the office and the number the
// liquidation status is required), the IBAN of the payments and the mill's own channel to receive
// invoices (recipient code, PEC). Read and saved through PATCH /app-settings/ (ADMINS,
// can(user, 'settings.operational')), only these fields, the server validating them (the IBAN's
// check digits, RFxx, 7 characters, the e-mail); never in the public settings. Subjects
// `settings-einvoice-<field>`, `settings-einvoice-save`. Props: { user }
export const MILL_FIELDS = Object.freeze([
  'fiscal_regime_code', 'seat_address', 'seat_street_number', 'seat_postal_code', 'seat_city', 'seat_province', 'seat_country_code',
  'rea_office', 'rea_number', 'share_capital', 'sole_shareholder', 'liquidation_status', 'iban', 'sdi_recipient_code', 'pec',
])
// what the generation needs of the mill besides its legal data (mill_fiscal_data_missing)
const REQUIRED = Object.freeze(['fiscal_regime_code', 'seat_address', 'seat_postal_code', 'seat_city', 'seat_province'])
const LIMITS = Object.freeze({
  seat_address: 60, seat_street_number: 8, seat_postal_code: 5, seat_city: 60, seat_province: 2, seat_country_code: 2, rea_office: 2,
  rea_number: 20, share_capital: 18, iban: 34, sdi_recipient_code: 7, pec: 254,
})
const UPPER = new Set(['seat_province', 'seat_country_code', 'rea_office', 'iban', 'sdi_recipient_code', 'fiscal_regime_code'])
const pick = (data) => Object.fromEntries(MILL_FIELDS.map((field) => [field, data?.[field] === null || data?.[field] === undefined ? '' : String(data[field])]))
const clean = (field, value) => {
  const text = String(value ?? '').trim()
  if (field === 'iban' || field === 'sdi_recipient_code') return text.replace(/\s/g, '').toUpperCase()
  return UPPER.has(field) ? text.toUpperCase() : text
}

// The client's own checks, the same the server applies (a wrong value never leaves the page)
function localError(field, value, t) {
  if (!value) return null
  if (field === 'fiscal_regime_code' && !FISCAL_REGIME_RE.test(value)) return t('einvoicing.mill.invalid_regime')
  if (field === 'seat_postal_code' && !/^\d{5}$/.test(value)) return t('einvoicing.mill.invalid_postal_code')
  if ((field === 'seat_province' || field === 'rea_office') && !/^[A-Z]{2}$/.test(value)) return t('einvoicing.mill.invalid_province')
  if (field === 'seat_country_code' && !/^[A-Z]{2}$/.test(value)) return t('einvoicing.mill.invalid_country')
  if (field === 'sdi_recipient_code' && !SDI_CODE_RE.test(value)) return t('einvoicing.codes.invalid_recipient_code')
  if (field === 'pec' && !isEmail(value)) return t('einvoicing.mill.invalid_pec')
  if (field === 'share_capital' && decimalText(value, 2) === null) return t('einvoicing.mill.invalid_capital')
  return null
}

export default function MillEInvoiceDataPanel({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const allowed = can(user, 'settings.operational')
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [regimes, setRegimes] = useState([])
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [done, setDone] = useState(false)
  const busyRef = useRef(false)
  const target = touch ? TOUCH_TARGET : undefined

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch('/app-settings/', { signal })
      setSaved(pick(data))
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(describeError(failure, t('einvoicing.mill.load_failed')))
    }
  }, [t])

  useEffect(() => {
    if (!allowed) return undefined
    const controller = new AbortController()
    load(controller.signal)
    // the regimes in force today name the select's options; without them the code is typed
    loadCodeTables(millToday(), { signal: controller.signal }).then((tables) => setRegimes(tables?.fiscal_regimes ?? [])).catch(() => setRegimes([]))
    return () => controller.abort()
  }, [allowed, load])

  if (!allowed) return null

  const changes = form && saved ? Object.fromEntries(MILL_FIELDS
    .filter((field) => clean(field, form[field]) !== saved[field])
    .map((field) => [field, field === 'share_capital' ? (clean(field, form[field]) ? decimalText(form[field], 2) ?? form[field] : null) : clean(field, form[field])])) : {}
  const local = form ? Object.fromEntries(MILL_FIELDS.map((field) => [field, localError(field, clean(field, form[field]), t)]).filter(([, message]) => message)) : {}
  const dirty = Object.keys(changes).length > 0
  const invalid = Object.keys(local).length > 0
  const missing = form ? REQUIRED.filter((field) => !clean(field, form[field])) : []
  const reaWithoutLiquidation = form && clean('rea_office', form.rea_office) && clean('rea_number', form.rea_number) && !form.liquidation_status
  const set = (field) => (event) => {
    setForm((previous) => ({ ...previous, [field]: event.target.value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setDone(false)
    setError(null)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty || invalid || offline.disabled) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body: changes })
      setSaved(pick(data))
      setForm(pick(data))
      setDone(true)
    } catch (failure) {
      const data = failure?.data
      if (data && typeof data === 'object') {
        setFieldErrors(Object.fromEntries(MILL_FIELDS.filter((field) => data[field]).map((field) => [field, [].concat(data[field]).join(' ')])))
      }
      setError(describeError(failure, t('einvoicing.mill.save_failed')))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const message = (name) => fieldErrors[name] || local[name] || null
  const text = (name, { help, ...props } = {}) => (
    <EuiFormRow label={t(`einvoicing.mill.${name}`)} fullWidth isInvalid={Boolean(message(name))} error={message(name) || undefined} helpText={help}>
      <EuiFieldText fullWidth maxLength={LIMITS[name]} value={form[name]} onChange={set(name)} isInvalid={Boolean(message(name))} disabled={busy}
        data-test-subj={`settings-einvoice-${name}`} {...props} />
    </EuiFormRow>
  )
  const choice = (name, options, help) => (
    <EuiFormRow label={t(`einvoicing.mill.${name}`)} fullWidth isInvalid={Boolean(message(name))} error={message(name) || undefined} helpText={help}>
      <EuiSelect fullWidth options={options} value={form[name]} onChange={set(name)} isInvalid={Boolean(message(name))} disabled={busy}
        data-test-subj={`settings-einvoice-${name}`} />
    </EuiFormRow>
  )
  const regimeOptions = [{ value: '', text: '—' }, ...regimes.map((row) => ({ value: row.code, text: `${row.code} · ${row.description}` }))]
  if (form && form.fiscal_regime_code && !regimes.some((row) => row.code === form.fiscal_regime_code)) {
    regimeOptions.push({ value: form.fiscal_regime_code, text: form.fiscal_regime_code })
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="settings-einvoice">
      {loadError && <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="settings-einvoice-error" />}
      {!form && !loadError && <EuiSkeletonText lines={4} />}
      {form && (
        <EuiForm component="form" onSubmit={save} noValidate>
          <EuiDescribedFormGroup fullWidth title={<h2>{t('einvoicing.mill.title')}</h2>} description={t('einvoicing.mill.description')}>
            {missing.length > 0 && (
              <>
                <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj="settings-einvoice-missing"
                  title={t('einvoicing.mill.missing', { fields: missing.map((name) => t(`einvoicing.mill.${name}`)).join(', ') })} />
                <EuiSpacer size="s" />
              </>
            )}
            {regimes.length > 0
              ? choice('fiscal_regime_code', regimeOptions, t('einvoicing.mill.fiscal_regime_code_help'))
              : text('fiscal_regime_code', { help: t('einvoicing.mill.fiscal_regime_code_help'), maxLength: 4 })}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('einvoicing.mill.seat_title')}</h3>} description={t('einvoicing.mill.seat_description')}>
            {text('seat_address')}
            <EuiFlexGroup gutterSize="m" wrap responsive={false}>
              <EuiFlexItem style={{ minWidth: 100 }}>{text('seat_street_number')}</EuiFlexItem>
              <EuiFlexItem style={{ minWidth: 100 }}>{text('seat_postal_code', { inputMode: 'numeric' })}</EuiFlexItem>
            </EuiFlexGroup>
            {text('seat_city')}
            <EuiFlexGroup gutterSize="m" wrap responsive={false}>
              <EuiFlexItem style={{ minWidth: 100 }}>{text('seat_province')}</EuiFlexItem>
              <EuiFlexItem style={{ minWidth: 100 }}>{text('seat_country_code')}</EuiFlexItem>
            </EuiFlexGroup>
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('einvoicing.mill.rea_title')}</h3>} description={t('einvoicing.mill.rea_description')}>
            <EuiFlexGroup gutterSize="m" wrap responsive={false}>
              <EuiFlexItem style={{ minWidth: 100 }}>{text('rea_office')}</EuiFlexItem>
              <EuiFlexItem style={{ minWidth: 140 }}>{text('rea_number')}</EuiFlexItem>
            </EuiFlexGroup>
            {text('share_capital', { inputMode: 'decimal', append: '€' })}
            {choice('sole_shareholder', [
              { value: '', text: '—' }, { value: 'SU', text: t('einvoicing.mill.sole_shareholder_SU') }, { value: 'SM', text: t('einvoicing.mill.sole_shareholder_SM') },
            ])}
            {choice('liquidation_status', [
              { value: '', text: '—' }, { value: 'LN', text: t('einvoicing.mill.liquidation_LN') }, { value: 'LS', text: t('einvoicing.mill.liquidation_LS') },
            ], reaWithoutLiquidation ? t('einvoicing.mill.liquidation_required') : undefined)}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('einvoicing.mill.channel_title')}</h3>} description={t('einvoicing.mill.channel_description')}>
            {text('iban', { help: t('einvoicing.mill.iban_help') })}
            {text('sdi_recipient_code', { help: t('einvoicing.mill.sdi_recipient_code_help') })}
            {text('pec', { type: 'email', inputMode: 'email' })}
          </EuiDescribedFormGroup>
          {error && <><EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="settings-einvoice-save-error" /><EuiSpacer size="s" /></>}
          {done && <><EuiCallOut color="success" iconType="check" size="s" title={t('einvoicing.mill.saved')} data-test-subj="settings-einvoice-saved" /><EuiSpacer size="s" /></>}
          <EuiFlexGroup justifyContent="flexEnd">
            <EuiFlexItem grow={false}>
              <EuiButton type="submit" fill isLoading={busy} isDisabled={!dirty || invalid || offline.disabled} css={target} data-test-subj="settings-einvoice-save">
                {t('einvoicing.mill.save')}
              </EuiButton>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiForm>
      )}
    </EuiPanel>
  )
}
