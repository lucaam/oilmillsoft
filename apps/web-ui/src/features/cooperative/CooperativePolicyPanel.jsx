import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { loadPolicy, savePolicy } from './cooperativeApi'
import { cooperativeErrorText, decimalValue } from './cooperativeModel'

const CHOICES = Object.freeze({
  cooperative_mode: ['off', 'on'],
  member_delivery_default: ['contribution', 'service'],
  member_invoice_mode: ['cooperative_issues', 'member_issues'],
  ristorno_withholding: ['off', 'on'],
  // the fix round of WH-C (domain review B-1 and A-1): to be verified with the commercialista
  member_price_vat_mode: ['net', 'gross'],
  cooperative_vat_regime: ['unknown', 'special', 'ordinary'],
})
const AMOUNTS = Object.freeze(['share_nominal_value', 'share_value_min', 'share_value_max'])
const RATIOS = Object.freeze(['advance_max_ratio', 'prevalence_warning_ratio'])
const MONTHS = Object.freeze(['social_year_start_month'])
const FIELDS = Object.freeze([...Object.keys(CHOICES), ...AMOUNTS, ...RATIOS, ...MONTHS])
// the month the financial year starts on: 1-12
const monthValue = (text) => (/^\d{1,2}$/.test(String(text ?? '').trim()) && Number(text) >= 1 && Number(text) <= 12 ? String(Number(text)) : null)
const ratioValue = (text) => decimalValue(text, 2, { max: 1 })
// an amount of the statute: "" (none) or a positive amount
const statuteValue = (text) => (String(text ?? '').trim() === '' ? '' : decimalValue(text, 2))
const same = (left, right) => (left === null || left === '' ? '' : Number(left)) === (right === null || right === '' ? '' : Number(right))

