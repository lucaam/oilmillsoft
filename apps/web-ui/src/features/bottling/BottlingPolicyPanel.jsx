import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiCode,
  EuiDescribedFormGroup,
  EuiFieldNumber,
  EuiFieldText,
  EuiForm,
  EuiFormRow,
  EuiPanel,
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
import { bottlingErrorText, lotFormatProblem, renderLotCode } from './bottlingModel'

// The `bottling` section of the administrative rules (docs/specs/amministrazione-sian-pacchetti.md
// §1.3, §8.2, §8.5; domain opinion §1, decisions 1 and 3): the lot format with the preview of the
// next lot (`policy-bottling-lot-format`, `policy-bottling-next-lot`), the packaged limits
// (`policy-bottling-max-liters`, `policy-bottling-max-catering`), the density range of a TL
// (`policy-bottling-density-min`, `policy-bottling-density-max`), the automatic close of a
// request (`policy-bottling-autoclose`), TL or TL1 by default (`policy-bottling-labelled`) and
// `policy-bottling-save`. Owner: ADM-3.
// Contract: { user, onSaved }: it reads GET /admin-policy/bottling/ (STAFF) and saves with PATCH
// (can(user, 'bottling.policy'), ADMINS), sending only what changed; 400 `invalid_lot_format` or
// `invalid_policy` show each message on its field; onSaved() after a PATCH the server accepted.
const FIELDS = ['lot_format', 'packaged_max_liters', 'packaged_max_liters_catering', 'bottling_density_min', 'bottling_density_max',
  'bottling_autoclose', 'bottling_default_labelled']
const DECIMALS = { packaged_max_liters: 2, packaged_max_liters_catering: 2, bottling_density_min: 4, bottling_density_max: 4 }

const pick = (policy) => Object.fromEntries(FIELDS.map((field) => [field, policy?.[field]]))
const decimalOk = (value, places) => new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(String(value ?? '').trim().replace(',', '.'))
  && Number(String(value).replace(',', '.')) > 0

