import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBasicTable,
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
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { SPREADING, m3Text } from './pomaceApi'

// The `spreading` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3,
// §2.3 points 3-4): the region whose rule set applies (`policy-spreading-spreading_region`, no
// default: without a region the spreading is off, `region_not_configured`), the warning days of the
// stored vegetation water (`policy-spreading-av_storage_warning_days`, 25) and, read only, the
// versioned rule sets with their limits, lead days and year (`policy-spreading-rule-sets`), saved
// with `policy-spreading-save`. Owner: WG-S.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/spreading/ (STAFF) and the rule sets (GET /spreading/rule-sets/),
//   saves with PATCH (can(user, 'spreading.policy'), ADMINS), through lib/api.js, with its own
//   loading, error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved() after a PATCH the server accepted.
export default function SpreadingPolicyPanel({ user, onSaved }) {
  if (!can(user, 'byproducts.read')) return null
  return <Policy canWrite={can(user, 'spreading.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [ruleSets, setRuleSets] = useState([])
  const [region, setRegion] = useState('')
  const [days, setDays] = useState('')
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const [data, sets] = await Promise.all([apiFetch(SPREADING.policy), apiFetch(SPREADING.ruleSets)])
      if (!mounted.current) return
      setSaved(data)
      setRuleSets(sets)
      setRegion(data.spreading_region || '')
      setDays(String(data.av_storage_warning_days))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('pomace.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-spreading-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-spreading-retry">{t('pomace.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved) return <EuiLoadingSpinner size="l" data-test-subj="policy-spreading-loading" />

  const regions = [...new Set(ruleSets.map((row) => row.region))]
  const daysValue = /^\d{1,3}$/.test(days) && Number(days) >= 1 && Number(days) <= 365 ? Number(days) : null
  const dirty = region !== (saved.spreading_region || '') || String(daysValue) !== String(saved.av_storage_warning_days)
  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || daysValue === null || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    setJustSaved(false)
    try {
      const data = await apiFetch(SPREADING.policy, { method: 'PATCH', body: { spreading_region: region, av_storage_warning_days: daysValue } })
      setSaved(data)
      setRegion(data.spreading_region || '')
      setDays(String(data.av_storage_warning_days))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('pomace.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const columns = [
    { field: 'name', name: t('pomace.spreading.rule_set') },
    { field: 'valid_from', name: t('pomace.policy.valid_from') },
    { name: t('pomace.spreading.limit_water'), render: (row) => [row.av_traditional_m3_ha, row.av_continuous_m3_ha, row.av_mixed_m3_ha].map(m3Text).join(' / ') },
    { name: t('pomace.spreading.limit_pomace'), render: (row) => [row.wet_pomace_traditional_m3_ha, row.wet_pomace_continuous_m3_ha].map(m3Text).join(' / ') },
    { field: 'notice_lead_days', name: t('pomace.spreading.lead') },
    { name: t('pomace.spreading.year'), render: (row) => (row.year_mode === 'fixed' ? t('pomace.spreading.year_fixed', { day: row.year_start_day, month: row.year_start_month }) : t('pomace.spreading.year_rolling')) },
    { field: 'verified', name: t('pomace.policy.verified'), render: (value) => (value ? t('pomace.yes') : t('pomace.no')) },
    // the choices and the open questions of each set (the national one: the wet pomace, S-7)
    { field: 'notes', name: t('pomace.policy.rule_set_notes'), render: (value, row) => (
      <EuiText size="xs" color="subdued" data-test-subj={`policy-spreading-rule-set-notes-${row.region}`}>{value || '—'}</EuiText>
    ) },
  ]

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-spreading-panel">
      <EuiTitle size="s"><h2>{t('pomace.policy.spreading_title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('pomace.policy.spreading_description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('pomace.policy.read_only')} data-test-subj="policy-spreading-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFormRow label={t('pomace.policy.region')} helpText={t('pomace.policy.region_help')} isInvalid={Boolean(fieldErrors.spreading_region)}
          error={fieldErrors.spreading_region}>
          <EuiSelect options={[{ value: '', text: t('pomace.policy.region_off') }, ...regions.map((value) => ({ value, text: t(`pomace.policy.regions.${value}`, { defaultValue: value }) }))]}
            value={region} disabled={!canWrite} onChange={(event) => { setRegion(event.target.value); setJustSaved(false) }} data-test-subj="policy-spreading-spreading_region" />
        </EuiFormRow>
        <EuiFormRow label={t('pomace.policy.warning_days')} helpText={t('pomace.policy.warning_days_help')}
          isInvalid={Boolean(fieldErrors.av_storage_warning_days) || daysValue === null} error={fieldErrors.av_storage_warning_days}>
          <EuiFieldNumber min={1} max={365} value={days} disabled={!canWrite} onChange={(event) => { setDays(event.target.value); setJustSaved(false) }}
            data-test-subj="policy-spreading-av_storage_warning_days" />
        </EuiFormRow>
        {justSaved && <><EuiSpacer size="m" /><EuiCallOut size="s" color="success" iconType="check" title={t('pomace.policy.saved')} data-test-subj="policy-spreading-saved" /></>}
        {saveError && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-spreading-save-error" /></>}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username ? t('pomace.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('pomace.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty || daysValue === null} data-test-subj="policy-spreading-save">{t('pomace.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('pomace.policy.rule_sets')}</h3></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('pomace.policy.rule_sets_help')}</p></EuiText>
      <EuiBasicTable items={ruleSets} columns={columns} rowProps={(row) => ({ 'data-test-subj': `policy-spreading-rule-set-${row.region}` })}
        data-test-subj="policy-spreading-rule-sets" />
    </EuiPanel>
  )
}
