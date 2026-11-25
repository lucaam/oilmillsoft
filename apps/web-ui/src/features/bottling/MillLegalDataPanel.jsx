import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiDescribedFormGroup,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError } from '../../lib/api'
import { useOnlineOnly } from '../../offline/OnlineOnly'

// The mill's legal data in the settings (wave F, ADM-3; domain opinion §0 F0-1 and §1 decision
// 6): the sender of the DDT, "generalità del cedente" (DPR 472/1996 art. 1 c. 3). Without the
// name, the registered office and the VAT number a DDT is refused (409 mill_data_missing). Read
// and saved through PATCH /app-settings/ (ADMINS, can(user, 'settings.operational')), only these
// five fields; the server validates the VAT number (11 digits) and the tax code. They never go
// in the public settings payload. Subjects `settings-legal-<field>`, `settings-legal-save`.
// Props: { user }.
export const LEGAL_FIELDS = Object.freeze(['legal_name', 'registered_office', 'plant_address', 'vat_number', 'tax_code'])
export const REQUIRED_FIELDS = Object.freeze(['legal_name', 'registered_office', 'vat_number'])
const LIMITS = { legal_name: 200, registered_office: 255, plant_address: 255, vat_number: 20, tax_code: 20 }
const pick = (data) => Object.fromEntries(LEGAL_FIELDS.map((field) => [field, data?.[field] ?? '']))

export default function MillLegalDataPanel({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const allowed = can(user, 'settings.operational')
  const [saved, setSaved] = useState(null)
  const [form, setForm] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [done, setDone] = useState(false)
  const busyRef = useRef(false)
  const target = touch ? TOUCH_TARGET : undefined

  const load = useCallback(async (signal) => {
    setLoadError(null)
    try {
      const data = await apiFetch('/app-settings/', { signal })
      setSaved(pick(data))
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(describeError(failure, t('bottling.legal.load_failed')))
    }
  }, [t])

  useEffect(() => {
    if (!allowed) return undefined
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [allowed, load])

  if (!allowed) return null

  const changes = form && saved ? Object.fromEntries(LEGAL_FIELDS.filter((field) => form[field].trim() !== saved[field]).map((field) => [field, form[field].trim()])) : {}
  const dirty = Object.keys(changes).length > 0
  const missing = form ? REQUIRED_FIELDS.filter((field) => !form[field].trim()) : []
  const set = (field) => (event) => {
    setForm((previous) => ({ ...previous, [field]: event.target.value }))
    setFieldErrors((previous) => ({ ...previous, [field]: null }))
    setDone(false)
    setError(null)
  }

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !dirty) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/app-settings/', { method: 'PATCH', body: changes })
      setSaved(pick(data))
      setForm(pick(data))
      setDone(true)
    } catch (failure) {
      const data = failure?.data
      if (data && typeof data === 'object') {
        setFieldErrors(Object.fromEntries(LEGAL_FIELDS.filter((field) => data[field]).map((field) => [field, [].concat(data[field]).join(' ')])))
      }
      setError(describeError(failure, t('bottling.legal.save_failed')))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const field = (name, { help } = {}) => (
    <EuiFormRow label={t(`bottling.legal.${name}`)} fullWidth isInvalid={Boolean(fieldErrors[name])} error={fieldErrors[name] || undefined} helpText={help}>
      <EuiFieldText fullWidth maxLength={LIMITS[name]} value={form[name]} onChange={set(name)} isInvalid={Boolean(fieldErrors[name])} disabled={busy}
        data-test-subj={`settings-legal-${name}`} />
    </EuiFormRow>
  )

  return (
    <EuiPanel hasBorder paddingSize="l" data-test-subj="settings-legal">
      {loadError && <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="settings-legal-error" />}
      {!form && !loadError && <EuiSkeletonText lines={4} />}
      {form && (
        <EuiForm component="form" onSubmit={save} noValidate>
          <EuiDescribedFormGroup fullWidth title={<h2>{t('bottling.legal.title')}</h2>} description={t('bottling.legal.description')}>
            {missing.length > 0 && (
              <>
                <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj="settings-legal-missing"
                  title={t('bottling.legal.missing', { fields: missing.map((name) => t(`bottling.legal.${name}`)).join(', ') })} />
                <EuiSpacer size="s" />
              </>
            )}
            {field('legal_name')}
            {field('registered_office')}
            {field('plant_address', { help: t('bottling.legal.plant_address_help') })}
            {field('vat_number', { help: t('bottling.legal.vat_number_help') })}
            {field('tax_code', { help: t('bottling.legal.tax_code_help') })}
          </EuiDescribedFormGroup>
          {error && <><EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="settings-legal-save-error" /><EuiSpacer size="s" /></>}
          {done && <><EuiCallOut color="success" iconType="check" size="s" title={t('bottling.legal.saved')} data-test-subj="settings-legal-saved" /><EuiSpacer size="s" /></>}
          <EuiFlexGroup justifyContent="flexEnd">
            <EuiFlexItem grow={false}>
              <EuiButton type="submit" fill isLoading={busy} isDisabled={!dirty || offline.disabled} css={target} data-test-subj="settings-legal-save">
                {t('bottling.legal.save')}
              </EuiButton>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiForm>
      )}
    </EuiPanel>
  )
}
