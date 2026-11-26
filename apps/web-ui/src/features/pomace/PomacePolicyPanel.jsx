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
  EuiRadioGroup,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { POMACE, parseDecimal } from './pomaceApi'

const OWNERS = Object.freeze(['mill', 'customer'])
const FIELDS = Object.freeze(['sian_pomace_percent', 'pomace_ownership_default', 'pomace_value_per_tonne'])

// The pomace fields of the `byproducts` section of the administrative rules
// (docs/specs/parere-ondata-g.md §0 G0-3, §2.2, §2.4): the pomace percentage declared to SIAN
// (`policy-pomace-sian_pomace_percent`, no default: copied from the SIAN registry; without it no
// production is recorded and every exit is refused, `pomace_percent_missing`), who owns the
// pomace of the third-party milling (`policy-pomace-owner-<mill|customer>`, `mill`: to be
// confirmed by the owner) and its value per tonne (`policy-pomace-pomace_value_per_tonne`, for
// the informative 5 % warning), saved with `policy-pomace-save`. Owner: WG-S.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/byproducts/ (STAFF) and saves its own fields only with PATCH
//   (ADMINS: can(user, 'byproducts.classify'), as ByProductsPolicyPanel), through lib/api.js, with
//   its own loading, error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved() after a PATCH the server accepted. No undo: the audit (policy.changed) keeps the
//   previous value.
export default function PomacePolicyPanel({ user, onSaved }) {
  if (!can(user, 'byproducts.read')) return null
  return <Policy canWrite={can(user, 'byproducts.classify')} onSaved={onSaved} />
}

const formOf = (data) => ({
  sian_pomace_percent: data.sian_pomace_percent ?? '', pomace_ownership_default: data.pomace_ownership_default,
  pomace_value_per_tonne: data.pomace_value_per_tonne ?? '',
})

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

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POMACE.policy)
      if (!mounted.current) return
      setSaved(data)
      setForm(formOf(data))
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
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-pomace-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-pomace-retry">{t('pomace.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !form) return <EuiLoadingSpinner size="l" data-test-subj="policy-pomace-loading" />

  const percent = form.sian_pomace_percent === '' ? null : parseDecimal(form.sian_pomace_percent, 2, { max: 100 })
  const value = form.pomace_value_per_tonne === '' ? null : parseDecimal(form.pomace_value_per_tonne, 2, { allowZero: true })
  const invalid = (form.sian_pomace_percent !== '' && percent === null) || (form.pomace_value_per_tonne !== '' && value === null)
  const original = formOf(saved)
  const dirty = FIELDS.some((field) => String(form[field] ?? '') !== String(original[field] ?? ''))
  const set = (field) => (next) => { setForm((previous) => ({ ...previous, [field]: next })); setJustSaved(false) }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || invalid || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    setJustSaved(false)
    try {
      const body = { sian_pomace_percent: percent, pomace_ownership_default: form.pomace_ownership_default, pomace_value_per_tonne: value }
      const data = await apiFetch(POMACE.policy, { method: 'PATCH', body })
      setSaved(data)
      setForm(formOf(data))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('pomace.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-pomace-panel">
      <EuiTitle size="s"><h2>{t('pomace.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('pomace.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('pomace.policy.read_only')} data-test-subj="policy-pomace-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFormRow label={t('pomace.policy.percent')} helpText={t('pomace.policy.percent_help')}
          isInvalid={Boolean(fieldErrors.sian_pomace_percent) || (form.sian_pomace_percent !== '' && percent === null)} error={fieldErrors.sian_pomace_percent}>
          <EuiFieldText value={form.sian_pomace_percent} append="%" inputMode="decimal" disabled={!canWrite}
            onChange={(event) => set('sian_pomace_percent')(event.target.value.replace(',', '.'))} data-test-subj="policy-pomace-sian_pomace_percent" />
        </EuiFormRow>
        <EuiFormRow label={t('pomace.policy.owner')} helpText={t('pomace.policy.owner_help')} isInvalid={Boolean(fieldErrors.pomace_ownership_default)}
          error={fieldErrors.pomace_ownership_default}>
          <EuiRadioGroup name="policy-pomace-owner" disabled={!canWrite} idSelected={`policy-pomace-owner-${form.pomace_ownership_default}`}
            options={OWNERS.map((owner) => ({ id: `policy-pomace-owner-${owner}`, label: t(`pomace.owners.${owner}`), 'data-test-subj': `policy-pomace-owner-${owner}` }))}
            onChange={(id) => set('pomace_ownership_default')(id.replace('policy-pomace-owner-', ''))} />
        </EuiFormRow>
        <EuiFormRow label={t('pomace.policy.value')} helpText={t('pomace.policy.value_help')}
          isInvalid={Boolean(fieldErrors.pomace_value_per_tonne) || (form.pomace_value_per_tonne !== '' && value === null)} error={fieldErrors.pomace_value_per_tonne}>
          <EuiFieldText value={form.pomace_value_per_tonne} append="€/t" inputMode="decimal" disabled={!canWrite}
            onChange={(event) => set('pomace_value_per_tonne')(event.target.value.replace(',', '.'))} data-test-subj="policy-pomace-pomace_value_per_tonne" />
        </EuiFormRow>
        {justSaved && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="success" iconType="check" title={t('pomace.policy.saved')} data-test-subj="policy-pomace-saved" />
          </>
        )}
        {saveError && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-pomace-save-error" />
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username
                ? t('pomace.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('pomace.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty || invalid} data-test-subj="policy-pomace-save">{t('pomace.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
