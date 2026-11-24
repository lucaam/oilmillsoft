import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import moment from 'moment'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDatePicker,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiLink,
  EuiLoadingSpinner,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import OnlineOnly from '../../offline/OnlineOnly'
import { complianceErrorText } from './complianceModel'

const DATE_FORMAT = 'YYYY-MM-DD'
const formatDay = (day) => (day ? moment(day, DATE_FORMAT).format('DD/MM/YYYY') : '—')

// A new dated version of a legal threshold (ADMINS, domain review A12): code, value, start date
// and source; a start date in the past (a law already in force, recorded late) needs a reason
// (`thresholds-new-reason`, 10-300 characters), which goes to the audit.
const isPast = (day) => Boolean(day) && day < moment().format(DATE_FORMAT)

function NewVersionFlyout({ codes, onClose }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [form, setForm] = useState({ code: codes[0] ?? '', value: '', valid_from: null, source_title: '', source_url: '', notes: '', reason: '' })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (field, value) => setForm((previous) => ({ ...previous, [field]: value }))
  const save = async () => {
    setSaving(true)
    setError('')
    setErrors({})
    try {
      const { reason, ...fields } = form
      const body = { ...fields, value: String(form.value).replace(',', '.'), ...(isPast(form.valid_from) ? { reason: reason.trim() } : {}) }
      await apiFetch('/regulatory-thresholds/', { method: 'POST', body })
      onClose(true)
    } catch (saveError) {
      if (saveError?.data?.errors) setErrors(saveError.data.errors)
      setError(complianceErrorText(t, saveError, 'compliance.thresholds.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <EuiFlyout onClose={() => onClose(false)} size="s" ownFocus aria-labelledby="thresholds-new-title" data-test-subj="thresholds-new-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="thresholds-new-title">{t('compliance.thresholds.new_title')}</h2></EuiTitle>
        <EuiText size="xs" color="subdued"><p>{t('compliance.thresholds.new_help')}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="thresholds-new-error" />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiFormRow label={t('compliance.thresholds.code')} isInvalid={Boolean(errors.code)} error={errors.code} fullWidth>
          <EuiSelect options={codes.map((code) => ({ value: code, text: t(`compliance.thresholds.codes.${code}`, { defaultValue: code }) }))}
            value={form.code} onChange={(event) => set('code', event.target.value)} fullWidth data-test-subj="thresholds-new-code" />
        </EuiFormRow>
        <EuiFormRow label={t('compliance.thresholds.value')} isInvalid={Boolean(errors.value)} error={errors.value} fullWidth>
          <EuiFieldNumber value={form.value} min={0} step={0.0001} onChange={(event) => set('value', event.target.value)} fullWidth
            data-test-subj="thresholds-new-value" />
        </EuiFormRow>
        <EuiFormRow label={t('compliance.thresholds.valid_from_label')} isInvalid={Boolean(errors.valid_from)} error={errors.valid_from} fullWidth>
          <EuiDatePicker selected={form.valid_from ? moment(form.valid_from, DATE_FORMAT) : null} dateFormat="DD/MM/YYYY"
            onChange={(date) => set('valid_from', date ? date.format(DATE_FORMAT) : null)} fullWidth data-test-subj="thresholds-new-valid-from" />
        </EuiFormRow>
        {isPast(form.valid_from) && (
          <EuiFormRow label={t('compliance.thresholds.reason')} helpText={t('compliance.thresholds.reason_help')}
            isInvalid={Boolean(errors.reason)} error={errors.reason} fullWidth>
            <EuiTextArea value={form.reason} rows={2} maxLength={350} onChange={(event) => set('reason', event.target.value)} fullWidth
              isInvalid={Boolean(errors.reason)} data-test-subj="thresholds-new-reason" />
          </EuiFormRow>
        )}
        <EuiFormRow label={t('compliance.thresholds.source_title')} isInvalid={Boolean(errors.source_title)} error={errors.source_title} fullWidth>
          <EuiFieldText value={form.source_title} maxLength={200} onChange={(event) => set('source_title', event.target.value)} fullWidth
            data-test-subj="thresholds-new-source-title" />
        </EuiFormRow>
        <EuiFormRow label={t('compliance.thresholds.source_url')} isInvalid={Boolean(errors.source_url)} error={errors.source_url} fullWidth>
          <EuiFieldText value={form.source_url} maxLength={500} onChange={(event) => set('source_url', event.target.value)} fullWidth
            data-test-subj="thresholds-new-source-url" />
        </EuiFormRow>
        <EuiFormRow label={t('compliance.thresholds.notes')} isInvalid={Boolean(errors.notes)} error={errors.notes} fullWidth>
          <EuiTextArea value={form.notes} rows={2} onChange={(event) => set('notes', event.target.value)} fullWidth data-test-subj="thresholds-new-notes" />
        </EuiFormRow>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={() => onClose(false)} css={target} data-test-subj="thresholds-new-cancel">{t('compliance.thresholds.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButton fill isLoading={saving} onClick={save} css={target} data-test-subj="thresholds-save">{t('compliance.thresholds.save')}</EuiButton>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// The legal thresholds (RegulatoryThreshold: docs/specs/amministrazione-sian-pacchetti.md §1.3,
// §3.4, §3.5): `thresholds-table` with the version in force of each code as `thresholds-row-<code>`
// (the other versions `thresholds-row-<code>-<id>`), value, unit, validity and source; "New
// version" (`thresholds-new`, an EuiFlyout) for the ADMINS (can(user, 'thresholds.create'), domain
// review A12; the PATCH of a version stays the superuser's, 'thresholds.write').
// A policy may be stricter than these values, never looser. Owner: ADM-1.
// Contract: { user, onSaved }
//   it reads GET /regulatory-thresholds/ (ADMINS) through lib/api.js, with its own loading,
//   empty and error states;
//   onSaved()  after a new version the server accepted.
// The content of the tab `admin-policies-tab-compliance` of AdminPoliciesPage, after the
// CompliancePolicyPanel.
export default function ThresholdsPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const readable = can(user, 'compliance.policy')
  const writable = can(user, 'thresholds.create')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState(false)

  const load = useCallback(async () => {
    setError('')
    try {
      const body = await apiFetch('/regulatory-thresholds/')
      setRows(Array.isArray(body) ? body : (body?.results ?? []))
    } catch (loadError) {
      setError(complianceErrorText(t, loadError, 'compliance.thresholds.load_failed'))
    }
  }, [t])

  useEffect(() => {
    if (readable) load()
  }, [load, readable])

  const codes = useMemo(() => [...new Set((rows || []).map((row) => row.code))], [rows])
  if (!readable) return null

  const columns = [
    { field: 'code', name: t('compliance.thresholds.code'), render: (code) => t(`compliance.thresholds.codes.${code}`, { defaultValue: code }) },
    { field: 'value', name: t('compliance.thresholds.value'), render: (value, row) => `${value} ${row.unit}` },
    {
      field: 'valid_from',
      name: t('compliance.thresholds.validity'),
      render: (validFrom, row) => (row.valid_to ? `${formatDay(validFrom)} – ${formatDay(row.valid_to)}` : t('compliance.thresholds.from', { date: formatDay(validFrom) })),
    },
    {
      field: 'in_force',
      name: t('compliance.thresholds.state'),
      render: (inForce, row) => (inForce
        ? <EuiBadge color="success">{t('compliance.thresholds.in_force')}</EuiBadge>
        : <EuiBadge color={row.editable_value ? 'primary' : 'hollow'}>{t(row.editable_value ? 'compliance.thresholds.future' : 'compliance.thresholds.past')}</EuiBadge>),
    },
    {
      field: 'source_title',
      name: t('compliance.thresholds.source'),
      render: (title, row) => (row.source_url
        ? <EuiLink href={row.source_url} target="_blank" external data-test-subj={`thresholds-source-link-${row.id}`}>{title || row.source_url}</EuiLink>
        : (title || '—')),
    },
  ]

  return (
    <EuiPanel hasBorder data-test-subj="thresholds-panel">
      <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" responsive={false} wrap>
        <EuiFlexItem grow={false}>
          <EuiTitle size="s"><h2>{t('compliance.thresholds.title')}</h2></EuiTitle>
        </EuiFlexItem>
        {writable && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton iconType="plusInCircle" onClick={() => setAdding(true)} isDisabled={rows === null} css={target} data-test-subj="thresholds-new">
                {t('compliance.thresholds.new')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiText size="s" color="subdued"><p>{t('compliance.thresholds.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {notice && (
        <>
          <EuiCallOut color="success" iconType="check" size="s" title={t('compliance.thresholds.saved')} data-test-subj="thresholds-saved" />
          <EuiSpacer size="s" />
        </>
      )}
      {error && (
        <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="thresholds-error">
          <EuiButton size="s" onClick={load} data-test-subj="thresholds-retry">{t('compliance.retry')}</EuiButton>
        </EuiCallOut>
      )}
      {!error && rows === null && <EuiLoadingSpinner size="l" data-test-subj="thresholds-loading" />}
      {rows !== null && (
        <EuiBasicTable
          items={rows}
          columns={columns}
          rowProps={(row) => ({ 'data-test-subj': row.in_force ? `thresholds-row-${row.code}` : `thresholds-row-${row.code}-${row.id}` })}
          noItemsMessage={t('compliance.thresholds.empty')}
          tableCaption={t('compliance.thresholds.title')}
          data-test-subj="thresholds-table"
        />
      )}
      {adding && (
        <NewVersionFlyout codes={codes} onClose={(saved) => {
          setAdding(false)
          if (saved) {
            setNotice(true)
            load()
            onSaved?.()
          }
        }} />
      )}
    </EuiPanel>
  )
}
