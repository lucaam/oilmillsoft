import { useCallback, useEffect, useState } from 'react'
import { Alert, Anchor, Box, Button, Group, Loader, NativeSelect, Progress, SimpleGrid, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import { formatDateTime, formatKg, formatPercent, millToday } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, StatusBadge, notify } from '../../ui'
import ComplianceBadges from './ComplianceBadges'
import {
  DESTINATIONS,
  FASCICOLO_CARRIED,
  FASCICOLO_STATUSES,
  STATUS_COLOR,
  TONE_COLOR,
  changedFields,
  codeHelp,
  codeLabel,
  complianceErrorText,
  decimalOrNull,
  progressOf,
} from './complianceModel'

const FIELDS = ['oil_destination', 'fascicolo_status', 'fascicolo_checked_on', 'external_oil_kg', 'forecast_yield_percent', 'cuaa', 'notes']
const DECIMAL_FIELDS = new Set(['external_oil_kg', 'forecast_yield_percent'])

const formFrom = (data) => ({
  oil_destination: data.profile.oil_destination,
  fascicolo_status: data.profile.fascicolo_status,
  fascicolo_checked_on: data.profile.fascicolo_checked_on,
  external_oil_kg: data.profile.external_oil_kg ?? '',
  forecast_yield_percent: data.profile.forecast_yield_percent ?? '',
  cuaa: data.cuaa ?? '',
  notes: data.profile.notes ?? '',
})

// The body of a PATCH: the given fields, decimals as text (null when empty).
function payloadOf(form, fields) {
  return Object.fromEntries(fields.map((field) => {
    const value = form[field]
    if (DECIMAL_FIELDS.has(field)) return [field, field === 'external_oil_kg' ? (decimalOrNull(value) ?? '0') : decimalOrNull(value)]
    if (field === 'fascicolo_checked_on') return [field, value || null]
    return [field, typeof value === 'string' ? value.trim() : value]
  }))
}

const percentOf = ({ value, max }) => (max > 0 ? (value / max) * 100 : 0)

// The "Conformità" tab of the customer edit flyout: the producer's oil of a campaign (loaded at
// this mill, milled elsewhere, the prudent forecast) against the fascicolo threshold and, for a
// seller, the monthly registrations; destination, fascicolo, CUAA, oil elsewhere, prudent yield
// and notes; the warnings with their legal source. The state is the CUAA group's: its members
// with their own profile and oil, and the group's destination when it is not the customer's.
//   customerComplianceTab({ user, customer }) -> the tab for can(user, 'compliance.read') on a
//     customer the server knows, else null
//   <CustomerCompliancePanel customer user onChanged />: GET/PATCH /customers/{id}/compliance/?campaign=;
//     the PATCH sends the changed fields only; the header's undo is registered after the ok
export function customerComplianceTab({ user, customer } = {}) {
  if (!can(user, 'compliance.read') || !Number.isInteger(customer?.id) || customer?.provisional) return null
  return { id: 'compliance', labelKey: 'compliance.tab', 'data-test-subj': 'compliance-tab' }
}

