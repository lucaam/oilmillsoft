import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiCallOut,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { paths, sianErrorText } from './sianApi'

// The `sian` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §9.2, §9.5; domain opinion of wave F §2): who confirms the registrations
// (`policy-sian-roles`), the four eyes on every line and on the revisions of lines already sent
// (`policy-sian-four-eyes`, `policy-sian-rettifica-four-eyes`), the warning days before a deadline
// (`policy-sian-due-days`), the severity of each configurable check (`policy-sian-check-<code>`;
// the fixed integrity checks are shown read-only), the export adapter (`policy-sian-adapter`),
// the establishment code, the operator's CUAA, the start date of the registry, the default
// origin (`policy-sian-establishment`, `policy-sian-operator-cuaa`, `policy-sian-start-date`,
// `policy-sian-default-origin`), saved with `policy-sian-save`. Owner: ADM-4.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/sian/ (STAFF) and saves with PATCH (can(user, 'sian.policy'),
//   ADMINS; read-only otherwise), through lib/api.js, with its own loading, error and saved
//   states (400 `invalid_policy` with the errors per field, the checks' errors per code);
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (sian_confirm_roles) may have changed.
// The PATCH sends only the fields that changed (the audit says what changed).
const FIELDS = ['sian_confirm_roles', 'sian_four_eyes', 'sian_rettifica_four_eyes', 'sian_due_warning_days', 'sian_check_policies',
  'sian_export_adapter', 'sian_establishment_code', 'sian_operator_cuaa', 'sian_registry_start_date', 'sian_default_origin_code']

const pick = (policy) => ({
  sian_confirm_roles: policy.sian_confirm_roles ?? 'admins',
  sian_four_eyes: Boolean(policy.sian_four_eyes),
  sian_rettifica_four_eyes: Boolean(policy.sian_rettifica_four_eyes),
  sian_due_warning_days: String(policy.sian_due_warning_days ?? ''),
  sian_check_policies: { ...(policy.sian_check_policies ?? {}) },
  sian_export_adapter: policy.sian_export_adapter ?? '',
  sian_establishment_code: policy.sian_establishment_code ?? '',
  sian_operator_cuaa: policy.sian_operator_cuaa ?? '',
  sian_registry_start_date: policy.sian_registry_start_date ?? '',
  sian_default_origin_code: policy.sian_default_origin_code ?? '1',
})

const sameChecks = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort())

// What changed in the form, as the PATCH body (the checks as a whole object, a cleared date null).
export function policyChanges(policy, form) {
  const before = pick(policy)
  const changes = {}
  for (const field of FIELDS) {
    if (field === 'sian_check_policies') {
      if (!sameChecks(before.sian_check_policies, form.sian_check_policies)) changes[field] = form.sian_check_policies
    } else if (form[field] !== before[field]) {
      if (field === 'sian_due_warning_days') changes[field] = form[field] === '' ? form[field] : Number(form[field])
      else if (field === 'sian_registry_start_date') changes[field] = form[field] || null
      else changes[field] = form[field]
    }
  }
  return changes
}

const fieldError = (errors, field) => {
  const value = errors?.[field]
  if (!value) return null
  if (typeof value === 'object' && !Array.isArray(value)) return Object.entries(value).map(([code, message]) => `${code}: ${message}`).join(' · ')
  return Array.isArray(value) ? value.join(' ') : String(value)
}

