import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Accordion, Badge, Button, CopyButton, Divider, Group, List, Modal, NativeSelect, Radio, Skeleton, Stack, Switch, Text, Textarea, TextInput, Title } from '@mantine/core'
import { IconArrowBackUp, IconCheck, IconCopy, IconEye, IconExternalLink, IconFileImport, IconLock, IconTag, IconTrash, IconUsers } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { apiFetch, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime, formatPercent, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, DetailList, ErrorAlert, FormDrawer, Notice, ReasonModal } from '../../ui'
import { paths as qualityPaths } from '../quality/qualityApi'
import { ChecksList, QUEUE_PATH } from './SianChecks'
import SianConfirmModal from './SianConfirmModal'
import SianDopSection, { dopFormOf, dopValue, invalidDopField } from './SianDopSection'
import SianManualModal from './SianManualModal'
import { DueBadge, MeasuredBadge, StatusBadges } from './SianOperationsTable'
import SianSubjectCodeField from './SianSubjectCodeField'
import { tankClassificationsLink } from './SianTankClassificationsLink'
import {
  DOCUMENT_TYPES, DOP_FIELD_NAMES, MILLED_OIL_CODES, NOTES_MAX, REASON_MAX, REASON_MIN, RETTIFICA_ACTIONS, analysisBlockedCategories, categoryCodes,
  categoryText, codeLabel, documentLabel, errorField, kgText, litersText, manualDoneText, manualPendingText, paths, reasonState, sianErrorText, subjectLabel,
  tankText, useIdempotentSend,
} from './sianApi'

const NO_FIELDS = new Set()
// the sides of a declassification key (declass:<out id>:src | dst:<owner> | bio:<owner>)
const DECLASS_SIDES = ['src', 'dst', 'bio']
const FORM_FIELDS = ['document_type', 'document_number', 'document_date', 'notes', 'category', 'category_end', 'code', 'operation_date',
  'cold_extraction', 'first_cold_pressing', ...DOP_FIELD_NAMES]

const QUALITY_ANALYSES_PATH = '/quality?tab=analyses'

// The analysis the category of a milling's oil rests on (category_analysis_id): its report, read
// from the quality; its id, said as such, while the report is not known.
function CategoryAnalysis({ id, onOpen }) {
  const { t } = useTranslation()
  const [analysis, setAnalysis] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    setAnalysis(null)
    apiFetch(qualityPaths.analysis(id), { signal: controller.signal }).then(setAnalysis).catch((err) => {
      // the id still names it, and the quality page lists it
      if (err?.name !== 'AbortError') console.warn('[SianOperationFlyout] analysis not read', err)
    })
    return () => controller.abort()
  }, [id])
  return (
    <Group gap="xs" wrap="wrap" data-test-subj="sian-op-category-analysis">
      <span>
        {analysis?.report_number
          ? t('sian.flyout.category_analysis', { report: analysis.report_number, date: formatDate(analysis.report_date) })
          : t('sian.flyout.category_analysis_id', { id })}
      </span>
      <Button variant="subtle" size="xs" leftSection={<IconExternalLink size={14} />} onClick={onOpen} data-test-subj="sian-op-category-analysis-open">
        {t('sian.flyout.category_analysis_open')}
      </Button>
    </Group>
  )
}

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

// Who a line waiting for its second confirmation waits for: an entry by hand (its number and day)
// or a confirmation, given by this user or by another one, who may accept it (`canAccept`).
function awaitingText(t, line, user, canAccept) {
  const mine = Boolean(line.confirmed_by) && line.confirmed_by === user?.username
  if (line.manual_pending) {
    const entry = manualPendingText(t, line.manual_pending)
    if (mine) return t('sian.flyout.manual_pending_you', { entry })
    return t(canAccept ? 'sian.flyout.manual_pending_confirm' : 'sian.flyout.manual_pending', { user: line.confirmed_by ?? '—', entry })
  }
  return mine ? t('sian.flyout.awaiting_you', { user: line.confirmed_by }) : t('sian.flyout.awaiting', { user: line.confirmed_by ?? '—' })
}

