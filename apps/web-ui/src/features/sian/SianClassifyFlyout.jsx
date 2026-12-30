import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, NativeSelect, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DateField, ErrorAlert, FormDrawer } from '../../ui'
import useStockTanks from '../stock/useStockTanks'
import ClassificationQualitySection, { EMPTY_QUALITY, pendingConfirmations } from '../quality/ClassificationQualitySection'
import { classificationQuality, isQualityRefusal, qualityErrorText } from '../quality/qualityApi'
import {
  CLASSIFICATION_TARGETS, REASON_MAX, REASON_MIN, categoryCodes, categoryText, errorField, kgText, paths, pendingLotsLeft, reasonState, sianErrorText, tankText,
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

// "Classifica olio" (`sian-classify-flyout`): after the analysis the office records the category
// of the oil of one owner in one tank: the tank, its owner among those with stock in it, the mill
// or another customer, the day (not in the future), the category at the end, optionally the one at
// the start (otherwise the register's), the analysis' reference and the reason. The server takes
// the owner's kg in the tank that day and generates the draft T10 (a customer's oil) / O0 (the
// mill's) from "in attesa", T11 / O1 for another change. The analysis it rests on and the
// confirmations of the quality policy come from ClassificationQualitySection (features/quality).
// POST /sian/classifications/ (STAFF, Idempotency-Key). No undo: a classification is reversed.
export default function SianClassifyFlyout({ policy, initialTankId = '', initialCustomerId = '', onClose, onDone }) {
  const { t } = useTranslation()
  const formId = useId()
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
    { value: '', label: '—' },
    ...owners.map((owner) => ({
      value: owner.customer_id == null ? MILL : String(owner.customer_id),
      label: `${owner.customer_id == null ? t('sian.mill_subject') : owner.customer_number} · ${kgText(owner.kg)}`,
    })),
    ...(owners.some((owner) => owner.customer_id == null) ? [] : [{ value: MILL, label: t('sian.mill_subject') }]),
    { value: OTHER, label: t('sian.classifications.other_customer') },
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
      const text = isQualityRefusal(err) ? qualityErrorText(err, 'sian.classifications.failed') : sianErrorText(err, 'sian.classifications.failed')
      const left = err?.code === 'no_stock' ? pendingLotsLeft(t, err.data?.pending_lots_not_reclassified, { noStock: true }) : null
      setError(left ? `${text} ${left}` : text)
    } finally {
      setBusy(false)
    }
  }

  const rowError = (name) => (errorOn === name ? error : undefined)
  const onText = (name) => (event) => set(name)(event.currentTarget.value)
  const tankOptions = tanks.map((item) => ({ value: String(item.id), label: `${tankText(item)}${item.name ? ` · ${item.name}` : ''}` }))
  return (
    <FormDrawer
      size="sm"
      title={t('sian.classifications.new_title')}
      onClose={onClose}
      data-test-subj="sian-classify-flyout"
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} data-test-subj="sian-classify-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" type="submit" form={formId} loading={busy} disabled={busy || !body || unconfirmed} data-test-subj="sian-classify-save">
              {t('sian.classifications.save')}
            </Button>
          </OnlineOnly>
        </Group>
      )}
    >
      <Text size="sm">{t('sian.classifications.new_help')}</Text>
      <form id={formId} onSubmit={submit} noValidate data-test-subj="sian-classify-form">
        <Stack gap="sm">
          <NativeSelect label={t('sian.fields.tank')} value={form.tank_id} onChange={onText('tank_id')} disabled={tanksLoading && tanks.length === 0}
            data={form.tank_id ? tankOptions : [{ value: '', label: '—', disabled: true }, ...tankOptions]}
            error={tanksError ? sianErrorText(tanksError, 'sian.tanks_load_failed') : rowError('tank_id')}
            data-test-subj="sian-classify-tank" />
          <NativeSelect label={t('sian.classifications.owner')} description={t('sian.classifications.owner_help')} value={form.owner} onChange={onText('owner')}
            data={ownerOptions} disabled={!form.tank_id} error={rowError('owner')} data-test-subj="sian-classify-owner" />
          {form.owner === OTHER && (
            <CustomerPicker label={t('sian.filters.customer')} value={form.customer_id} error={errorOn === 'owner' ? true : undefined}
              onChange={(value) => set('customer_id')(value ? String(value) : '')} data-test-subj="sian-classify-customer" />
          )}
          <DateField label={t('sian.classifications.date')} description={t('sian.classifications.date_help')} max={today} value={form.classified_on}
            onChange={set('classified_on')} error={rowError('classified_on')} data-test-subj="sian-classify-date" />
          <NativeSelect label={t('sian.classifications.category_to')} value={form.category_to} onChange={onText('category_to')} error={rowError('category_to')}
            data={categoryCodes(policy, CLASSIFICATION_TARGETS).map((code) => ({ value: code, label: categoryText(code, policy, t) }))}
            data-test-subj="sian-classify-category-to" />
          <NativeSelect label={t('sian.classifications.category_from')} description={t('sian.classifications.category_from_help')} value={form.category_from}
            onChange={onText('category_from')} error={rowError('category_from')}
            data={[{ value: '', label: t('sian.classifications.from_register') }, ...categoryCodes(policy).map((code) => ({ value: code, label: categoryText(code, policy, t) }))]}
            data-test-subj="sian-classify-category-from" />
          <ClassificationQualitySection tankId={form.tank_id} customerId={subjectCustomer} categoryTo={form.category_to} value={quality}
            onChange={setQualityValue} confirmation={confirmation} error={errorOn === 'analysis_id' ? error : ''} />
          <TextInput label={t('sian.classifications.analysis_ref')} description={t('sian.classifications.analysis_help', { max: ANALYSIS_MAX })} maxLength={ANALYSIS_MAX}
            value={form.analysis_ref} onChange={onText('analysis_ref')}
            error={rowError('analysis_ref') ?? (form.analysis_ref.trim().length > ANALYSIS_MAX ? true : undefined)} data-test-subj="sian-classify-analysis" />
          <Textarea label={t('sian.reason')} description={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
            autosize minRows={2} maxLength={REASON_MAX} value={form.reason} onChange={onText('reason')}
            error={reasonInvalid || errorOn === 'reason'} data-test-subj="sian-classify-reason" />
          {error && !['tank_id', 'owner', 'classified_on', 'category_to', 'category_from', 'analysis_ref', 'analysis_id'].includes(errorOn) && (
            <ErrorAlert error={error} data-test-subj="sian-classify-error" />
          )}
        </Stack>
      </form>
    </FormDrawer>
  )
}
