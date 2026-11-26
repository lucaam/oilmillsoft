import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import useStockTanks from '../stock/useStockTanks'
import ClassificationQualitySection, { EMPTY_QUALITY, pendingConfirmations } from '../quality/ClassificationQualitySection'
import { classificationQuality, isQualityRefusal, qualityErrorText } from '../quality/qualityApi'
import {
  CLASSIFICATION_TARGETS, REASON_MAX, REASON_MIN, categoryCodes, categoryText, errorField, kgText, paths, reasonState, sianErrorText, tankText,
  useIdempotentSend,
} from './sianApi'

export const ANALYSIS_MAX = 60
const MILL = 'mill'
const OTHER = 'other'

// The body of a classification (POST /sian/classifications/): the tank, the owner (a customer's
// id, null for the mill), the day (default today on the server), the category at the end, the
// one at the start only when chosen (the server reads it from the register), the analysis'
// reference when given, the reason. null while incomplete.
export function classificationBody(form) {
  const tankId = Number(form.tank_id) || null
  const owner = form.owner === OTHER ? form.customer_id : form.owner
  const customerId = owner === MILL ? null : Number(owner) || null
  if (!tankId || !owner || (owner !== MILL && !customerId) || !CLASSIFICATION_TARGETS.includes(form.category_to)) return null
  if (reasonState(form.reason) !== 'ok' || form.analysis_ref.trim().length > ANALYSIS_MAX) return null
  const body = { tank_id: tankId, customer_id: customerId, category_to: form.category_to, reason: form.reason.trim() }
  if (form.classified_on) body.classified_on = form.classified_on
  if (form.category_from) body.category_from = form.category_from
  if (form.analysis_ref.trim()) body.analysis_ref = form.analysis_ref.trim()
  return body
}