const SENT_STATUSES = ['exported', 'accepted', 'accepted_with_errors']
// Whether an entry by hand on `line` writes a revision of a registration sent: the open head of its
// fact, or the new revision above a cancellation sent, always comes after the rows sent
const sentBefore = (line) => (line.revisions ?? []).some((row) => SENT_STATUSES.includes(row.status))

const auditLabel = (t, eventType) => t(`audit.types.${String(eventType).replace(/\./g, '_')}`, { defaultValue: eventType })

// The flyout of a SIAN line (`sian-op-flyout`): the editable fields of a draft saved with a reason
// (PATCH, STAFF) first; the derived fields read-only with the link to their source (they change
// only at the source: the oil correction, a reversal, the lot, the DDT) in a section that starts
// closed when there is a form (`sian-op-detail`), with the source's key last and only for who
// records by hand (the manual entry asks for it); the checks with their
// explanation and fix; the revisions and the history; the actions of the policy
// sian_confirm_roles. No undo: a confirmation is withdrawn, a line sent is corrected with a
// revision. The confirmation gets the line as it was when it opened: the flyout's reloads on
// `sian.updated` never re-run its checks.
export default function SianOperationFlyout({ operationId, user, policy, codes = [], onClose, onChanged, onOpenOperation, onShowSubmission }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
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
  const [detailOpen, setDetailOpen] = useState(null) // null: open only when there is nothing to edit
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
    setDetailOpen(null)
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

  // the category of a milling's oil follows the classification's analysis policy (the quality's):
  // the server lists what a PATCH takes (category_choices); the quality rules only without it
  const milledCategory = editable.has('category') && MILLED_OIL_CODES.includes(line?.code?.code)
  const categoryChoices = Array.isArray(line?.category_choices) && line.category_choices.length > 0 ? line.category_choices : null
  const rulesNeeded = milledCategory && !categoryChoices
  const [qualityPolicy, setQualityPolicy] = useState(null)
  useEffect(() => {
    if (!rulesNeeded) return undefined
    const controller = new AbortController()
    apiFetch(qualityPaths.policy, { signal: controller.signal }).then(setQualityPolicy).catch((err) => {
      // without it every category is offered and the server refuses the ones that need the analysis
      if (err?.name !== 'AbortError') console.warn('[SianOperationFlyout] quality policy not loaded', err)
    })
    return () => controller.abort()
  }, [rulesNeeded])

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
  const lineAction = (name) => async (text) => {
    const extra = name === 'rettifica' ? { action: rettificaAction } : {}
    const path = { unconfirm: paths.unconfirm, discard: paths.discard, rettifica: paths.rettifica }[name](line.id)
    let data
    try {
      data = await sender.send(`${name}:${line.id}:${rettificaAction}`, (idempotencyKey) => apiFetch(path, {
        method: 'POST', body: { reason: text, ...extra }, idempotencyKey,
      }))
    } catch (err) {
      throw sianErrorText(err, `sian.flyout.${name}_failed`)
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
    if (name === 'queue') navigate(QUEUE_PATH)
  }

  const codeOptions = useMemo(() => {
    const unique = [...new Map(codes.map((code) => [code.code, code])).values()]
    return [{ value: '', label: '—' }, ...unique.map((code) => ({ value: code.code, label: `${code.code} · ${code.description}` }))]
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
    // a customer's lot (TL, TL1, TL2) is in the bottling; the mill's (L, L1, L2) and the DDT of its
    // sales (S1-S3) in the finished goods' stock
    if (source.kind === 'ddt') return '/products?tab=stock'
    if (source.kind === 'run') {
      if (source.order_id) return `/bottling?order=${source.order_id}`
      return line?.code?.code?.startsWith('T') ? '/bottling' : '/products?tab=stock'
    }
    // the classifications of the tank, in the registry
    if (source.kind === 'classification') return `/sian_registry?${new URLSearchParams({ tab: 'classifications', ...(source.tank_id ? { tank_id: String(source.tank_id) } : {}) })}`
    return null
  }

  const derived = line ? [
    { title: t('sian.fields.operation_date'), description: <span data-test-subj="sian-op-operation-date">{formatDate(line.operation_date)}</span> },
    { title: t('sian.fields.due_date'), description: <DueBadge line={line} /> },
    { title: t('sian.fields.campaign'), description: line.campaign?.label ?? '—' },
    { title: t('sian.fields.subject'), description: <span data-test-subj="sian-op-subject">{subjectLabel(line, t)}{line.is_third_party ? ` · ${t('sian.third_party')}` : ''}</span> },
    // the "committente" of a triangulation of the own account: its customer number, never a name,
    // else its id (a backend that sends only that)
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
    { title: t('sian.fields.delivery_note'), description: line.delivery_note ? `${line.delivery_note.number}/${line.delivery_note.year}${line.delivery_note.issued_on ? ` · ${formatDate(line.delivery_note.issued_on)}` : ''}` : '—' },
    { title: t('sian.fields.olives_kg'), description: kgText(line.olives_kg) },
    { title: t('sian.fields.oil_kg'), description: <span data-test-subj="sian-op-oil-kg">{kgText(line.oil_kg)}</span> },
    ...(line.measured ? [{
      title: t('sian.fields.measured'),
      description: (
        <Group gap="xs" wrap="wrap" data-test-subj="sian-op-measured">
          <span>
            {t('sian.measured.value', { kg: kgText(line.measured.oil_kg), deviation: kgText(line.measured.deviation_kg), percent: formatPercent(line.measured.deviation_percent, 2) })}
          </span>
          <MeasuredBadge line={line} />
        </Group>
      ),
    }] : []),
    ...(line.is_pomace ? [{ title: t('sian.fields.pomace_kg'), description: <span data-test-subj="sian-op-pomace-kg">{kgText(line.pomace_kg)}</span> }] : []),
    { title: t('sian.fields.oil_liters'), description: litersText(line.oil_liters) },
    { title: t('sian.fields.category'), description: <span data-test-subj="sian-op-category-value">{categoryText(line.category, policy, t)}</span> },
    ...(line.category_analysis_id ? [{
      title: t('sian.fields.category_analysis'),
      description: <CategoryAnalysis id={line.category_analysis_id} onOpen={() => navigate(QUALITY_ANALYSES_PATH)} />,
    }] : []),
    ...(line.category_end ? [{ title: t('sian.fields.category_end'), description: <span data-test-subj="sian-op-category-end-value">{categoryText(line.category_end, policy, t)}</span> }] : []),
    { title: t('sian.fields.origin'), description: originText(t, line) || '—' },
    // the values at the end of a transfer or a change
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
    ...(line.manual_pending ? [{
      title: t('sian.fields.manual_pending'),
      description: <span data-test-subj="sian-op-manual-pending">{manualPendingText(t, line.manual_pending)}</span>,
    }] : []),
    ...(line.outcome_message ? [{ title: t('sian.fields.outcome_message'), description: line.outcome_message }] : []),
  ] : []

  const actions = line?.actions ?? []
  const today = millToday()
  const dateBounds = line?.date_bounds ?? null
  // the days the operation may take, as people read them; one day when the first weighing and the milling's end share it
  const lastDay = dateBounds?.[1] ?? today
  const boundsHelp = !dateBounds ? undefined : dateBounds[0] === lastDay
    ? t('sian.flyout.date_bounds_day', { day: formatDate(lastDay) })
    : t('sian.flyout.date_bounds', { min: formatDate(dateBounds[0]), max: formatDate(lastDay) })

  // the categories of the vocabulary (the policy's, with the guide's labels) but `excluded`, the
  // current and the saved one kept
  const categorySelect = (current, saved = current, offered = () => true) => {
    const codes = categoryCodes(policy).filter((code) => code === current || code === saved || offered(code))
    return [
      ...(current && !codes.includes(current) ? [{ value: current, label: current }] : []),
      ...(current ? [] : [{ value: '', label: '—' }]),
      ...codes.map((value) => ({ value, label: categoryText(value, policy, t) })),
    ]
  }
  // the revisions the line takes now (detail's rettifica_actions): an update while the fact is in
  // the system, a cancellation once it is gone (a cancel of a fact still there is 409 source_present)
  const rettificaActions = Array.isArray(line?.rettifica_actions) && line.rettifica_actions.length > 0
    ? RETTIFICA_ACTIONS.filter((value) => line.rettifica_actions.includes(value))
    : RETTIFICA_ACTIONS

  const hasForm = editable.size > 0 && Boolean(form)
  const derivedHelp = <Text size="xs" c="dimmed" data-test-subj="sian-op-derived-help">{t('sian.flyout.derived_help')}</Text>
  const fieldError = (name) => (errorOn === name ? saveError : undefined)
  const onText = (name) => (event) => set(name)(event.currentTarget.value)
  const notice = (tone, icon, title, testSubj, children) => (
    <Notice tone={tone} icon={icon} title={title} data-test-subj={testSubj}>{children}</Notice>
  )

  const footer = line ? (
    <Group gap="sm" justify="flex-end" wrap="wrap">
      <Button variant="default" onClick={onClose} data-test-subj="sian-op-close">{t('sian.close')}</Button>
      {actions.includes('outcome') && line.submission && (
        <Button variant="subtle" leftSection={<IconFileImport size={16} />} onClick={() => onShowSubmission?.(line.submission.id)} data-test-subj="sian-op-outcome">
          {t('sian.actions.outcome')}
        </Button>
      )}
      {canConfirm && actions.includes('manual') && (
        <OnlineOnly showReason={false}><Button variant="subtle" onClick={() => setModal('manual')} data-test-subj="sian-op-manual">{t('sian.actions.manual')}</Button></OnlineOnly>
      )}
      {canConfirm && actions.includes('discard') && (
        <OnlineOnly showReason={false}><Button variant="outline" color="red" onClick={() => setModal('discard')} data-test-subj="sian-op-discard">{t('sian.actions.discard')}</Button></OnlineOnly>
      )}
      {canConfirm && actions.includes('unconfirm') && (
        <OnlineOnly showReason={false}><Button variant="default" onClick={() => setModal('unconfirm')} data-test-subj="sian-op-unconfirm">{t('sian.actions.unconfirm')}</Button></OnlineOnly>
      )}
      {canConfirm && actions.includes('rettifica') && (
        <OnlineOnly showReason={false}>
          <Button variant="default" onClick={() => { setRettificaAction(rettificaActions[0]); setModal('rettifica') }} data-test-subj="sian-op-rettifica">{t('sian.actions.rettifica')}</Button>
        </OnlineOnly>
      )}
      {canConfirm && actions.includes('confirm') && (
        <OnlineOnly showReason={false}>
          <Button variant="filled" onClick={() => { setConfirmLines([line]); setModal('confirm') }} data-test-subj="sian-op-confirm">{t('sian.actions.confirm')}</Button>
        </OnlineOnly>
      )}
    </Group>
  ) : null

  return (
    <FormDrawer
      size="lg"
      title={line ? `${codeLabel(line)} · ${subjectLabel(line, t)}` : t('sian.flyout.title')}
      subtitle={line ? `${line.code?.description ?? t('sian.needs_code_hint')} · #${line.id}` : undefined}
      onClose={onClose}
      footer={footer}
      data-test-subj="sian-op-flyout"
    >
      <ErrorAlert error={loadError} onRetry={() => load()} retryTestSubj="sian-op-retry" data-test-subj="sian-op-load-error" />
      {!line && !loadError && (
        <Stack gap="xs" data-test-subj="sian-op-loading">
          {Array.from({ length: 8 }, (_row, index) => <Skeleton key={index} height={12} radius="sm" />)}
        </Stack>
      )}
      {line && (
        <>
          <StatusBadges line={line} />
          {actionNotice && notice('success', <IconCheck size={18} />, actionNotice, 'sian-op-notice')}
          {line.needs_review && notice('warning', <IconEye size={18} />, t('sian.flyout.needs_review'), 'sian-op-needs-review')}
          {line.status === 'awaiting_second' && notice('warning', <IconUsers size={18} />,
            awaitingText(t, line, user, canConfirm && actions.includes('confirm')), 'sian-op-awaiting')}
          {line.corrects_id && notice('info', <IconArrowBackUp size={18} />, t(line.action === 'cancel' ? 'sian.flyout.cancels' : 'sian.flyout.corrects', { id: line.corrects_id }), 'sian-op-corrects', (
            <Stack gap={4} align="flex-start">
              {line.correction_reason && <Text size="sm" data-test-subj="sian-op-correction-reason">{line.correction_reason}</Text>}
              <Button variant="subtle" size="xs" px={0} onClick={() => onOpenOperation?.(line.corrects_id)} data-test-subj="sian-op-open-corrected">{t('sian.flyout.open_corrected')}</Button>
            </Stack>
          ))}
          {line.status === 'rejected' && (
            <ErrorAlert error={t('sian.flyout.rejected')} icon={null} data-test-subj="sian-op-rejected"><Text size="sm">{line.outcome_message}</Text></ErrorAlert>
          )}
          {line.status === 'cancelled' && notice('info', <IconTrash size={18} />,
            line.discarded ? t('sian.flyout.discarded', { user: line.discarded.username ?? '—', date: formatDateTime(line.discarded.at) }) : t('sian.flyout.source_removed'),
            'sian-op-cancelled', line.discarded?.reason ? <Text size="sm">{line.discarded.reason}</Text> : null)}
          {['exported', 'accepted', 'accepted_with_errors'].includes(line.status) && notice('info', <IconLock size={18} />, t('sian.flyout.immutable'), 'sian-op-immutable')}

          {hasForm && (
            <>
              <div>
                <Title order={3} size="h5">{t('sian.flyout.edit_title')}</Title>
                {derivedHelp}
              </div>
              {stale && notice('warning', null, t('sian.flyout.stale'), 'sian-op-stale', (
                <Button variant="subtle" size="xs" px={0} onClick={() => { dirtyRef.current = false; setForm(formOf(line)); setStale(false) }} data-test-subj="sian-op-stale-reload">
                  {t('sian.flyout.reload')}
                </Button>
              ))}
              <form onSubmit={save} noValidate data-test-subj="sian-op-edit">
                <Stack gap="sm">
                  {editable.has('code') && (
                    <NativeSelect label={t('sian.fields.code')} data={codeOptions} value={form.code} onChange={onText('code')} error={fieldError('code')}
                      description={line.suggested_code ? t('sian.flyout.suggested_code', { code: line.suggested_code }) : undefined} data-test-subj="sian-op-code" />
                  )}
                  {editable.has('operation_date') && (
                    <DateField label={t('sian.fields.operation_date')} min={dateBounds?.[0] ?? undefined} max={dateBounds?.[1] ?? today} value={form.operation_date}
                      onChange={set('operation_date')} error={fieldError('operation_date')}
                      description={boundsHelp} data-test-subj="sian-op-date" />
                  )}
                  {editable.has('category') && (
                    <div>
                      <NativeSelect label={t('sian.fields.category')} value={form.category} onChange={onText('category')}
                        data={categorySelect(form.category, line.category, categoryChoices
                          ? (code) => categoryChoices.includes(code)
                          : (code) => !milledCategory || !analysisBlockedCategories(qualityPolicy).includes(code))}
                        description={milledCategory ? t('sian.flyout.category_milled_help') : undefined}
                        error={fieldError('category')} data-test-subj="sian-op-category" />
                      {milledCategory && line.tank?.id && (
                        <Button variant="subtle" size="xs" px={0} mt={4} leftSection={<IconTag size={14} />}
                          onClick={() => navigate(tankClassificationsLink(line.tank.id))} data-test-subj="sian-op-category-classify">
                          {t('sian.flyout.category_classify')}
                        </Button>
                      )}
                    </div>
                  )}
                  {editable.has('category_end') && (
                    <NativeSelect label={t('sian.fields.category_end')} data={categorySelect(form.category_end)} value={form.category_end} onChange={onText('category_end')}
                      description={t('sian.flyout.category_end_help')} error={fieldError('category_end')} data-test-subj="sian-op-category-end" />
                  )}
                  {editable.has('document_type') && (
                    <NativeSelect label={t('sian.fields.document_type')} value={form.document_type} onChange={onText('document_type')}
                      data={DOCUMENT_TYPES.map((value) => ({ value, label: value ? t(`sian.document_types.${value}`) : '—' }))}
                      description={form.document_type === 'see_notes' ? t('sian.flyout.see_notes_help') : undefined}
                      error={fieldError('document_type')} data-test-subj="sian-op-document-type" />
                  )}
                  {editable.has('document_number') && (
                    <TextInput label={t('sian.fields.document_number')} maxLength={40} value={form.document_number} onChange={onText('document_number')}
                      error={fieldError('document_number')} data-test-subj="sian-op-document-number" />
                  )}
                  {editable.has('document_date') && (
                    <DateField label={t('sian.fields.document_date')} max={today} value={form.document_date} onChange={set('document_date')}
                      error={fieldError('document_date')} data-test-subj="sian-op-document-date" />
                  )}
                  {editable.has('notes') && (
                    <Textarea label={t('sian.fields.notes')} autosize minRows={2} maxLength={NOTES_MAX} value={form.notes} onChange={onText('notes')}
                      description={t('sian.no_personal_data')} error={fieldError('notes')} data-test-subj="sian-op-notes" />
                  )}
                  {editable.has('cold_extraction') && (
                    <Switch label={t('sian.fields.cold_extraction')} checked={form.cold_extraction} onChange={(event) => set('cold_extraction')(event.currentTarget.checked)}
                      error={fieldError('cold_extraction')} data-test-subj="sian-op-cold-extraction" />
                  )}
                  {editable.has('first_cold_pressing') && (
                    <Switch label={t('sian.fields.first_cold_pressing')} checked={form.first_cold_pressing} onChange={(event) => set('first_cold_pressing')(event.currentTarget.checked)}
                      error={fieldError('first_cold_pressing')} data-test-subj="sian-op-first-cold" />
                  )}
                  <SianDopSection line={line} form={form} editable={editable} set={set} errorOn={errorOn} error={saveError} />
                  <Textarea label={t('sian.reason')} autosize minRows={2} maxLength={REASON_MAX} value={reason}
                    description={`${t('sian.reason_help', { min: REASON_MIN, max: REASON_MAX })} ${t('sian.no_personal_data')}`}
                    onChange={(event) => { setReason(event.currentTarget.value); setErrorOn(null) }}
                    error={errorOn === 'reason'} data-test-subj="sian-op-reason" />
                  {saveError && !FORM_FIELDS.includes(errorOn) && <ErrorAlert error={saveError} data-test-subj="sian-op-save-error" />}
                  {saved && notice('success', <IconCheck size={18} />, t('sian.flyout.saved'), 'sian-op-saved')}
                  <Group>
                    <OnlineOnly>
                      <Button variant="light" type="submit" loading={saving} disabled={saving || !body} data-test-subj="sian-op-save">{t('sian.flyout.save')}</Button>
                    </OnlineOnly>
                  </Group>
                </Stack>
              </form>
            </>
          )}

          <Accordion variant="contained" keepMountedMode="display-none" value={(detailOpen ?? !hasForm) ? 'detail' : null}
            onChange={(value) => setDetailOpen(value === 'detail')} data-test-subj="sian-op-detail">
            <Accordion.Item value="detail">
              <Accordion.Control data-test-subj="sian-op-detail-toggle">{t('sian.flyout.detail_title')}</Accordion.Control>
              <Accordion.Panel>
                <Stack gap="sm">
                  <DetailList items={derived} data-test-subj="sian-op-derived" />
                  {!hasForm && derivedHelp}
                  <Group gap="sm" wrap="wrap">
                    <Text size="sm" fw={600}>{t('sian.flyout.source')}</Text>
                    <Text size="sm" data-test-subj="sian-op-source">{sourceText(line.source)}</Text>
                    {sourcePath(line.source) && (
                      <Button variant="subtle" size="xs" leftSection={<IconExternalLink size={14} />} onClick={() => navigate(sourcePath(line.source))} data-test-subj="sian-op-source-open">
                        {t('sian.flyout.open_source')}
                      </Button>
                    )}
                  </Group>
                  {/* the DOP/IGP fields of a line that is not edited here: read-only */}
                  {!hasForm && <SianDopSection line={line} form={null} editable={NO_FIELDS} set={set} errorOn={null} error="" />}
                  {/* the key the register's manual entry asks for a fact (Registra a mano › Su un fatto); a
                      line with no fact behind it (manual:…) has none to give, the server refuses it there */}
                  {canConfirm && line.source_key && !line.source_key.startsWith('manual:') && (
                    <Group gap="xs" wrap="wrap">
                      <Text size="xs" c="dimmed">{t('sian.flyout.source_key')}</Text>
                      <Text size="xs" ff="monospace" data-test-subj="sian-op-source-key">{line.source_key}</Text>
                      <CopyButton value={line.source_key}>
                        {({ copied, copy }) => (
                          <Button variant="subtle" size="xs" leftSection={<IconCopy size={14} />} onClick={copy} data-test-subj="sian-op-source-key-copy">
                            {t(copied ? 'sian.flyout.source_key_copied' : 'sian.flyout.source_key_copy')}
                          </Button>
                        )}
                      </CopyButton>
                    </Group>
                  )}
                </Stack>
              </Accordion.Panel>
            </Accordion.Item>
          </Accordion>

          <Divider />
          <Group justify="space-between" gap="sm">
            <Title order={3} size="h5">{t('sian.flyout.checks')}</Title>
            {actions.includes('check') && (
              <OnlineOnly showReason={false}>
                <Button variant="subtle" size="xs" leftSection={<IconCheck size={14} />} loading={checking} onClick={runCheck} data-test-subj="sian-op-check">{t('sian.actions.check')}</Button>
              </OnlineOnly>
            )}
          </Group>
          <ChecksList results={line.check_results} onAction={onCheckAction}
            canFix={{ subjectCode: canEdit && Boolean(line.customer), code: editable.has('code') }} />

          {(line.revisions?.length ?? 0) > 1 && (
            <>
              <Divider />
              <Title order={3} size="h5">{t('sian.flyout.revisions')}</Title>
              <Stack gap={4} data-test-subj="sian-op-revisions">
                {line.revisions.map((revision) => (
                  <Group key={revision.id} gap="xs" wrap="wrap" data-test-subj={`sian-op-revision-${revision.id}`}>
                    <Button variant="subtle" size="xs" disabled={revision.id === line.id} onClick={() => onOpenOperation?.(revision.id)} data-test-subj="sian-op-revision-open">
                      {t('sian.flyout.revision', { revision: revision.revision })}
                    </Button>
                    <Badge variant="outline" color="gray">{t(`sian.actions_kind.${revision.action}`, { defaultValue: revision.action })}</Badge>
                    <Badge variant="light" color="gray">{t(`sian.statuses.${revision.status}`, { defaultValue: revision.status })}</Badge>
                    <Text size="xs">{kgText(revision.oil_kg)}{revision.oil_liters ? ` · ${litersText(revision.oil_liters)}` : ''}</Text>
                    {revision.sian_operation_number && <Text size="xs">{t('sian.sian_number', { number: revision.sian_operation_number })}</Text>}
                    {revision.correction_reason && <Text size="xs" c="dimmed">{revision.correction_reason}</Text>}
                  </Group>
                ))}
              </Stack>
            </>
          )}

          <Divider />
          <Title order={3} size="h5">{t('sian.flyout.history')}</Title>
          {(line.history ?? []).length === 0 ? (
            <Text size="sm" c="dimmed">{t('sian.flyout.history_none')}</Text>
          ) : (
            <List size="xs" spacing={2} data-test-subj="sian-op-history">
              {line.history.map((event, index) => (
                <List.Item key={`${event.created_at}-${index}`}>
                  {formatDateTime(event.created_at)} · {auditLabel(t, event.event_type)} · {event.actor ?? '—'}
                  {event.status ? ` · ${t(`sian.statuses.${event.status}`, { defaultValue: event.status })}` : ''}
                  {event.reason ? ` · ${event.reason}` : ''}
                </List.Item>
              ))}
            </List>
          )}
        </>
      )}

      {modal === 'confirm' && confirmLines && (
        <SianConfirmModal lines={confirmLines} user={user} policy={policy}
          onClose={(counts) => { setModal(null); setConfirmLines(null); if (counts) { onChanged?.(); load() } }}
          onDone={(counts) => {
            setModal(null)
            setConfirmLines(null)
            setActionNotice(t(counts?.accepted > 0 ? 'sian.flyout.manual_accepted' : 'sian.flyout.confirm_done'))
            onChanged?.()
            load()
          }} />
      )}
      {(modal === 'unconfirm' || modal === 'discard') && line && (
        <ReasonModal
          title={t(`sian.flyout.${modal}_title`)}
          description={t(`sian.flyout.${modal}_help`)}
          confirmLabel={t(`sian.actions.${modal}`)}
          danger={modal === 'discard'}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          testSubj={`sian-${modal}`}
          onConfirm={lineAction(modal)}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'rettifica' && line && (
        <ReasonModal
          title={t('sian.flyout.rettifica_title')}
          description={t('sian.flyout.rettifica_help')}
          confirmLabel={t('sian.actions.rettifica')}
          danger={false}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          testSubj="sian-rettifica"
          onConfirm={lineAction('rettifica')}
          onClose={() => setModal(null)}
        >
          <Radio.Group value={rettificaAction} onChange={setRettificaAction} name="sian-rettifica-action">
            <Stack gap="xs">
              {rettificaActions.map((value) => (
                <Radio key={value} value={value} label={t(`sian.rettifica_actions.${value}`)} wrapperProps={{ 'data-test-subj': `sian-rettifica-action-${value}` }} />
              ))}
            </Stack>
          </Radio.Group>
          {line.source_present === true && <Text size="xs" c="dimmed" data-test-subj="sian-rettifica-source-present">{t('sian.flyout.rettifica_source_present')}</Text>}
          {line.source_present === false && <Text size="xs" c="dimmed" data-test-subj="sian-rettifica-source-gone">{t('sian.flyout.rettifica_source_gone')}</Text>}
          {policy?.sian_rettifica_four_eyes && <Text size="xs" c="dimmed">{t('sian.flyout.rettifica_four_eyes')}</Text>}
        </ReasonModal>
      )}
      {modal === 'manual' && line && (
        <SianManualModal sourceKey={line.source_key} sourceLabel={sourceText(line.source)} operationDate={line.operation_date} policy={policy}
          awaitingSecond={line.status === 'awaiting_second'} sentBefore={sentBefore(line)}
          onCancel={() => setModal(null)}
          onDone={(saved) => { setModal(null); setActionNotice(manualDoneText(t, saved)); onChanged?.(); if (saved?.id && saved.id !== line.id) onOpenOperation?.(saved.id); else load() }} />
      )}
      {modal === 'subject' && line?.customer && (
        <Modal opened onClose={() => setModal(null)} title={t('sian.subject.title')} attributes={{ content: { 'data-test-subj': 'sian-subject-modal' } }}>
          <Stack gap="sm" pb="sm">
            <Text size="sm">{line.customer.customer_number}</Text>
            <SianSubjectCodeField customer={line.customer} hasCode={line.customer.has_subject_code} user={user} embedded
              onChanged={() => { onChanged?.(); load() }} />
          </Stack>
        </Modal>
      )}
    </FormDrawer>
  )
}
