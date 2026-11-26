import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiHorizontalRule,
  EuiLoadingSpinner,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPanel,
  EuiSpacer,
  EuiSwitch,
  EuiTable,
  EuiTableBody,
  EuiTableHeader,
  EuiTableHeaderCell,
  EuiTableRow,
  EuiTableRowCell,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { POLICY_PATH, RETENTION_PATH, errorText, loadRegisters, parseCelsius, registerPath } from './haccpApi'

const FIELDS = Object.freeze(['haccp_retention_years', 'haccp_expiry_warning_days', 'haccp_storage_min_celsius', 'haccp_storage_max_celsius'])
const SUBJECTS = Object.freeze({
  haccp_retention_years: 'policy-haccp-retention-years',
  haccp_expiry_warning_days: 'policy-haccp-expiry-days',
  haccp_storage_min_celsius: 'policy-haccp-storage-min',
  haccp_storage_max_celsius: 'policy-haccp-storage-max',
})

// The `haccp` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3, §4.3).
// Owner: WG-H. Contract: { user, onSaved }
//   - the section (GET /admin-policy/haccp/, PATCH with can(user, 'haccp.policy')): the retention
//     years (`policy-haccp-retention-years`, 5, a minimum to be verified with the HACCP consultant
//     or the ASL), the days of the reminder before a document expires (`policy-haccp-expiry-days`,
//     30) and the storage room's thresholds (`policy-haccp-storage-min`, `policy-haccp-storage-max`,
//     the mill's own values, empty: no check); `policy-haccp-save`, 400 `invalid_policy` with the
//     errors per field; onSaved() after a PATCH the server accepted;
//   - the registers (`policy-haccp-registers`, rows `policy-haccp-register-<code>`): active or not
//     (`policy-haccp-register-active-<code>`) and the frequency after which an active register
//     without activity warns (`policy-haccp-register-frequency-<code>`, empty: never), saved per
//     row (`policy-haccp-register-save-<code>`); switching an obligation off asks a confirmation
//     (`policy-haccp-confirm-modal`);
//   - the retention report (`policy-haccp-retention`): what is past the period, counts only;
//     nothing is ever deleted automatically.
// The content of the tab `admin-policies-tab-haccp` of AdminPoliciesPage.
export default function HaccpPolicyPanel({ user, onSaved }) {
  if (!can(user, 'haccp.write')) return null
  const canWrite = can(user, 'haccp.policy')
  return (
    <>
      <Policy canWrite={canWrite} onSaved={onSaved} />
      <EuiSpacer size="l" />
      <Registers canWrite={canWrite} />
      {canWrite && (
        <>
          <EuiSpacer size="l" />
          <Retention />
        </>
      )}
    </>
  )
}

const toForm = (data) => Object.fromEntries(FIELDS.map((field) => [field, data[field] === null || data[field] === undefined ? '' : String(data[field])]))