export default function BottlingPolicyPanel({ user, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const offline = useOnlineOnly()
  const editable = can(user, 'bottling.policy')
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
      const data = await apiFetch('/admin-policy/bottling/', { signal })
      setPolicy(data)
      setForm(pick(data))
    } catch (failure) {
      if (failure?.name === 'AbortError') return
      setLoadError(bottlingErrorText(t, failure, 'bottling.policy.load_failed'))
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

  const normalized = (field, value) => (field in DECIMALS ? String(value ?? '').trim().replace(',', '.') : value)
  const changes = policy && form ? Object.fromEntries(FIELDS
    .filter((field) => (field in DECIMALS ? Number(normalized(field, form[field])) !== Number(policy[field]) || !decimalOk(form[field], DECIMALS[field]) : form[field] !== policy[field]))
    .map((field) => [field, normalized(field, form[field])])) : {}
  const dirty = Object.keys(changes).length > 0
  const lotProblem = form ? lotFormatProblem(form.lot_format) : null
  const localErrors = form ? Object.fromEntries(Object.entries(DECIMALS)
    .filter(([field, places]) => !decimalOk(form[field], places))
    .map(([field, places]) => [field, t('bottling.policy.decimal_invalid', { places })])) : {}
  const errorOf = (field) => {
    const value = fieldErrors?.[field] ?? (field === 'lot_format' && lotProblem ? t(lotProblem) : localErrors[field])
    if (!value) return null
    return Array.isArray(value) ? value.join(' ') : String(value)
  }
  const valid = !lotProblem && Object.keys(localErrors).length === 0
  const nextLot = policy?.next_lot
  const preview = form && !lotProblem && nextLot ? renderLotCode(form.lot_format.trim(), nextLot.year, nextLot.number) : null

  const save = async (event) => {
    event?.preventDefault?.()
    if (busyRef.current || !editable || !dirty || !valid) return
    busyRef.current = true
    setBusy(true)
    setSaveError(null)
    setFieldErrors({})
    try {
      const data = await apiFetch('/admin-policy/bottling/', { method: 'PATCH', body: changes })
      setPolicy(data)
      setForm(pick(data))
      setSaved(true)
      onSaved?.()
    } catch (failure) {
      const errors = failure?.data?.errors
      if (['invalid_policy', 'invalid_lot_format'].includes(failure?.code) && errors && typeof errors === 'object') setFieldErrors(errors)
      setSaveError(bottlingErrorText(t, failure, 'bottling.policy.save_failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const disabled = !editable || busy
  const decimalField = (field, subject, { append, step }) => (
    <EuiFormRow label={t(`bottling.policy.${field}`)} fullWidth isInvalid={Boolean(errorOf(field))} error={errorOf(field) ?? undefined}>
      <EuiFieldNumber fullWidth step={step} min={0} inputMode="decimal" append={append} value={form[field] ?? ''} isInvalid={Boolean(errorOf(field))}
        onChange={(event) => set(field)(event.target.value)} disabled={disabled} data-test-subj={subject} />
    </EuiFormRow>
  )

  return (
    <EuiPanel hasBorder data-test-subj="policy-bottling">
      <EuiTitle size="s"><h2>{t('bottling.policy.title')}</h2></EuiTitle>
      <EuiSpacer size="xs" />
      <EuiText size="s" color="subdued"><p>{t('bottling.policy.description')}</p></EuiText>
      <EuiSpacer size="m" />
      {loadError && (
        <EuiCallOut color="danger" iconType="error" size="s" title={loadError} data-test-subj="policy-bottling-error">
          <EuiButton size="s" color="danger" iconType="refresh" onClick={() => load()} css={target} data-test-subj="policy-bottling-retry">{t('bottling.retry')}</EuiButton>
        </EuiCallOut>
      )}
      {!form && !loadError && <EuiSkeletonText lines={4} data-test-subj="policy-bottling-loading" />}
      {form && (
        <EuiForm component="form" onSubmit={save} noValidate>
          {!editable && (
            <>
              <EuiCallOut size="s" iconType="lock" title={t('bottling.policy.read_only')} data-test-subj="policy-bottling-readonly" />
              <EuiSpacer size="m" />
            </>
          )}
          <EuiDescribedFormGroup fullWidth title={<h3>{t('bottling.policy.lot_title')}</h3>} description={t('bottling.policy.lot_help')}>
            <EuiFormRow label={t('bottling.policy.lot_format')} fullWidth isInvalid={Boolean(errorOf('lot_format'))} error={errorOf('lot_format') ?? undefined}
              helpText={t('bottling.policy.lot_format_help')}>
              <EuiFieldText fullWidth maxLength={40} value={form.lot_format ?? ''} isInvalid={Boolean(errorOf('lot_format'))}
                onChange={(event) => set('lot_format')(event.target.value)} disabled={disabled} data-test-subj="policy-bottling-lot-format" />
            </EuiFormRow>
            <EuiText size="s" data-test-subj="policy-bottling-next-lot">
              <p>{preview ? <>{t('bottling.policy.next_lot')} <EuiCode>{preview}</EuiCode></> : t('bottling.policy.next_lot_none')}</p>
            </EuiText>
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('bottling.policy.packaged_title')}</h3>} description={t('bottling.policy.packaged_help')}>
            {decimalField('packaged_max_liters', 'policy-bottling-max-liters', { append: 'L', step: 0.01 })}
            {decimalField('packaged_max_liters_catering', 'policy-bottling-max-catering', { append: 'L', step: 0.01 })}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('bottling.policy.density_title')}</h3>} description={t('bottling.policy.density_help')}>
            {decimalField('bottling_density_min', 'policy-bottling-density-min', { append: 'kg/L', step: 0.0001 })}
            {decimalField('bottling_density_max', 'policy-bottling-density-max', { append: 'kg/L', step: 0.0001 })}
          </EuiDescribedFormGroup>
          <EuiDescribedFormGroup fullWidth title={<h3>{t('bottling.policy.flow_title')}</h3>} description={t('bottling.policy.flow_help')}>
            <EuiFormRow fullWidth>
              <EuiSwitch label={t('bottling.policy.bottling_autoclose')} checked={Boolean(form.bottling_autoclose)}
                onChange={(event) => set('bottling_autoclose')(event.target.checked)} disabled={disabled} data-test-subj="policy-bottling-autoclose" />
            </EuiFormRow>
            <EuiFormRow fullWidth helpText={t('bottling.policy.labelled_help')}>
              <EuiSwitch label={t('bottling.policy.bottling_default_labelled')} checked={Boolean(form.bottling_default_labelled)}
                onChange={(event) => set('bottling_default_labelled')(event.target.checked)} disabled={disabled} data-test-subj="policy-bottling-labelled" />
            </EuiFormRow>
          </EuiDescribedFormGroup>
          {saveError && (
            <>
              <EuiCallOut color="danger" iconType="error" size="s" title={saveError} data-test-subj="policy-bottling-save-error" />
              <EuiSpacer size="s" />
            </>
          )}
          {saved && (
            <>
              <EuiCallOut color="success" iconType="check" size="s" title={t('bottling.policy.saved')} data-test-subj="policy-bottling-saved" />
              <EuiSpacer size="s" />
            </>
          )}
          {policy?.updated_at && (
            <EuiText size="xs" color="subdued"><p>{t('bottling.policy.updated', { date: formatDateTime(policy.updated_at), user: policy.updated_by || '—' })}</p></EuiText>
          )}
          {editable && (
            <>
              <EuiSpacer size="m" />
              <EuiButton type="submit" fill isLoading={busy} isDisabled={!dirty || !valid || offline.disabled} css={target} data-test-subj="policy-bottling-save">
                {t('bottling.policy.save')}
              </EuiButton>
              {offline.reason && <EuiText size="xs" color="subdued"><p>{offline.reason}</p></EuiText>}
            </>
          )}
        </EuiForm>
      )}
    </EuiPanel>
  )
}
