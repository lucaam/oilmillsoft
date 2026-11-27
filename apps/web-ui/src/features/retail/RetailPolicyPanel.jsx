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
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { loadPolicy, savePolicy } from './retailApi'
import { POLICY_CHOICES } from './retailModel'

const SELECTS = Object.freeze(['retail_require_rt_document', 'retail_s0_period', 'retail_void_roles'])
const FIELDS = Object.freeze([...SELECTS, 'retail_return_restock'])

// The `retail` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7, §5.2): a sale
// without the document of the cash register (`retail_require_rt_document`, require: the reconciliation
// item of high severity), the S0 period (`retail_s0_period`, weekly), a returned unit back on sale
// (`retail_return_restock`, false: quarantine, Q-H-ICQRF-7 open) and who voids or refunds a sale
// (`retail_void_roles`, admins: a policy role, so onSaved reloads the user) (`policy-retail-<field>`,
// `policy-retail-save`). Bulk oil is never sold to a consumer (Reg. UE 2022/2104 art. 4: the server
// refuses `bulk_to_consumer_forbidden`), so `retail_bulk_sale` is not a rule any more. The RT adapter
// stays in the e-invoicing section (`rt_adapter`, manual). Owner: WH-R.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/retail/ (STAFF, retailApi.loadPolicy) and saves with PATCH
//   (can(user, 'retail.policy'), ADMINS, retailApi.savePolicy), with its own loading, error and
//   saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-retail` of AdminPoliciesPage.
export default function RetailPolicyPanel({ user, onSaved }) {
  if (!can(user, 'retail.sell')) return null
  return <Policy canWrite={can(user, 'retail.policy')} onSaved={onSaved} />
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
    setForm(Object.fromEntries(FIELDS.map((field) => [field, data[field]])))
  }

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (mounted.current) apply(data)
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('retail.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-retail-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-retail-retry">{t('retail.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !form) return <EuiLoadingSpinner size="l" data-test-subj="policy-retail-loading" />

  const changes = Object.fromEntries(FIELDS.filter((field) => form[field] !== saved[field]).map((field) => [field, form[field]]))
  const dirty = Object.keys(changes).length > 0
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !canWrite || offline.disabled) return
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
      setSaveError(describeError(err, t('retail.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-retail-panel">
      <EuiTitle size="s"><h2>{t('retail.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('retail.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('retail.policy.read_only')} data-test-subj="policy-retail-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        {SELECTS.map((field) => (
          <EuiFormRow key={field} label={t(`retail.policy.${field}`)} helpText={t(`retail.policy.${field}_help`)}
            isInvalid={Boolean(fieldErrors[field])} error={fieldErrors[field]}>
            <EuiSelect value={form[field]} disabled={!canWrite} onChange={(event) => set(field, event.target.value)}
              options={POLICY_CHOICES[field].map((value) => ({ value, text: t(`retail.policy.choices.${field}.${value}`) }))}
              data-test-subj={`policy-retail-${field}`} />
          </EuiFormRow>
        ))}
        <EuiFormRow helpText={t('retail.policy.retail_return_restock_help')} isInvalid={Boolean(fieldErrors.retail_return_restock)}
          error={fieldErrors.retail_return_restock}>
          <EuiSwitch label={t('retail.policy.retail_return_restock')} checked={Boolean(form.retail_return_restock)} disabled={!canWrite}
            onChange={(event) => set('retail_return_restock', event.target.checked)} data-test-subj="policy-retail-retail_return_restock" />
        </EuiFormRow>
        {justSaved && <><EuiSpacer size="m" /><EuiCallOut size="s" color="success" iconType="check" title={t('retail.policy.saved')} data-test-subj="policy-retail-saved" /></>}
        {saveError && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-retail-save-error" /></>}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username ? t('retail.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username }) : t('retail.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty} data-test-subj="policy-retail-save">{t('retail.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
