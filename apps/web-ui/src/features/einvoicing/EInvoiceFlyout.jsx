import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, CloseButton, Group, List, NativeSelect, SimpleGrid, Skeleton, Stack, Switch, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconCircleCheck, IconDownload, IconFileImport, IconFileText, IconRefresh, IconReplace } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatDate, formatDateTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, CustomerPicker, DateField, ErrorAlert, FormDrawer, ReasonModal, StatusBadge as Badge, notify } from '../../ui'
import { useSubmissionKeys } from '../credits/creditsApi'
import {
  ChecksCallout, LinesTable, LinksList, ReceiptsTable, StatusBadge, SummaryTable, TransmissionsTable, WarningsCallout,
} from './EInvoiceSections'
import FreeLinesEditor, { linesFromDraft, validateLines } from './FreeLinesEditor'
import ReceiptsUploadModal from './ReceiptsUploadModal'
import { INVOICE_TYPES, NOTES_MAX, PAYMENT_METHODS, REASON_MAX, REASON_MIN, SOURCES, actionPath, downloadFile, einvoiceLabel, einvoicePath, errorDetails, errorText, loadCodeTables, loadSeries, paymentMethodText, pdfPath, receiptFilePath, seriesForSource, transmissionXmlPath, xmlPath } from './einvoicingApi'
import RetryButton from './RetryButton'

const HEADER_FIELDS = Object.freeze(['document_type', 'issued_on', 'series', 'notes', 'payment_method', 'payment_due_date'])

// `series` '' and `auto_date`: after a change of the type the office left them alone, so the
// server decides: the new type's default series (D for a TD24, A for a TD01) and date only while
// they are the previous type's defaults, else they stay; neither is sent, and the form is filled
// again from the answer
const formFrom = (einvoice) => ({
  document_type: einvoice.document_type,
  issued_on: einvoice.issued_on ?? '',
  auto_date: false,
  series: einvoice.series,
  notes: einvoice.notes ?? '',
  payment_method: einvoice.payment_method ?? '',
  payment_due_date: einvoice.payment_due_date ?? '',
  customer_id: einvoice.customer_id,
  prices_include_vat: Boolean(einvoice.prices_include_vat),
})

// Whether the draft's own series follows a new type, as the server decides it: the previous type's
// default (`default_for`), or a series that does not number the new type; true without the series
// list (the server decides anyway)
function seriesFollows(rows, initial, type) {
  const own = rows.find((row) => row.code === initial.series)
  if (!own) return true
  return (own.default_for ?? []).includes(initial.document_type) || !(own.document_types ?? []).includes(type)
}

// The form after the office picks `type`: a series it did not touch follows the type (the server's
// default, '') while it is the previous type's default, else it stays the draft's own (then sent);
// a date it did not touch is left to the server (`auto_date`: the new type's default only while it
// is the previous type's, never cleared) and shown as it is; both are the draft's own again when
// the type is the draft's
function withType(form, initial, type, rows = []) {
  const changed = type !== initial.document_type
  const seriesUntouched = form.series === initial.series || form.series === ''
  const dateUntouched = form.auto_date || form.issued_on === initial.issued_on
  const ownSeries = changed && seriesFollows(rows, initial, type) ? '' : initial.series
  return {
    ...form,
    document_type: type,
    series: seriesUntouched ? ownSeries : form.series,
    auto_date: changed && dateUntouched,
    issued_on: dateUntouched ? initial.issued_on : form.issued_on,
  }
}

// the line numbers the checks' errors of `code` name (deferred_requires_ddt: the lines to fix)
const linesWith = (checks, code) => new Set((checks?.errors ?? []).filter((item) => item.code === code && item.line_number != null)
  .map((item) => item.line_number))

