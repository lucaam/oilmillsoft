import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Fieldset, Group, Input, NativeSelect, Paper, Skeleton, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconLock } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { apiDecimal, formatDateTime } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { DateField, DecimalInput, ErrorAlert, StatusBadge, notify } from '../../ui'
import { adapterName, paths, sianErrorText } from './sianApi'

// The `sian` section of the administrative rules: who confirms the registrations, the four eyes
// on every line and on the revisions of lines already sent, the warning days before a deadline,
// the severity of each configurable check (the fixed integrity checks read-only), the export
// adapter, the establishment code, the operator's CUAA, the start date of the registry, the
// default origin, the tolerance of the oil measured. It reads GET /admin-policy/sian/ (STAFF) and
// saves with PATCH (can(user, 'sian.policy'), ADMINS; read-only otherwise; the four eyes turned
// off by a superuser only) only the fields that changed; onSaved() after a PATCH the server
// accepted (the page reloads the user, whose policy_roles may have changed).
const FIELDS = ['sian_confirm_roles', 'sian_four_eyes', 'sian_rettifica_four_eyes', 'sian_due_warning_days', 'sian_check_policies',
  'sian_export_adapter', 'sian_establishment_code', 'sian_operator_cuaa', 'sian_registry_start_date', 'sian_default_origin_code',
  'sian_measured_tolerance_percent']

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
  sian_measured_tolerance_percent: policy.sian_measured_tolerance_percent ?? '',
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
      else if (field === 'sian_measured_tolerance_percent') changes[field] = apiDecimal(form[field])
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

const adapterLabel = (t, item) => (item.official ? adapterName(t, item.code) : `${adapterName(t, item.code)} · ${t('sian.provisional.badge')}`)

