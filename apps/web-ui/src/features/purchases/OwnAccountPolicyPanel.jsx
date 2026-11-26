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
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { POLICY_CHOICES, POLICY_FIELDS, errorText, loadPolicy, savePolicy } from './purchasesApi'

// The `own_account` section of the administrative rules (docs/specs/parere-ondata-h.md §0 H0-7,
// §1.3 "Politiche"): the pooling of an own partita (`own_milling_pooling`, per_supplier), the codes
// of the own milling (`own_milling_codes`, b3), the A1 aggregation (`a1_aggregation`,
// per_weighing), a delivery without a contract (`purchase_contract_required`, confirm), the
// perishable olives (`perishable_olives`, true: 30 days), a bulk sale of unclassified oil
// (`bulk_sale_unclassified`, block), the invoice of a bulk sale (`bulk_sale_invoice_mode`, ask),
// the deferred self-invoice (`self_invoice_deferred`, off), ALI-COMP (`einvoice_ali_comp`, off),
// the warning days before a supplier payment is due (`supplier_payment_due_warning_days`, 5) and
// who voids a supplier payment (`supplier_payment_void_roles`, admins: a policy role, so onSaved
// reloads the user) (`policy-own-account-<field>`, `policy-own-account-save`). Owner: WH-P.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/own_account/ (STAFF, purchasesApi.loadPolicy) and saves with PATCH
//   (can(user, 'own_account.policy'), ADMINS, purchasesApi.savePolicy) the changed fields only,
//   with its own loading, error and saved states (400 `invalid_policy` with the errors per field);
//   onSaved()  after a PATCH the server accepted.
// The content of the tab `admin-policies-tab-own_account` of AdminPoliciesPage.
const SWITCHES = Object.freeze(['perishable_olives'])
const NUMBERS = Object.freeze({ supplier_payment_due_warning_days: { min: 1, max: 60 } })
const asText = (value) => (value === null || value === undefined ? '' : String(value))

const draftOf = (data) => Object.fromEntries(POLICY_FIELDS.map((field) => [field, SWITCHES.includes(field) ? Boolean(data[field]) : asText(data[field])]))
const apiValue = (field, value) => (NUMBERS[field] ? Number(String(value).trim()) : value)
function valid(field, value) {
  if (!NUMBERS[field]) return true
  const text = String(value).trim()
  if (!/^\d+$/.test(text)) return false
  return Number(text) >= NUMBERS[field].min && Number(text) <= NUMBERS[field].max
}

export default function OwnAccountPolicyPanel({ user, onSaved }) {
  // the section is read by the STAFF (GET), written by the ADMINS
  if (!can(user, 'purchases.write')) return null
  return <Policy canWrite={can(user, 'own_account.policy')} onSaved={onSaved} />
}

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)
  const savingRef = useRef(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await loadPolicy()
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
    } catch (err) {
      if (mounted.current) setLoadError(errorText(err, 'purchases.policy.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-own-account-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-own-account-retry">{t('purchases.common.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !draft) return <EuiLoadingSpinner size="l" data-test-subj="policy-own-account-loading" />

  const original = draftOf(saved)
  const changed = POLICY_FIELDS.filter((field) => String(draft[field]) !== String(original[field]))
  const invalid = POLICY_FIELDS.filter((field) => !valid(field, draft[field]))
  const set = (field, value) => {
    setDraft((previous) => ({ ...previous, [field]: value }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (savingRef.current || !changed.length || invalid.length || !canWrite || offline.disabled) return
    savingRef.current = true
    setSaving(true)
    setSaveError('')
    setFieldErrors({})
    setJustSaved(false)
    try {
      const data = await savePolicy(Object.fromEntries(changed.map((field) => [field, apiValue(field, draft[field])])))
      if (!mounted.current) return
      setSaved(data)
      setDraft(draftOf(data))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setFieldErrors(err.data?.errors ?? {})
      setSaveError(errorText(err, 'purchases.policy.save_failed'))
    } finally {
      savingRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  const fieldError = (field) => {
    const server = fieldErrors[field]
    if (server) return Array.isArray(server) ? server.join(' ') : String(server)
    return !valid(field, draft[field]) ? t('purchases.common.invalid_value') : undefined
  }
  const row = (field, control) => (
    <EuiFormRow key={field} label={t(`purchases.policy.fields.${field}`)} helpText={t(`purchases.policy.help.${field}`)}
      isInvalid={Boolean(fieldError(field))} error={fieldError(field)} fullWidth>
      {control}
    </EuiFormRow>
  )

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-own-account-panel">
      <EuiTitle size="s"><h2>{t('purchases.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('purchases.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('purchases.policy.read_only')} data-test-subj="policy-own-account-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        {POLICY_FIELDS.map((field) => {
          if (SWITCHES.includes(field)) {
            return row(field, (
              <EuiSwitch label={draft[field] ? t('purchases.policy.on') : t('purchases.policy.off')} checked={draft[field]} disabled={!canWrite}
                onChange={(event) => set(field, event.target.checked)} data-test-subj={`policy-own-account-${field}`} />
            ))
          }
          if (NUMBERS[field]) {
            return row(field, (
              <EuiFieldNumber fullWidth min={NUMBERS[field].min} max={NUMBERS[field].max} step={1} value={draft[field]} disabled={!canWrite}
                isInvalid={Boolean(fieldError(field))} onChange={(event) => set(field, event.target.value)} data-test-subj={`policy-own-account-${field}`} />
            ))
          }
          return row(field, (
            <EuiSelect fullWidth value={draft[field]} disabled={!canWrite}
              options={POLICY_CHOICES[field].map((value) => ({ value, text: t(`purchases.policy.choices.${field}.${value}`) }))}
              onChange={(event) => set(field, event.target.value)} data-test-subj={`policy-own-account-${field}`} />
          ))
        })}
        {justSaved && <><EuiSpacer size="m" /><EuiCallOut size="s" color="success" iconType="check" title={t('purchases.policy.saved')} data-test-subj="policy-own-account-saved" /></>}
        {saveError && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-own-account-save-error" /></>}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued">
              {saved.updated_by_username
                ? t('purchases.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('purchases.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!changed.length || invalid.length > 0}
                  data-test-subj="policy-own-account-save">{t('purchases.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}
