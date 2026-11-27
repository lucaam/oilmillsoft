import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiFieldNumber,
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
import { ApiError, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { loadPolicy, savePolicy } from './labelsApi'

const MODES = Object.freeze(['lot_only', 'full'])
const months = (text) => (/^\d{1,3}$/.test(String(text).trim()) && Number(text) >= 1 && Number(text) <= 120 ? Number(text) : null)
// the least height of the figures of the nominal quantity (mm, 2 decimals, 0.50-20.00), empty: no check
const digitMm = (text) => {
  const value = String(text ?? '').trim().replace(',', '.')
  if (value === '') return ''
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(value) || Number(value) < 0.5 || Number(value) > 20) return null
  return Number(value).toFixed(2)
}

// The `labels` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7, §4.2):
// the proposed best-before date (`tmc_default_months`, 18: a practice, never a legal limit), its
// warning (`tmc_warning_months`, 24, the warning `tmc_long`, never a refusal) and the label of a
// third party's lot (`third_party_label_mode`, lot_only), the least height of the figures of the nominal
// quantity (`label_quantity_min_digit_mm`, empty: no check; a warning only, the minima of L. 690/1978 are
// not verified: domain fix M-7) (`policy-labels-<field>`,
// `policy-labels-save`). No legal text is seeded: the mandatory wordings are the owner's,
// `verified=False` until confirmed. Owner: WH-E.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/labels/ (STAFF, labelsApi.loadPolicy) and saves with PATCH
//   (can(user, 'labels.policy'), ADMINS, labelsApi.savePolicy), with its own loading, error and
//   saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-labels` of AdminPoliciesPage.
export default function LabelsPolicyPanel({ user, onSaved }) {
  if (!can(user, 'labels.write')) return null
  return <Policy canWrite={can(user, 'labels.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState({ tmc_default_months: '', tmc_warning_months: '', third_party_label_mode: 'lot_only', label_quantity_min_digit_mm: '' })
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const apply = (data) => {
    setSaved(data)
    setForm({ tmc_default_months: String(data.tmc_default_months), tmc_warning_months: String(data.tmc_warning_months),
      third_party_label_mode: data.third_party_label_mode, label_quantity_min_digit_mm: data.label_quantity_min_digit_mm ?? '' })
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (mounted.current) apply(data)
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('labels.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-labels-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-labels-retry">{t('labels.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved) return <EuiLoadingSpinner size="l" data-test-subj="policy-labels-loading" />

  const proposed = months(form.tmc_default_months)
  const warning = months(form.tmc_warning_months)
  const order = proposed !== null && warning !== null && warning < proposed
  const changes = {}
  if (proposed !== null && proposed !== saved.tmc_default_months) changes.tmc_default_months = proposed
  if (warning !== null && warning !== saved.tmc_warning_months) changes.tmc_warning_months = warning
  if (form.third_party_label_mode !== saved.third_party_label_mode) changes.third_party_label_mode = form.third_party_label_mode
  const digits = digitMm(form.label_quantity_min_digit_mm)
  if (digits !== null && digits !== (saved.label_quantity_min_digit_mm ?? '')) changes.label_quantity_min_digit_mm = digits === '' ? null : digits
  const valid = proposed !== null && warning !== null && !order && digits !== null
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
      setSaveError(describeError(err, t('labels.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-labels-panel">
      <EuiTitle size="s"><h2>{t('labels.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('labels.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('labels.policy.read_only')} data-test-subj="policy-labels-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFormRow label={t('labels.policy.tmc_default_months')} helpText={t('labels.policy.tmc_default_help')}
          isInvalid={proposed === null || Boolean(fieldErrors.tmc_default_months)} error={fieldErrors.tmc_default_months}>
          <EuiFieldNumber min={1} max={120} value={form.tmc_default_months} disabled={!canWrite} onChange={set('tmc_default_months')}
            append={t('labels.policy.months')} data-test-subj="policy-labels-tmc_default_months" />
        </EuiFormRow>
        <EuiFormRow label={t('labels.policy.tmc_warning_months')} helpText={t('labels.policy.tmc_warning_help')}
          isInvalid={warning === null || order || Boolean(fieldErrors.tmc_warning_months)}
          error={order ? t('labels.policy.warning_before_default') : fieldErrors.tmc_warning_months}>
          <EuiFieldNumber min={1} max={120} value={form.tmc_warning_months} disabled={!canWrite} onChange={set('tmc_warning_months')}
            append={t('labels.policy.months')} data-test-subj="policy-labels-tmc_warning_months" />
        </EuiFormRow>
        <EuiFormRow label={t('labels.policy.third_party_label_mode')} helpText={t('labels.policy.third_party_help')}
          isInvalid={Boolean(fieldErrors.third_party_label_mode)} error={fieldErrors.third_party_label_mode}>
          <EuiSelect options={MODES.map((mode) => ({ value: mode, text: t(`labels.policy.mode_${mode}`) }))} value={form.third_party_label_mode}
            disabled={!canWrite} onChange={set('third_party_label_mode')} data-test-subj="policy-labels-third_party_label_mode" />
        </EuiFormRow>
        <EuiFormRow label={t('labels.policy.label_quantity_min_digit_mm')} helpText={t('labels.policy.quantity_digits_help')}
          isInvalid={digits === null || Boolean(fieldErrors.label_quantity_min_digit_mm)}
          error={digits === null ? t('labels.policy.quantity_digits_invalid') : fieldErrors.label_quantity_min_digit_mm}>
          <EuiFieldNumber min={0.5} max={20} step={0.01} value={form.label_quantity_min_digit_mm} disabled={!canWrite}
            onChange={set('label_quantity_min_digit_mm')} append="mm" data-test-subj="policy-labels-label_quantity_min_digit_mm" />
        </EuiFormRow>
        {justSaved && <><EuiSpacer size="m" /><EuiCallOut size="s" color="success" iconType="check" title={t('labels.policy.saved')} data-test-subj="policy-labels-saved" /></>}
        {saveError && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-labels-save-error" /></>}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username ? t('labels.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('labels.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty || !valid} data-test-subj="policy-labels-save">{t('labels.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