export default function SianPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const editable = can(user, 'sian.policy')
  // the backend's rule is the superuser role, the grant of users.manage_superusers
  const superuser = can(user, 'users.manage_superusers')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const busyRef = useRef(false)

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
      notify.success(t('sian.policy.saved'), null, { 'data-test-subj': 'policy-sian-saved' })
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      const field = failure?.data?.field
      if (failure?.code === 'invalid_policy' && errors && typeof errors === 'object') setFieldErrors(errors)
      if (failure?.code === 'superuser_required' && typeof field === 'string') {
        // nothing was saved: the failure above the button, its reason under the switch
        setFieldErrors({ [field]: sianErrorText(failure, 'sian.policy.save_failed') })
        setSaveError(t('sian.policy.save_failed'))
      } else {
        setSaveError(sianErrorText(failure, 'sian.policy.save_failed'))
      }
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const errorOf = (field) => fieldError(fieldErrors, field) ?? undefined
  // a four-eyes switch only a superuser turns off (403 superuser_required), locked while it is on
  const lockedOn = (field) => Boolean(policy?.[field]) && !superuser
  const fourEyesSwitch = (field, label, testSubj) => (
    <Switch label={label} checked={form[field]} disabled={disabled || lockedOn(field)} error={errorOf(field)}
      description={lockedOn(field) ? t('sian.policy.four_eyes_superuser') : undefined}
      onChange={(event) => set(field)(event.currentTarget.checked)} data-test-subj={testSubj} />
  )
  const checks = policy?.checks ?? []
  const adapters = policy?.adapters ?? []
  const adapter = adapters.find((item) => item.code === form?.sian_export_adapter)
  const checkError = fieldErrors?.sian_check_policies && typeof fieldErrors.sian_check_policies === 'object' ? fieldErrors.sian_check_policies : {}
  const group = (title, description, children) => (
    <Fieldset legend={title}>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">{description}</Text>
        {children}
      </Stack>
    </Fieldset>
  )

  return (
    <Paper withBorder p="md" data-test-subj="policy-sian">
      <Title order={2} size="h4">{t('sian.policy.title')}</Title>
      <Text size="sm" c="dimmed" mt={4} mb="md">{t('sian.policy.description')}</Text>
      <ErrorAlert error={loadError} onRetry={() => load()} retryTestSubj="policy-sian-retry" data-test-subj="policy-sian-error" />
      {!form && !loadError && (
        <Stack gap="xs" data-test-subj="policy-sian-loading">{[0, 1, 2, 3, 4].map((row) => <Skeleton key={row} height={12} radius="sm" />)}</Stack>
      )}
      {form && (
        <form onSubmit={save} noValidate>
          <Stack gap="md">
            {!editable && (
              <Group gap={6} c="dimmed" data-test-subj="policy-sian-readonly">
                <IconLock size={14} aria-hidden />
                <Text size="sm">{t('sian.policy.read_only')}</Text>
              </Group>
            )}
            {group(t('sian.policy.confirm_title'), t('sian.policy.confirm_help'), (
              <>
                <NativeSelect label={t('sian.policy.roles')} value={form.sian_confirm_roles} disabled={disabled} error={errorOf('sian_confirm_roles')}
                  onChange={(event) => set('sian_confirm_roles')(event.currentTarget.value)}
                  data={['admins', 'staff'].map((value) => ({ value, label: t(`sian.policy.roles_${value}`) }))} data-test-subj="policy-sian-roles" />
                {fourEyesSwitch('sian_four_eyes', t('sian.policy.four_eyes'), 'policy-sian-four-eyes')}
                {fourEyesSwitch('sian_rettifica_four_eyes', t('sian.policy.rettifica_four_eyes'), 'policy-sian-rettifica-four-eyes')}
              </>
            ))}
            {group(t('sian.policy.deadlines_title'), t('sian.policy.deadlines_help', { days: policy?.sian_reg_days ?? 6 }), (
              <>
                <TextInput type="number" min={0} max={30} step={1} maw={320} label={t('sian.policy.due_days')} description={t('sian.policy.due_days_help')}
                  value={form.sian_due_warning_days} disabled={disabled} error={errorOf('sian_due_warning_days')}
                  onChange={(event) => set('sian_due_warning_days')(event.currentTarget.value)} data-test-subj="policy-sian-due-days" />
                <DateField label={t('sian.policy.start_date')} description={t('sian.policy.start_date_help')} maw={320} value={form.sian_registry_start_date} disabled={disabled}
                  error={errorOf('sian_registry_start_date')} onChange={set('sian_registry_start_date')} data-test-subj="policy-sian-start-date" />
              </>
            ))}
            {group(t('sian.policy.measured_title'), t('sian.policy.measured_help'), (
              <DecimalInput label={t('sian.policy.measured_tolerance')} description={t('sian.policy.measured_tolerance_help')} unit="%" maw={320}
                value={form.sian_measured_tolerance_percent} disabled={disabled} error={errorOf('sian_measured_tolerance_percent')}
                onChange={set('sian_measured_tolerance_percent')} data-test-subj="policy-sian-measured-tolerance" />
            ))}
            {group(t('sian.policy.checks_title'), t('sian.policy.checks_help'), (
              <Stack gap="sm" data-test-subj="policy-sian-checks">
                {checks.map((check) => {
                  const label = t(`sian.checks.${check.code}`, { defaultValue: check.code })
                  const help = check.official_block ? t('sian.policy.official_block') : undefined
                  if (check.fixed) {
                    return (
                      <Input.Wrapper key={check.code} label={label} description={help} error={checkError[check.code] || undefined}>
                        <Group gap="xs" mt={4} data-test-subj={`policy-sian-check-${check.code}-fixed`}>
                          <StatusBadge tone={check.severity === 'block' ? 'danger' : 'warning'}>{t(`sian.severity.${check.severity}`)}</StatusBadge>
                          <Text size="xs" c="dimmed">{t('sian.policy.fixed')}</Text>
                        </Group>
                      </Input.Wrapper>
                    )
                  }
                  return (
                    <NativeSelect key={check.code} label={label} description={help} error={checkError[check.code] || undefined} disabled={disabled}
                      value={form.sian_check_policies[check.code] ?? ''} onChange={(event) => setCheck(check.code)(event.currentTarget.value)}
                      data={[
                        { value: '', label: t('sian.policy.default_severity', { severity: t(`sian.severity.${check.default}`) }) },
                        { value: 'block', label: t('sian.severity.block') },
                        { value: 'warn', label: t('sian.severity.warn') },
                      ]}
                      data-test-subj={`policy-sian-check-${check.code}`} />
                  )
                })}
              </Stack>
            ))}
            {group(t('sian.policy.export_title'), t('sian.policy.export_help'), (
              <>
                <NativeSelect label={t('sian.policy.adapter')} value={form.sian_export_adapter} disabled={disabled} error={errorOf('sian_export_adapter')}
                  description={adapter && !adapter.official ? t('sian.provisional.short') : undefined}
                  onChange={(event) => set('sian_export_adapter')(event.currentTarget.value)}
                  data={[...(adapters.some((item) => item.code === form.sian_export_adapter) ? [] : [{ value: form.sian_export_adapter, label: form.sian_export_adapter ? adapterLabel(t, { code: form.sian_export_adapter, official: true }) : '—' }]),
                    ...adapters.map((item) => ({ value: item.code, label: adapterLabel(t, item) }))]}
                  data-test-subj="policy-sian-adapter" />
                <TextInput label={t('sian.policy.establishment')} description={t('sian.policy.establishment_help')} maxLength={20} value={form.sian_establishment_code}
                  disabled={disabled} error={errorOf('sian_establishment_code')} onChange={(event) => set('sian_establishment_code')(event.currentTarget.value)}
                  data-test-subj="policy-sian-establishment" />
                <TextInput label={t('sian.policy.operator_cuaa')} description={t('sian.policy.operator_cuaa_help')} maxLength={16} value={form.sian_operator_cuaa}
                  disabled={disabled} error={errorOf('sian_operator_cuaa')} onChange={(event) => set('sian_operator_cuaa')(event.currentTarget.value.toUpperCase())}
                  data-test-subj="policy-sian-operator-cuaa" />
                <NativeSelect label={t('sian.policy.default_origin')} description={t('sian.policy.default_origin_help')} value={form.sian_default_origin_code}
                  disabled={disabled} error={errorOf('sian_default_origin_code')} onChange={(event) => set('sian_default_origin_code')(event.currentTarget.value)}
                  data={(policy?.origin_codes ?? ['1']).map((code) => ({ value: code, label: t('sian.origin_code', { code }) }))} data-test-subj="policy-sian-default-origin" />
              </>
            ))}
            <ErrorAlert error={saveError} data-test-subj="policy-sian-save-error" />
            {policy?.updated_at && (
              <Text size="xs" c="dimmed" data-test-subj="policy-sian-updated">{policy.updated_by ? t('sian.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by }) : t('sian.policy.updated_no_author', { date: formatDateTime(policy.updated_at) })}</Text>
            )}
            {editable && (
              <div>
                <Button variant="filled" type="submit" loading={busy} disabled={!dirty || offline.disabled} data-test-subj="policy-sian-save">{t('sian.policy.save')}</Button>
                {offline.reason && <Text size="xs" c="dimmed" mt={4}>{offline.reason}</Text>}
              </div>
            )}
          </Stack>
        </form>
      )}
    </Paper>
  )
}
