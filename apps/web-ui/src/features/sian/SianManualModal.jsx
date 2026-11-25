import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiFieldText,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import useStockTanks from '../stock/useStockTanks'
import { apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import {
  CHANGE_CODES, CLASSIFICATION_TARGETS, CLASSIFY_CODES, MANUAL_CODES, NOTES_MAX, ORIGIN_CODES, PENDING, REASON_MAX, REASON_MIN,
  THIRD_PARTY_MANUAL_CODES, categoryCodes, categoryText, errorField, parseDecimalInput, paths, reasonState, sianErrorText, tankText,
  useIdempotentSend, withOrigin,
} from './sianApi'

const ORIGIN_SPECIFIC_MAX = 60

// The body of a manual entry without a fact (POST /sian/operations/manual/ without source_key):
// T10/T11 of a customer's oil (customer_id), O0/O1 of the mill's (customer_id null), Z generic
// (the customer optional, the notes mandatory). The kg as the API's string, the categories and the
// origin only where they apply. null when the form is not complete.
export function manualBody(form, policy) {
  const code = form.code
  const kg = parseDecimalInput(form.oil_kg, 2)
  const third = THIRD_PARTY_MANUAL_CODES.includes(code)
  const change = CHANGE_CODES.includes(code)
  const customerId = third || code === 'Z' ? (Number(form.customer_id) || null) : null
  if (!code || !form.sian_operation_number.trim() || !form.operation_date || reasonState(form.reason) !== 'ok') return null
  if (!kg || (third && !customerId) || (code !== 'Z' && !Number(form.tank_id))) return null
  if (change && (!form.category || !form.category_end)) return null
  if (code === 'Z' && !form.notes.trim()) return null
  const body = {
    code,
    operation_date: form.operation_date,
    sian_operation_number: form.sian_operation_number.trim(),
    reason: form.reason.trim(),
    tank_id: Number(form.tank_id) || null,
    customer_id: customerId,
    oil_kg: kg,
    category: form.category,
    category_end: change ? form.category_end : '',
    notes: form.notes.trim(),
    is_organic: Boolean(form.is_organic),
  }
  if (withOrigin(form.category, policy) || (change && withOrigin(form.category_end, policy))) {
    if (form.origin_code) body.origin_code = form.origin_code
    if (form.origin_specific.trim()) body.origin_specific = form.origin_specific.trim()
  }
  return body
}

const emptyForm = (policy, date) => ({
  code: 'T10', operation_date: date, sian_operation_number: '', reason: '', tank_id: '', customer_id: '', oil_kg: '', category: PENDING,
  category_end: 'evo', notes: '', origin_code: policy?.sian_default_origin_code || '1', origin_specific: '', is_organic: false,
})

// "Registrata a mano" (§9.3 "Inserimento manuale"; the reconciliation's record_manual_sian): a
// registration already entered by hand on the SIAN portal.
// - On a fact (`mode` fact, `sian-manual-source-key`): the same source key with its SIAN operation
//   number, its date (not in the future) and a reason; the line becomes `accepted` with
//   `manual_entry`. 400 invalid_source_key, source_unknown, sian_number_required, invalid_date;
//   409 already_sent, concurrent_change.
// - Without a fact (`mode` without_fact, fix round A1; `allowWithoutFact`): a classification or a
//   change of category done on the portal, or the generic Z, by its code among the policy's
//   `manual_codes` (`sian-manual-code`), with the tank, the customer (T10, T11; none for the mill's
//   O0, O1), the kg, the categories at the start and at the end, the notes (mandatory for Z) and the
//   origin. 400 invalid_code (+allowed), invalid_quantity, notes_required, invalid_value {field},
//   invalid_category {field}; 409 concurrent_change.
// POST /sian/operations/manual/ (policy sian_confirm_roles, Idempotency-Key). `onDone(line)` after
// the 201.
// Props: { sourceKey, operationDate?, editableKey? (the key typed by hand), allowWithoutFact?,
//          initialMode? ('fact' | 'without_fact'), policy?, onDone, onCancel }
export default function SianManualModal({
  sourceKey = '', operationDate = '', editableKey = false, allowWithoutFact = false, initialMode = 'fact', policy = null, onDone, onCancel,
}) {
  const { t } = useTranslation()
  const today = millToday()
  const [mode, setMode] = useState(allowWithoutFact ? initialMode : 'fact')
  const [key, setKey] = useState(sourceKey)
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(operationDate && operationDate <= today ? operationDate : today)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState(() => emptyForm(policy, today))
  const [error, setError] = useState('')
  const [field, setField] = useState(null)
  const [busy, setBusy] = useState(false)
  const sender = useIdempotentSend()
  const { active: tanks, error: tanksError } = useStockTanks({ enabled: mode === 'without_fact' })
  const withoutFact = mode === 'without_fact'
  const codes = useMemo(() => (Array.isArray(policy?.manual_codes) && policy.manual_codes.length > 0 ? policy.manual_codes : MANUAL_CODES), [policy])
  const set = (name) => (value) => {
    setForm((previous) => {
      const next = { ...previous, [name]: value }
      // a classification starts from "in attesa"; a change of category from a category already known
      if (name === 'code' && CLASSIFY_CODES.includes(value)) next.category = PENDING
      if (name === 'code' && !CLASSIFY_CODES.includes(value) && next.category === PENDING && CHANGE_CODES.includes(value)) next.category = 'evo'
      if (name === 'code' && CHANGE_CODES.includes(value) && next.category_end === next.category) {
        next.category_end = CLASSIFICATION_TARGETS.find((item) => item !== next.category) ?? 'virgin'
      }
      return next
    })
    setField(null)
    setError('')
  }

  const factBody = { source_key: key.trim(), sian_operation_number: number.trim(), operation_date: date, reason: reason.trim() }
  const factValid = key.trim() && number.trim() && number.trim().length <= 40 && date && date <= today && reasonState(reason) === 'ok'
  const body = withoutFact ? manualBody(form, policy) : (factValid ? factBody : null)
  const valid = Boolean(body) && (!withoutFact || form.operation_date <= today)
  const third = THIRD_PARTY_MANUAL_CODES.includes(form.code)
  const change = CHANGE_CODES.includes(form.code)
  const origin = withOrigin(form.category, policy) || (change && withOrigin(form.category_end, policy))

  const save = async () => {
    if (busy || !valid) {
      if (!valid) setError(t(withoutFact ? 'sian.manual.invalid_without_fact' : 'sian.manual.invalid', { min: REASON_MIN, max: REASON_MAX }))
      return
    }
    setBusy(true)
    setError('')
    setField(null)
    const name = withoutFact
      ? `manual:${body.code}:${body.sian_operation_number}:${body.operation_date}:${body.tank_id}:${body.customer_id}:${body.oil_kg}`
      : `manual:${body.source_key}:${body.sian_operation_number}:${body.operation_date}`
    try {
      const line = await sender.send(name, (idempotencyKey) => apiFetch(paths.manual, { method: 'POST', body, idempotencyKey }))
      onDone?.(line)
    } catch (err) {
      setField(errorField(err))
      setError(sianErrorText(err, 'sian.manual.failed'))
    } finally {
      setBusy(false)
    }
  }

  const invalid = (name) => field === name
  const categoryOptionsFor = (only) => categoryCodes(policy, only).map((code) => ({ value: code, text: categoryText(code, policy, t) }))
  const tankOptions = [{ value: '', text: '—' }, ...tanks.map((tank) => ({ value: String(tank.id), text: tankText(tank) }))]

  return (
    <EuiModal onClose={onCancel} maxWidth={640} data-test-subj="sian-manual-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('sian.manual.title')}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s"><p>{t(withoutFact ? 'sian.manual.description_without_fact' : 'sian.manual.description')}</p></EuiText>
        <EuiSpacer size="m" />
        {allowWithoutFact && (
          <>
            <EuiButtonGroup
              legend={t('sian.manual.mode')}
              isFullWidth
              idSelected={`sian-manual-mode-${mode}`}
              onChange={(id) => { setMode(id.replace('sian-manual-mode-', '')); setError(''); setField(null) }}
              options={['without_fact', 'fact'].map((value) => ({ id: `sian-manual-mode-${value}`, label: t(`sian.manual.modes.${value}`), 'data-test-subj': `sian-manual-mode-${value}` }))}
              data-test-subj="sian-manual-mode"
            />
            <EuiSpacer size="m" />
          </>
        )}
        {!withoutFact && (
          <EuiFormRow fullWidth label={t('sian.manual.source_key')} helpText={t('sian.manual.source_key_help')} isInvalid={invalid('source_key')}>
            <EuiFieldText fullWidth value={key} readOnly={!editableKey} onChange={(event) => setKey(event.target.value)} data-test-subj="sian-manual-source-key" />
          </EuiFormRow>
        )}
        {withoutFact && (
          <>
            <EuiFormRow fullWidth label={t('sian.manual.code')} helpText={t(`sian.manual.code_help.${form.code}`, { defaultValue: '' })} isInvalid={invalid('code')}>
              <EuiSelect fullWidth value={form.code} onChange={(event) => set('code')(event.target.value)}
                options={codes.map((code) => ({ value: code, text: t(`sian.manual.codes.${code}`, { defaultValue: code }) }))} data-test-subj="sian-manual-code" />
            </EuiFormRow>
            <EuiFormRow fullWidth label={t('sian.fields.tank')} isInvalid={invalid('tank_id') || Boolean(tanksError)}
              error={tanksError ? sianErrorText(tanksError, 'sian.tanks_load_failed') : undefined}
              helpText={form.code === 'Z' ? t('sian.manual.tank_optional') : undefined}>
              <EuiSelect fullWidth value={form.tank_id} onChange={(event) => set('tank_id')(event.target.value)} options={tankOptions} data-test-subj="sian-manual-tank" />
            </EuiFormRow>
            {(third || form.code === 'Z') && (
              <EuiFormRow fullWidth label={t('sian.fields.subject')} isInvalid={invalid('customer_id')}
                helpText={third ? t('sian.manual.customer_help') : t('sian.manual.customer_optional')}>
                <CustomerComboBox value={form.customer_id} onChange={(value) => set('customer_id')(value ? String(value) : '')} data-test-subj="sian-manual-customer" />
              </EuiFormRow>
            )}
            {!third && form.code !== 'Z' && (
              <EuiText size="xs" color="subdued" data-test-subj="sian-manual-mill"><p>{t('sian.manual.mill_subject')}</p></EuiText>
            )}
            <EuiFormRow fullWidth label={t('sian.fields.oil_kg')} isInvalid={invalid('oil_kg') || (form.oil_kg !== '' && parseDecimalInput(form.oil_kg, 2) === undefined)}
              helpText={t('sian.manual.kg_help')}>
              <EuiFieldText fullWidth inputMode="decimal" append="kg" value={form.oil_kg} onChange={(event) => set('oil_kg')(event.target.value)} data-test-subj="sian-manual-kg" />
            </EuiFormRow>
            <EuiFormRow fullWidth label={t('sian.fields.category')} isInvalid={invalid('category')}>
              <EuiSelect fullWidth value={form.category} onChange={(event) => set('category')(event.target.value)}
                options={categoryOptionsFor(CLASSIFY_CODES.includes(form.code) ? [PENDING] : change ? CLASSIFICATION_TARGETS : null)}
                data-test-subj="sian-manual-category" />
            </EuiFormRow>
            {change && (
              <EuiFormRow fullWidth label={t('sian.fields.category_end')} isInvalid={invalid('category_end')}>
                <EuiSelect fullWidth value={form.category_end} onChange={(event) => set('category_end')(event.target.value)}
                  options={categoryOptionsFor(CLASSIFICATION_TARGETS)} data-test-subj="sian-manual-category-end" />
              </EuiFormRow>
            )}
            {origin && (
              <>
                <EuiFormRow fullWidth label={t('sian.manual.origin_code')} isInvalid={invalid('origin_code')}>
                  <EuiSelect fullWidth value={form.origin_code} onChange={(event) => set('origin_code')(event.target.value)}
                    options={(policy?.origin_codes ?? ORIGIN_CODES).map((code) => ({ value: code, text: t('sian.origin_code', { code }) }))}
                    data-test-subj="sian-manual-origin-code" />
                </EuiFormRow>
                <EuiFormRow fullWidth label={t('sian.manual.origin_specific')} helpText={t('sian.manual.origin_specific_help')} isInvalid={invalid('origin_specific')}>
                  <EuiFieldText fullWidth maxLength={ORIGIN_SPECIFIC_MAX} value={form.origin_specific} onChange={(event) => set('origin_specific')(event.target.value)}
                    data-test-subj="sian-manual-origin-specific" />
                </EuiFormRow>
              </>
            )}
            <EuiFormRow fullWidth hasEmptyLabelSpace={false}>
              <EuiSwitch label={t('sian.organic')} checked={form.is_organic} onChange={(event) => set('is_organic')(event.target.checked)} data-test-subj="sian-manual-organic" />
            </EuiFormRow>
            <EuiFormRow fullWidth label={t('sian.fields.notes')} isInvalid={invalid('notes')}
              helpText={`${form.code === 'Z' ? t('sian.manual.notes_required') : ''} ${t('sian.no_personal_data')}`.trim()}>
              <EuiTextArea fullWidth rows={2} maxLength={NOTES_MAX} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="sian-manual-notes" />
            </EuiFormRow>
          </>
        )}
        <EuiFormRow fullWidth label={t('sian.manual.number')} helpText={t('sian.manual.number_help')} isInvalid={invalid('sian_operation_number')}>
          <EuiFieldText fullWidth maxLength={40} value={withoutFact ? form.sian_operation_number : number}
            onChange={(event) => (withoutFact ? set('sian_operation_number')(event.target.value) : setNumber(event.target.value))} data-test-subj="sian-manual-number" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.manual.date')} isInvalid={invalid('operation_date')}>
          <EuiFieldText fullWidth type="date" max={today} value={withoutFact ? form.operation_date : date}
            onChange={(event) => (withoutFact ? set('operation_date')(event.target.value) : setDate(event.target.value))} data-test-subj="sian-manual-date" />
        </EuiFormRow>
        <EuiFormRow fullWidth label={t('sian.reason')} helpText={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}>
          <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={withoutFact ? form.reason : reason}
            onChange={(event) => (withoutFact ? set('reason')(event.target.value) : setReason(event.target.value))} data-test-subj="sian-manual-reason" />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" iconType="error" title={error} data-test-subj="sian-manual-error" />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj="sian-manual-cancel">{t('sian.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill isLoading={busy} isDisabled={busy || !valid} onClick={save} data-test-subj="sian-manual-save">{t('sian.manual.save')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
