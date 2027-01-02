import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Group, List, Modal, NativeSelect, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core'
import useStockTanks from '../stock/useStockTanks'
import { ApiError, apiFetch } from '../../lib/api'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmationNotice, CustomerPicker, DateField, DecimalInput, ErrorAlert, Notice, useConfirmation } from '../../ui'
import { CheckInfo, checkDetail, checkLabel } from './SianChecks'
import SianFactPicker from './SianFactPicker'
import {
  CHANGE_CODES, CLASSIFICATION_TARGETS, CLASSIFY_CODES, DEADLINE_REASON_CODES, MANUAL_CODES, NOTES_MAX, ORIGIN_CODES, PENDING, REASON_MAX,
  REASON_MIN, THIRD_PARTY_MANUAL_CODES, categoryCodes, categoryText, errorField, loadPolicy, parseDecimalInput, paths, reasonState, sianErrorText,
  tankText, sourceKeyText, useIdempotentSend, withOrigin,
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

// What a refusal of the server asks: the warnings to acknowledge (409 confirmation_required, the
// deadline of a registration past its term), the blocks that refuse the line (409 check_failed).
const warningsOf = (error) => (error instanceof ApiError && error.code === 'confirmation_required' && Array.isArray(error.data?.warnings)
  ? error.data.warnings.filter((warning) => warning?.code) : null)
const blocksOf = (error) => (error instanceof ApiError && error.code === 'check_failed' && Array.isArray(error.data?.checks)
  ? error.data.checks.filter((result) => result?.code) : [])

// "Registrata a mano": a registration already entered by hand on the SIAN portal.
// - On a fact (`mode` fact): the same source key with its SIAN operation number, its date (not in
//   the future) and a reason; the line becomes `accepted` with `manual_entry`, or with four eyes
//   `awaiting_second` until another user confirms it. The fact is given (`sourceKey`, shown as
//   `sourceLabel`) or, with `chooseFact`, searched among the facts without a line (the key goes
//   with the request, never typed), its day the date until the user changes it.
// - Without a fact (`mode` without_fact, `allowWithoutFact`): a classification or a change of
//   category done on the portal, or the generic Z, by its code among the policy's `manual_codes`,
//   with the tank, the customer (T10, T11; none for the mill's O0, O1), the kg, the categories at
//   the start and at the end, the notes (mandatory for Z) and the origin.
// POST /sian/operations/manual/ (policy sian_confirm_roles, Idempotency-Key); `onDone(line)` after
// the 201. A 409 confirmation_required shows its warnings (`sian-manual-ack-<code>`) and, for the
// deadline, the reason of the delay with a code the user chooses (`sian-manual-deadline-code`,
// `sian-manual-deadline-text`): "Registra" sends them again with `acknowledge` and
// `deadline_reason` once armed, never before. A 409 check_failed lists its blocks
// (`sian-manual-check-<code>`); any change asks again. The entry waits for another user
// (`sian-manual-four-eyes`) with the policy's four eyes, on a line already `awaitingSecond`, or
// on a revision of a registration sent (`sentBefore`) with the four eyes on revisions; without a
// `policy` (the reconciliation) it reads the SIAN policy itself.
export default function SianManualModal({
  sourceKey = '', sourceLabel = '', operationDate = '', chooseFact = false, allowWithoutFact = false, initialMode = 'fact', policy: givenPolicy = null,
  awaitingSecond = false, sentBefore = false, onDone, onCancel,
}) {
  const { t, i18n } = useTranslation()
  const today = millToday()
  const [readPolicy, setReadPolicy] = useState(null)
  const [policyError, setPolicyError] = useState(null)
  const policy = givenPolicy ?? readPolicy
  const [mode, setMode] = useState(allowWithoutFact ? initialMode : 'fact')
  const [key, setKey] = useState(sourceKey)
  const [picked, setPicked] = useState(null)
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(operationDate && operationDate <= today ? operationDate : today)
  const [dateEdited, setDateEdited] = useState(false)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState(() => emptyForm(policy, today))
  const [error, setError] = useState('')
  const [field, setField] = useState(null)
  const [busy, setBusy] = useState(false)
  const [warnings, setWarnings] = useState(null)
  const [acknowledged, setAcknowledged] = useState(() => new Set())
  // no default: the malfunction attested by AGEA excludes the liability, the user says it
  const [deadlineCode, setDeadlineCode] = useState('')
  const [deadlineText, setDeadlineText] = useState('')
  // the server asked the reason of the delay again, until the text is valid
  const [reasonAsked, setReasonAsked] = useState(false)
  const [blocks, setBlocks] = useState([])
  const confirmation = useConfirmation(warnings)
  const readsPolicy = !givenPolicy
  useEffect(() => {
    if (!readsPolicy) return undefined
    const controller = new AbortController()
    loadPolicy(controller.signal).then(setReadPolicy).catch((err) => {
      if (err?.name !== 'AbortError') setPolicyError(err)
    })
    return () => controller.abort()
  }, [readsPolicy])
  const sender = useIdempotentSend()
  const { active: tanks, error: tanksError } = useStockTanks({ enabled: mode === 'without_fact' })
  const withoutFact = mode === 'without_fact'
  const codes = useMemo(() => (Array.isArray(policy?.manual_codes) && policy.manual_codes.length > 0 ? policy.manual_codes : MANUAL_CODES), [policy])
  // a change of what is recorded is a new question for the server
  const edited = () => {
    setField(null)
    setError('')
    setWarnings(null)
    setAcknowledged(new Set())
    setReasonAsked(false)
    setBlocks([])
  }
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
    edited()
  }
  const setFact = (setter) => (value) => {
    setter(value)
    edited()
  }

  const factBody = { source_key: key.trim(), sian_operation_number: number.trim(), operation_date: date, reason: reason.trim() }
  const factValid = key.trim() && number.trim() && number.trim().length <= 40 && date && date <= today && reasonState(reason) === 'ok'
  const body = withoutFact ? manualBody(form, policy) : (factValid ? factBody : null)
  const valid = Boolean(body) && (!withoutFact || form.operation_date <= today)
  const deadline = warnings?.find((warning) => warning.code === 'deadline') ?? null
  const reasonCodes = Array.isArray(deadline?.reason_codes) && deadline.reason_codes.length > 0 ? deadline.reason_codes : DEADLINE_REASON_CODES
  const confirmed = !warnings || (confirmation.armed && warnings.every((warning) => acknowledged.has(warning.code))
    && (!deadline || (reasonCodes.includes(deadlineCode) && reasonState(deadlineText) === 'ok')))
  // a fact whose registration the SIAN holds cancelled is registered again as a revision
  const revision = sentBefore || (chooseFact && picked?.reason === 'cancelled_at_sian')
  const fourEyes = Boolean(policy?.sian_four_eyes) || awaitingSecond || (Boolean(policy?.sian_rettifica_four_eyes) && revision)
  const third = THIRD_PARTY_MANUAL_CODES.includes(form.code)
  const change = CHANGE_CODES.includes(form.code)
  const origin = withOrigin(form.category, policy) || (change && withOrigin(form.category_end, policy))

  const pick = (fact) => {
    setPicked(fact)
    setKey(fact.source_key)
    if (!dateEdited && fact.occurred_at) setDate(fact.occurred_at <= today ? fact.occurred_at : today)
    edited()
  }

  const changeDeadlineText = (value) => {
    setDeadlineText(value)
    if (reasonState(value) === 'ok') setReasonAsked(false)
  }

  const toggle = (code) => (event) => {
    const checked = event.currentTarget.checked
    setAcknowledged((previous) => {
      const next = new Set(previous)
      if (checked) next.add(code)
      else next.delete(code)
      return next
    })
  }

  const save = async () => {
    if (busy || !valid || !confirmed) {
      if (!valid) setError(t(withoutFact ? 'sian.manual.invalid_without_fact' : 'sian.manual.invalid', { min: REASON_MIN, max: REASON_MAX }))
      return
    }
    setBusy(true)
    setError('')
    setField(null)
    setBlocks([])
    const acknowledge = warnings ? [...new Set(warnings.map((warning) => warning.code))].sort() : []
    const sent = {
      ...body,
      ...(warnings ? { acknowledge } : {}),
      ...(deadline ? { deadline_reason: { code: deadlineCode, text: deadlineText.trim() } } : {}),
    }
    const name = withoutFact
      ? `manual:${body.code}:${body.sian_operation_number}:${body.operation_date}:${body.tank_id}:${body.customer_id}:${body.oil_kg}:${acknowledge.join(',')}`
      : `manual:${body.source_key}:${body.sian_operation_number}:${body.operation_date}:${acknowledge.join(',')}`
    try {
      const line = await sender.send(name, (idempotencyKey) => apiFetch(paths.manual, { method: 'POST', body: sent, idempotencyKey }))
      onDone?.(line)
    } catch (err) {
      const asked = warningsOf(err)
      if (asked) {
        confirmation.ask(() => {
          setWarnings(asked)
          setAcknowledged((previous) => new Set([...previous].filter((code) => asked.some((warning) => warning.code === code))))
        })
        // acknowledged without a valid reason of the delay: the reason is asked again
        setReasonAsked(asked.some((warning) => warning.reason_required))
      } else {
        setWarnings(null)
        setAcknowledged(new Set())
        setReasonAsked(false)
        setBlocks(blocksOf(err))
        setField(errorField(err))
        setError(sianErrorText(err, 'sian.manual.failed'))
      }
    } finally {
      setBusy(false)
    }
  }

  const invalid = (name) => field === name
  const categoryOptionsFor = (only) => categoryCodes(policy, only).map((code) => ({ value: code, label: categoryText(code, policy, t) }))
  const tankOptions = [{ value: '', label: '—' }, ...tanks.map((tank) => ({ value: String(tank.id), label: tankText(tank) }))]
  const onText = (name) => (event) => set(name)(event.currentTarget.value)
  const fieldError = (name) => (invalid(name) ? true : undefined)
  const blockText = (result) => [checkLabel(t, result.code), checkDetail(t, result) || (i18n.language?.startsWith('it') ? result.message : '')]
    .filter(Boolean).join(': ')

  return (
    <Modal opened onClose={onCancel} size={640} title={t('sian.manual.title')} attributes={{ content: { 'data-test-subj': 'sian-manual-modal' } }}>
      <Stack gap="sm">
        <Text size="sm">{t(withoutFact ? 'sian.manual.description_without_fact' : 'sian.manual.description')}</Text>
        {allowWithoutFact && (
          <Group role="group" gap="xs" aria-label={t('sian.manual.mode')} data-test-subj="sian-manual-mode">
            {['without_fact', 'fact'].map((value) => (
              <Button key={value} variant={mode === value ? 'light' : 'default'} aria-pressed={mode === value}
                onClick={() => { setMode(value); edited() }} data-test-subj={`sian-manual-mode-${value}`}>
                {t(`sian.manual.modes.${value}`)}
              </Button>
            ))}
          </Group>
        )}
        {/* the fact in words; the key goes with the request */}
        {!withoutFact && !chooseFact && (
          <TextInput label={t('sian.manual.source_key')} value={sourceLabel || sourceKeyText(t, key)} readOnly data-test-subj="sian-manual-source" />
        )}
        {!withoutFact && chooseFact && (
          <SianFactPicker value={picked} onChange={pick} error={fieldError('source_key')} data-test-subj="sian-manual-source-key" />
        )}
        {withoutFact && (
          <>
            <NativeSelect label={t('sian.manual.code')} description={t(`sian.manual.code_help.${form.code}`, { defaultValue: '' }) || undefined} error={fieldError('code')}
              value={form.code} onChange={onText('code')}
              data={codes.map((code) => ({ value: code, label: t(`sian.manual.codes.${code}`, { defaultValue: code }) }))} data-test-subj="sian-manual-code" />
            <NativeSelect label={t('sian.fields.tank')} value={form.tank_id} onChange={onText('tank_id')} data={tankOptions}
              error={tanksError ? sianErrorText(tanksError, 'sian.tanks_load_failed') : fieldError('tank_id')}
              description={form.code === 'Z' ? t('sian.manual.tank_optional') : undefined} data-test-subj="sian-manual-tank" />
            {(third || form.code === 'Z') && (
              <CustomerPicker label={t('sian.fields.subject')} error={fieldError('customer_id')}
                description={third ? t('sian.manual.customer_help') : t('sian.manual.customer_optional')}
                value={form.customer_id} onChange={(value) => set('customer_id')(value ? String(value) : '')} data-test-subj="sian-manual-customer" />
            )}
            {!third && form.code !== 'Z' && <Text size="xs" c="dimmed" data-test-subj="sian-manual-mill">{t('sian.manual.mill_subject')}</Text>}
            <DecimalInput label={t('sian.fields.oil_kg')} description={t('sian.manual.kg_help')} unit="kg"
              error={invalid('oil_kg') || (form.oil_kg !== '' && parseDecimalInput(form.oil_kg, 2) === undefined) ? true : undefined}
              value={form.oil_kg} onChange={set('oil_kg')} data-test-subj="sian-manual-kg" />
            <NativeSelect label={t('sian.fields.category')} error={fieldError('category')} value={form.category} onChange={onText('category')}
              data={categoryOptionsFor(CLASSIFY_CODES.includes(form.code) ? [PENDING] : change ? CLASSIFICATION_TARGETS : null)}
              data-test-subj="sian-manual-category" />
            {change && (
              <NativeSelect label={t('sian.fields.category_end')} error={fieldError('category_end')} value={form.category_end} onChange={onText('category_end')}
                data={categoryOptionsFor(CLASSIFICATION_TARGETS)} data-test-subj="sian-manual-category-end" />
            )}
            {origin && (
              <>
                <NativeSelect label={t('sian.manual.origin_code')} error={fieldError('origin_code')} value={form.origin_code} onChange={onText('origin_code')}
                  data={(policy?.origin_codes ?? ORIGIN_CODES).map((code) => ({ value: code, label: t('sian.origin_code', { code }) }))}
                  data-test-subj="sian-manual-origin-code" />
                <TextInput label={t('sian.manual.origin_specific')} description={t('sian.manual.origin_specific_help')} error={fieldError('origin_specific')}
                  maxLength={ORIGIN_SPECIFIC_MAX} value={form.origin_specific} onChange={onText('origin_specific')} data-test-subj="sian-manual-origin-specific" />
              </>
            )}
            <Switch label={t('sian.organic')} checked={form.is_organic} onChange={(event) => set('is_organic')(event.currentTarget.checked)} data-test-subj="sian-manual-organic" />
            <Textarea label={t('sian.fields.notes')} error={fieldError('notes')} autosize minRows={2} maxLength={NOTES_MAX}
              description={`${form.code === 'Z' ? t('sian.manual.notes_required') : ''} ${t('sian.no_personal_data')}`.trim()}
              value={form.notes} onChange={onText('notes')} data-test-subj="sian-manual-notes" />
          </>
        )}
        <TextInput label={t('sian.manual.number')} description={t('sian.manual.number_help')} error={fieldError('sian_operation_number')} maxLength={40}
          value={withoutFact ? form.sian_operation_number : number}
          onChange={(event) => (withoutFact ? set('sian_operation_number') : setFact(setNumber))(event.currentTarget.value)} data-test-subj="sian-manual-number" />
        <DateField label={t('sian.manual.date')} error={fieldError('operation_date')} max={today} value={withoutFact ? form.operation_date : date}
          onChange={(value) => {
            if (withoutFact) set('operation_date')(value)
            else {
              setDateEdited(true)
              setFact(setDate)(value)
            }
          }} data-test-subj="sian-manual-date" />
        <Textarea label={t('sian.reason')} description={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
          autosize minRows={2} maxLength={REASON_MAX} value={withoutFact ? form.reason : reason}
          onChange={(event) => (withoutFact ? set('reason') : setFact(setReason))(event.currentTarget.value)} data-test-subj="sian-manual-reason" />
        {fourEyes && <Text size="xs" c="dimmed" data-test-subj="sian-manual-four-eyes">{t('sian.manual.four_eyes')}</Text>}
        <ErrorAlert error={policyError && sianErrorText(policyError, 'sian.policy.load_failed')} data-test-subj="sian-manual-policy-error" />
        {warnings && (
          <ConfirmationNotice confirmation={confirmation} label={t('sian.confirm.warnings_title')} data-test-subj="sian-manual-confirmation">
            <Notice tone="warning" title={t('sian.confirm.warnings_title')} data-test-subj="sian-manual-warnings">
              <Stack gap="sm">
                <Text size="sm">{t('sian.manual.warnings_help')}</Text>
                {warnings.map((warning) => (
                  <Group key={warning.code} gap={4} wrap="nowrap" align="flex-start">
                    <Checkbox checked={acknowledged.has(warning.code)} onChange={toggle(warning.code)} label={checkLabel(t, warning.code)}
                      description={checkDetail(t, warning) || undefined} data-test-subj={`sian-manual-ack-${warning.code}`} />
                    <CheckInfo code={warning.code} />
                  </Group>
                ))}
                {deadline && (
                  <>
                    <NativeSelect label={t('sian.confirm.deadline_code')} value={deadlineCode} onChange={(event) => setDeadlineCode(event.currentTarget.value)}
                      data={[{ value: '', label: t('sian.confirm.deadline_code_choose') },
                        ...reasonCodes.map((code) => ({ value: code, label: t(`sian.deadline_reasons.${code}`, { defaultValue: code }) }))]}
                      data-test-subj="sian-manual-deadline-code" />
                    <Textarea label={t('sian.confirm.deadline_text')} autosize minRows={2} maxLength={REASON_MAX}
                      description={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
                      error={reasonAsked ? t('sian.confirm.deadline_reason_required', { min: REASON_MIN, max: REASON_MAX })
                        : deadlineText.length > 0 && reasonState(deadlineText) !== 'ok'}
                      value={deadlineText} onChange={(event) => changeDeadlineText(event.currentTarget.value)} data-test-subj="sian-manual-deadline-text" />
                  </>
                )}
              </Stack>
            </Notice>
          </ConfirmationNotice>
        )}
        <ErrorAlert error={error} data-test-subj="sian-manual-error">
          {blocks.length > 0 && (
            <List size="sm" data-test-subj="sian-manual-checks">
              {blocks.map((result) => <List.Item key={result.code} data-test-subj={`sian-manual-check-${result.code}`}>{blockText(result)}</List.Item>)}
            </List>
          )}
        </ErrorAlert>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onCancel} data-test-subj="sian-manual-cancel">{t('sian.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} disabled={busy || !valid || !confirmed} onClick={save} data-test-subj="sian-manual-save">
              {t(warnings ? 'sian.manual.save_acknowledged' : 'sian.manual.save')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
