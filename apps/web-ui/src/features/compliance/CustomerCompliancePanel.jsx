import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import moment from 'moment'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiCallOut,
  EuiDatePicker,
  EuiDescriptionList,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiLink,
  EuiLoadingSpinner,
  EuiProgress,
  EuiSelect,
  EuiSpacer,
  EuiStat,
  EuiSuperSelect,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { formatDateTime, formatKg, formatPercent } from '../../lib/format'
import undoStore from '../../lib/undoStore'
import OnlineOnly from '../../offline/OnlineOnly'
import ComplianceBadges from './ComplianceBadges'
import {
  DESTINATIONS,
  FASCICOLO_CARRIED,
  FASCICOLO_STATUSES,
  STATUS_COLOR,
  changedFields,
  codeHelp,
  codeLabel,
  complianceErrorText,
  decimalOrNull,
  progressOf,
} from './complianceModel'

const DATE_FORMAT = 'YYYY-MM-DD'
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

// The "Conformità" tab of the customer edit flyout (docs/specs/amministrazione-sian-pacchetti.md
// §3.3, §3.5): the producer's oil of a campaign (loaded at this mill, milled elsewhere, the
// prudent forecast) against the fascicolo threshold and, for a seller, the 700 kg of the monthly
// registrations; destination, fascicolo, CUAA, oil elsewhere, prudent yield and notes; the
// warnings with their legal source. Owner: ADM-1.
//   customerComplianceTab({ user, customer }) -> { id, labelKey, 'data-test-subj' } | null
//     the tab, for can(user, 'compliance.read') on a customer the server knows.
//   <CustomerCompliancePanel customer user onChanged />: the content of the tab. GET/PATCH
//     /customers/{id}/compliance/?campaign=; the PATCH sends only the changed fields and the
//     header's undo (the PATCH with the previous values) is registered after the ok.
// Domain review of wave E: the state is the CUAA group's (A5): the members with their own profile
// and oil (`compliance-group`, rows `compliance-group-member-<id>`) and the group's destination
// when it is not the customer's (`compliance-group-destination`); a fascicolo carried over from
// the previous campaign shows "to be confirmed again" (A8, `compliance-reconfirm-callout`): the
// office confirms it choosing present or verified.
export function customerComplianceTab({ user, customer } = {}) {
  if (!can(user, 'compliance.read') || !Number.isInteger(customer?.id) || customer?.provisional) return null
  return { id: 'compliance', labelKey: 'compliance.tab', 'data-test-subj': 'compliance-tab' }
}

