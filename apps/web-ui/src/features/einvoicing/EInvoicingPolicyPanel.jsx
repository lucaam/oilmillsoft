import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiPanel,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, describeError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { useOnlineOnly } from '../../offline/OnlineOnly'
import { POLICY_PATH } from './einvoicingApi'

// the fields a PATCH may carry: never `adapters` nor `rt_adapters` (read-only: 400 invalid_policy)
const FIELDS = Object.freeze(['einvoice_adapter', 'rt_adapter', 'einvoice_retention_years', 'bollo_charged_to_customer'])
// the names of the adapters that exist, as the server lists them (wave G), or null
const namesOf = (value) => (Array.isArray(value) && value.length ? value.filter((name) => typeof name === 'string') : null)
const toForm = (data) => ({
  einvoice_adapter: data.einvoice_adapter ?? '',
  rt_adapter: data.rt_adapter ?? '',
  einvoice_retention_years: data.einvoice_retention_years === null || data.einvoice_retention_years === undefined ? '' : String(data.einvoice_retention_years),
  bollo_charged_to_customer: Boolean(data.bollo_charged_to_customer),
})

// The `einvoicing` section of the administrative rules (docs/specs/parere-ondata-g.md §0 G0-3,
// §3.3-§3.7), `policy-einvoicing-panel`: the e-invoice adapter (`policy-einvoicing-adapter`,
// `manual_xml_v1`: the office downloads the XML and uploads it to the SdI; an intermediary's
// adapter is a later package), the cash register's (`policy-einvoicing-rt-adapter`, `manual`), the
// retention years of the files (`policy-einvoicing-retention`, 10: art. 39 DPR 633/72, art. 2220
// c.c.; the legal preservation is the intermediary's or the AdE's) and the stamp duty charged to
// the customer with a line N1 (`policy-einvoicing-bollo`, off: a question for the commercialista).
// The server validates the adapter names (400 `invalid_policy` with the errors per field) and
// names those that exist (`adapters`, `rt_adapters`: shown read-only, `policy-einvoicing-adapters`
// and `policy-einvoicing-rt-adapters`, never sent back). The
// mill's own fiscal data stay in the settings (MillEInvoiceDataPanel). Owner: WG-F.
// Contract: { user, onSaved }: GET /admin-policy/einvoicing/ (STAFF), PATCH with can(user,
// 'einvoicing.policy') (ADMINS), `policy-einvoicing-save`; onSaved() after a PATCH accepted.
// The content of the tab `admin-policies-tab-einvoicing` of AdminPoliciesPage.
export default function EInvoicingPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const canWrite = can(user, 'einvoicing.policy')
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const mounted = useRef(true)
  const busyRef = useRef(false)

  const load = useCallback(async () => {
    setLoadError('')
    try {
      const data = await apiFetch(POLICY_PATH)
      if (!mounted.current) return
      setSaved(data)
      setForm(toForm(data))
    } catch (err) {
      if (mounted.current) setLoadError(describeError(err, t('einvoicing.policy.load_failed')))
    }
  }, [t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  if (loadError && !saved) {
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="policy-einvoicing-error">
        <EuiButton size="s" onClick={load} data-test-subj="policy-einvoicing-retry">{t('einvoicing.retry')}</EuiButton>
      </EuiCallOut>
    )
  }
  if (!saved || !form) return <EuiLoadingSpinner size="l" data-test-subj="policy-einvoicing-loading" />

  const initial = toForm(saved)
  const changes = {}
  const localErrors = {}
  for (const field of FIELDS) {
    if (form[field] === initial[field]) continue
    if (field === 'einvoice_retention_years') {
      const value = String(form[field]).trim()
      if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 30) localErrors[field] = t('einvoicing.policy.invalid_years')
      else changes[field] = Number(value)
    } else if (field === 'bollo_charged_to_customer') {
      changes[field] = form[field]
    } else if (!form[field].trim()) {
      localErrors[field] = t('einvoicing.policy.adapter_required')
    } else {
      changes[field] = form[field].trim()
    }
  }
  const dirty = Object.keys(changes).length > 0
  const invalid = Object.keys(localErrors).length > 0
  const set = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
    setJustSaved(false)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty || invalid || !canWrite || offline.disabled) return
    busyRef.current = true
    setSaving(true)
    setSaveError('')
    setErrors({})
    setJustSaved(false)
    try {
      const data = await apiFetch(POLICY_PATH, { method: 'PATCH', body: changes })
      if (!mounted.current) return
      setSaved(data)
      setForm(toForm(data))
      setJustSaved(true)
      onSaved?.()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_policy') setErrors(err.data?.errors ?? {})
      if (mounted.current) setSaveError(describeError(err, t('einvoicing.policy.save_failed')))
    } finally {
      busyRef.current = false
      if (mounted.current) setSaving(false)
    }
  }

  // the adapter's help, with the names of those that exist (read-only, from the server)
  const adapterHelp = (help, names, testSubj) => (names ? (
    <>
      {help}{' '}
      <span data-test-subj={testSubj}>{t('einvoicing.policy.available', { names: names.join(', ') })}</span>
    </>
  ) : help)

  const row = (field, input, help) => {
    const message = errors[field] || localErrors[field]
    return (
      <EuiFormRow label={t(`einvoicing.policy.${field}`)} helpText={help} isInvalid={Boolean(message)} error={message || undefined}>
        {input}
      </EuiFormRow>
    )
  }

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="policy-einvoicing-panel">
      <EuiTitle size="s"><h2>{t('einvoicing.policy.title')}</h2></EuiTitle>
      <EuiText size="s" color="subdued"><p>{t('einvoicing.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {!canWrite && (
        <>
          <EuiCallOut size="s" iconType="lock" title={t('einvoicing.policy.read_only')} data-test-subj="policy-einvoicing-read-only" />
          <EuiSpacer size="m" />
        </>
      )}
      <EuiForm component="form" onSubmit={save}>
        <EuiFlexGroup gutterSize="l" wrap>
          <EuiFlexItem style={{ minWidth: 220 }}>
            {row('einvoice_adapter', (
              <EuiFieldText maxLength={32} value={form.einvoice_adapter} disabled={!canWrite} isInvalid={Boolean(errors.einvoice_adapter || localErrors.einvoice_adapter)}
                onChange={(event) => set('einvoice_adapter', event.target.value)} data-test-subj="policy-einvoicing-adapter" />
            ), adapterHelp(t('einvoicing.policy.adapter_help'), namesOf(saved.adapters), 'policy-einvoicing-adapters'))}
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 220 }}>
            {row('rt_adapter', (
              <EuiFieldText maxLength={32} value={form.rt_adapter} disabled={!canWrite} isInvalid={Boolean(errors.rt_adapter || localErrors.rt_adapter)}
                onChange={(event) => set('rt_adapter', event.target.value)} data-test-subj="policy-einvoicing-rt-adapter" />
            ), adapterHelp(t('einvoicing.policy.rt_adapter_help'), namesOf(saved.rt_adapters), 'policy-einvoicing-rt-adapters'))}
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 220 }}>
            {row('einvoice_retention_years', (
              <EuiFieldNumber min={1} max={30} step={1} value={form.einvoice_retention_years} disabled={!canWrite}
                onChange={(event) => set('einvoice_retention_years', event.target.value)} data-test-subj="policy-einvoicing-retention" />
            ), t('einvoicing.policy.retention_help'))}
          </EuiFlexItem>
        </EuiFlexGroup>
        {row('bollo_charged_to_customer', (
          <EuiSwitch label={t('einvoicing.policy.bollo_label')} checked={form.bollo_charged_to_customer} disabled={!canWrite}
            onChange={(event) => set('bollo_charged_to_customer', event.target.checked)} data-test-subj="policy-einvoicing-bollo" />
        ), t('einvoicing.policy.bollo_help'))}
        <EuiSpacer size="m" />
        {saveError && <><EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="policy-einvoicing-save-error" /><EuiSpacer size="s" /></>}
        {justSaved && <><EuiCallOut color="success" iconType="check" size="s" title={t('einvoicing.policy.saved')} data-test-subj="policy-einvoicing-saved" /><EuiSpacer size="s" /></>}
        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            {saved.updated_at && (
              <EuiText size="xs" color="subdued"><p data-test-subj="policy-einvoicing-updated">
                {t('einvoicing.policy.updated', { when: formatDateTime(saved.updated_at), who: saved.updated_by_username || '—' })}
              </p></EuiText>
            )}
          </EuiFlexItem>
          {canWrite && (
            <EuiFlexItem grow={false}>
              <EuiButton type="submit" fill isLoading={saving} isDisabled={!dirty || invalid || offline.disabled} css={touch ? TOUCH_TARGET : undefined}
                data-test-subj="policy-einvoicing-save">
                {t('einvoicing.policy.save')}
              </EuiButton>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
        {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
      </EuiForm>
    </EuiPanel>
  )
}
