import { useCallback, useEffect, useState } from 'react'
import { ActionIcon, Box, Button, Fieldset, Group, Loader, NativeSelect, Paper, Radio, Stack, Text, Title } from '@mantine/core'
import { IconDeviceFloppy } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatKg, formatPercent } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DecimalInput, ErrorAlert, notify } from '../../ui'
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

const warningTexts = (t, warnings) => warnings.map((warning) => t(`compliance.warnings.${warning.code}_help`, {
  yield: formatPercent(warning.yield_percent, 2), history: formatPercent(warning.history_yield_percent, 2), defaultValue: warning.code,
})).join(' ')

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
    <Group gap="xs" wrap="nowrap">
      <DecimalInput value={value} unit="%" disabled={!editable} error={error || undefined} w={120}
        aria-label={t('compliance.policy.campaign_yield', { label: campaign.label })}
        onChange={setValue} data-test-subj={`policy-campaign-yield-${campaign.id}`} />
      {editable && (
        <ActionIcon variant="default" disabled={!dirty} loading={busy} onClick={save}
          aria-label={t('compliance.policy.campaign_yield_save', { label: campaign.label })}
          data-test-subj={`policy-campaign-yield-save-${campaign.id}`}>
          <IconDeviceFloppy size={16} />
        </ActionIcon>
      )}
    </Group>
  )
}

