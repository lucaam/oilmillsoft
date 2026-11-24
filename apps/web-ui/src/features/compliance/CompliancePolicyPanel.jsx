import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiPanel,
  EuiRadioGroup,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatKg, formatPercent } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { changedFields, complianceErrorText, decimalOrNull } from './complianceModel'

const FIELDS = [
  'self_use_cap_kg', 'self_use_prewarning_ratio', 'self_use_policy', 'forecast_yield_mode', 'forecast_yield_percent',
  'forecast_yield_fallback_percent', 'oil_correction_roles', 'oil_correction_four_eyes_percent', 'oil_edit_lock',
  'self_use_previous_weighings_days',
]
const DECIMALS = new Set(['self_use_cap_kg', 'self_use_prewarning_ratio', 'forecast_yield_percent', 'forecast_yield_fallback_percent',
  'oil_correction_four_eyes_percent'])
// whole days: the server wants a number (a text that is not one goes as typed, and comes back 400)
const INTEGERS = new Set(['self_use_previous_weighings_days'])

const formFrom = (policy) => Object.fromEntries(FIELDS.map((field) => [field, policy[field] ?? '']))
const integerOf = (value) => (/^\d+$/.test(String(value).trim()) ? Number(String(value).trim()) : value)
const payloadOf = (form, fields) => Object.fromEntries(fields.map((field) => {
  if (DECIMALS.has(field)) return [field, decimalOrNull(form[field])]
  if (INTEGERS.has(field)) return [field, integerOf(form[field])]
  return [field, form[field]]
}))

