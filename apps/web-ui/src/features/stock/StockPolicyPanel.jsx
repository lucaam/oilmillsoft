import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiDescribedFormGroup,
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
import { stockErrorText } from './stockFormat'

// The `stock` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §4.2, §4.5): default milling destination, tanks with several owners (warn or block),
// tanks with oil of another origin (BIO, DOP/IGP: confirm or only warn), the roles of the stock
// adjustments, molenda only into a tank (`policy-stock-default-destination`,
// `policy-stock-multi-owner`, `policy-stock-mixed-origin`, `policy-stock-adjust-roles`,
// `policy-stock-molenda-tank`, `policy-stock-save`). Owner: F6+ADM-2.
// Contract: { user, onSaved }
//   it reads GET /admin-policy/stock/ and saves with PATCH (can(user, 'stock.admin'); read-only
//   otherwise), through lib/api.js, with its own loading, error and saved states (no toast:
//   the page has no notification context of its own to rely on);
//   onSaved()  after a PATCH the server accepted: the page reloads the user, whose
//              `policy_roles` (stock_adjustment_roles) may have changed.
// The PATCH sends only the fields that changed (the audit says what changed); 400
// `invalid_policy` with `errors: {field: message}` shows each message on its field.
const FIELDS = ['default_milling_destination', 'multi_owner_tank_policy', 'mixed_origin_tank_policy', 'stock_adjustment_roles', 'molenda_tank_required',
  'sian_no_broadband']

const pick = (policy) => Object.fromEntries(FIELDS.map((field) => [field, policy?.[field]]))
const fieldError = (errors, field) => {
  const value = errors?.[field]
  if (!value) return null
  return Array.isArray(value) ? value.join(' ') : String(value)
}

export default function StockPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const editable = can(user, 'stock.admin')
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
      const data = await apiFetch('/admin-policy/stock/', { signal })
      setPolicy(data)
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(stockErrorText(t, failure, 'stock.policy.load_failed'))
    }
  }, [t])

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

  const changes = policy && form ? Object.fromEntries(FIELDS.filter((field) => form[field] !== policy[field]).map((field) => [field, form[field]])) : {}
  const dirty = Object.keys(changes).length > 0

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !editable || !dirty) return
    busyRef.current = true
    setBusy(true)
    setSaveError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/admin-policy/stock/', { method: 'PATCH', body: changes })
      setPolicy(data)
      setForm(pick(data))
      setSaved(true)
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      if (failure?.code === 'invalid_policy' && errors && typeof errors === 'object') setFieldErrors(errors)
      setSaveError(stockErrorText(t, failure, 'stock.policy.save_failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const select = (field, subject, options) => (
    <EuiFormRow label={t(`stock.policy.${field}`)} fullWidth isInvalid={Boolean(fieldError(fieldErrors, field))} error={fieldError(fieldErrors, field) ?? undefined}>
      <EuiSelect
        fullWidth
        value={form[field] ?? ''}
        onChange={(event) => set(field)(event.target.value)}
        options={options.map((value) => ({ value, text: t(`stock.policy.${field}_${value}`) }))}
        disabled={disabled}
        isInvalid={Boolean(fieldError(fieldErrors, field))}
        data-test-subj={subject}
      />
    </EuiFormRow>
  )

  return (
    <EuiPanel hasBorder data-test-subj="policy-stock">
      <EuiTitle size="s"><h2>{t('stock.policy.title')}</h2></EuiTitle>
      <EuiSpacer size="xs" />
      <EuiText size="s" color="subdued"><p>{t('stock.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {loadError && (
        <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="policy-stock-error">
          <EuiButton size="s" color="danger" iconType="refresh" onClick={() => load()} css={target} data-test-subj="policy-stock-retry">{t('stock.retry')}</EuiButton>
        </EuiCallOut>
      )}
      {!form && !loadError && <EuiSkeletonText lines={4} data-test-subj="policy-stock-loading" />}
      {form && (
        <EuiForm component="form" onSubmit={save} noValidate>
          {!editable && (
            <>
              <EuiCallOut size="s" iconType="lock" title={t('stock.policy.read_only')} data-test-subj="policy-stock-readonly" />
              <EuiSpacer size="m" />
            </>
          )}
          <EuiDescribedFormGroup fullWidth title={<h3>{t('stock.policy.milling_title')}</h3>} description={t('stock.policy.milling_help')}>
            {select('default_milling_destination', 'policy-stock-default-destination', ['t0a', 't0b'])}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('stock.policy.tanks_title')}</h3>} description={t('stock.policy.tanks_help')}>
            {select('multi_owner_tank_policy', 'policy-stock-multi-owner', ['warn', 'block'])}
            {select('mixed_origin_tank_policy', 'policy-stock-mixed-origin', ['confirm', 'warn'])}
            <EuiFormRow fullWidth isInvalid={Boolean(fieldError(fieldErrors, 'molenda_tank_required'))} error={fieldError(fieldErrors, 'molenda_tank_required') ?? undefined}>
              <EuiSwitch
                label={t('stock.policy.molenda_tank_required')}
                checked={Boolean(form.molenda_tank_required)}
                onChange={(event) => set('molenda_tank_required')(event.target.checked)}
                disabled={disabled}
                data-test-subj="policy-stock-molenda-tank"
              />
            </EuiFormRow>
          </EuiDescribedFormGroup>
          {/* domain review B3: the SIAN term of the late registrations, from the legal threshold */}
          <EuiDescribedFormGroup fullWidth title={<h3>{t('stock.policy.sian_title')}</h3>}
            description={t('stock.policy.sian_help', { days: policy?.sian_reg_days ?? 6 })}>
            <EuiFormRow fullWidth isInvalid={Boolean(fieldError(fieldErrors, 'sian_no_broadband'))} error={fieldError(fieldErrors, 'sian_no_broadband') ?? undefined}>
              <EuiSwitch
                label={t('stock.policy.sian_no_broadband')}
                checked={Boolean(form.sian_no_broadband)}
                onChange={(event) => set('sian_no_broadband')(event.target.checked)}
                disabled={disabled}
                data-test-subj="policy-stock-no-broadband"
              />
            </EuiFormRow>
            <EuiText size="xs" color="subdued" data-test-subj="policy-stock-sian-term">
              <p>{t('stock.policy.sian_term', { days: policy?.sian_reg_days ?? 6 })}</p>
            </EuiText>
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('stock.policy.roles_title')}</h3>} description={t('stock.policy.roles_help')}>
            {select('stock_adjustment_roles', 'policy-stock-adjust-roles', ['admins', 'staff'])}
          </EuiDescribedFormGroup>
          {saveError && (
            <>
              <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="policy-stock-save-error" />
              <EuiSpacer size="s" />
            </>
          )}
          {saved && (
            <>
              <EuiCallOut color="success" iconType="check" size="s" title={t('stock.policy.saved')} data-test-subj="policy-stock-saved" />
              <EuiSpacer size="s" />
            </>
          )}
          {policy?.updated_at && (
            <EuiText size="xs" color="subdued" data-test-subj="policy-stock-updated">
              <p>{t('stock.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by || '—' })}</p>
            </EuiText>
          )}
          {editable && (
            <>
              <EuiSpacer size="m" />
              <EuiButton type="submit" fill isLoading={busy} isDisabled={!dirty || offline.disabled} css={target} data-test-subj="policy-stock-save">
                {t('stock.policy.save')}
              </EuiButton>
              {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
            </>
          )}
        </EuiForm>
      )}
    </EuiPanel>
  )
}