// The `compliance` section of the administrative rules: self-use cap and pre-warning, the milling
// start policy (warn, confirm, block), the prudent yield (mode, manual value, fallback, one per
// campaign), the roles and the four-eyes threshold of the oil correction, the oil lock. GET for
// the STAFF, PATCH of the changed fields for can(user, 'compliance.policy').
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (oil_correction_roles) may have changed
export default function CompliancePolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const editable = can(user, 'compliance.policy')
  const [policy, setPolicy] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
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
      <ErrorAlert error={loadError} data-test-subj="policy-compliance-load-error">
        <Button mt="xs" size="xs" variant="outline" color="red" onClick={load} data-test-subj="policy-compliance-retry">{t('compliance.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!policy || !form) return <Loader size="md" data-test-subj="policy-compliance-loading" />

  const changed = changedFields(formFrom(policy), form, FIELDS)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: undefined }))
  }
  const error = (field) => fieldErrors[field]
  const save = async () => {
    setSaving(true)
    setSaveError('')
    try {
      const body = await apiFetch('/admin-policy/compliance/', { method: 'PATCH', body: payloadOf(form, changed) })
      setPolicy(body)
      setForm(formFrom(body))
      const warnings = body.warnings || []
      const options = { 'data-test-subj': 'policy-compliance-saved' }
      if (warnings.length) notify.warning(t('compliance.panel.saved_with_warnings'), warningTexts(t, warnings), options)
      else notify.success(t('compliance.policy.saved'), null, options)
      onSaved?.()
    } catch (saveFailure) {
      if (saveFailure?.data?.errors) setFieldErrors(saveFailure.data.errors)
      if (saveFailure?.code === 'cap_above_legal') setFieldErrors({ self_use_cap_kg: complianceErrorText(t, saveFailure, 'compliance.policy.save_failed') })
      setSaveError(complianceErrorText(t, saveFailure, 'compliance.policy.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  const decimal = (field, label, extra = {}) => (
    <DecimalInput label={label} value={form[field]} disabled={!editable} error={error(field)} onChange={(value) => set(field, value)} {...extra} />
  )
  const choice = (field, label, values, prefix, testSubj, extra = {}) => (
    <NativeSelect label={label} data={values.map((value) => ({ value, label: t(`${prefix}.${value}`) }))} value={form[field]}
      onChange={(event) => set(field, event.currentTarget.value)} disabled={!editable} data-test-subj={testSubj} {...extra} />
  )
  const campaignColumns = [
    { field: 'label', name: t('compliance.campaign'), render: (label, campaign) => (campaign.is_current ? t('compliance.campaign_current', { label }) : label) },
    {
      field: 'forecast_yield_percent',
      name: t('compliance.policy.campaign_yield_column'),
      render: (_value, campaign) => (
        <CampaignYield key={`${campaign.id}-${campaign.forecast_yield_percent}`} campaign={campaign} editable={editable} onSaved={() => load()} />
      ),
    },
  ]

  return (
    <Paper withBorder p="md" data-test-subj="policy-compliance-panel">
      <Stack gap="md">
        <Box>
          <Title order={2} size="h4">{t('compliance.policy.title')}</Title>
          <Text size="sm" c="dimmed">{t('compliance.policy.description')}</Text>
        </Box>
        <ErrorAlert error={saveError} data-test-subj="policy-compliance-error" />
        <Fieldset legend={t('compliance.policy.threshold_title')}>
          <Stack gap="sm">
            <Text size="sm" c="dimmed">{t('compliance.policy.threshold_description', { legal: formatKg(policy.legal_threshold_kg) })}</Text>
            {decimal('self_use_cap_kg', t('compliance.policy.cap'), {
              description: t('compliance.policy.cap_help', { legal: formatKg(policy.legal_threshold_kg) }),
              placeholder: policy.legal_threshold_kg, unit: 'kg', 'data-test-subj': 'policy-selfuse-cap',
            })}
            {decimal('self_use_prewarning_ratio', t('compliance.policy.ratio'), { description: t('compliance.policy.ratio_help'), 'data-test-subj': 'policy-selfuse-ratio' })}
            <Radio.Group label={t('compliance.policy.mode')} value={form.self_use_policy} onChange={(value) => set('self_use_policy', value)}
              error={error('self_use_policy')} name="policy-selfuse-mode" data-test-subj="policy-selfuse-mode">
              <Stack gap="xs" mt={4}>
                {['warn', 'confirm', 'block'].map((id) => (
                  <Radio key={id} value={id} label={t(`compliance.policy.modes.${id}`)} disabled={!editable}
                    wrapperProps={{ 'data-test-subj': `policy-selfuse-mode-${id}` }} />
                ))}
              </Stack>
            </Radio.Group>
          </Stack>
        </Fieldset>

        <Fieldset legend={t('compliance.policy.forecast_title')}>
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {t('compliance.policy.forecast_description', {
                history: policy.mill_history_yield_percent ? formatPercent(policy.mill_history_yield_percent, 2) : t('compliance.policy.no_history'),
                count: policy.mill_history_batches,
              })}
            </Text>
            {choice('forecast_yield_mode', t('compliance.policy.forecast_mode'), ['history', 'manual'], 'compliance.policy.forecast_modes', 'policy-forecast-mode')}
            {decimal('forecast_yield_percent', t('compliance.policy.forecast_manual'), {
              description: t('compliance.policy.forecast_manual_help'), unit: '%', 'data-test-subj': 'policy-forecast-manual',
            })}
            {decimal('forecast_yield_fallback_percent', t('compliance.policy.forecast_fallback'), { unit: '%', 'data-test-subj': 'policy-forecast-fallback' })}
            {decimal('self_use_previous_weighings_days', t('compliance.policy.previous_weighings'), {
              description: t('compliance.policy.previous_weighings_help'), unit: t('compliance.policy.days'), 'data-test-subj': 'policy-forecast-previous-days',
            })}
            <Box data-test-subj="policy-forecast-campaigns">
              <DataTable
                items={policy.campaigns || []}
                columns={campaignColumns}
                searchable={false}
                caption={t('compliance.policy.campaign_yield_column')}
                rowProps={(campaign) => ({ 'data-test-subj': `policy-forecast-campaign-${campaign.id}` })}
              />
            </Box>
          </Stack>
        </Fieldset>

        <Fieldset legend={t('compliance.policy.correction_title')}>
          <Stack gap="sm">
            <Text size="sm" c="dimmed">{t('compliance.policy.correction_description')}</Text>
            {choice('oil_correction_roles', t('compliance.policy.correction_roles'), ['admins', 'staff'], 'compliance.policy.roles', 'policy-oilcorr-roles')}
            {decimal('oil_correction_four_eyes_percent', t('compliance.policy.four_eyes'), {
              description: t('compliance.policy.four_eyes_help'), unit: '%', 'data-test-subj': 'policy-oilcorr-four-eyes',
            })}
            {choice('oil_edit_lock', t('compliance.policy.oil_lock'), ['delivery', 'completion'], 'compliance.policy.locks', 'policy-oil-lock', {
              description: t('compliance.policy.oil_lock_help'),
            })}
          </Stack>
        </Fieldset>
        {editable && (
          <Group>
            <OnlineOnly>
              <Button loading={saving} disabled={changed.length === 0} onClick={save} data-test-subj="policy-compliance-save">
                {t('compliance.policy.save')}
              </Button>
            </OnlineOnly>
          </Group>
        )}
      </Stack>
    </Paper>
  )
}