export default function CustomerCompliancePanel({ customer, user, onChanged, campaignId: initialCampaign = null }) {
  const { t } = useTranslation()
  const editable = can(user, 'compliance.write')
  const [campaignId, setCampaignId] = useState(initialCampaign) // null: the current one
  const [data, setData] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const path = useCallback((campaign) => `/customers/${customer.id}/compliance/${campaign ? `?campaign=${campaign}` : ''}`, [customer.id])

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const body = await apiFetch(path(campaignId))
      setData(body)
      setForm(formFrom(body))
      setFieldErrors({})
    } catch (error) {
      setLoadError(complianceErrorText(t, error, 'compliance.panel.load_failed'))
    }
  }, [campaignId, path, t])

  useEffect(() => {
    load()
  }, [load])

  if (loadError) {
    return (
      <ErrorAlert error={loadError} data-test-subj="compliance-load-error">
        <Button mt="xs" size="xs" variant="outline" color="red" onClick={load} data-test-subj="compliance-retry">{t('compliance.retry')}</Button>
      </ErrorAlert>
    )
  }
  if (!data || !form) return <Loader size="md" data-test-subj="compliance-loading" />

  const evaluation = data.evaluation
  const original = formFrom(data)
  const changed = changedFields(original, form, FIELDS)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: undefined }))
  }
  const fieldError = (field) => fieldErrors[field]

  const save = async () => {
    if (changed.length === 0) return
    setSaving(true)
    setSaveError('')
    const campaign = data.campaign.id
    const previous = payloadOf(original, changed)
    try {
      const body = await apiFetch(path(campaign), { method: 'PATCH', body: payloadOf(form, changed) })
      // only after the server said ok: the header's undo puts the previous values back
      undoStore.setLastAction({
        type: 'compliance_profile_patch',
        page: 'customers',
        description: t('compliance.panel.undo', { number: data.customer_number, campaign: data.campaign.label }),
        undo: { endpoint: `/customers/${customer.id}/compliance/?campaign=${campaign}`, method: 'PATCH', body: previous },
      })
      setData(body)
      setForm(formFrom(body))
      const warnings = body.warnings || []
      const options = { 'data-test-subj': 'compliance-saved' }
      if (warnings.length) {
        notify.warning(t('compliance.panel.saved_with_warnings'), warnings.map((warning) => t(`compliance.warnings.${warning.code}_help`, {
          yield: formatPercent(warning.yield_percent, 2), history: formatPercent(warning.history_yield_percent, 2), defaultValue: warning.code,
        })).join(' '), options)
      } else {
        notify.success(t('compliance.panel.saved'), null, options)
      }
      onChanged?.(body)
    } catch (error) {
      if (error?.data?.errors) setFieldErrors(error.data.errors)
      setSaveError(complianceErrorText(t, error, 'compliance.panel.save_failed'))
    } finally {
      setSaving(false)
    }
  }

  const progress = progressOf(evaluation.total_kg, evaluation.threshold_kg)
  const monthly = form.oil_destination === 'sale_own' && evaluation.monthly_reg_max_kg
    ? progressOf(Number(evaluation.loaded_kg) + Number(evaluation.external_kg), evaluation.monthly_reg_max_kg)
    : null
  const statusTone = STATUS_COLOR[evaluation.status]
  const warnings = [
    ...(evaluation.codes || []).map((code) => ({
      title: codeLabel(t, code),
      description: codeHelp(t, code, formatKg) || codeLabel(t, code),
    })),
    ...(evaluation.warnings || []).map((warning) => ({
      title: t(`compliance.warnings.${warning.code}`, { defaultValue: warning.code }),
      description: t(`compliance.warnings.${warning.code}_help`, {
        yield: formatPercent(warning.yield_percent, 2), history: formatPercent(warning.history_yield_percent, 2), defaultValue: '',
      }),
    })),
    ...(data.sources || []).map((source) => ({
      title: t('compliance.panel.source', { code: t(`compliance.thresholds.codes.${source.code}`, { defaultValue: source.code }) }),
      description: (
        <>
          {`${source.value} ${source.unit} · ${t('compliance.thresholds.valid_from', { date: source.valid_from })}`}
          {source.source_title ? ` · ${source.source_title}` : ''}
          {source.source_url ? (
            <> · <Anchor href={source.source_url} target="_blank" rel="noopener noreferrer" size="sm" data-test-subj={`compliance-source-link-${source.code}`}>{t('compliance.thresholds.source')}</Anchor></>
          ) : null}
        </>
      ),
    })),
  ]
  const totals = [
    ['loaded', 'loaded_here', evaluation.loaded_kg],
    ['external', 'external', evaluation.external_kg],
    ['forecast', 'forecast', evaluation.forecast_kg],
    ['total', 'total', evaluation.total_kg],
    ['threshold', 'threshold', evaluation.threshold_kg],
  ]
  const memberColumns = [
    {
      field: 'customer_number',
      name: t('compliance.group.customer'),
      render: (number, member) => `${number}${member.display_name ? ` · ${member.display_name}` : ''}`,
    },
    { field: 'oil_destination', name: t('compliance.fields.destination'), render: (value) => t(`compliance.destination.${value}`) },
    {
      field: 'fascicolo_status',
      name: t('compliance.fields.fascicolo'),
      render: (value, member) => (
        <StatusBadge tone={member.fascicolo_ok ? 'success' : 'neutral'}>{t(`compliance.fascicolo.${value}`, { defaultValue: value })}</StatusBadge>
      ),
    },
    { field: 'loaded_kg', name: t('compliance.loaded_here'), align: 'right', render: (value) => formatKg(value) },
    { field: 'external_kg', name: t('compliance.external'), align: 'right', render: (value) => formatKg(value) },
  ]

  return (
    <Stack gap="md" data-test-subj="compliance-panel">
      <Group align="flex-end" gap="md" wrap="wrap">
        <NativeSelect
          label={t('compliance.campaign')}
          value={String(data.campaign.id)}
          onChange={(event) => setCampaignId(Number(event.currentTarget.value))}
          miw={200}
          data-test-subj="compliance-campaign"
        >
          {(data.campaigns || []).map((campaign) => (
            <option key={campaign.id} value={String(campaign.id)} data-test-subj={`compliance-campaign-option-${campaign.id}`}>
              {campaign.is_current ? t('compliance.campaign_current', { label: campaign.label }) : campaign.label}
            </option>
          ))}
        </NativeSelect>
        <ComplianceBadges compliance={evaluation.codes} user={user} context="customer" />
      </Group>

      {evaluation.required_reason && (
        <Alert color="red" variant="light" icon={<IconAlertTriangle size={18} />} title={t('compliance.required_title')} data-test-subj="compliance-callout-required">
          {evaluation.required_reason === 'destination' ? t('compliance.required_destination') : t('compliance.required_threshold', {
            total: formatKg(evaluation.total_kg), threshold: formatKg(evaluation.threshold_kg),
          })}
        </Alert>
      )}
      {evaluation.fascicolo_ok && (
        <Group><StatusBadge tone="success" size="lg" data-test-subj="compliance-fascicolo-ok">{t('compliance.fascicolo_ok')}</StatusBadge></Group>
      )}
      {data.profile.fascicolo_status === FASCICOLO_CARRIED && (
        <Alert color="yellow" variant="light" icon={<IconRefresh size={18} />} title={t('compliance.reconfirm.title')} data-test-subj="compliance-reconfirm-callout">
          {t('compliance.reconfirm.body', { date: data.profile.fascicolo_checked_on ? formatDateTime(data.profile.fascicolo_checked_on, { dateStyle: 'short' }) : '—' })}
        </Alert>
      )}

      <SimpleGrid component="dl" cols={{ base: 2, sm: 5 }} spacing="sm" m={0} data-test-subj="compliance-total">
        {totals.map(([id, label, value]) => (
          <div key={id} data-test-subj={`compliance-total-${id}`}>
            <Text component="dt" size="xs" c="dimmed">{t(`compliance.${label}`)}</Text>
            <Text component="dd" size="lg" fw={600} m={0} c={id === 'total' ? TONE_COLOR[statusTone] : undefined}>{formatKg(value)}</Text>
          </div>
        ))}
      </SimpleGrid>
      <Stack gap={4}>
        <Group justify="space-between" gap="xs">
          <Text size="sm">{t('compliance.progress_label', { residual: formatKg(evaluation.residual_kg) })}</Text>
          <Text size="sm" fw={500}>{formatPercent((Number(evaluation.total_kg) / Number(evaluation.threshold_kg)) * 100, 0)}</Text>
        </Group>
        <Progress value={percentOf(progress)} color={TONE_COLOR[statusTone]} size="md" aria-label={t('compliance.progress_label', { residual: formatKg(evaluation.residual_kg) })} data-test-subj="compliance-progress" />
      </Stack>
      {monthly && (
        <Stack gap={4}>
          <Text size="sm">{t('compliance.monthly_label', { limit: formatKg(evaluation.monthly_reg_max_kg) })}</Text>
          <Progress value={percentOf(monthly)} size="sm" aria-label={t('compliance.monthly_label', { limit: formatKg(evaluation.monthly_reg_max_kg) })} data-test-subj="compliance-progress-monthly" />
        </Stack>
      )}
      <Text size="xs" c="dimmed">
        {evaluation.is_current_campaign
          ? t('compliance.forecast_note', {
            yield: formatPercent(evaluation.forecast_yield_percent, 2),
            source: t(`compliance.yield_source.${evaluation.forecast_yield_source}`, { defaultValue: evaluation.forecast_yield_source }),
          })
          : t('compliance.forecast_past')}
        {evaluation.group_size > 1 ? ` ${t('compliance.group_note', { count: evaluation.group_size })}` : ''}
      </Text>
      {(evaluation.members || []).length > 1 && (
        <Stack gap="xs">
          <Title order={4} size="h5">{t('compliance.group.title')}</Title>
          {evaluation.group_destination && evaluation.group_destination !== form.oil_destination && (
            <Text size="xs" data-test-subj="compliance-group-destination">
              {t('compliance.group.destination', { destination: t(`compliance.destination.${evaluation.group_destination}`) })}
            </Text>
          )}
          <Box data-test-subj="compliance-group">
            <DataTable
              items={evaluation.members}
              itemId="customer_id"
              columns={memberColumns}
              searchable={false}
              caption={t('compliance.group.title')}
              rowProps={(member) => ({ 'data-test-subj': `compliance-group-member-${member.customer_id}` })}
            />
          </Box>
        </Stack>
      )}

      <Title order={3} size="h4">{t('compliance.panel.profile', { campaign: data.campaign.label })}</Title>
      <ErrorAlert error={saveError} data-test-subj="compliance-save-error" />
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
        <NativeSelect
          label={t('compliance.fields.destination')}
          data={DESTINATIONS.map((value) => ({ value, label: t(`compliance.destination.${value}`) }))}
          value={form.oil_destination}
          onChange={(event) => set('oil_destination', event.currentTarget.value)}
          disabled={!editable}
          error={fieldError('oil_destination')}
          data-test-subj="compliance-destination"
        />
        <NativeSelect
          label={t('compliance.fields.fascicolo')}
          data={[
            ...FASCICOLO_STATUSES.map((value) => ({ value, label: t(`compliance.fascicolo.${value}`) })),
            // carried over from the previous campaign: shown, never chosen
            ...(form.fascicolo_status === FASCICOLO_CARRIED ? [{ value: FASCICOLO_CARRIED, label: t(`compliance.fascicolo.${FASCICOLO_CARRIED}`), disabled: true }] : []),
          ]}
          value={form.fascicolo_status}
          onChange={(event) => set('fascicolo_status', event.currentTarget.value)}
          disabled={!editable}
          error={fieldError('fascicolo_status')}
          data-test-subj="compliance-fascicolo"
        />
        <DateField
          label={t('compliance.fields.fascicolo_date')}
          value={form.fascicolo_checked_on || ''}
          max={millToday()}
          onChange={(day) => set('fascicolo_checked_on', day || null)}
          disabled={!editable}
          error={fieldError('fascicolo_checked_on')}
          data-test-subj="compliance-fascicolo-date"
        />
        <TextInput
          label={t('compliance.fields.cuaa')}
          description={t('compliance.fields.cuaa_help')}
          value={form.cuaa}
          maxLength={16}
          onChange={(event) => set('cuaa', event.currentTarget.value.toUpperCase())}
          disabled={!editable}
          error={fieldError('cuaa')}
          data-test-subj="compliance-cuaa"
        />
        <DecimalInput
          label={t('compliance.fields.external_kg')}
          description={t('compliance.fields.external_help')}
          value={form.external_oil_kg}
          unit="kg"
          onChange={(value) => set('external_oil_kg', value)}
          disabled={!editable}
          error={fieldError('external_oil_kg')}
          data-test-subj="compliance-external-kg"
        />
        <DecimalInput
          label={t('compliance.fields.forecast_yield')}
          description={t('compliance.fields.forecast_yield_help')}
          value={form.forecast_yield_percent}
          unit="%"
          onChange={(value) => set('forecast_yield_percent', value)}
          disabled={!editable}
          error={fieldError('forecast_yield_percent')}
          data-test-subj="compliance-forecast-yield"
        />
      </SimpleGrid>
      <Textarea
        label={t('compliance.fields.notes')}
        description={t('compliance.no_personal_data')}
        value={form.notes}
        onChange={(event) => set('notes', event.currentTarget.value)}
        autosize
        minRows={2}
        disabled={!editable}
        error={fieldError('notes')}
        data-test-subj="compliance-notes"
      />
      {editable && (
        <Group>
          <OnlineOnly>
            <Button loading={saving} disabled={changed.length === 0} onClick={save} data-test-subj="compliance-save">
              {t('compliance.panel.save')}
            </Button>
          </OnlineOnly>
        </Group>
      )}
      {data.profile.updated_at && (
        <Text size="xs" c="dimmed">{t('compliance.panel.updated', { when: formatDateTime(data.profile.updated_at) })}</Text>
      )}
      <Title order={3} size="h4">{t('compliance.panel.warnings')}</Title>
      <Stack component="dl" gap="xs" m={0} data-test-subj="compliance-warnings">
        {warnings.map((item, index) => (
          <div key={index}>
            <Text component="dt" size="sm" fw={600}>{item.title}</Text>
            <Text component="dd" size="sm" m={0} c="dimmed">{item.description}</Text>
          </div>
        ))}
      </Stack>
    </Stack>
  )
}