function Policy({ canWrite, onSaved }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POLICY_PATH)
      if (!mounted.current) return
      setSaved(data)
      setForm(toForm(data))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('haccp.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-haccp-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-haccp-retry">{t('haccp.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !form) return <EuiLoadingSpinner size="l" data-test-subj="policy-haccp-loading" />

  const initial = toForm(saved)
  const changes = {}
  const localErrors = {}
  for (const field of FIELDS) {
    if (form[field] === initial[field]) continue
    const value = form[field].trim()
    if (field.endsWith('_celsius')) {
      if (value === '') changes[field] = null
      else if (parseCelsius(value) === null) localErrors[field] = t('haccp.policy.invalid_celsius')
      else changes[field] = parseCelsius(value)
    } else if (!/^\d+$/.test(value)) {
      localErrors[field] = t('haccp.entry.invalid_number')
    } else {
      changes[field] = Number(value)
    }
  }
  const dirty = Object.keys(changes).length > 0 || Object.keys(localErrors).length > 0
  const set = (field) => (event) => {
    setForm((previous) => ({ ...previous, [field]: event.target.value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (!dirty || !canWrite || offline.disabled || Object.keys(localErrors).length > 0) return
    setSaving(true)
    setSaveError('')
    setErrors({})
    setJustSaved(false)
    try {
      const data = await apiFetch(POLICY_PATH, { method: 'PATCH', body: changes })
      setSaved(data)
      setForm(toForm(data))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setErrors(err.data?.errors ?? {})
      setSaveError(describeError(err, t('haccp.policy.save_failed')))
    } finally {
      if (mounted.current) setSaving(false)
    }
  }

  const row = (field, input, help) => {
    const message = errors[field] || localErrors[field]
    return (
      <EuiFormRow label={t(`haccp.policy.${field}`)} helpText={help} isInvalid={Boolean(message)} error={message || undefined}>
        {input}
      </EuiFormRow>
    )
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-haccp-panel">
      <EuiTitle size="s"><h2>{t('haccp.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('haccp.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('haccp.policy.read_only')} data-test-subj="policy-haccp-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFlexGroup gutterSize="l" wrap>
          <EuiFlexItem style={{ minWidth: 220 }}>
            {row('haccp_retention_years', (
              <EuiFieldNumber min={1} max={30} step={1} value={form.haccp_retention_years} disabled={!canWrite} onChange={set('haccp_retention_years')}
                data-test-subj={SUBJECTS.haccp_retention_years} />
            ), t('haccp.policy.retention_help'))}
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 220 }}>
            {row('haccp_expiry_warning_days', (
              <EuiFieldNumber min={1} max={365} step={1} value={form.haccp_expiry_warning_days} disabled={!canWrite} onChange={set('haccp_expiry_warning_days')}
                data-test-subj={SUBJECTS.haccp_expiry_warning_days} />
            ), t('haccp.policy.expiry_help'))}
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFlexGroup gutterSize="l" wrap>
          {['haccp_storage_min_celsius', 'haccp_storage_max_celsius'].map((field) => (
            <EuiFlexItem key={field} style={{ minWidth: 220 }}>
              {row(field, (
                <EuiFieldText inputMode="decimal" append="°C" value={form[field]} disabled={!canWrite} onChange={set(field)} data-test-subj={SUBJECTS[field]} />
              ), t('haccp.policy.storage_help'))}
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
        {justSaved && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="success" iconType="check" title={t('haccp.policy.saved')} data-test-subj="policy-haccp-saved" />
          </>
        )}
        {saveError && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut color="danger" iconType="error" title={saveError} data-test-subj="policy-haccp-save-error" />
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiText size="xs" color="subdued" data-test-subj="policy-haccp-updated">
              {saved.updated_by_username
                ? t('haccp.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username })
                : t('haccp.policy.never_updated')}
            </EuiText>
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty} data-test-subj="policy-haccp-save">{t('haccp.policy.save')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiForm>
    </EuiPanel>
  )
}

function Registers({ canWrite }) {
  const { t } = useTranslation()
  const [registers, setRegisters] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [error, setError] = useState('')
  const [rowErrors, setRowErrors] = useState({})
  const [busy, setBusy] = useState(null)
  const [confirming, setConfirming] = useState(null) // the register whose obligation goes off
  const mounted = useRef(true)

  const load = useCallback(async () => {
    try {
      const data = await loadRegisters()
      if (!mounted.current) return
      setRegisters(data)
      setDrafts(Object.fromEntries(data.map((row) => [row.code, { is_active: row.is_active, frequency: row.expected_frequency_days ? String(row.expected_frequency_days) : '' }])))
      setError('')
    } catch (err) {
      if (mounted.current) setError(errorText(err, 'haccp.registers.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (error && !registers) return <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="policy-haccp-registers-error" />
  if (!registers) return <EuiLoadingSpinner size="m" />

  const changesOf = (row) => {
    const draft = drafts[row.code]
    const body = {}
    if (draft.is_active !== row.is_active) body.is_active = draft.is_active
    const frequency = draft.frequency.trim() === '' ? null : Number(draft.frequency)
    if (frequency !== (row.expected_frequency_days ?? null)) body.expected_frequency_days = frequency
    return body
  }
  const setDraft = (code, changes) => {
    setDrafts((previous) => ({ ...previous, [code]: { ...previous[code], ...changes } }))
    setRowErrors((previous) => ({ ...previous, [code]: undefined }))
  }

  const save = async (row, acknowledge = false) => {
    const body = changesOf(row)
    if (Object.keys(body).length === 0) return
    setBusy(row.code)
    try {
      await apiFetch(registerPath(row.id), { method: 'PATCH', body: acknowledge ? { ...body, acknowledge: true } : body })
      setConfirming(null)
      await load()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'confirmation_required') setConfirming(row)
      else setRowErrors((previous) => ({ ...previous, [row.code]: errorText(err, 'haccp.registers.save_failed') }))
    } finally {
      if (mounted.current) setBusy(null)
    }
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-haccp-registers">
      <EuiTitle size="s"><h2>{t('haccp.policy.registers_title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('haccp.policy.registers_help')}</p></EuiText>
      <EuiSpacer size="m" />
      <EuiTable>
        <EuiTableHeader>
          <EuiTableHeaderCell>{t('haccp.registers.columns.name')}</EuiTableHeaderCell>
          <EuiTableHeaderCell>{t('haccp.registers.columns.active')}</EuiTableHeaderCell>
          <EuiTableHeaderCell>{t('haccp.registers.columns.frequency')}</EuiTableHeaderCell>
          <EuiTableHeaderCell>{t('haccp.registers.columns.actions')}</EuiTableHeaderCell>
        </EuiTableHeader>
        <EuiTableBody>
          {registers.map((row) => {
            const draft = drafts[row.code]
            const frequencyInvalid = draft.frequency.trim() !== '' && !/^\d{1,4}$/.test(draft.frequency.trim())
            const changed = Object.keys(changesOf(row)).length > 0
            return (
              <EuiTableRow key={row.code} data-test-subj={`policy-haccp-register-${row.code}`}>
                <EuiTableRowCell>
                  <EuiText size="s"><strong>{row.name}</strong></EuiText>
                  <EuiBadge color={row.obligation === 'obligation' ? 'primary' : 'hollow'}>{t(`haccp.registers.obligation_${row.obligation}`)}</EuiBadge>
                  {rowErrors[row.code] && <EuiText size="xs" color="danger" data-test-subj={`policy-haccp-register-error-${row.code}`}><p>{rowErrors[row.code]}</p></EuiText>}
                </EuiTableRowCell>
                <EuiTableRowCell>
                  <EuiSwitch label={draft.is_active ? t('haccp.registers.active') : t('haccp.registers.inactive')} checked={draft.is_active} disabled={!canWrite}
                    onChange={(event) => setDraft(row.code, { is_active: event.target.checked })} data-test-subj={`policy-haccp-register-active-${row.code}`} />
                </EuiTableRowCell>
                <EuiTableRowCell>
                  <EuiFieldNumber compressed min={1} max={3650} step={1} value={draft.frequency} disabled={!canWrite} isInvalid={frequencyInvalid}
                    placeholder={t('haccp.policy.no_frequency')} append={t('haccp.policy.days')} aria-label={t('haccp.registers.columns.frequency')}
                    onChange={(event) => setDraft(row.code, { frequency: event.target.value })} data-test-subj={`policy-haccp-register-frequency-${row.code}`} />
                </EuiTableRowCell>
                <EuiTableRowCell>
                  {canWrite && (
                    <OnlineOnly showReason={false}>
                      <EuiButtonEmpty size="s" isDisabled={!changed || frequencyInvalid} isLoading={busy === row.code} onClick={() => save(row)}
                        data-test-subj={`policy-haccp-register-save-${row.code}`}>
                        {t('haccp.policy.save_register')}
                      </EuiButtonEmpty>
                    </OnlineOnly>
                  )}
                </EuiTableRowCell>
              </EuiTableRow>
            )
          })}
        </EuiTableBody>
      </EuiTable>
      {confirming && (
        <EuiModal onClose={() => setConfirming(null)} aria-labelledby="policy-haccp-confirm-title" data-test-subj="policy-haccp-confirm-modal">
          <EuiModalHeader><EuiModalHeaderTitle id="policy-haccp-confirm-title">{t('haccp.policy.confirm_title')}</EuiModalHeaderTitle></EuiModalHeader>
          <EuiModalBody><EuiText size="s"><p>{t('haccp.policy.confirm_message', { name: confirming.name })}</p></EuiText></EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty onClick={() => setConfirming(null)} data-test-subj="policy-haccp-confirm-cancel">{t('haccp.cancel')}</EuiButtonEmpty>
            <OnlineOnly>
              <EuiButton color="danger" fill isLoading={busy === confirming.code} onClick={() => save(confirming, true)} data-test-subj="policy-haccp-confirm">
                {t('haccp.policy.confirm_off')}
              </EuiButton>
            </OnlineOnly>
          </EuiModalFooter>
        </EuiModal>
      )}
    </EuiPanel>
  )
}

function Retention() {
  const { t } = useTranslation()
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    apiFetch(RETENTION_PATH).then((data) => { if (alive) setReport(data) }).catch((err) => { if (alive) setError(errorText(err, 'haccp.policy.retention_failed')) })
    return () => { alive = false }
  }, [])

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-haccp-retention">
      <EuiTitle size="s"><h2>{t('haccp.policy.retention_title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('haccp.policy.retention_report_help')}</p></EuiText>
      <EuiSpacer size="m" />
      {error && <EuiCallOut size="s" color="danger" iconType="error" title={error} />}
      {!error && !report && <EuiLoadingSpinner size="m" />}
      {report && (
        <>
          <EuiText size="s" data-test-subj="policy-haccp-retention-counts">
            <p>{t('haccp.policy.retention_cutoff', { years: report.retention_years, date: formatDateTime(`${report.cutoff}T12:00:00`, { dateStyle: 'short' }) })}</p>
            <ul>
              <li>{t('haccp.policy.retention_entries', { count: report.entries })}</li>
              <li>{t('haccp.policy.retention_held', { count: report.held_by_open_non_conformities })}</li>
              <li>{t('haccp.policy.retention_ncs', { count: report.non_conformities })}</li>
              <li>{t('haccp.policy.retention_documents', { count: report.documents })}</li>
            </ul>
          </EuiText>
          <EuiHorizontalRule margin="s" />
          <EuiText size="xs" color="subdued"><p>{t('haccp.policy.retention_no_purge')}</p></EuiText>
        </>
      )}
    </EuiPanel>
  )
}