// The prudent yield of one campaign (PATCH /compliance/campaigns/{id}/, ADMINS): empty = none.
function CampaignYield({ campaign, editable, onSaved }) {
  const { t } = useTranslation()
  const [value, setValue] = useState(campaign.forecast_yield_percent ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const dirty = String(value).trim() !== String(campaign.forecast_yield_percent ?? '')
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const body = await apiFetch(`/compliance/campaigns/${campaign.id}/`, { method: 'PATCH', body: { forecast_yield_percent: decimalOrNull(value) } })
      onSaved(body)
    } catch (saveError) {
      setError(complianceErrorText(t, saveError, 'compliance.policy.save_failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false}>
      <EuiFlexItem>
        <EuiFieldNumber value={value} min={0} max={60} step={0.01} compressed append="%" disabled={!editable} isInvalid={Boolean(error)}
          title={error || undefined} aria-label={t('compliance.policy.campaign_yield', { label: campaign.label })}
          onChange={(event) => setValue(event.target.value)} data-test-subj={`policy-campaign-yield-${campaign.id}`} />
      </EuiFlexItem>
      {editable && (
        <EuiFlexItem grow={false}>
          <EuiButtonIcon iconType="save" display="base" size="s" isDisabled={!dirty} isLoading={busy} onClick={save}
            aria-label={t('compliance.policy.campaign_yield_save', { label: campaign.label })}
            data-test-subj={`policy-campaign-yield-save-${campaign.id}`} />
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )
}

// The `compliance` section of the administrative rules (docs/specs/amministrazione-sian-
// pacchetti.md §1.3, §3.2, §3.5): self-use cap and pre-warning, the milling start policy (warn,
// confirm, block), the prudent yield (mode, manual value, fallback, one per campaign), the roles
// and the four-eyes threshold of the oil correction, the oil lock. Owner: ADM-1.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/compliance/ (STAFF) and saves with PATCH the changed fields only
//   (ADMINS: can(user, 'compliance.policy'); read-only otherwise), through lib/api.js; loading,
//   error and saved states are its own (`policy-compliance-*`, `policy-selfuse-*`,
//   `policy-forecast-*`, `policy-oilcorr-*`, `policy-oil-lock`).
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (oil_correction_roles) may have changed.
// The content of the tab `admin-policies-tab-compliance` of AdminPoliciesPage, before the
// ThresholdsPanel.
export default function CompliancePolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editable = can(user, 'compliance.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saved, setSaved] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const body = await apiFetch('/admin-policy/compliance/')
      setPolicy(body)
      setForm(formFrom(body))
    } catch (error) {
      setLoadError(complianceErrorText(t, error, 'compliance.policy.load_failed'))
    }
  }, [t])

  useEffect(() => {
    load()
  }, [load])

  if (loadError) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-compliance-load-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-compliance-retry">{t('compliance.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!policy || !form) return <EuiLoadingSpinner size="l" data-test-subj="policy-compliance-loading" />

  const changed = changedFields(formFrom(policy), form, FIELDS)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: undefined }))
    setSaved(null)
  }
  const error = (field) => fieldErrors[field]
  const save = async () => {
    setSaving(true)
    setSaveError('')
    try {
      const body = await apiFetch('/admin-policy/compliance/', { method: 'PATCH', body: payloadOf(form, changed) })
      setPolicy(body)
      setForm(formFrom(body))
      setSaved(body.warnings || [])
      onSaved?.()
    } catch (saveFailure) {
      if (saveFailure?.data?.errors) setFieldErrors(saveFailure.data.errors)
      if (saveFailure?.code === 'cap_above_legal') setFieldErrors({ self_use_cap_kg: complianceErrorText(t, saveFailure, 'compliance.policy.save_failed') })
      setSaveError(complianceErrorText(t, saveFailure, 'compliance.policy.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  const campaignColumns = [
    { field: 'label', name: t('compliance.campaign'), render: (label, campaign) => (campaign.is_current ? t('compliance.campaign_current', { label }) : label) },
    {
      field: 'forecast_yield_percent',
      name: t('compliance.policy.campaign_yield_column'),
      render: (_value, campaign) => (
        <CampaignYield key={`${campaign.id}-${campaign.forecast_yield_percent}`} campaign={campaign} editable={editable}
          onSaved={() => load()} />
      ),
    },
  ]

  return (
    <EuiPanel hasBorder data-test-subj="policy-compliance-panel">
      <EuiTitle size="s"><h2>{t('compliance.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('compliance.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {saveError && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="policy-compliance-error" />
          <EuiSpacer size="s" />
        </>
      )}
      {saved && (
        <>
          <EuiCallOut color={saved.length ? 'warning' : 'success'} iconType="check" size="s" data-test-subj="policy-compliance-saved"
            title={saved.length ? t('compliance.panel.saved_with_warnings') : t('compliance.policy.saved')}>
            {saved.map((warning) => (
              <p key={warning.code}>{t(`compliance.warnings.${warning.code}_help`, {
                yield: formatPercent(warning.yield_percent, 2), history: formatPercent(warning.history_yield_percent, 2), defaultValue: warning.code,
              })}</p>
            ))}
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      <EuiForm component="div">
        <EuiDescribedFormGroup title={<h3>{t('compliance.policy.threshold_title')}</h3>}
          description={t('compliance.policy.threshold_description', { legal: formatKg(policy.legal_threshold_kg) })}>
          <EuiFormRow label={t('compliance.policy.cap')} helpText={t('compliance.policy.cap_help', { legal: formatKg(policy.legal_threshold_kg) })}
            isInvalid={Boolean(error('self_use_cap_kg'))} error={error('self_use_cap_kg')}>
            <EuiFieldNumber value={form.self_use_cap_kg} placeholder={policy.legal_threshold_kg} min={0} step={0.01} append="kg"
              disabled={!editable} onChange={(event) => set('self_use_cap_kg', event.target.value)} data-test-subj="policy-selfuse-cap" />
          </EuiFormRow>
          <EuiFormRow label={t('compliance.policy.ratio')} helpText={t('compliance.policy.ratio_help')}
            isInvalid={Boolean(error('self_use_prewarning_ratio'))} error={error('self_use_prewarning_ratio')}>
            <EuiFieldNumber value={form.self_use_prewarning_ratio} min={0.5} max={0.99} step={0.01} disabled={!editable}
              onChange={(event) => set('self_use_prewarning_ratio', event.target.value)} data-test-subj="policy-selfuse-ratio" />
          </EuiFormRow>
          <EuiFormRow label={t('compliance.policy.mode')} isInvalid={Boolean(error('self_use_policy'))} error={error('self_use_policy')}>
            <EuiRadioGroup
              options={['warn', 'confirm', 'block'].map((id) => ({ id: `policy-selfuse-mode-${id}`, label: t(`compliance.policy.modes.${id}`), 'data-test-subj': `policy-selfuse-mode-${id}` }))}
              idSelected={`policy-selfuse-mode-${form.self_use_policy}`}
              onChange={(id) => set('self_use_policy', id.replace('policy-selfuse-mode-', ''))}
              disabled={!editable}
              name="policy-selfuse-mode"
              data-test-subj="policy-selfuse-mode"
            />
          </EuiFormRow>
        </EuiDescribedFormGroup>

        <EuiDescribedFormGroup title={<h3>{t('compliance.policy.forecast_title')}</h3>}
          description={t('compliance.policy.forecast_description', {
            history: policy.mill_history_yield_percent ? formatPercent(policy.mill_history_yield_percent, 2) : t('compliance.policy.no_history'),
            count: policy.mill_history_batches,
          })}>
          <EuiFormRow label={t('compliance.policy.forecast_mode')}>
            <EuiSelect options={['history', 'manual'].map((value) => ({ value, text: t(`compliance.policy.forecast_modes.${value}`) }))}
              value={form.forecast_yield_mode} onChange={(event) => set('forecast_yield_mode', event.target.value)} disabled={!editable}
              data-test-subj="policy-forecast-mode" />
          </EuiFormRow>
          <EuiFormRow label={t('compliance.policy.forecast_manual')} helpText={t('compliance.policy.forecast_manual_help')}
            isInvalid={Boolean(error('forecast_yield_percent'))} error={error('forecast_yield_percent')}>
            <EuiFieldNumber value={form.forecast_yield_percent} min={0} max={60} step={0.01} append="%" disabled={!editable}
              onChange={(event) => set('forecast_yield_percent', event.target.value)} data-test-subj="policy-forecast-manual" />
          </EuiFormRow>
          <EuiFormRow label={t('compliance.policy.forecast_fallback')} isInvalid={Boolean(error('forecast_yield_fallback_percent'))}
            error={error('forecast_yield_fallback_percent')}>
            <EuiFieldNumber value={form.forecast_yield_fallback_percent} min={0} max={60} step={0.01} append="%" disabled={!editable}
              onChange={(event) => set('forecast_yield_fallback_percent', event.target.value)} data-test-subj="policy-forecast-fallback" />
          </EuiFormRow>
          {/* domain review A9: the free weighings of the previous campaign's last days */}
          <EuiFormRow label={t('compliance.policy.previous_weighings')} helpText={t('compliance.policy.previous_weighings_help')}
            isInvalid={Boolean(error('self_use_previous_weighings_days'))} error={error('self_use_previous_weighings_days')}>
            <EuiFieldNumber value={form.self_use_previous_weighings_days} min={0} max={120} step={1}
              append={t('compliance.policy.days')} disabled={!editable}
              onChange={(event) => set('self_use_previous_weighings_days', event.target.value)}
              data-test-subj="policy-forecast-previous-days" />
          </EuiFormRow>
          <div data-test-subj="policy-forecast-campaigns">
            <EuiBasicTable items={policy.campaigns || []} columns={campaignColumns} compressed
              rowProps={(campaign) => ({ 'data-test-subj': `policy-forecast-campaign-${campaign.id}` })}
              tableCaption={t('compliance.policy.campaign_yield_column')} />
          </div>
        </EuiDescribedFormGroup>

        <EuiDescribedFormGroup title={<h3>{t('compliance.policy.correction_title')}</h3>}
          description={t('compliance.policy.correction_description')}>
          <EuiFormRow label={t('compliance.policy.correction_roles')}>
            <EuiSelect options={['admins', 'staff'].map((value) => ({ value, text: t(`compliance.policy.roles.${value}`) }))}
              value={form.oil_correction_roles} onChange={(event) => set('oil_correction_roles', event.target.value)} disabled={!editable}
              data-test-subj="policy-oilcorr-roles" />
          </EuiFormRow>
          <EuiFormRow label={t('compliance.policy.four_eyes')} helpText={t('compliance.policy.four_eyes_help')}
            isInvalid={Boolean(error('oil_correction_four_eyes_percent'))} error={error('oil_correction_four_eyes_percent')}>
            <EuiFieldNumber value={form.oil_correction_four_eyes_percent} min={0} max={100} step={0.01} append="%" disabled={!editable}
              onChange={(event) => set('oil_correction_four_eyes_percent', event.target.value)} data-test-subj="policy-oilcorr-four-eyes" />
          </EuiFormRow>
          <EuiFormRow label={t('compliance.policy.oil_lock')} helpText={t('compliance.policy.oil_lock_help')}>
            <EuiSelect options={['delivery', 'completion'].map((value) => ({ value, text: t(`compliance.policy.locks.${value}`) }))}
              value={form.oil_edit_lock} onChange={(event) => set('oil_edit_lock', event.target.value)} disabled={!editable}
              data-test-subj="policy-oil-lock" />
          </EuiFormRow>
        </EuiDescribedFormGroup>
      </EuiForm>
      {editable && (
        <OnlineOnly>
          <EuiButton fill isLoading={saving} isDisabled={changed.length === 0} onClick={save} css={target} data-test-subj="policy-compliance-save">
            {t('compliance.policy.save')}
          </EuiButton>
        </OnlineOnly>
      )}
    </EuiPanel>
  )
}