// The `cooperative` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7,
// §2.2): the cooperative mode (`cooperative_mode`, off: the page /cooperative shows its "off"
// state), the default of a member's delivery (`member_delivery_default`, contribution), the
// statute's nominal value of a share with its minimum and maximum (no legal value seeded: outside
// them the warning `share_value_out_of_statute`), the ratio of an advance to the estimated value
// (`advance_max_ratio`, 0.80), who issues the member's invoice (`member_invoice_mode`,
// cooperative_issues), the withholding on the ristorni (`ristorno_withholding`, off) and the
// prevalence warning (`prevalence_warning_ratio`, 0.50), the month the financial year starts on
// (`social_year_start_month`, 7), the VAT of the deliberated price (`member_price_vat_mode`, net) and the cooperative's
// own VAT regime (`cooperative_vat_regime`, unknown: `policy-cooperative-vat-regime-unknown` warns), both to be
// verified with the commercialista (`policy-cooperative-<field>`, `policy-cooperative-save`). Owner: WH-C.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/cooperative/ (STAFF, cooperativeApi.loadPolicy) and saves with PATCH
//   (can(user, 'cooperative.policy'), ADMINS, cooperativeApi.savePolicy), with its own loading,
//   error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-cooperative` of AdminPoliciesPage.
export default function CooperativePolicyPanel({ user, onSaved }) {
  if (!can(user, 'purchases.write')) return null
  return <Policy canWrite={can(user, 'cooperative.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const apply = (data) => {
    setSaved(data)
    setForm(Object.fromEntries(FIELDS.map((field) => [field, data[field] === null || data[field] === undefined ? '' : String(data[field])])))
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (mounted.current) apply(data)
    } catch (err) {
      if (mounted.current) setLoadError(cooperativeErrorText(t, err, 'cooperative.policy.load_failed'))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-cooperative-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-cooperative-retry">{t('cooperative.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !form) return <EuiLoadingSpinner size="l" data-test-subj="policy-cooperative-loading" />

  const values = {}
  const invalid = {}
  // a field the server does not send (an older backend) is neither shown, checked nor sent
  const present = (field) => saved[field] !== undefined
  for (const field of Object.keys(CHOICES)) values[field] = form[field]
  for (const field of AMOUNTS) {
    values[field] = statuteValue(form[field])
    invalid[field] = values[field] === null
  }
  for (const field of RATIOS) {
    values[field] = ratioValue(form[field])
    invalid[field] = values[field] === null
  }
  for (const field of MONTHS) {
    values[field] = monthValue(form[field])
    invalid[field] = present(field) && values[field] === null
  }
  const order = values.share_value_min && values.share_value_max && Number(values.share_value_min) > Number(values.share_value_max)
  const nominalHigh = values.share_nominal_value && values.share_value_max && Number(values.share_nominal_value) > Number(values.share_value_max)
  const changes = {}
  for (const field of FIELDS) {
    if (invalid[field] || !present(field)) continue
    const value = values[field]
    if (Object.keys(CHOICES).includes(field) ? value !== saved[field] : !same(value, saved[field])) {
      changes[field] = value === '' ? null : MONTHS.includes(field) ? Number(value) : value
    }
  }
  const valid = !Object.values(invalid).some(Boolean) && !order && !nominalHigh
  const dirty = Object.keys(changes).length > 0
  const set = (key) => (event) => {
    setForm((previous) => ({ ...previous, [key]: event.target.value }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !valid || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    setJustSaved(false)
    try {
      apply(await savePolicy(changes))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(cooperativeErrorText(t, err, 'cooperative.policy.save_failed'))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const select = (field) => (
    <EuiFormRow key={field} label={t(`cooperative.policy.${field}`)} helpText={t(`cooperative.policy.${field}_help`)}
      isInvalid={Boolean(fieldErrors[field])} error={fieldErrors[field]}>
      <EuiSelect options={CHOICES[field].map((value) => ({ value, text: t(`cooperative.policy.${field}_${value}`) }))} value={form[field]}
        disabled={!canWrite} onChange={set(field)} data-test-subj={`policy-cooperative-${field}`} />
    </EuiFormRow>
  )
  const text = (field, { error, append } = {}) => (
    <EuiFormRow key={field} label={t(`cooperative.policy.${field}`)} helpText={t(`cooperative.policy.${field}_help`)}
      isInvalid={invalid[field] || Boolean(error) || Boolean(fieldErrors[field])} error={error || fieldErrors[field] || (invalid[field] ? t('cooperative.policy.invalid_number') : undefined)}>
      <EuiFieldText value={form[field]} disabled={!canWrite} onChange={set(field)} inputMode="decimal" append={append}
        data-test-subj={`policy-cooperative-${field}`} />
    </EuiFormRow>
  )

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-cooperative-panel">
      <EuiTitle size="s"><h2>{t('cooperative.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('cooperative.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('cooperative.policy.read_only')} data-test-subj="policy-cooperative-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        {select('cooperative_mode')}
        {select('member_delivery_default')}
        {select('member_invoice_mode')}
        {text('share_nominal_value', { append: '€', error: nominalHigh ? t('cooperative.policy.nominal_above_max') : undefined })}
        {text('share_value_min', { append: '€', error: order ? t('cooperative.policy.min_above_max') : undefined })}
        {text('share_value_max', { append: '€' })}
        {text('advance_max_ratio')}
        {select('ristorno_withholding')}
        {text('prevalence_warning_ratio')}
        {present('social_year_start_month') && text('social_year_start_month', {
          error: invalid.social_year_start_month ? t('cooperative.policy.invalid_month') : undefined })}
        <EuiSpacer size="m" />
        <EuiTitle size="xxs"><h3>{t('cooperative.policy.vat_title')}</h3></EuiTitle>
        <EuiText size="xs" color="subdued"><p>{t('cooperative.policy.vat_note')}</p></EuiText>
        {present('member_price_vat_mode') && select('member_price_vat_mode')}
        {present('cooperative_vat_regime') && select('cooperative_vat_regime')}
        {present('cooperative_vat_regime') && form.cooperative_vat_regime === 'unknown' && (
          <EuiCallOut size="s" color="warning" iconType="warning" title={t('cooperative.policy.cooperative_vat_regime_unknown_warning')}
            data-test-subj="policy-cooperative-vat-regime-unknown" />
        )}
        {justSaved && <><EuiSpacer size="m" /><EuiCallOut size="s" color="success" iconType="check" title={t('cooperative.policy.saved')} data-test-subj="policy-cooperative-saved" /></>}
        {saveError && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-cooperative-save-error" /></>}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username ? t('cooperative.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('cooperative.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty || !valid} data-test-subj="policy-cooperative-save">{t('cooperative.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