// "Classifica olio" (`sian-classify-flyout`; fix round A1, guida v6 §8.11.4 pp. 69-70, §8.13.8):
// after the analysis the office records the category of the oil of one owner in one tank. The
// tank (`sian-classify-tank`), its owner among those with stock in it, the mill or another
// customer (`sian-classify-owner`, `sian-classify-customer`), the day (`sian-classify-date`, not in
// the future), the category at the end (`sian-classify-category-to`: extra vergine, vergine,
// lampante), optionally the one at the start (`sian-classify-category-from`, otherwise the
// register's), the analysis' reference (`sian-classify-analysis`, 60 characters) and the reason
// (`sian-classify-reason`). The server takes the owner's kg in the tank that day and generates the
// draft T10 (a customer's oil) / O0 (the mill's) from "in attesa", T11 / O1 for another change.
// Wave G (WG-Q): the analysis it rests on and the confirmations of the quality policy come from
// ClassificationQualitySection (features/quality): `analysis_id`, `acknowledge`, `override_reason`;
// a 409 confirmation_required shows the warnings to confirm, the other refusals of the quality
// (analysis_required, analysis_does_not_support, analysis_predates_load...) their text.
// POST /sian/classifications/ (STAFF, can(user, 'sian.edit'), Idempotency-Key): 400 invalid_value,
// invalid_category, category_unchanged, invalid_date, before_registry_start, reason_required; 404;
// 409 no_stock. `onDone(classification)` after the 201. No undo: a classification is reversed.
// Props: { policy, initialTankId?, initialCustomerId?, onClose, onDone }
export default function SianClassifyFlyout({ policy, initialTankId = '', initialCustomerId = '', onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const today = millToday()
  const { tanks, loading: tanksLoading, error: tanksError } = useStockTanks()
  const [form, setForm] = useState({
    tank_id: initialTankId ? String(initialTankId) : '',
    owner: initialCustomerId ? OTHER : '',
    customer_id: initialCustomerId ? String(initialCustomerId) : '',
    classified_on: today,
    category_to: 'evo',
    category_from: '',
    analysis_ref: '',
    reason: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [errorOn, setErrorOn] = useState(null)
  const [quality, setQuality] = useState(EMPTY_QUALITY)
  const [confirmation, setConfirmation] = useState(null)
  const sender = useIdempotentSend()
  const set = (name) => (value) => {
    setForm((previous) => ({ ...previous, [name]: value, ...(name === 'tank_id' ? { owner: previous.owner === OTHER ? OTHER : '' } : {}) }))
    setError('')
    setErrorOn(null)
    // another subject or category: the analysis and the confirmations are chosen again
    if (['tank_id', 'owner', 'customer_id', 'category_to'].includes(name)) {
      setQuality(EMPTY_QUALITY)
      setConfirmation(null)
    }
  }
  const setQualityValue = (value) => {
    if (value.analysisId !== quality.analysisId) setConfirmation(null)
    setQuality(value)
    setError('')
    setErrorOn(null)
  }

  const tank = tanks.find((item) => String(item.id) === form.tank_id) ?? null
  // the owners with oil in the tank now (the server reads the kg of the chosen day)
  const owners = useMemo(() => (tank?.owners ?? []).filter((owner) => Number(owner.kg) > 0), [tank])
  const ownerOptions = [
    { value: '', text: '—' },
    ...owners.map((owner) => ({
      value: owner.customer_id == null ? MILL : String(owner.customer_id),
      text: `${owner.customer_id == null ? t('sian.mill_subject') : owner.customer_number} · ${kgText(owner.kg)}`,
    })),
    ...(owners.some((owner) => owner.customer_id == null) ? [] : [{ value: MILL, text: t('sian.mill_subject') }]),
    { value: OTHER, text: t('sian.classifications.other_customer') },
  ]
  const base = classificationBody(form)
  const body = base ? { ...base, ...classificationQuality(quality) } : null
  const subjectOwner = form.owner === OTHER ? form.customer_id : form.owner
  const subjectCustomer = !subjectOwner ? undefined : subjectOwner === MILL ? null : Number(subjectOwner) || undefined
  const unconfirmed = confirmation ? pendingConfirmations(confirmation, quality).length > 0 : false
  const reasonInvalid = form.reason.length > 0 && reasonState(form.reason) !== 'ok'

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy) return
    if (!body) {
      setError(t('sian.classifications.invalid', { min: REASON_MIN, max: REASON_MAX }))
      return
    }
    setBusy(true)
    setError('')
    setErrorOn(null)
    try {
      const item = await sender.send(`classify:${body.tank_id}:${body.customer_id ?? MILL}:${body.classified_on}:${body.category_to}:${JSON.stringify(classificationQuality(quality))}`,
        (idempotencyKey) => apiFetch(paths.classifications, { method: 'POST', body, idempotencyKey }))
      onDone?.(item)
    } catch (err) {
      if (err?.code === 'confirmation_required' && Array.isArray(err.data?.warnings)) setConfirmation(err.data.warnings)
      const field = errorField(err)
      setErrorOn(field === 'customer_id' ? 'owner' : field ?? (err?.code === 'no_stock' ? 'owner' : null))
      setError(isQualityRefusal(err) ? qualityErrorText(err, 'sian.classifications.failed') : sianErrorText(err, 'sian.classifications.failed'))
    } finally {
      setBusy(false)
    }
  }

  const rowError = (name) => (errorOn === name ? error : undefined)
  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby="sian-classify-title" data-test-subj="sian-classify-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="sian-classify-title">{t('sian.classifications.new_title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiText size="s"><p>{t('sian.classifications.new_help')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" onSubmit={submit} data-test-subj="sian-classify-form">
          <EuiFormRow fullWidth label={t('sian.fields.tank')} isInvalid={errorOn === 'tank_id' || Boolean(tanksError)}
            error={tanksError ? sianErrorText(tanksError, 'sian.tanks_load_failed') : rowError('tank_id')}>
            <EuiSelect fullWidth hasNoInitialSelection={!form.tank_id} isLoading={tanksLoading} value={form.tank_id}
              onChange={(event) => set('tank_id')(event.target.value)}
              options={tanks.map((item) => ({ value: String(item.id), text: `${tankText(item)}${item.name ? ` · ${item.name}` : ''}` }))}
              data-test-subj="sian-classify-tank" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('sian.classifications.owner')} helpText={t('sian.classifications.owner_help')}
            isInvalid={errorOn === 'owner'} error={rowError('owner')}>
            <EuiSelect fullWidth value={form.owner} onChange={(event) => set('owner')(event.target.value)} options={ownerOptions}
              isDisabled={!form.tank_id} data-test-subj="sian-classify-owner" />
          </EuiFormRow>
          {form.owner === OTHER && (
            <EuiFormRow fullWidth label={t('sian.filters.customer')} isInvalid={errorOn === 'owner'}>
              <CustomerComboBox value={form.customer_id} onChange={(value) => set('customer_id')(value ? String(value) : '')} data-test-subj="sian-classify-customer" />
            </EuiFormRow>
          )}
          <EuiFormRow fullWidth label={t('sian.classifications.date')} helpText={t('sian.classifications.date_help')}
            isInvalid={errorOn === 'classified_on'} error={rowError('classified_on')}>
            <EuiFieldText fullWidth type="date" max={today} value={form.classified_on} onChange={(event) => set('classified_on')(event.target.value)}
              data-test-subj="sian-classify-date" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('sian.classifications.category_to')} isInvalid={errorOn === 'category_to'} error={rowError('category_to')}>
            <EuiSelect fullWidth value={form.category_to} onChange={(event) => set('category_to')(event.target.value)}
              options={categoryCodes(policy, CLASSIFICATION_TARGETS).map((code) => ({ value: code, text: categoryText(code, policy, t) }))}
              data-test-subj="sian-classify-category-to" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('sian.classifications.category_from')} helpText={t('sian.classifications.category_from_help')}
            isInvalid={errorOn === 'category_from'} error={rowError('category_from')}>
            <EuiSelect fullWidth value={form.category_from} onChange={(event) => set('category_from')(event.target.value)}
              options={[{ value: '', text: t('sian.classifications.from_register') },
                ...categoryCodes(policy).map((code) => ({ value: code, text: categoryText(code, policy, t) }))]}
              data-test-subj="sian-classify-category-from" />
          </EuiFormRow>
          <ClassificationQualitySection tankId={form.tank_id} customerId={subjectCustomer} categoryTo={form.category_to} value={quality}
            onChange={setQualityValue} confirmation={confirmation} error={errorOn === 'analysis_id' ? error : ''} />
          <EuiFormRow fullWidth label={t('sian.classifications.analysis_ref')} helpText={t('sian.classifications.analysis_help', { max: ANALYSIS_MAX })}
            isInvalid={errorOn === 'analysis_ref' || form.analysis_ref.trim().length > ANALYSIS_MAX} error={rowError('analysis_ref')}>
            <EuiFieldText fullWidth maxLength={ANALYSIS_MAX} value={form.analysis_ref} onChange={(event) => set('analysis_ref')(event.target.value)}
              data-test-subj="sian-classify-analysis" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('sian.reason')} helpText={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
            isInvalid={reasonInvalid || errorOn === 'reason'}>
            <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={form.reason} onChange={(event) => set('reason')(event.target.value)}
              isInvalid={reasonInvalid} data-test-subj="sian-classify-reason" />
          </EuiFormRow>
          {error && !['tank_id', 'owner', 'classified_on', 'category_to', 'category_from', 'analysis_ref', 'analysis_id'].includes(errorOn) && (
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="sian-classify-error" />
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} css={target} data-test-subj="sian-classify-cancel">{t('sian.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={busy || !body || unconfirmed} onClick={submit} css={target} data-test-subj="sian-classify-save">
                {t('sian.classifications.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