export default function SianPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const editable = can(user, 'sian.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [saved, setSaved] = useState(false)
  const busyRef = useRef(false)
  const target = touch ? TOUCH_TARGET : undefined

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch(paths.policy, { signal })
      setPolicy(data)
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(sianErrorText(failure, 'sian.policy.load_failed'))
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const set = (field) => (value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setSaved(false)
    setSaveError(null)
  }
  const setCheck = (code) => (value) => {
    setForm((previous) => {
      const next = { ...previous.sian_check_policies }
      if (value) next[code] = value
      else delete next[code]
      return { ...previous, sian_check_policies: next }
    })
    setFieldErrors((previous) => ({ ...previous, sian_check_policies: null }))
    setSaved(false)
    setSaveError(null)
  }

  const changes = policy && form ? policyChanges(policy, form) : {}
  const dirty = Object.keys(changes).length > 0

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !editable || !dirty) return
    busyRef.current = true
    setBusy(true)
    setSaveError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch(paths.policy, { method: 'PATCH', body: changes })
      setPolicy(data)
      setForm(pick(data))
      setSaved(true)
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      if (failure?.code === 'invalid_policy' && errors && typeof errors === 'object') setFieldErrors(errors)
      setSaveError(sianErrorText(failure, 'sian.policy.save_failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const row = (field, label, control, help) => (
    <EuiFormRow fullWidth label={label} helpText={help} isInvalid={Boolean(fieldError(fieldErrors, field))} error={fieldError(fieldErrors, field) ?? undefined}>
      {control}
    </EuiFormRow>
  )
  const checks = policy?.checks ?? []
  const adapters = policy?.adapters ?? []
  const adapter = adapters.find((item) => item.code === form?.sian_export_adapter)
  const checkError = fieldErrors?.sian_check_policies && typeof fieldErrors.sian_check_policies === 'object' ? fieldErrors.sian_check_policies : {}

  return (
    <EuiPanel hasBorder data-test-subj="policy-sian">
      <EuiTitle size="s"><h2>{t('sian.policy.title')}</h2></EuiTitle>
      <EuiSpacer size="xs" />
      <EuiText size="s" color="subdued"><p>{t('sian.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {loadError && (
        <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="policy-sian-error">
          <EuiButton size="s" color="danger" iconType="refresh" onClick={() => load()} css={target} data-test-subj="policy-sian-retry">{t('sian.retry')}</EuiButton>
        </EuiCallOut>
      )}
      {!form && !loadError && <EuiSkeletonText lines={5} data-test-subj="policy-sian-loading" />}
      {form && (
        <EuiForm component="form" onSubmit={save} noValidate>
          {!editable && (
            <>
              <EuiCallOut size="s" iconType="lock" title={t('sian.policy.read_only')} data-test-subj="policy-sian-readonly" />
              <EuiSpacer size="m" />
            </>
          )}
          <EuiDescribedFormGroup fullWidth title={<h3>{t('sian.policy.confirm_title')}</h3>} description={t('sian.policy.confirm_help')}>
            {row('sian_confirm_roles', t('sian.policy.roles'), (
              <EuiSelect fullWidth value={form.sian_confirm_roles} disabled={disabled} onChange={(event) => set('sian_confirm_roles')(event.target.value)}
                options={['admins', 'staff'].map((value) => ({ value, text: t(`sian.policy.roles_${value}`) }))} data-test-subj="policy-sian-roles" />
            ))}
            {row('sian_four_eyes', '', (
              <EuiSwitch label={t('sian.policy.four_eyes')} checked={form.sian_four_eyes} disabled={disabled}
                onChange={(event) => set('sian_four_eyes')(event.target.checked)} data-test-subj="policy-sian-four-eyes" />
            ))}
            {row('sian_rettifica_four_eyes', '', (
              <EuiSwitch label={t('sian.policy.rettifica_four_eyes')} checked={form.sian_rettifica_four_eyes} disabled={disabled}
                onChange={(event) => set('sian_rettifica_four_eyes')(event.target.checked)} data-test-subj="policy-sian-rettifica-four-eyes" />
            ))}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('sian.policy.deadlines_title')}</h3>}
            description={t('sian.policy.deadlines_help', { days: policy?.sian_reg_days ?? 6 })}>
            {row('sian_due_warning_days', t('sian.policy.due_days'), (
              <EuiFieldNumber fullWidth min={0} max={30} step={1} value={form.sian_due_warning_days} disabled={disabled}
                onChange={(event) => set('sian_due_warning_days')(event.target.value)} data-test-subj="policy-sian-due-days" />
            ), t('sian.policy.due_days_help'))}
            {row('sian_registry_start_date', t('sian.policy.start_date'), (
              <EuiFieldText fullWidth type="date" value={form.sian_registry_start_date} disabled={disabled}
                onChange={(event) => set('sian_registry_start_date')(event.target.value)} data-test-subj="policy-sian-start-date" />
            ), t('sian.policy.start_date_help'))}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('sian.policy.checks_title')}</h3>} description={t('sian.policy.checks_help')}>
            <div data-test-subj="policy-sian-checks">
              {checks.map((check) => (
                <EuiFormRow key={check.code} fullWidth label={t(`sian.checks.${check.code}`, { defaultValue: check.code })}
                  helpText={check.official_block ? t('sian.policy.official_block') : undefined}
                  isInvalid={Boolean(checkError[check.code])} error={checkError[check.code] || undefined}>
                  {check.fixed ? (
                    <EuiFlexGroup gutterSize="xs" responsive={false} alignItems="center" data-test-subj={`policy-sian-check-${check.code}-fixed`}>
                      <EuiFlexItem grow={false}><EuiBadge color={check.severity === 'block' ? 'danger' : 'warning'}>{t(`sian.severity.${check.severity}`)}</EuiBadge></EuiFlexItem>
                      <EuiFlexItem grow={false}><EuiText size="xs" color="subdued">{t('sian.policy.fixed')}</EuiText></EuiFlexItem>
                    </EuiFlexGroup>
                  ) : (
                    <EuiSelect fullWidth compressed disabled={disabled} value={form.sian_check_policies[check.code] ?? ''}
                      onChange={(event) => setCheck(check.code)(event.target.value)}
                      options={[
                        { value: '', text: t('sian.policy.default_severity', { severity: t(`sian.severity.${check.default}`) }) },
                        { value: 'block', text: t('sian.severity.block') },
                        { value: 'warn', text: t('sian.severity.warn') },
                      ]}
                      data-test-subj={`policy-sian-check-${check.code}`} />
                  )}
                </EuiFormRow>
              ))}
            </div>
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('sian.policy.export_title')}</h3>} description={t('sian.policy.export_help')}>
            {row('sian_export_adapter', t('sian.policy.adapter'), (
              <EuiSelect fullWidth value={form.sian_export_adapter} disabled={disabled} onChange={(event) => set('sian_export_adapter')(event.target.value)}
                options={[...(adapters.some((item) => item.code === form.sian_export_adapter) ? [] : [{ value: form.sian_export_adapter, text: form.sian_export_adapter || '—' }]),
                  ...adapters.map((item) => ({ value: item.code, text: `${item.code} ${item.version}${item.official ? '' : ` · ${t('sian.provisional.badge')}`}` }))]}
                data-test-subj="policy-sian-adapter" />
            ), adapter && !adapter.official ? t('sian.provisional.short') : undefined)}
            {row('sian_establishment_code', t('sian.policy.establishment'), (
              <EuiFieldText fullWidth maxLength={20} value={form.sian_establishment_code} disabled={disabled}
                onChange={(event) => set('sian_establishment_code')(event.target.value)} data-test-subj="policy-sian-establishment" />
            ), t('sian.policy.establishment_help'))}
            {row('sian_operator_cuaa', t('sian.policy.operator_cuaa'), (
              <EuiFieldText fullWidth maxLength={16} value={form.sian_operator_cuaa} disabled={disabled}
                onChange={(event) => set('sian_operator_cuaa')(event.target.value.toUpperCase())} data-test-subj="policy-sian-operator-cuaa" />
            ), t('sian.policy.operator_cuaa_help'))}
            {row('sian_default_origin_code', t('sian.policy.default_origin'), (
              <EuiSelect fullWidth value={form.sian_default_origin_code} disabled={disabled} onChange={(event) => set('sian_default_origin_code')(event.target.value)}
                options={(policy?.origin_codes ?? ['1']).map((code) => ({ value: code, text: t('sian.origin_code', { code }) }))} data-test-subj="policy-sian-default-origin" />
            ), t('sian.policy.default_origin_help'))}
          </EuiDescribedFormGroup>
          {saveError && (
            <>
              <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="policy-sian-save-error" />
              <EuiSpacer size="s" />
            </>
          )}
          {saved && (
            <>
              <EuiCallOut color="success" iconType="check" size="s" title={t('sian.policy.saved')} data-test-subj="policy-sian-saved" />
              <EuiSpacer size="s" />
            </>
          )}
          {policy?.updated_at && (
            <EuiText size="xs" color="subdued" data-test-subj="policy-sian-updated">
              <p>{t('sian.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by || '—' })}</p>
            </EuiText>
          )}
          {editable && (
            <>
              <EuiSpacer size="m" />
              <EuiButton type="submit" fill isLoading={busy} isDisabled={!dirty || offline.disabled} css={target} data-test-subj="policy-sian-save">
                {t('sian.policy.save')}
              </EuiButton>
              {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
            </>
          )}
        </EuiForm>
      )}
    </EuiPanel>
  )
}
