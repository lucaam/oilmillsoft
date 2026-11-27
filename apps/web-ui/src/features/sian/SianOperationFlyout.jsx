import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiHorizontalRule,
  EuiModal,
  EuiModalBody,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiRadioGroup,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ChecksList } from './SianChecks'
import SianConfirmModal from './SianConfirmModal'
import SianDopSection, { dopFormOf, dopValue, invalidDopField } from './SianDopSection'
import SianManualModal from './SianManualModal'
import { DueBadge, StatusBadges } from './SianOperationsTable'
import SianReasonModal from './SianReasonModal'
import SianSubjectCodeField from './SianSubjectCodeField'
import {
  DOCUMENT_TYPES, DOP_FIELD_NAMES, NOTES_MAX, REASON_MAX, REASON_MIN, RETTIFICA_ACTIONS, categoryCodes, categoryText, codeLabel, documentLabel,
  errorField, kgText, litersText, paths, reasonState, sianErrorText, subjectLabel, tankText, useIdempotentSend,
} from './sianApi'

const NO_FIELDS = new Set()
// the sides of a declassification key (declass:<out id>:src | dst:<owner> | bio:<owner>)
const DECLASS_SIDES = ['src', 'dst', 'bio']
const FORM_FIELDS = ['document_type', 'document_number', 'document_date', 'notes', 'category', 'category_end', 'code', 'operation_date',
  'cold_extraction', 'first_cold_pressing', ...DOP_FIELD_NAMES]

const formOf = (line) => ({
  document_type: line.document_type ?? '',
  document_number: line.document_number ?? '',
  document_date: line.document_date ?? '',
  notes: line.notes ?? '',
  category: line.category ?? '',
  category_end: line.category_end ?? '',
  code: line.code?.code ?? '',
  operation_date: line.operation_date ?? '',
  cold_extraction: Boolean(line.cold_extraction),
  first_cold_pressing: Boolean(line.first_cold_pressing),
  ...dopFormOf(line),
})

// The PATCH body of what changed in the form (only the editable fields), with the reason: the
// DOP/IGP fields by their names (null clears a date, a time, the vintage, the capacity).
export function patchBody(line, form, reason) {
  const before = formOf(line)
  const editable = new Set(line.editable_fields ?? [])
  const body = {}
  for (const field of FORM_FIELDS) {
    if (!editable.has(field) || form[field] === undefined || form[field] === before[field]) continue
    if (DOP_FIELD_NAMES.includes(field)) body[field] = dopValue(field, form[field])
    else body[field] = field === 'document_date' ? (form.document_date || null) : form[field]
  }
  if (Object.keys(body).length === 0) return null
  return { ...body, reason: reason.trim() }
}

// The origin of a line, at the start or at the end of the operation (`_end`): the macro-area, the
// "origine specifica", the certification and the organic flag.
function originText(t, line, end = false) {
  const suffix = end ? '_end' : ''
  const code = line[`origin_code${suffix}`]
  const organic = line[`is_organic${suffix}`]
  return [code ? t('sian.origin_code', { code }) : '', line[`origin_specific${suffix}`], end ? '' : line.certification,
    organic ? t('sian.organic') : ''].filter(Boolean).join(' · ')
}

const auditLabel = (t, eventType) => t(`audit.types.${String(eventType).replace(/\./g, '_')}`, { defaultValue: eventType })