export default function CustomerCompliancePanel({ customer, user, onChanged, campaignId: initialCampaign = null }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const editable = can(user, 'compliance.write')
  const [campaignId, setCampaignId] = useState(initialCampaign) // null: the current one
  const [data, setData] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [saved, setSaved] = useState(null) // the warnings of the last save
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
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="compliance-load-error">
        <EuiButton size="s" onClick={load} data-test-subj="compliance-retry">{t('compliance.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!data || !form) return <EuiLoadingSpinner size="l" data-test-subj="compliance-loading" />

  const evaluation = data.evaluation
  const original = formFrom(data)
  const changed = changedFields(original, form, FIELDS)
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setFieldErrors((previous) => ({ ...previous, [field]: undefined }))
    setSaved(null)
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
      setSaved(body.warnings || [])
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
  const campaignOptions = (data.campaigns || []).map((campaign) => ({
    value: String(campaign.id),
    inputDisplay: campaign.is_current ? t('compliance.campaign_current', { label: campaign.label }) : campaign.label,
    'data-test-subj': `compliance-campaign-option-${campaign.id}`,
  }))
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
        <span>
          {`${source.value} ${source.unit} · ${t('compliance.thresholds.valid_from', { date: source.valid_from })}`}
          {source.source_title ? ` · ${source.source_title}` : ''}
          {source.source_url ? <> · <EuiLink href={source.source_url} target="_blank" external data-test-subj={`compliance-source-link-${source.code}`}>{t('compliance.thresholds.source')}</EuiLink></> : null}
        </span>
      ),
    })),
  ]

  return (
    <div data-test-subj="compliance-panel">
      <EuiFlexGroup alignItems="center" gutterSize="m" wrap responsive={false}>
        <EuiFlexItem grow={false} css={{ minWidth: 200 }}>
          <EuiFormRow label={t('compliance.campaign')} display="rowCompressed">
            <EuiSuperSelect
              options={campaignOptions}
              valueOfSelected={String(data.campaign.id)}
              onChange={(value) => setCampaignId(Number(value))}
              compressed
              data-test-subj="compliance-campaign"
            />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <ComplianceBadges compliance={evaluation.codes} user={user} context="customer" />
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />

      {evaluation.required_reason && (
        <>
          <EuiCallOut color="danger" iconType="alert" title={t('compliance.required_title')} data-test-subj="compliance-callout-required">
            <p>{evaluation.required_reason === 'destination' ? t('compliance.required_destination') : t('compliance.required_threshold', {
              total: formatKg(evaluation.total_kg), threshold: formatKg(evaluation.threshold_kg),
            })}</p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {evaluation.fascicolo_ok && (
        <>
          <EuiCallOut color="success" iconType="check" size="s" title={t('compliance.fascicolo_ok')} data-test-subj="compliance-fascicolo-ok" />
          <EuiSpacer size="m" />
        </>
      )}
      {data.profile.fascicolo_status === FASCICOLO_CARRIED && (
        <>
          <EuiCallOut color="warning" iconType="refresh" size="s" title={t('compliance.reconfirm.title')} data-test-subj="compliance-reconfirm-callout">
            <p>{t('compliance.reconfirm.body', { date: data.profile.fascicolo_checked_on ? formatDateTime(data.profile.fascicolo_checked_on, { dateStyle: 'short' }) : '—' })}</p>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}

      <div data-test-subj="compliance-total">
        <EuiFlexGrid columns={touch ? 2 : 5} gutterSize="m">
          {[
            ['loaded', 'loaded_here', evaluation.loaded_kg],
            ['external', 'external', evaluation.external_kg],
            ['forecast', 'forecast', evaluation.forecast_kg],
            ['total', 'total', evaluation.total_kg],
            ['threshold', 'threshold', evaluation.threshold_kg],
          ].map(([id, label, value]) => (
            <EuiFlexItem key={id}>
              <EuiStat title={formatKg(value)} description={t(`compliance.${label}`)} titleSize="xs" reverse
                titleColor={id === 'total' ? STATUS_COLOR[evaluation.status] : 'default'} data-test-subj={`compliance-total-${id}`} />
            </EuiFlexItem>
          ))}
        </EuiFlexGrid>
      </div>
      <EuiSpacer size="s" />
      <EuiProgress value={progress.value} max={progress.max} color={STATUS_COLOR[evaluation.status]} size="m"
        label={t('compliance.progress_label', { residual: formatKg(evaluation.residual_kg) })}
        valueText={formatPercent((Number(evaluation.total_kg) / Number(evaluation.threshold_kg)) * 100, 0)}
        data-test-subj="compliance-progress" />
      {monthly && (
        <>
          <EuiSpacer size="s" />
          <EuiProgress value={monthly.value} max={monthly.max} color="primary" size="s"
            label={t('compliance.monthly_label', { limit: formatKg(evaluation.monthly_reg_max_kg) })} data-test-subj="compliance-progress-monthly" />
        </>
      )}
      <EuiText size="xs" color="subdued">
        <p>
          {evaluation.is_current_campaign
            ? t('compliance.forecast_note', {
              yield: formatPercent(evaluation.forecast_yield_percent, 2),
              source: t(`compliance.yield_source.${evaluation.forecast_yield_source}`, { defaultValue: evaluation.forecast_yield_source }),
            })
            : t('compliance.forecast_past')}
          {evaluation.group_size > 1 ? ` ${t('compliance.group_note', { count: evaluation.group_size })}` : ''}
        </p>
      </EuiText>
      {(evaluation.members || []).length > 1 && (
        <>
          <EuiSpacer size="m" />
          <EuiTitle size="xxs"><h4>{t('compliance.group.title')}</h4></EuiTitle>
          {evaluation.group_destination && evaluation.group_destination !== form.oil_destination && (
            <EuiText size="xs" data-test-subj="compliance-group-destination">
              <p>{t('compliance.group.destination', { destination: t(`compliance.destination.${evaluation.group_destination}`) })}</p>
            </EuiText>
          )}
          <EuiBasicTable
            items={evaluation.members}
            itemId="customer_id"
            compressed
            tableCaption={t('compliance.group.title')}
            rowProps={(member) => ({ 'data-test-subj': `compliance-group-member-${member.customer_id}` })}
            columns={[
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
                  <EuiBadge color={member.fascicolo_ok ? 'success' : 'hollow'}>{t(`compliance.fascicolo.${value}`, { defaultValue: value })}</EuiBadge>
                ),
              },
              { field: 'loaded_kg', name: t('compliance.loaded_here'), align: 'right', render: (value) => formatKg(value) },
              { field: 'external_kg', name: t('compliance.external'), align: 'right', render: (value) => formatKg(value) },
            ]}
            data-test-subj="compliance-group"
          />
        </>
      )}
      <EuiSpacer size="l" />

      <EuiTitle size="xs"><h3>{t('compliance.panel.profile', { campaign: data.campaign.label })}</h3></EuiTitle>
      <EuiSpacer size="s" />
      {saveError && (
        <>
          <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="compliance-save-error" />
          <EuiSpacer size="s" />
        </>
      )}
      {saved && (
        <>
          <EuiCallOut color={saved.length ? 'warning' : 'success'} iconType="check" size="s" data-test-subj="compliance-saved"
            title={saved.length ? t('compliance.panel.saved_with_warnings') : t('compliance.panel.saved')}>
            {saved.map((warning) => (
              <p key={warning.code}>{t(`compliance.warnings.${warning.code}_help`, {
                yield: formatPercent(warning.yield_percent, 2), history: formatPercent(warning.history_yield_percent, 2), defaultValue: warning.code,
              })}</p>
            ))}
          </EuiCallOut>
          <EuiSpacer size="s" />
        </>
      )}
      <EuiFlexGrid columns={touch ? 1 : 2} gutterSize="m">
        <EuiFlexItem>
          <EuiFormRow label={t('compliance.fields.destination')} isInvalid={Boolean(fieldError('oil_destination'))} error={fieldError('oil_destination')} fullWidth>
            <EuiSelect options={DESTINATIONS.map((value) => ({ value, text: t(`compliance.destination.${value}`) }))}
              value={form.oil_destination} onChange={(event) => set('oil_destination', event.target.value)} disabled={!editable}
              fullWidth data-test-subj="compliance-destination" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('compliance.fields.fascicolo')} isInvalid={Boolean(fieldError('fascicolo_status'))} error={fieldError('fascicolo_status')} fullWidth>
            <EuiSelect options={[
              ...FASCICOLO_STATUSES.map((value) => ({ value, text: t(`compliance.fascicolo.${value}`) })),
              // carried over from the previous campaign: shown, never chosen (A8)
              ...(form.fascicolo_status === FASCICOLO_CARRIED ? [{ value: FASCICOLO_CARRIED, text: t(`compliance.fascicolo.${FASCICOLO_CARRIED}`), disabled: true }] : []),
            ]}
              value={form.fascicolo_status} onChange={(event) => set('fascicolo_status', event.target.value)} disabled={!editable}
              fullWidth data-test-subj="compliance-fascicolo" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('compliance.fields.fascicolo_date')} isInvalid={Boolean(fieldError('fascicolo_checked_on'))}
            error={fieldError('fascicolo_checked_on')} fullWidth>
            <EuiDatePicker
              selected={form.fascicolo_checked_on ? moment(form.fascicolo_checked_on, DATE_FORMAT) : null}
              onChange={(date) => set('fascicolo_checked_on', date ? date.format(DATE_FORMAT) : null)}
              onClear={() => set('fascicolo_checked_on', null)}
              dateFormat="DD/MM/YYYY"
              maxDate={moment()}
              disabled={!editable}
              fullWidth
              data-test-subj="compliance-fascicolo-date"
            />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('compliance.fields.cuaa')} helpText={t('compliance.fields.cuaa_help')} isInvalid={Boolean(fieldError('cuaa'))}
            error={fieldError('cuaa')} fullWidth>
            <EuiFieldText value={form.cuaa} maxLength={16} onChange={(event) => set('cuaa', event.target.value.toUpperCase())}
              disabled={!editable} fullWidth data-test-subj="compliance-cuaa" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('compliance.fields.external_kg')} helpText={t('compliance.fields.external_help')}
            isInvalid={Boolean(fieldError('external_oil_kg'))} error={fieldError('external_oil_kg')} fullWidth>
            <EuiFieldNumber value={form.external_oil_kg} min={0} step={0.01} onChange={(event) => set('external_oil_kg', event.target.value)}
              disabled={!editable} append="kg" fullWidth data-test-subj="compliance-external-kg" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem>
          <EuiFormRow label={t('compliance.fields.forecast_yield')} helpText={t('compliance.fields.forecast_yield_help')}
            isInvalid={Boolean(fieldError('forecast_yield_percent'))} error={fieldError('forecast_yield_percent')} fullWidth>
            <EuiFieldNumber value={form.forecast_yield_percent} min={0} max={60} step={0.01}
              onChange={(event) => set('forecast_yield_percent', event.target.value)} disabled={!editable} append="%" fullWidth
              data-test-subj="compliance-forecast-yield" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGrid>
      <EuiFormRow label={t('compliance.fields.notes')} helpText={t('compliance.no_personal_data')} isInvalid={Boolean(fieldError('notes'))}
        error={fieldError('notes')} fullWidth>
        <EuiTextArea value={form.notes} onChange={(event) => set('notes', event.target.value)} rows={2} disabled={!editable} fullWidth
          data-test-subj="compliance-notes" />
      </EuiFormRow>
      {editable && (
        <>
          <EuiSpacer size="m" />
          <OnlineOnly>
            <EuiButton fill isLoading={saving} isDisabled={changed.length === 0} onClick={save} css={target} data-test-subj="compliance-save">
              {t('compliance.panel.save')}
            </EuiButton>
          </OnlineOnly>
        </>
      )}
      {data.profile.updated_at && (
        <EuiText size="xs" color="subdued"><p>{t('compliance.panel.updated', { when: formatDateTime(data.profile.updated_at) })}</p></EuiText>
      )}
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('compliance.panel.warnings')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiDescriptionList listItems={warnings} compressed data-test-subj="compliance-warnings" />
    </div>
  )
}