// The drawer of an e-invoice, opened from the list or after a creation; its actions are those the
// API names in `actions` and the user's capabilities allow:
// - a draft: its header, the lines' descriptions, a free draft's customer, VAT mode and lines;
//   the checks again, the lines again from their source, deleted or generated after a
//   confirmation (the series' number is taken then and the draft becomes immutable);
// - a generated one: the XML, sent by hand with the SdI id, its receipts, the courtesy copy;
// - a rejected one: generated again with its number and date, or discarded by an administrator;
// - a discarded one not replaced yet: a new draft of its source and customer that replaces it;
// - an issued one: the administrators' credit note TD04, opened as a new draft; one that
//   certifies reverses the invoice (`credited`): its partite and sale can be billed again.
// Every write: Idempotency-Key, online only, busy against the double click. The outcome stays
// in the drawer (a toast would cover its buttons). No undo: a generated invoice is corrected by
// a credit note, a draft is deleted.
// Props: { id, user, initialWarnings?, onClose, onOpen(id), onChanged(), onReplace?(einvoice) }
export default function EInvoiceFlyout({ id, user, initialWarnings = [], onClose, onOpen, onChanged, onReplace }) {
  const { t } = useTranslation()
  const submissions = useSubmissionKeys()
  const [einvoice, setEinvoice] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState(null)
  const [descriptions, setDescriptions] = useState({})
  const [lines, setLines] = useState(null) // the free lines being edited, or null
  const [lineErrors, setLineErrors] = useState({})
  const [series, setSeries] = useState([])
  const [natures, setNatures] = useState([])
  const [naturesError, setNaturesError] = useState('')
  const [linkPayments, setLinkPayments] = useState(true)
  const [sdiId, setSdiId] = useState('')
  const [busy, setBusy] = useState('')
  const [failure, setFailure] = useState(null) // { text, details, data }
  // the outcome of the last action, in the flyout: a global toast would cover its footer's buttons
  const [done, setDone] = useState('')
  const [warnings, setWarnings] = useState(initialWarnings)
  const [modal, setModal] = useState(null) // 'discard' | 'credit_note' | 'receipt'
  const [question, setQuestion] = useState(null) // the confirmation on screen: { title, message, confirmLabel, danger, action }
  const [creditDate, setCreditDate] = useState(millToday())
  const busyRef = useRef('')
  const editedRef = useRef(false)
  const canIssue = can(user, 'einvoice.issue')
  const canVoid = can(user, 'einvoice.void')

  const apply = useCallback((data, { keepForm = false } = {}) => {
    setEinvoice(data)
    if (!keepForm) {
      setForm(formFrom(data))
      setDescriptions({})
      setLines(null)
      setLineErrors({})
      editedRef.current = false
    }
  }, [])

  const load = useCallback(async (signal) => {
    try {
      const data = await apiFetch(einvoicePath(id), { signal })
      // a change from elsewhere never overwrites what is being typed here
      apply(data, { keepForm: editedRef.current })
      setLoadError('')
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLoadError(errorText(err, 'einvoicing.detail.load_failed'))
    }
  }, [apply, id])

  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    return () => request.abort()
  }, [load])
  useEffect(() => onDataChanged(['einvoice.'], (detail) => {
    if (busyRef.current) return
    if (detail?.event === 'resync' || detail?.id === id) load()
  }), [id, load])

  const draft = einvoice?.status === 'draft'
  const free = einvoice?.source === 'free'
  useEffect(() => {
    if (!draft) return undefined
    const request = new AbortController()
    // the series only fill their select: without them the field keeps the draft's own
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch((err) => {
      if (err?.name !== 'AbortError') setSeries([])
    })
    return () => request.abort()
  }, [draft])
  const day = form?.issued_on || millToday()
  useEffect(() => {
    if (!draft || !free) return undefined
    const request = new AbortController()
    setNaturesError('')
    loadCodeTables(day, { signal: request.signal }).then((tables) => setNatures(tables?.vat_natures ?? [])).catch((err) => {
      if (err?.name === 'AbortError') return
      setNatures([])
      setNaturesError(errorText(err, 'einvoicing.lines.natures_failed'))
    })
    return () => request.abort()
  }, [draft, free, day])

  const actions = useMemo(() => new Set(einvoice?.actions ?? []), [einvoice])
  const allowed = (name) => actions.has(name) && (['credit_note', 'discard'].includes(name) ? canVoid : canIssue)
  // a source the new draft's drawer makes: a credit note, a counter sale's or a member's invoice are made elsewhere
  const replaceable = Boolean(onReplace) && canIssue && actions.has('replace') && SOURCES.includes(einvoice.source)

  // --- the writes ------------------------------------------------------------------------------

  const run = async (name, request, { success, keepForm = false } = {}) => {
    if (busyRef.current) return null
    busyRef.current = name
    setBusy(name)
    setFailure(null)
    setDone('')
    try {
      const answer = await submissions.send(`${name}:${id}`, request)
      if (answer && typeof answer === 'object' && answer.id === id) {
        apply(answer, { keepForm })
        setWarnings(answer.warnings ?? [])
      }
      if (success) setDone(success)
      onChanged?.()
      return answer ?? true
    } catch (err) {
      setFailure({ text: errorText(err, `einvoicing.detail.${name}_failed`), details: errorDetails(err), data: err instanceof ApiError ? err.data : null })
      return null
    } finally {
      busyRef.current = ''
      setBusy('')
    }
  }
  const post = (name, body = {}) => (idempotencyKey) => apiFetch(actionPath(id, name), { method: 'POST', body, idempotencyKey })

  const changes = useMemo(() => {
    if (!einvoice || !form || !draft) return {}
    const initial = formFrom(einvoice)
    const body = {}
    const typeChanged = form.document_type !== initial.document_type
    for (const field of HEADER_FIELDS) {
      // the new type's default series and date: the server picks them (never a null sent here)
      if (field === 'series' && form.series === '') continue
      if (field === 'issued_on' && form.auto_date) continue
      // with a new type the server would take its defaults: what the office chose is sent, even
      // when it is the draft's own
      const chosen = typeChanged && (field === 'series' || field === 'issued_on')
      if (chosen || form[field] !== initial[field]) body[field] = form[field] === '' && field !== 'notes' ? null : form[field]
    }
    if (body.payment_method === null) body.payment_method = ''
    const edited = Object.fromEntries(Object.entries(descriptions).filter(([number, text]) => {
      const line = einvoice.lines.find((item) => String(item.line_number) === String(number))
      return line && text.trim() && text.trim() !== line.description
    }).map(([number, text]) => [number, text.trim()]))
    if (Object.keys(edited).length && !lines) body.descriptions = edited
    if (free) {
      if (form.customer_id && form.customer_id !== initial.customer_id) body.customer_id = form.customer_id
      if (form.prices_include_vat !== initial.prices_include_vat) body.prices_include_vat = form.prices_include_vat
      if (lines) body.lines = true // the lines are validated at the save
    }
    return body
  }, [descriptions, draft, einvoice, form, free, lines])
  const dirty = Object.keys(changes).length > 0
  const dueWithoutMethod = Boolean(form?.payment_due_date) && !form?.payment_method

  const save = async () => {
    if (!dirty || dueWithoutMethod) return
    const body = { ...changes }
    if (body.lines) {
      const { errors, body: linesBody } = validateLines(lines, t)
      setLineErrors(errors)
      if (!linesBody) return
      body.lines = linesBody
    }
    if ('prices_include_vat' in body && !body.lines) {
      // a new VAT mode sends the lines again (the API refuses it alone: lines_required)
      setLines(linesFromDraft(einvoice))
      setFailure({ text: t('einvoicing.detail.vat_mode_lines'), details: [] })
      return
    }
    await run('save', (idempotencyKey) => apiFetch(einvoicePath(id), { method: 'PATCH', body, idempotencyKey }), { success: t('einvoicing.detail.saved') })
  }

  const ask = (question, action) => setQuestion({ ...question, action })

  const remove = async () => {
    if (busyRef.current) return
    busyRef.current = 'delete'
    setBusy('delete')
    setFailure(null)
    try {
      await apiFetch(einvoicePath(id), { method: 'DELETE' })
      notify.success(t('einvoicing.detail.deleted'))
      onChanged?.()
      onClose()
    } catch (err) {
      setFailure({ text: errorText(err, 'einvoicing.detail.delete_failed'), details: [] })
    } finally {
      busyRef.current = ''
      setBusy('')
    }
  }

  const recheck = async () => {
    if (busyRef.current) return
    busyRef.current = 'checks'
    setBusy('checks')
    setFailure(null)
    setDone('')
    try {
      const checks = await apiFetch(actionPath(id, 'checks'))
      setEinvoice((previous) => (previous ? { ...previous, checks } : previous))
    } catch (err) {
      setFailure({ text: errorText(err, 'einvoicing.detail.checks_failed'), details: [] })
    } finally {
      busyRef.current = ''
      setBusy('')
    }
  }

  const generate = async () => {
    if (dirty) {
      setFailure({ text: t('einvoicing.detail.save_first'), details: [] })
      return
    }
    const body = einvoice.source === 'partita' ? { link_payments: linkPayments } : {}
    const answer = await run('generate', post('generate', body))
    if (answer?.number_text) {
      const linked = answer.linked_payment_ids?.length ?? 0
      setDone(t('einvoicing.detail.generated', { number: answer.number_text, count: linked }))
    }
  }

  const regenerate = async () => {
    await run('regenerate', post('regenerate'), { success: t('einvoicing.detail.regenerated') })
  }

  const markSent = async () => {
    const value = sdiId.trim()
    if (value && !/^[A-Za-z0-9]{1,40}$/.test(value)) {
      setFailure({ text: t('einvoicing.codes.invalid_sdi_id'), details: [] })
      return
    }
    const answer = await run('mark_sent', post('mark-sent', value ? { sdi_id: value } : {}), { success: t('einvoicing.detail.sent') })
    if (answer) setSdiId('')
  }

  const courtesyDone = async () => {
    await run('courtesy_copy', post('courtesy-copy'), { success: t('einvoicing.detail.courtesy_recorded') })
  }

  const download = async (name, path, fallback) => {
    if (busyRef.current) return
    busyRef.current = name
    setBusy(name)
    setFailure(null)
    try {
      await downloadFile(path, fallback)
    } catch (err) {
      setFailure({ text: errorText(err, 'einvoicing.detail.download_failed'), details: [] })
    } finally {
      busyRef.current = ''
      setBusy('')
    }
  }

  // ReasonModal's onConfirm: a refusal is a text the modal shows, and it stays open
  const discard = async (reason) => {
    let answer
    try {
      answer = await submissions.send(`discard:${id}`, post('discard', { reason }))
    } catch (err) {
      throw errorText(err, 'einvoicing.detail.discard_failed')
    }
    apply(answer)
    setWarnings([])
    setModal(null)
    setDone(t('einvoicing.detail.discarded'))
    onChanged?.()
  }

  const creditNote = async (reason) => {
    let answer
    try {
      answer = await submissions.send(`credit_note:${id}`, post('credit-note', { reason, ...(creditDate ? { issued_on: creditDate } : {}) }))
    } catch (err) {
      throw errorText(err, 'einvoicing.detail.credit_note_failed')
    }
    setModal(null)
    onChanged?.()
    // the new draft opens in its own flyout, with the warnings of its creation
    onOpen?.(answer.id, answer.warnings ?? [])
  }

  // --- rendering -------------------------------------------------------------------------------

  const set = (field) => (value) => {
    editedRef.current = true
    // a date typed by the office is its own, whatever the type
    setForm((previous) => ({ ...previous, [field]: value, ...(field === 'issued_on' ? { auto_date: false } : {}) }))
  }
  const fromEvent = (field) => (event) => set(field)(event.currentTarget.value)
  const setType = (event) => {
    const value = event.currentTarget.value
    editedRef.current = true
    setForm((previous) => withType(previous, formFrom(einvoice), value, series))
  }
  const seriesOptions = useMemo(() => {
    if (!einvoice || !form) return []
    const usable = series.filter((row) => row.is_active && row.self_invoice === Boolean(einvoice.self_invoice)
      && (row.document_types ?? []).includes(form.document_type) && seriesForSource(row, einvoice.source))
    const codes = usable.map((row) => row.code)
    if (form.series && !codes.includes(form.series)) usable.unshift({ code: form.series, description: '' })
    const options = usable.map((row) => ({ value: row.code, label: row.description ? `${row.code} · ${row.description}` : row.code }))
    if (form.series !== '') return options
    // the new type's default as the server names it (`default_for`), taken at the saving
    const fallback = usable.find((row) => (row.default_for ?? []).includes(form.document_type))
    return [{ value: '', label: fallback ? t('einvoicing.detail.series_auto_code', { code: fallback.code }) : t('einvoicing.detail.series_auto') }, ...options]
  }, [einvoice, form, series, t])
  // the date's help: left to the server after a change of the type, the generation's when emptied
  // (a draft's empty date stays empty), the default of a TD01 of partite (dated at their
  // effettuazione)
  const dateHelp = () => {
    if (form.auto_date) return t('einvoicing.detail.date_auto')
    if (!form.issued_on) return t('einvoicing.detail.date_at_generation')
    return einvoice.source === 'partita' && form.document_type === 'TD01' ? t('einvoicing.detail.date_help_partita') : undefined
  }

  const title = einvoice
    ? <span data-test-subj="einvoice-flyout-title">{`${einvoice.document_type} ${einvoiceLabel(einvoice)}`}</span>
    : t('einvoicing.detail.title_loading')

  const badges = () => (
    <Group gap={6} wrap="wrap" align="center">
      <StatusBadge status={einvoice.status} />
      <Badge tone="neutral" variant="outline">{t(`einvoicing.sources.${einvoice.source}`, { defaultValue: einvoice.source })}</Badge>
      {einvoice.self_invoice && <Badge tone="secondary">{t('einvoicing.self_invoice_badge')}</Badge>}
      {/* reversed by a certifying credit note (TD04): its partite and sale can be billed again */}
      {einvoice.credited && <Badge tone="warning" data-test-subj="einvoice-credited">{t('einvoicing.detail.credited')}</Badge>}
      <Text size="sm" data-test-subj="einvoice-customer">{`${einvoice.customer_number} · ${einvoice.customer_name}`}</Text>
    </Group>
  )

  const headerForm = () => (
    <Stack gap="sm" data-test-subj="einvoice-form">
      <Group gap="md" align="flex-start" wrap="wrap">
        {INVOICE_TYPES.includes(einvoice.document_type) && !einvoice.self_invoice && (
          <NativeSelect miw={200} label={t('einvoicing.fields.document_type')} description={t(`einvoicing.document_type_help.${form.document_type}`)}
            data={INVOICE_TYPES.map((value) => ({ value, label: `${value} · ${t(`einvoicing.document_types.${value}`)}` }))}
            value={form.document_type} onChange={setType} data-test-subj="einvoice-form-type" />
        )}
        <DateField miw={160} label={t('einvoicing.fields.issued_on')} description={dateHelp()} max={millToday()} value={form.issued_on}
          onChange={set('issued_on')} data-test-subj="einvoice-form-date" />
        <NativeSelect miw={140} label={t('einvoicing.fields.series')} data={seriesOptions} value={form.series} onChange={fromEvent('series')}
          data-test-subj="einvoice-form-series" />
      </Group>
      <Group gap="md" align="flex-start" wrap="wrap">
        <NativeSelect miw={220} label={t('einvoicing.fields.payment_method')}
          data={[{ value: '', label: '—' }, ...PAYMENT_METHODS.map((code) => ({ value: code, label: paymentMethodText(code) }))]}
          value={form.payment_method} onChange={fromEvent('payment_method')} data-test-subj="einvoice-form-payment" />
        <DateField miw={160} label={t('einvoicing.fields.payment_due_date')} value={form.payment_due_date}
          error={dueWithoutMethod ? t('einvoicing.detail.due_needs_method') : null} onChange={set('payment_due_date')} data-test-subj="einvoice-form-due" />
      </Group>
      <Textarea label={t('einvoicing.fields.notes')} description={t('einvoicing.detail.notes_help')} autosize minRows={2} maxLength={NOTES_MAX}
        value={form.notes} onChange={fromEvent('notes')} data-test-subj="einvoice-form-notes" />
      {free && (
        <>
          {/* a replacement stays the customer's of the invoice it replaces (400 replaces_customer_mismatch) */}
          <CustomerPicker label={t('einvoicing.columns.customer')} value={form.customer_id} disabled={Boolean(einvoice.replaces)}
            description={einvoice.replaces ? t('einvoicing.detail.customer_of_replaced', { number: einvoiceLabel(einvoice.replaces) }) : undefined}
            onChange={(value) => { if (value) set('customer_id')(Number(value)) }} data-test-subj="einvoice-form-customer" />
          <Switch label={t('einvoicing.fields.prices_include_vat')} checked={form.prices_include_vat}
            onChange={(event) => {
              set('prices_include_vat')(event.currentTarget.checked)
              if (!lines) setLines(linesFromDraft(einvoice))
            }}
            data-test-subj="einvoice-form-vat-mode" />
        </>
      )}
    </Stack>
  )

  const facts = (snapshot) => [
    [t('einvoicing.fields.issued_on'), einvoice.issued_on ? formatDate(einvoice.issued_on) : t('einvoicing.detail.date_at_generation')],
    [t('einvoicing.fields.series'), einvoice.number_text ?? `${einvoice.series} · ${t('einvoicing.detail.number_at_generation')}`],
    [t('einvoicing.fields.prices_include_vat'), einvoice.prices_include_vat ? t('einvoicing.detail.gross') : t('einvoicing.detail.net')],
    [t('einvoicing.fields.payment_method'), einvoice.payment_method
      ? `${paymentMethodText(einvoice.payment_method)}${einvoice.payment_due_date ? ` · ${formatDate(einvoice.payment_due_date)}` : ''}` : '—'],
    einvoice.file_name && [t('einvoicing.transmissions.file'), <span key="file" data-test-subj="einvoice-file-name">{einvoice.file_name}</span>],
    einvoice.sdi_id && [t('einvoicing.columns.sdi_id'), einvoice.sdi_id],
    einvoice.schema_version && [t('einvoicing.transmissions.schema'), `${einvoice.schema_version} · ${einvoice.spec_version}`],
    snapshot?.channel && [t('einvoicing.detail.channel'), snapshot.channel.pec
      ? t('einvoicing.detail.channel_pec', { code: snapshot.channel.recipient_code, pec: snapshot.channel.pec })
      : t('einvoicing.detail.channel_code', { code: snapshot.channel.recipient_code })],
    einvoice.courtesy_copy_required && [t('einvoicing.detail.courtesy'), einvoice.courtesy_copy_done_at
      ? t('einvoicing.detail.courtesy_given', { when: formatDateTime(einvoice.courtesy_copy_done_at), by: einvoice.courtesy_copy_done_by || '—' })
      : t('einvoicing.detail.courtesy_pending')],
    einvoice.certification_override_reason && [t('einvoicing.detail.override'), einvoice.certification_override_reason],
    einvoice.discard_reason && [t('einvoicing.detail.discard_reason'), einvoice.discard_reason],
    einvoice.notes && !draft && [t('einvoicing.fields.notes'), einvoice.notes],
  ].filter(Boolean)

  const body = () => {
    if (loadError && !einvoice) {
      return <ErrorAlert error={loadError} data-test-subj="einvoice-load-error">
        <RetryButton onClick={() => load()} testSubj="einvoice-retry" label={t('einvoicing.retry')} />
      </ErrorAlert>
    }
    if (!einvoice || !form) return <Stack gap="xs">{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} height={14} />)}</Stack>
    return (
      <>
        {badges()}
        {failure && (
          <ErrorAlert error={failure.text} data-test-subj="einvoice-action-error">
            {failure.details?.length > 0 && <List size="sm" listStyleType="none">{failure.details.map((text, index) => <List.Item key={index}>{text}</List.Item>)}</List>}
            {failure.data?.einvoice_id && failure.data.einvoice_id !== id && (
              <Button variant="subtle" size="compact-sm" mt={4} onClick={() => onOpen?.(failure.data.einvoice_id)} data-test-subj="einvoice-open-other">
                {t('einvoicing.detail.open_other')}
              </Button>
            )}
          </ErrorAlert>
        )}
        {done && (
          <Group gap={6} c="green.8" wrap="nowrap" data-test-subj="einvoice-action-done">
            <IconCircleCheck size={18} aria-hidden />
            <Text size="sm" flex={1}>{done}</Text>
            <CloseButton size="sm" aria-label={t('ui.close')} onClick={() => setDone('')} />
          </Group>
        )}
        <WarningsCallout warnings={warnings} einvoice={einvoice} onDismiss={() => setWarnings([])} />
        {einvoice.credited && <Text size="sm" c="dimmed" data-test-subj="einvoice-credited-help">{t('einvoicing.detail.credited_help')}</Text>}
        {einvoice.checks && <ChecksCallout checks={einvoice.checks} einvoice={einvoice} />}
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs" verticalSpacing={6} data-test-subj="einvoice-facts">
          {facts(einvoice.recipient_snapshot).map(([label, value]) => (
            <div key={label}>
              <Text size="xs" c="dimmed">{label}</Text>
              <Text size="sm">{value}</Text>
            </div>
          ))}
        </SimpleGrid>
        {draft && canIssue && headerForm()}
        <Title order={4} size="h6">{t('einvoicing.lines.title')}</Title>
        <LinesTable einvoice={einvoice} editable={draft && canIssue && !lines && !einvoice.self_invoice} descriptions={descriptions}
          withoutDdt={linesWith(einvoice.checks, 'deferred_requires_ddt')}
          onDescription={(number, text) => {
            editedRef.current = true
            setDescriptions((previous) => ({ ...previous, [number]: text }))
          }} />
        {draft && canIssue && free && (lines ? (
          <FreeLinesEditor lines={lines} onChange={(next) => { editedRef.current = true; setLines(next) }} pricesIncludeVat={form.prices_include_vat}
            natures={natures} naturesError={naturesError} customerId={form.customer_id} errors={lineErrors} disabled={Boolean(busy)} />
        ) : (
          <Group>
            <Button variant="subtle" onClick={() => { editedRef.current = true; setLines(linesFromDraft(einvoice)) }} data-test-subj="einvoice-edit-lines">
              {t('einvoicing.detail.edit_lines')}
            </Button>
          </Group>
        ))}
        <Title order={4} size="h6">{t('einvoicing.detail.summary')}</Title>
        <SummaryTable einvoice={einvoice} />
        <TransmissionsTable einvoice={einvoice} busy={busy}
          onDownload={(row) => download(`transmission:${row.id}`, transmissionXmlPath(id, row.id), row.file_name)} />
        <ReceiptsTable einvoice={einvoice} busy={busy}
          onDownload={(row) => download(`receipt:${row.id}`, receiptFilePath(id, row.id), `ricevuta-${row.kind}.xml`)} />
        <LinksList einvoice={einvoice} onOpen={(other) => onOpen?.(other)} />
        {einvoice.retention?.until && (
          <Text size="xs" c="dimmed" data-test-subj="einvoice-retention">
            {t('einvoicing.detail.retention', { years: einvoice.retention.years, until: formatDate(einvoice.retention.until) })}
          </Text>
        )}
      </>
    )
  }

  const askGenerate = () => {
    if (dirty) {
      setFailure({ text: t('einvoicing.detail.save_first'), details: [] })
      return
    }
    ask({ title: t('einvoicing.detail.generate_title'), message: t('einvoicing.detail.generate_text', { series: einvoice.series }),
      confirmLabel: t('einvoicing.detail.generate') }, generate)
  }

  const footer = () => {
    if (!einvoice || !canIssue) return null
    const button = (name, label, onClick, { primary = false, color, icon, disabled, testSubj, title: hint } = {}) => (
      <OnlineOnly key={name} showReason={false}>
        <Button variant={primary ? 'filled' : 'default'} color={color} leftSection={icon} loading={busy === name}
          disabled={disabled ?? (Boolean(busy) && busy !== name)} onClick={onClick} title={hint}
          data-test-subj={testSubj ?? `einvoice-${name.replace(/_/g, '-')}`}>
          {label}
        </Button>
      </OnlineOnly>
    )
    const errors = einvoice.checks?.errors?.length ?? 0
    return (
      <Stack gap="sm">
        {allowed('mark_sent') && (
          <Group gap="sm" align="flex-end" wrap="wrap">
            <TextInput flex="1 1 12rem" label={t('einvoicing.detail.sdi_id')} description={t('einvoicing.detail.sdi_id_help')} maxLength={40}
              value={sdiId} onChange={(event) => setSdiId(event.currentTarget.value)} data-test-subj="einvoice-sdi-id" />
            {button('mark_sent', t('einvoicing.detail.mark_sent'), markSent, { primary: true })}
          </Group>
        )}
        <Group gap="sm" justify="flex-end" wrap="wrap">
          {allowed('delete') && button('delete', t('einvoicing.detail.delete'), () => ask({
            title: t('einvoicing.detail.delete_title'), message: t('einvoicing.detail.delete_text'), confirmLabel: t('einvoicing.detail.delete'), danger: true,
          }, remove), { color: 'red' })}
          {allowed('refresh') && button('refresh', t('einvoicing.detail.refresh'), () => run('refresh', post('refresh'), { success: t('einvoicing.detail.refreshed') }))}
          {allowed('checks') && button('checks', t('einvoicing.detail.recheck'), recheck, { icon: <IconRefresh size={16} />, testSubj: 'einvoice-recheck' })}
          {allowed('edit') && dirty && (
            <Button variant="subtle" disabled={Boolean(busy)} onClick={() => { apply(einvoice); setFailure(null) }} data-test-subj="einvoice-reset">
              {t('einvoicing.detail.reset')}
            </Button>
          )}
          {allowed('edit') && button('save', t('einvoicing.detail.save'), save, { disabled: !dirty || dueWithoutMethod || (Boolean(busy) && busy !== 'save') })}
          {allowed('download') && button('download_xml', t('einvoicing.detail.download_xml'), () => download('download_xml', xmlPath(id), einvoice.file_name || 'fattura.xml'),
            { icon: <IconDownload size={16} /> })}
          {allowed('pdf') && button('pdf', t('einvoicing.detail.pdf'), () => download('pdf', pdfPath(id), 'copia-di-cortesia.pdf'), { icon: <IconFileText size={16} /> })}
          {allowed('import_receipt') && button('import_receipt', t('einvoicing.detail.import_receipt'), () => setModal('receipt'), { icon: <IconFileImport size={16} /> })}
          {allowed('courtesy_copy') && button('courtesy_done', t('einvoicing.detail.courtesy_done'), () => ask({
            title: t('einvoicing.detail.courtesy_title'), message: t('einvoicing.detail.courtesy_text'), confirmLabel: t('einvoicing.detail.courtesy_done'),
          }, courtesyDone))}
          {allowed('regenerate') && button('regenerate', t('einvoicing.detail.regenerate'), () => ask({
            title: t('einvoicing.detail.regenerate_title'), message: t('einvoicing.detail.regenerate_text'), confirmLabel: t('einvoicing.detail.regenerate'),
          }, regenerate), { primary: true })}
          {allowed('discard') && button('discard', t('einvoicing.detail.discard'), () => setModal('discard'), { color: 'red' })}
          {allowed('credit_note') && button('credit_note', t('einvoicing.detail.credit_note'), () => {
            setCreditDate(millToday())
            setModal('credit_note')
          }, { color: 'yellow' })}
          {replaceable && button('replace', t('einvoicing.detail.replace'), () => onReplace(einvoice), { primary: true, icon: <IconReplace size={16} /> })}
          {allowed('generate') && button('generate', t('einvoicing.detail.generate'), askGenerate, {
            primary: true, disabled: errors > 0 || dirty || (Boolean(busy) && busy !== 'generate'), title: errors > 0 ? t('einvoicing.detail.generate_blocked') : undefined,
          })}
        </Group>
        {allowed('generate') && einvoice.source === 'partita' && (
          <Group justify="flex-end">
            <Switch label={t('einvoicing.detail.link_payments')} checked={linkPayments} onChange={(event) => setLinkPayments(event.currentTarget.checked)}
              data-test-subj="einvoice-link-payments" />
          </Group>
        )}
      </Stack>
    )
  }

  return (
    <>
      <FormDrawer title={title} size="lg" onClose={onClose} footer={footer()} data-test-subj="einvoice-flyout">
        {body()}
      </FormDrawer>
      {question && (
        <ConfirmModal
          title={question.title}
          confirmLabel={question.confirmLabel}
          danger={question.danger}
          onClose={() => setQuestion(null)}
          onConfirm={() => {
            const { action } = question
            setQuestion(null)
            action()
          }}
        >
          {question.message}
        </ConfirmModal>
      )}
      {modal === 'discard' && (
        <ReasonModal
          title={t('einvoicing.detail.discard_title', { number: einvoice?.number_text ?? '' })}
          description={t('einvoicing.detail.discard_help')}
          label={t('credits.reason')}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          confirmLabel={t('einvoicing.detail.discard')}
          testSubj="einvoice-discard"
          onConfirm={discard}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'credit_note' && (
        <ReasonModal
          title={t('einvoicing.detail.credit_note_title', { number: einvoice?.number_text ?? '' })}
          description={t('einvoicing.detail.credit_note_help')}
          label={t('credits.reason')}
          minLength={REASON_MIN}
          maxLength={REASON_MAX}
          confirmLabel={t('einvoicing.detail.credit_note')}
          danger={false}
          canConfirm={Boolean(creditDate)}
          testSubj="einvoice-credit-note"
          onConfirm={creditNote}
          onClose={() => setModal(null)}
        >
          <DateField label={t('einvoicing.fields.issued_on')} value={creditDate} onChange={setCreditDate} data-test-subj="einvoice-credit-note-date" />
        </ReasonModal>
      )}
      {modal === 'receipt' && einvoice && (
        <ReceiptsUploadModal
          einvoice={einvoice}
          onClose={() => setModal(null)}
          onImported={(results) => {
            const mine = results.filter((result) => result.ok && result.einvoice?.id === id)
            setWarnings(mine.flatMap((result) => result.warnings ?? []))
            load()
            onChanged?.()
          }}
        />
      )}
    </>
  )
}