// The flyout of a SIAN line (`sian-op-flyout`, §9.5): the derived fields read-only with the link
// to their source (they change only at the source: the oil correction, a reversal, the lot, the
// DDT); the editable fields of a draft (`sian-op-document-type`, `-number`, `-date`,
// `sian-op-notes`, `sian-op-category`, `sian-op-code`, `sian-op-date`, the cold flags) saved with a
// reason (`sian-op-reason`, `sian-op-save`: PATCH, STAFF); the checks with their explanation and the
// fix (`sian-set-subject-code`, `sian-use-suggested-code`); the revisions (`sian-op-revisions`)
// and the history; the actions of the policy sian_confirm_roles (`sian-op-confirm`,
// `sian-op-unconfirm`, `sian-op-discard`, `sian-op-rettifica`, `sian-op-manual`). No undo: a
// confirmation is withdrawn, a line sent is corrected with a revision.
// Fix round of wave F: the category at the end (`sian-op-category-end`) where the line lists it in
// editable_fields, the values at the end of a transfer or a change (`sian-op-origin-end`), the
// DOP/IGP section (SianDopSection), the revision the line takes now (rettifica_actions: an update
// while the fact is there, a cancellation once it is gone), the sources declass (src, dst, bio:
// the organic oil that lost its qualification, a line whose code the office chooses),
// classification and manual, the TL2 labelling of a TL1 lot (a run source with `labelling`).
// The confirmation gets the line as it was when it opened: the flyout's reloads on
// `sian.updated` never re-run its checks.
// Props: { operationId, user, policy?, codes, onClose, onChanged(), onOpenOperation(id),
//          onShowSubmission(id) }
export default function SianOperationFlyout({ operationId, user, policy, codes = [], onClose, onChanged, onOpenOperation, onShowSubmission }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [line, setLine] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(null)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [errorOn, setErrorOn] = useState(null)
  const [saved, setSaved] = useState(false)
  const [stale, setStale] = useState(false)
  const [checking, setChecking] = useState(false)
  const [modal, setModal] = useState(null) // confirm | unconfirm | discard | rettifica | manual | subject
  // the line the confirmation opened with: a reload of the flyout (sian.updated) never re-runs its checks
  const [confirmLines, setConfirmLines] = useState(null)
  const [rettificaAction, setRettificaAction] = useState('update')
  const [actionNotice, setActionNotice] = useState('')
  const sender = useIdempotentSend()
  const savingRef = useRef(false)
  const lineRef = useRef(null)
  const dirtyRef = useRef(false)

  const canEdit = can(user, 'sian.edit')
  const canConfirm = can(user, 'sian.confirm')

  const load = useCallback(async (signal) => {
    try {
      const data = await apiFetch(paths.operation(operationId), { signal })
      const previous = lineRef.current
      lineRef.current = data
      setLine(data)
      setLoadError('')
      if (!previous || previous.id !== data.id || !dirtyRef.current) {
        setForm(formOf(data))
        dirtyRef.current = false
        setStale(false)
      } else if (previous.updated_at !== data.updated_at) {
        // someone changed the line while this form had changes: say so, never overwrite them
        setStale(true)
      }
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLoadError(sianErrorText(err, 'sian.flyout.load_failed'))
    }
  }, [operationId])

  useEffect(() => {
    const controller = new AbortController()
    lineRef.current = null
    dirtyRef.current = false
    setLine(null)
    setForm(null)
    setReason('')
    setSaved(false)
    setSaveError('')
    setActionNotice('')
    load(controller.signal)
    return () => controller.abort()
  }, [load])
  useEffect(() => onDataChanged(['sian.', 'stock.', 'bottling.'], () => load()), [load])

  const set = (field) => (value) => {
    dirtyRef.current = true
    setForm((previous) => ({ ...previous, [field]: value }))
    setSaved(false)
    setSaveError('')
    setErrorOn(null)
  }

  const editable = useMemo(() => new Set(line?.status === 'draft' && line?.actions?.includes('edit') && canEdit ? line.editable_fields ?? [] : []), [line, canEdit])
  const body = line && form ? patchBody({ ...line, editable_fields: [...editable] }, form, reason) : null
  const reasonOk = reasonState(reason) === 'ok'

  const save = async (event) => {
    event?.preventDefault?.()
    if (savingRef.current || !body) return
    const wrongDop = invalidDopField(form, DOP_FIELD_NAMES.filter((name) => name in body))
    if (wrongDop) {
      setSaveError(t('sian.flyout.dop_invalid', { field: t(`sian.fields.dop.${wrongDop}`) }))
      setErrorOn(wrongDop)
      return
    }
    if (!reasonOk) {
      setSaveError(t('sian.reason_invalid', { min: REASON_MIN, max: REASON_MAX }))
      setErrorOn('reason')
      return
    }
    savingRef.current = true
    setSaving(true)
    setSaveError('')
    setErrorOn(null)
    try {
      const data = await apiFetch(paths.operation(line.id), { method: 'PATCH', body })
      lineRef.current = data
      setLine(data)
      setForm(formOf(data))
      dirtyRef.current = false
      setStale(false)
      setReason('')
      setSaved(true)
      onChanged?.()
    } catch (err) {
      setErrorOn(errorField(err))
      setSaveError(sianErrorText(err, 'sian.flyout.save_failed'))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const runCheck = async () => {
    if (checking) return
    setChecking(true)
    setActionNotice('')
    try {
      await apiFetch(paths.check, { method: 'POST', body: { ids: [line.id] } })
      await load()
      onChanged?.()
    } catch (err) {
      setActionNotice(sianErrorText(err, 'sian.check_failed'))
    } finally {
      setChecking(false)
    }
  }

  // unconfirm, discard, rettifica: a reason, the Idempotency-Key, then the line (or its new revision)
  const lineAction = (name) => async ({ reason: text }) => {
    const extra = name === 'rettifica' ? { action: rettificaAction } : {}
    const path = { unconfirm: paths.unconfirm, discard: paths.discard, rettifica: paths.rettifica }[name](line.id)
    let data
    try {
      data = await sender.send(`${name}:${line.id}:${rettificaAction}`, (idempotencyKey) => apiFetch(path, {
        method: 'POST', body: { reason: text, ...extra }, idempotencyKey,
      }))
    } catch (err) {
      throw new Error(sianErrorText(err, `sian.flyout.${name}_failed`))
    }
    setModal(null)
    setActionNotice(t(`sian.flyout.${name}_done`))
    onChanged?.()
    if (name === 'rettifica' && data?.id && data.id !== line.id) onOpenOperation?.(data.id)
    else load()
  }

  const onCheckAction = (name, result) => {
    if (name === 'subject_code') setModal('subject')
    if (name === 'suggested_code' && result?.suggested_code) set('code')(result.suggested_code)
    if (name === 'tank') navigate('/tanks')
  }

  const codeOptions = useMemo(() => {
    const unique = [...new Map(codes.map((code) => [code.code, code])).values()]
    return [{ value: '', text: '—' }, ...unique.map((code) => ({ value: code.code, text: `${code.code} · ${code.description}` }))]
  }, [codes])

  const sourceText = (source) => {
    if (!source) return '—'
    switch (source.kind) {
      case 'batch': return t('sian.source.batch', { id: source.batch_id, mode: source.mode, number: line?.ticket?.queue_number ?? '—', campaign: line?.ticket?.campaign ?? '' })
      case 'movement': return t('sian.source.movement', { id: source.movement_id, kind: t(`stock.kinds.${source.movement_kind}`, { defaultValue: source.movement_kind ?? '' }) })
      case 'mix': return t('sian.source.mix', { id: source.movement_id })
      // the TL2 of a TL1 lot (run:<id>:TL2) is its labelling
      case 'run': return t(source.labelling ? 'sian.source.run_labelling' : 'sian.source.run', { id: source.bottling_run_id, lot: source.lot_code ?? '—' })
      case 'ddt': return t('sian.source.ddt', { id: source.delivery_note_id, run: source.bottling_run_id })
      case 'settlement': return t('sian.source.settlement', { id: source.settlement_id ?? '—' })
      // a transfer that mixes DOP/IGP oil (src: the oil moved, dst: the oil in the destination) or
      // that makes organic oil lose its qualification (bio, a line whose code the office chooses)
      case 'declass': return t(`sian.source.declass_${DECLASS_SIDES.includes(source.side) ? source.side : 'dst'}`, { id: source.movement_id })
      case 'classification': return t('sian.source.classification', { id: source.classification_id })
      case 'manual': return t('sian.source.manual')
      default: return t('sian.source.unknown')
    }
  }
  const sourcePath = (source) => {
    if (!source) return null
    if (source.kind === 'movement' || source.kind === 'mix' || source.kind === 'declass') return '/tanks'
    if (source.kind === 'run' || source.kind === 'ddt') return '/bottling'
    // the classifications of the tank, in the registry
    if (source.kind === 'classification') return `/sian_registry?${new URLSearchParams({ tab: 'classifications', ...(source.tank_id ? { tank_id: String(source.tank_id) } : {}) })}`
    return null
  }

  const derived = line ? [
    { title: t('sian.fields.operation_date'), description: line.operation_date ?? '—' },
    { title: t('sian.fields.due_date'), description: <DueBadge line={line} /> },
    { title: t('sian.fields.campaign'), description: line.campaign?.label ?? '—' },
    { title: t('sian.fields.subject'), description: <span data-test-subj="sian-op-subject">{subjectLabel(line, t)}{line.is_third_party ? ` · ${t('sian.third_party')}` : ''}</span> },
    // WH-P: the "committente" of a triangulation of the own account (guida v6 p. 83): its customer
    // number ({id, customer_number}, never a name), else its id (a backend that sends only that)
    ...(line.principal_customer?.customer_number || line.principal_customer_id || line.principal_customer?.id ? [{
      title: t('sian.fields.principal_customer'),
      description: (
        <span data-test-subj="sian-op-principal-customer">
          {line.principal_customer?.customer_number
            ? t('sian.principal_customer_number', { number: line.principal_customer.customer_number })
            : t('sian.principal_customer_id', { id: line.principal_customer_id ?? line.principal_customer?.id })}
        </span>
      ),
    }] : []),
    { title: t('sian.fields.tank'), description: [tankText(line.tank), tankText(line.tank_to)].filter(Boolean).join(' → ') || '—' },
    { title: t('sian.fields.lot'), description: line.lot?.lot_code ?? '—' },
    { title: t('sian.fields.delivery_note'), description: line.delivery_note ? `${line.delivery_note.number}/${line.delivery_note.year} · ${line.delivery_note.issued_on ?? ''}` : '—' },
    { title: t('sian.fields.olives_kg'), description: kgText(line.olives_kg) },
    { title: t('sian.fields.oil_kg'), description: <span data-test-subj="sian-op-oil-kg">{kgText(line.oil_kg)}</span> },
    // wave G (WG-S): the pomace of the G*/TG* lines
    ...(line.is_pomace ? [{ title: t('sian.fields.pomace_kg'), description: <span data-test-subj="sian-op-pomace-kg">{kgText(line.pomace_kg)}</span> }] : []),
    { title: t('sian.fields.oil_liters'), description: litersText(line.oil_liters) },
    { title: t('sian.fields.category'), description: <span data-test-subj="sian-op-category-value">{categoryText(line.category, policy, t)}</span> },
    ...(line.category_end ? [{ title: t('sian.fields.category_end'), description: <span data-test-subj="sian-op-category-end-value">{categoryText(line.category_end, policy, t)}</span> }] : []),
    { title: t('sian.fields.origin'), description: originText(t, line) || '—' },
    // the values at the end of a transfer or a change (fix round M9)
    ...(line.origin_code_end || line.origin_specific_end || (line.is_organic_end !== null && line.is_organic_end !== undefined)
      ? [{ title: t('sian.fields.origin_end'), description: <span data-test-subj="sian-op-origin-end">{originText(t, line, true) || (line.is_organic_end === false ? t('sian.conventional') : '—')}</span> }]
      : []),
    { title: t('sian.fields.document'), description: documentLabel(line, t) },
    ...(line.notes ? [{ title: t('sian.fields.notes'), description: line.notes }] : []),
    { title: t('sian.fields.registration_seq'), description: line.registration_seq ?? '—' },
    { title: t('sian.fields.confirmed'), description: line.confirmed_by ? `${line.confirmed_by} · ${formatDateTime(line.confirmed_at)}` : '—' },
    ...(line.second_confirmed_by ? [{ title: t('sian.fields.second_confirmed'), description: `${line.second_confirmed_by} · ${formatDateTime(line.second_confirmed_at)}` }] : []),
    { title: t('sian.fields.submission'), description: line.submission ? t('sian.submission_ref', { id: line.submission.id, status: t(`sian.submission_statuses.${line.submission.status}`) }) : '—' },
    { title: t('sian.fields.sian_number'), description: <span data-test-subj="sian-op-sian-number">{line.sian_operation_number || '—'}</span> },
    ...(line.outcome_message ? [{ title: t('sian.fields.outcome_message'), description: line.outcome_message }] : []),
  ] : []

  const actions = line?.actions ?? []
  const today = millToday()
  const dateBounds = line?.date_bounds ?? null

  // the categories of the vocabulary (the policy's, with the guide's labels), the current one kept
  // when it is not among them
  const categorySelect = (current) => {
    const codes = categoryCodes(policy)
    return [
      ...(current && !codes.includes(current) ? [{ value: current, text: current }] : []),
      ...(current ? [] : [{ value: '', text: '—' }]),
      ...codes.map((value) => ({ value, text: categoryText(value, policy, t) })),
    ]
  }
  // the revisions the line takes now (detail's rettifica_actions): an update while the fact is in
  // the system, a cancellation once it is gone (a cancel of a fact still there is 409 source_present)
  const rettificaActions = Array.isArray(line?.rettifica_actions) && line.rettifica_actions.length > 0
    ? RETTIFICA_ACTIONS.filter((value) => line.rettifica_actions.includes(value))
    : RETTIFICA_ACTIONS

  const field = (name, label, control, help) => (editable.has(name) ? (
    <EuiFormRow fullWidth label={label} helpText={help} isInvalid={errorOn === name} error={errorOn === name ? saveError : undefined}>{control}</EuiFormRow>
  ) : null)

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="sian-op-title" data-test-subj="sian-op-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s">
          <h2 id="sian-op-title">{line ? `${codeLabel(line)} · ${subjectLabel(line, t)}` : t('sian.flyout.title')}</h2>
        </EuiTitle>
        {line && (
          <>
            <EuiSpacer size="xs" />
            <EuiText size="xs" color="subdued"><p>{line.code?.description ?? t('sian.needs_code_hint')} · #{line.id} · {line.source_key}</p></EuiText>
            <EuiSpacer size="xs" />
            <StatusBadges line={line} />
          </>
        )}
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {loadError && (
          <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="sian-op-load-error">
            <EuiButton size="s" color="danger" onClick={() => load()} data-test-subj="sian-op-retry">{t('sian.retry')}</EuiButton>
          </EuiCallOut>
        )}
        {!line && !loadError && <EuiSkeletonText lines={8} data-test-subj="sian-op-loading" />}
        {line && (
          <>
            {actionNotice && (
              <><EuiCallOut size="s" color="success" iconType="check" title={actionNotice} data-test-subj="sian-op-notice" /><EuiSpacer size="s" /></>
            )}
            {line.needs_review && (
              <><EuiCallOut size="s" color="warning" iconType="eye" title={t('sian.flyout.needs_review')} data-test-subj="sian-op-needs-review" /><EuiSpacer size="s" /></>
            )}
            {line.status === 'awaiting_second' && (
              <>
                <EuiCallOut size="s" color="warning" iconType="users" data-test-subj="sian-op-awaiting"
                  title={line.confirmed_by && line.confirmed_by === user?.username ? t('sian.flyout.awaiting_you', { user: line.confirmed_by }) : t('sian.flyout.awaiting', { user: line.confirmed_by ?? '—' })} />
                <EuiSpacer size="s" />
              </>
            )}
            {line.corrects_id && (
              <>
                <EuiCallOut size="s" color="primary" iconType="editorUndo" title={t(line.action === 'cancel' ? 'sian.flyout.cancels' : 'sian.flyout.corrects', { id: line.corrects_id })} data-test-subj="sian-op-corrects">
                  {line.correction_reason && <p data-test-subj="sian-op-correction-reason">{line.correction_reason}</p>}
                  <EuiButtonEmpty size="xs" onClick={() => onOpenOperation?.(line.corrects_id)} data-test-subj="sian-op-open-corrected">{t('sian.flyout.open_corrected')}</EuiButtonEmpty>
                </EuiCallOut>
                <EuiSpacer size="s" />
              </>
            )}
            {line.status === 'rejected' && (
              <><EuiCallOut size="s" color="danger" iconType="error" title={t('sian.flyout.rejected')} data-test-subj="sian-op-rejected"><p>{line.outcome_message}</p></EuiCallOut><EuiSpacer size="s" /></>
            )}
            {line.status === 'cancelled' && (
              <>
                <EuiCallOut size="s" color="text" iconType="trash" data-test-subj="sian-op-cancelled"
                  title={line.discarded ? t('sian.flyout.discarded', { user: line.discarded.username ?? '—', date: formatDateTime(line.discarded.at) }) : t('sian.flyout.source_removed')}>
                  {line.discarded?.reason && <p>{line.discarded.reason}</p>}
                </EuiCallOut>
                <EuiSpacer size="s" />
              </>
            )}
            {['exported', 'accepted', 'accepted_with_errors'].includes(line.status) && (
              <><EuiCallOut size="s" color="primary" iconType="lock" title={t('sian.flyout.immutable')} data-test-subj="sian-op-immutable" /><EuiSpacer size="s" /></>
            )}

            <EuiDescriptionList compressed type="responsiveColumn" listItems={derived} data-test-subj="sian-op-derived" />
            <EuiSpacer size="s" />
            <EuiText size="xs" color="subdued" data-test-subj="sian-op-derived-help"><p>{t('sian.flyout.derived_help')}</p></EuiText>
            <EuiSpacer size="s" />
            <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
              <EuiFlexItem grow={false}><EuiText size="s"><strong>{t('sian.flyout.source')}</strong></EuiText></EuiFlexItem>
              <EuiFlexItem grow={false}><EuiText size="s" data-test-subj="sian-op-source">{sourceText(line.source)}</EuiText></EuiFlexItem>
              {sourcePath(line.source) && (
                <EuiFlexItem grow={false}>
                  <EuiButtonEmpty size="xs" iconType="popout" onClick={() => navigate(sourcePath(line.source))} data-test-subj="sian-op-source-open">{t('sian.flyout.open_source')}</EuiButtonEmpty>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>

            {/* the DOP/IGP fields of a line that is not edited here: read-only */}
            {!(editable.size > 0 && form) && <SianDopSection line={line} form={null} editable={NO_FIELDS} set={set} errorOn={null} error="" />}

            {editable.size > 0 && form && (
              <>
                <EuiHorizontalRule margin="m" />
                <EuiTitle size="xs"><h3>{t('sian.flyout.edit_title')}</h3></EuiTitle>
                <EuiSpacer size="s" />
                {stale && (
                  <><EuiCallOut size="s" color="warning" title={t('sian.flyout.stale')} data-test-subj="sian-op-stale">
                    <EuiButtonEmpty size="xs" onClick={() => { dirtyRef.current = false; setForm(formOf(line)); setStale(false) }} data-test-subj="sian-op-stale-reload">{t('sian.flyout.reload')}</EuiButtonEmpty>
                  </EuiCallOut><EuiSpacer size="s" /></>
                )}
                <EuiForm component="form" onSubmit={save} data-test-subj="sian-op-edit">
                  {field('code', t('sian.fields.code'), (
                    <EuiSelect fullWidth options={codeOptions} value={form.code} onChange={(event) => set('code')(event.target.value)} data-test-subj="sian-op-code" />
                  ), line.suggested_code ? t('sian.flyout.suggested_code', { code: line.suggested_code }) : undefined)}
                  {field('operation_date', t('sian.fields.operation_date'), (
                    <EuiFieldText fullWidth type="date" min={dateBounds?.[0] ?? undefined} max={dateBounds?.[1] ?? today} value={form.operation_date}
                      onChange={(event) => set('operation_date')(event.target.value)} data-test-subj="sian-op-date" />
                  ), dateBounds ? t('sian.flyout.date_bounds', { min: dateBounds[0], max: dateBounds[1] }) : undefined)}
                  {field('category', t('sian.fields.category'), (
                    <EuiSelect fullWidth value={form.category} onChange={(event) => set('category')(event.target.value)}
                      options={categorySelect(form.category)}
                      data-test-subj="sian-op-category" />
                  ))}
                  {field('category_end', t('sian.fields.category_end'), (
                    <EuiSelect fullWidth value={form.category_end} onChange={(event) => set('category_end')(event.target.value)}
                      options={categorySelect(form.category_end)} data-test-subj="sian-op-category-end" />
                  ), t('sian.flyout.category_end_help'))}
                  {field('document_type', t('sian.fields.document_type'), (
                    <EuiSelect fullWidth value={form.document_type} onChange={(event) => set('document_type')(event.target.value)}
                      options={DOCUMENT_TYPES.map((value) => ({ value, text: value ? t(`sian.document_types.${value}`) : '—' }))}
                      data-test-subj="sian-op-document-type" />
                  ), form.document_type === 'see_notes' ? t('sian.flyout.see_notes_help') : undefined)}
                  {field('document_number', t('sian.fields.document_number'), (
                    <EuiFieldText fullWidth maxLength={40} value={form.document_number} onChange={(event) => set('document_number')(event.target.value)} data-test-subj="sian-op-document-number" />
                  ))}
                  {field('document_date', t('sian.fields.document_date'), (
                    <EuiFieldText fullWidth type="date" max={today} value={form.document_date} onChange={(event) => set('document_date')(event.target.value)} data-test-subj="sian-op-document-date" />
                  ))}
                  {field('notes', t('sian.fields.notes'), (
                    <EuiTextArea fullWidth rows={2} maxLength={NOTES_MAX} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="sian-op-notes" />
                  ), t('sian.no_personal_data'))}
                  {field('cold_extraction', '', (
                    <EuiSwitch label={t('sian.fields.cold_extraction')} checked={form.cold_extraction} onChange={(event) => set('cold_extraction')(event.target.checked)} data-test-subj="sian-op-cold-extraction" />
                  ))}
                  {field('first_cold_pressing', '', (
                    <EuiSwitch label={t('sian.fields.first_cold_pressing')} checked={form.first_cold_pressing} onChange={(event) => set('first_cold_pressing')(event.target.checked)} data-test-subj="sian-op-first-cold" />
                  ))}
                  <SianDopSection line={line} form={form} editable={editable} set={set} errorOn={errorOn} error={saveError} />
                  <EuiFormRow fullWidth label={t('sian.reason')} helpText={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
                    isInvalid={errorOn === 'reason'}>
                    <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => { setReason(event.target.value); setErrorOn(null) }}
                      isInvalid={errorOn === 'reason'} data-test-subj="sian-op-reason" />
                  </EuiFormRow>
                  {saveError && !FORM_FIELDS.includes(errorOn) && <><EuiCallOut size="s" color="danger" iconType="error" title={saveError} data-test-subj="sian-op-save-error" /><EuiSpacer size="s" /></>}
                  {saved && <><EuiCallOut size="s" color="success" iconType="check" title={t('sian.flyout.saved')} data-test-subj="sian-op-saved" /><EuiSpacer size="s" /></>}
                  <OnlineOnly>
                    <EuiButton type="submit" fill isLoading={saving} isDisabled={saving || !body} css={target} data-test-subj="sian-op-save">{t('sian.flyout.save')}</EuiButton>
                  </OnlineOnly>
                </EuiForm>
              </>
            )}

            <EuiHorizontalRule margin="m" />
            <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} justifyContent="spaceBetween">
              <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('sian.flyout.checks')}</h3></EuiTitle></EuiFlexItem>
              {actions.includes('check') && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly showReason={false}>
                    <EuiButtonEmpty size="s" iconType="check" isLoading={checking} onClick={runCheck} css={target} data-test-subj="sian-op-check">{t('sian.actions.check')}</EuiButtonEmpty>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
            <EuiSpacer size="s" />
            <ChecksList results={line.check_results} onAction={onCheckAction}
              canFix={{ subjectCode: canEdit && Boolean(line.customer), code: editable.has('code') }} />

            {(line.revisions?.length ?? 0) > 1 && (
              <>
                <EuiHorizontalRule margin="m" />
                <EuiTitle size="xs"><h3>{t('sian.flyout.revisions')}</h3></EuiTitle>
                <EuiSpacer size="s" />
                <div data-test-subj="sian-op-revisions">
                  {line.revisions.map((revision) => (
                    <EuiFlexGroup key={revision.id} gutterSize="s" alignItems="center" responsive={false} wrap data-test-subj={`sian-op-revision-${revision.id}`}>
                      <EuiFlexItem grow={false}>
                        <EuiButtonEmpty size="xs" isDisabled={revision.id === line.id} onClick={() => onOpenOperation?.(revision.id)} data-test-subj="sian-op-revision-open">
                          {t('sian.flyout.revision', { revision: revision.revision })}
                        </EuiButtonEmpty>
                      </EuiFlexItem>
                      <EuiFlexItem grow={false}><EuiBadge color="hollow">{t(`sian.actions_kind.${revision.action}`, { defaultValue: revision.action })}</EuiBadge></EuiFlexItem>
                      <EuiFlexItem grow={false}><EuiBadge>{t(`sian.statuses.${revision.status}`, { defaultValue: revision.status })}</EuiBadge></EuiFlexItem>
                      <EuiFlexItem grow={false}><EuiText size="xs">{kgText(revision.oil_kg)}{revision.oil_liters ? ` · ${litersText(revision.oil_liters)}` : ''}</EuiText></EuiFlexItem>
                      {revision.sian_operation_number && <EuiFlexItem grow={false}><EuiText size="xs">{t('sian.sian_number', { number: revision.sian_operation_number })}</EuiText></EuiFlexItem>}
                      {revision.correction_reason && <EuiFlexItem><EuiText size="xs" color="subdued">{revision.correction_reason}</EuiText></EuiFlexItem>}
                    </EuiFlexGroup>
                  ))}
                </div>
              </>
            )}

            <EuiHorizontalRule margin="m" />
            <EuiTitle size="xs"><h3>{t('sian.flyout.history')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            {(line.history ?? []).length === 0 ? (
              <EuiText size="s" color="subdued"><p>{t('sian.flyout.history_none')}</p></EuiText>
            ) : (
              <EuiText size="xs" data-test-subj="sian-op-history">
                <ul>
                  {line.history.map((event, index) => (
                    <li key={`${event.created_at}-${index}`}>
                      {formatDateTime(event.created_at)} · {auditLabel(t, event.event_type)} · {event.actor ?? '—'}
                      {event.status ? ` · ${t(`sian.statuses.${event.status}`, { defaultValue: event.status })}` : ''}
                      {event.reason ? ` · ${event.reason}` : ''}
                    </li>
                  ))}
                </ul>
              </EuiText>
            )}
          </>
        )}
      </EuiFlyoutBody>
      {line && (
        <EuiFlyoutFooter>
          <EuiFlexGroup gutterSize="s" wrap responsive={false} justifyContent="flexEnd">
            <EuiFlexItem grow={false}><EuiButtonEmpty onClick={onClose} css={target} data-test-subj="sian-op-close">{t('sian.close')}</EuiButtonEmpty></EuiFlexItem>
            {actions.includes('outcome') && line.submission && (
              <EuiFlexItem grow={false}>
                <EuiButtonEmpty iconType="importAction" onClick={() => onShowSubmission?.(line.submission.id)} css={target} data-test-subj="sian-op-outcome">{t('sian.actions.outcome')}</EuiButtonEmpty>
              </EuiFlexItem>
            )}
            {canConfirm && actions.includes('manual') && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}><EuiButtonEmpty onClick={() => setModal('manual')} css={target} data-test-subj="sian-op-manual">{t('sian.actions.manual')}</EuiButtonEmpty></OnlineOnly></EuiFlexItem>
            )}
            {canConfirm && actions.includes('discard') && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}><EuiButton color="danger" onClick={() => setModal('discard')} css={target} data-test-subj="sian-op-discard">{t('sian.actions.discard')}</EuiButton></OnlineOnly></EuiFlexItem>
            )}
            {canConfirm && actions.includes('unconfirm') && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}><EuiButton onClick={() => setModal('unconfirm')} css={target} data-test-subj="sian-op-unconfirm">{t('sian.actions.unconfirm')}</EuiButton></OnlineOnly></EuiFlexItem>
            )}
            {canConfirm && actions.includes('rettifica') && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}><EuiButton onClick={() => { setRettificaAction(rettificaActions[0]); setModal('rettifica') }} css={target} data-test-subj="sian-op-rettifica">{t('sian.actions.rettifica')}</EuiButton></OnlineOnly></EuiFlexItem>
            )}
            {canConfirm && actions.includes('confirm') && (
              <EuiFlexItem grow={false}><OnlineOnly showReason={false}><EuiButton fill onClick={() => { setConfirmLines([line]); setModal('confirm') }} css={target} data-test-subj="sian-op-confirm">{t('sian.actions.confirm')}</EuiButton></OnlineOnly></EuiFlexItem>
            )}
          </EuiFlexGroup>
        </EuiFlyoutFooter>
      )}

      {modal === 'confirm' && confirmLines && (
        <SianConfirmModal lines={confirmLines} user={user} policy={policy}
          onClose={(counts) => { setModal(null); setConfirmLines(null); if (counts) { onChanged?.(); load() } }}
          onDone={() => { setModal(null); setConfirmLines(null); setActionNotice(t('sian.flyout.confirm_done')); onChanged?.(); load() }} />
      )}
      {(modal === 'unconfirm' || modal === 'discard') && line && (
        <SianReasonModal
          title={t(`sian.flyout.${modal}_title`)}
          description={t(`sian.flyout.${modal}_help`)}
          confirmText={t(`sian.actions.${modal}`)}
          danger={modal === 'discard'}
          testSubj={`sian-${modal}`}
          onConfirm={lineAction(modal)}
          onCancel={() => setModal(null)}
        />
      )}
      {modal === 'rettifica' && line && (
        <SianReasonModal
          title={t('sian.flyout.rettifica_title')}
          description={t('sian.flyout.rettifica_help')}
          confirmText={t('sian.actions.rettifica')}
          testSubj="sian-rettifica"
          onConfirm={lineAction('rettifica')}
          onCancel={() => setModal(null)}
        >
          <EuiRadioGroup
            idSelected={`sian-rettifica-${rettificaAction}`}
            onChange={(id) => setRettificaAction(id.replace('sian-rettifica-', ''))}
            options={rettificaActions.map((value) => ({ id: `sian-rettifica-${value}`, label: t(`sian.rettifica_actions.${value}`), 'data-test-subj': `sian-rettifica-action-${value}` }))}
            name="sian-rettifica-action"
          />
          {line.source_present === true && (
            <EuiText size="xs" color="subdued" data-test-subj="sian-rettifica-source-present"><p>{t('sian.flyout.rettifica_source_present')}</p></EuiText>
          )}
          {line.source_present === false && (
            <EuiText size="xs" color="subdued" data-test-subj="sian-rettifica-source-gone"><p>{t('sian.flyout.rettifica_source_gone')}</p></EuiText>
          )}
          {policy?.sian_rettifica_four_eyes && <EuiText size="xs" color="subdued"><p>{t('sian.flyout.rettifica_four_eyes')}</p></EuiText>}
        </SianReasonModal>
      )}
      {modal === 'manual' && line && (
        <SianManualModal sourceKey={line.source_key} operationDate={line.operation_date} policy={policy}
          onCancel={() => setModal(null)}
          onDone={(saved) => { setModal(null); setActionNotice(t('sian.manual.done')); onChanged?.(); if (saved?.id && saved.id !== line.id) onOpenOperation?.(saved.id); else load() }} />
      )}
      {modal === 'subject' && line?.customer && (
        <EuiModal onClose={() => setModal(null)} data-test-subj="sian-subject-modal">
          <EuiModalHeader><EuiModalHeaderTitle>{t('sian.subject.title')}</EuiModalHeaderTitle></EuiModalHeader>
          <EuiModalBody>
            <EuiText size="s"><p>{line.customer.customer_number}</p></EuiText>
            <SianSubjectCodeField customer={line.customer} hasCode={line.customer.has_subject_code} user={user} embedded
              onChanged={() => { onChanged?.(); load() }} />
            <EuiSpacer size="m" />
          </EuiModalBody>
        </EuiModal>
      )}
    </EuiFlyout>
  )
}
