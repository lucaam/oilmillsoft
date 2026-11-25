import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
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
import { POLICY_PATH, UNVERIFIED_POLICIES } from './byproductsApi'

// The `byproducts` section of the administrative rules (docs/specs/amministrazione-sian-
// pacchetti.md §1.3, §10.3; domain opinion of wave F §3): what the sale of an article not
// verified as a by-product (art. 184-bis) does: `warn` (an informative warning), `confirm` (the
// default: the office confirms it) or `block` (`policy-byprod-unverified-<value>`,
// `policy-byprod-save`). Owner: ADM-6.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/byproducts/ (STAFF) and saves with PATCH (ADMINS: the
//   package's administrators' capability, byproducts.classify), through lib/api.js, with its
//   own loading, error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-byproducts` of AdminPoliciesPage. No undo: the
// audit (policy.changed) keeps the previous value.
export default function ByProductsPolicyPanel({ user, onSaved }) {
  if (!can(user, 'byproducts.read')) return null
  return <Policy canWrite={can(user, 'byproducts.classify')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [value, setValue] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POLICY_PATH)
      if (!mounted.current) return
      setSaved(data)
      setValue(data.byproduct_unverified_sale)
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('byproducts.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-byprod-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-byprod-retry">{t('byproducts.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved) return <EuiLoadingSpinner size="l" data-test-subj="policy-byprod-loading" />

  const dirty = value !== saved.byproduct_unverified_sale
  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !canWrite || offline.disabled) return
    setSaving(true)
    setSaveError('')
    setFieldError('')
    setJustSaved(false)
    try {
      const data = await apiFetch(POLICY_PATH, { method: 'PATCH', body: { byproduct_unverified_sale: value } })
      setSaved(data)
      setValue(data.byproduct_unverified_sale)
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldError(err.data?.errors?.byproduct_unverified_sale ?? '')
      setSaveError(describeError(err, t('byproducts.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const options = UNVERIFIED_POLICIES.map((option) => ({
    id: `policy-byprod-unverified-${option}`,
    label: t(`byproducts.policy.unverified_${option}`),
    'data-test-subj': `policy-byprod-unverified-${option}`,
  }))

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-byprod-panel">
      <EuiTitle size="s"><h2>{t('byproducts.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('byproducts.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('byproducts.policy.read_only')} data-test-subj="policy-byprod-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFormRow label={t('byproducts.policy.unverified_label')} helpText={t('byproducts.policy.unverified_help')}
          isInvalid={Boolean(fieldError)} error={fieldError || undefined}>
          <EuiRadioGroup
            options={options}
            idSelected={`policy-byprod-unverified-${value}`}
            onChange={(id) => { setValue(id.replace('policy-byprod-unverified-', '')); setJustSaved(false) }}
            disabled={!canWrite}
            name="policy-byprod-unverified"
            data-test-subj="policy-byprod-unverified"
          />
        </EuiFormRow>
        {justSaved && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="success" iconType="check" title={t('byproducts.policy.saved')} data-test-subj="policy-byprod-saved" />
          </>
        )}
        {saveError && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-byprod-save-error" />
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued" data-test-subj="policy-byprod-updated">
              {saved.updated_by_username
                ? t('byproducts.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('byproducts.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty} data-test-subj="policy-byprod-save">
                  {t('byproducts.policy.save')}
                </EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
