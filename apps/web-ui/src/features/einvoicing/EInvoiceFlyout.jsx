import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
  EuiFormRow,
  EuiHorizontalRule,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import useDialog from '../../hooks/useDialog'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch, onDataChanged } from '../../lib/api'
import { formatDateTime, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import ReasonModal from '../credits/ReasonModal'
import { useSubmissionKeys } from '../credits/creditsApi'
import {
  ChecksCallout, LinesTable, LinksList, ReceiptsTable, StatusBadge, SummaryTable, TransmissionsTable, WarningsCallout,
} from './EInvoiceSections'
import FreeLinesEditor, { linesFromDraft, validateLines } from './FreeLinesEditor'
import ReceiptsUploadModal from './ReceiptsUploadModal'
import {
  INVOICE_TYPES, NOTES_MAX, PAYMENT_METHODS, REASON_MIN, actionPath, downloadFile, einvoiceLabel, einvoicePath, errorDetails, errorText,
  formatDay, loadCodeTables, loadSeries, paymentMethodText, pdfPath, receiptFilePath, transmissionXmlPath, xmlPath,
} from './einvoicingApi'

const HEADER_FIELDS = Object.freeze(['document_type', 'issued_on', 'series', 'notes', 'payment_method', 'payment_due_date'])

// `series` '' and `auto_date`: after a change of the type the office left them alone, so the
// server decides (wave G, final review): the new type's default series (D for a TD24, A for a
// TD01) and date only while they are the previous type's defaults, else they stay; neither is
// sent, and the form is filled again from the answer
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

// The flyout of an e-invoice (`einvoice-flyout`), opened from the list or after a creation, its
// actions those the API names in `actions` and the user's capabilities allow:
// - a draft (docs/specs/parere-ondata-g.md §3.4): its header (type `einvoice-form-type`, date
//   `einvoice-form-date`, series `einvoice-form-series`, payment `einvoice-form-payment`, due date
//   `einvoice-form-due`, notes `einvoice-form-notes`), the lines' descriptions, a free draft's
//   customer, VAT mode and lines (`einvoice-edit-lines`, FreeLinesEditor), saved with
//   `einvoice-save`; the checks (`einvoice-recheck`); the lines again from their source
//   (`einvoice-refresh`); deleted with a confirmation (`einvoice-delete`, the focus on "Annulla");
//   generated (`einvoice-generate`, a confirmation: the number of the series is taken then, the
//   draft becomes immutable; `einvoice-link-payments`);
// - a generated one: the XML (`einvoice-download-xml`), sent by hand (`einvoice-mark-sent` with
//   the SdI id `einvoice-sdi-id`), its receipts imported (`einvoice-import-receipt`), the
//   courtesy copy in PDF (`einvoice-pdf`) and given (`einvoice-courtesy-done`);
// - a rejected one (NS): corrected elsewhere and generated again with its number and date
//   (`einvoice-regenerate`), or discarded by an administrator (`einvoice-discard`, a reason);
// - an issued one: the credit note TD04 of the administrators (`einvoice-credit-note`, a reason
//   and its date), opened as a new draft; once a credit note that is not discarded exists the API
//   no longer offers it, and one that certifies reverses the invoice (`credited`, badge
//   `einvoice-credited`): its partite and sale can be billed again.
// A change of the type leaves the series and the date the office did not touch to the server
// (the new type's defaults, D for a TD24, while they are the previous type's: what the office
// chose stays), and the form is filled again from the answer.
// Every write: Idempotency-Key, online only, busy against the double click; the refusals with
// their code's text (`einvoice-action-error`), the outcome (`einvoice-action-done`: in the flyout,
// a toast would cover its footer), the warnings of the answer (`einvoice-warnings`).
// The flyout reloads on `einvoice.updated` of its own id. No undo: a generated invoice is
// corrected by a credit note, a draft is deleted.
// Props: { id, user, initialWarnings?, onClose, onOpen(id), onChanged() }
export default function EInvoiceFlyout({ id, user, initialWarnings = [], onClose, onOpen, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { confirm, dialog } = useDialog()
  const { layout, touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch(() => setSeries([]))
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

  const remove = async () => {
    const ok = await confirm(t('einvoicing.detail.delete_text'), { title: t('einvoicing.detail.delete_title'), confirmText: t('einvoicing.detail.delete'), danger: true })
    if (!ok || busyRef.current) return
    busyRef.current = 'delete'
    setBusy('delete')
    setFailure(null)
    try {
      await apiFetch(einvoicePath(id), { method: 'DELETE' })
      addToast({ title: t('einvoicing.detail.deleted'), color: 'success' })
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
    const ok = await confirm(t('einvoicing.detail.generate_text', { series: einvoice.series }), {
      title: t('einvoicing.detail.generate_title'), confirmText: t('einvoicing.detail.generate'),
    })
    if (!ok) return
    const body = einvoice.source === 'partita' ? { link_payments: linkPayments } : {}
    const answer = await run('generate', post('generate', body))
    if (answer?.number_text) {
      const linked = answer.linked_payment_ids?.length ?? 0
      setDone(t('einvoicing.detail.generated', { number: answer.number_text, count: linked }))
    }
  }

  const regenerate = async () => {
    const ok = await confirm(t('einvoicing.detail.regenerate_text'), { title: t('einvoicing.detail.regenerate_title'), confirmText: t('einvoicing.detail.regenerate') })
    if (!ok) return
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
    const ok = await confirm(t('einvoicing.detail.courtesy_text'), { title: t('einvoicing.detail.courtesy_title'), confirmText: t('einvoicing.detail.courtesy_done') })
    if (!ok) return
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

  // ReasonModal's onConfirm: an error is a message the modal shows, it stays open
  const discard = async ({ reason }) => {
    let answer
    try {
      answer = await submissions.send(`discard:${id}`, post('discard', { reason }))
    } catch (err) {
      throw new Error(errorText(err, 'einvoicing.detail.discard_failed'))
    }
    apply(answer)
    setWarnings([])
    setModal(null)
    setDone(t('einvoicing.detail.discarded'))
    onChanged?.()
  }

  const creditNote = async ({ reason, date }) => {
    let answer
    try {
      answer = await submissions.send(`credit_note:${id}`, post('credit-note', { reason, ...(date ? { issued_on: date } : {}) }))
    } catch (err) {
      throw new Error(errorText(err, 'einvoicing.detail.credit_note_failed'))
    }
    setModal(null)
    onChanged?.()
    // the new draft opens in its own flyout, with the warnings of its creation
    onOpen?.(answer.id, answer.warnings ?? [])
  }

  // --- rendering -------------------------------------------------------------------------------

  const set = (field) => (event) => {
    const value = event?.target ? (event.target.type === 'checkbox' ? event.target.checked : event.target.value) : event
    editedRef.current = true
    // a date typed by the office is its own, whatever the type
    setForm((previous) => ({ ...previous, [field]: value, ...(field === 'issued_on' ? { auto_date: false } : {}) }))
  }
  const setType = (event) => {
    const value = event.target.value
    editedRef.current = true
    setForm((previous) => withType(previous, formFrom(einvoice), value, series))
  }
  const seriesOptions = useMemo(() => {
    if (!einvoice || !form) return []
    const usable = series.filter((row) => row.is_active && row.self_invoice === Boolean(einvoice.self_invoice)
      && (row.document_types ?? []).includes(form.document_type))
    const codes = usable.map((row) => row.code)
    if (form.series && !codes.includes(form.series)) usable.unshift({ code: form.series, description: '' })
    const options = usable.map((row) => ({ value: row.code, text: row.description ? `${row.code} · ${row.description}` : row.code }))
    if (form.series !== '') return options
    // the new type's default as the server names it (`default_for`), taken at the saving
    const fallback = usable.find((row) => (row.default_for ?? []).includes(form.document_type))
    return [{ value: '', text: fallback ? t('einvoicing.detail.series_auto_code', { code: fallback.code }) : t('einvoicing.detail.series_auto') }, ...options]
  }, [einvoice, form, series, t])
  // the date's help: left to the server after a change of the type, the generation's when emptied
  // (a draft's empty date stays empty), the default of a TD01 of partite (wave G: the server
  // dates it at their effettuazione)
  const dateHelp = () => {
    if (form.auto_date) return t('einvoicing.detail.date_auto')
    if (!form.issued_on) return t('einvoicing.detail.date_at_generation')
    return einvoice.source === 'partita' && form.document_type === 'TD01' ? t('einvoicing.detail.date_help_partita') : undefined
  }

  const header = () => {
    if (!einvoice) return <EuiTitle size="m"><h2 id="einvoice-flyout-title">{t('einvoicing.detail.title_loading')}</h2></EuiTitle>
    return (
      <>
        <EuiTitle size="m"><h2 id="einvoice-flyout-title" data-test-subj="einvoice-flyout-title">{`${einvoice.document_type} ${einvoiceLabel(einvoice)}`}</h2></EuiTitle>
        <EuiSpacer size="xs" />
        <EuiFlexGroup gutterSize="xs" wrap responsive={false} alignItems="center">
          <EuiFlexItem grow={false}><StatusBadge status={einvoice.status} /></EuiFlexItem>
          <EuiFlexItem grow={false}><EuiBadge color="hollow">{t(`einvoicing.sources.${einvoice.source}`, { defaultValue: einvoice.source })}</EuiBadge></EuiFlexItem>
          {einvoice.self_invoice && <EuiFlexItem grow={false}><EuiBadge color="accent">{t('einvoicing.self_invoice_badge')}</EuiBadge></EuiFlexItem>}
          {/* reversed by a certifying credit note (TD04): its partite and sale can be billed again */}
          {einvoice.credited && (
            <EuiFlexItem grow={false}>
              <EuiBadge color="warning" iconType="editorUndo" data-test-subj="einvoice-credited">
                {t('einvoicing.detail.credited')}
              </EuiBadge>
            </EuiFlexItem>
          )}
          <EuiFlexItem grow={false}>
            <EuiText size="s"><span data-test-subj="einvoice-customer">{`${einvoice.customer_number} · ${einvoice.customer_name}`}</span></EuiText>
          </EuiFlexItem>
        </EuiFlexGroup>
      </>
    )
  }

  const headerForm = () => (
    <div data-test-subj="einvoice-form">
      <EuiFlexGroup gutterSize="m" wrap>
        {INVOICE_TYPES.includes(einvoice.document_type) && !einvoice.self_invoice && (
          <EuiFlexItem style={{ minWidth: 200 }}>
            <EuiFormRow label={t('einvoicing.fields.document_type')} helpText={t(`einvoicing.document_type_help.${form.document_type}`)}>
              <EuiSelect options={INVOICE_TYPES.map((value) => ({ value, text: `${value} · ${t(`einvoicing.document_types.${value}`)}` }))}
                value={form.document_type} onChange={setType} data-test-subj="einvoice-form-type" />
            </EuiFormRow>
          </EuiFlexItem>
        )}
        <EuiFlexItem style={{ minWidth: 160 }}>
          <EuiFormRow label={t('einvoicing.fields.issued_on')} helpText={dateHelp()}>
            <EuiFieldText type="date" max={millToday()} value={form.issued_on} onChange={set('issued_on')} data-test-subj="einvoice-form-date" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem style={{ minWidth: 140 }}>
          <EuiFormRow label={t('einvoicing.fields.series')}>
            <EuiSelect options={seriesOptions} value={form.series} onChange={set('series')} data-test-subj="einvoice-form-series" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiFlexGroup gutterSize="m" wrap>
        <EuiFlexItem style={{ minWidth: 220 }}>
          <EuiFormRow label={t('einvoicing.fields.payment_method')}>
            <EuiSelect options={[{ value: '', text: '—' }, ...PAYMENT_METHODS.map((code) => ({ value: code, text: paymentMethodText(code) }))]}
              value={form.payment_method} onChange={set('payment_method')} data-test-subj="einvoice-form-payment" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem style={{ minWidth: 160 }}>
          <EuiFormRow label={t('einvoicing.fields.payment_due_date')} isInvalid={dueWithoutMethod} error={dueWithoutMethod ? t('einvoicing.detail.due_needs_method') : undefined}>
            <EuiFieldText type="date" value={form.payment_due_date} isInvalid={dueWithoutMethod} onChange={set('payment_due_date')} data-test-subj="einvoice-form-due" />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiFormRow fullWidth label={t('einvoicing.fields.notes')} helpText={t('einvoicing.detail.notes_help')}>
        <EuiTextArea fullWidth rows={2} maxLength={NOTES_MAX} value={form.notes} onChange={set('notes')} data-test-subj="einvoice-form-notes" />
      </EuiFormRow>
      {free && (
        <>
          <EuiFormRow fullWidth label={t('einvoicing.columns.customer')}>
            <CustomerComboBox value={form.customer_id} onChange={(value) => { if (value) set('customer_id')(Number(value)) }} data-test-subj="einvoice-form-customer" />
          </EuiFormRow>
          <EuiFormRow>
            <EuiSwitch label={t('einvoicing.fields.prices_include_vat')} checked={form.prices_include_vat}
              onChange={(event) => {
                set('prices_include_vat')(event.target.checked)
                if (!lines) setLines(linesFromDraft(einvoice))
              }}
              data-test-subj="einvoice-form-vat-mode" />
          </EuiFormRow>
        </>
      )}
    </div>
  )

  const failureCallout = failure && (
    <>
      <EuiCallOut color="danger" iconType="error" size="s" title={failure.text} data-test-subj="einvoice-action-error">
        {failure.details?.length > 0 && <ul>{failure.details.map((text, index) => <li key={index}>{text}</li>)}</ul>}
        {failure.data?.einvoice_id && failure.data.einvoice_id !== id && (
          <EuiButtonEmpty size="xs" onClick={() => onOpen?.(failure.data.einvoice_id)} data-test-subj="einvoice-open-other">{t('einvoicing.detail.open_other')}</EuiButtonEmpty>
        )}
      </EuiCallOut>
      <EuiSpacer size="s" />
    </>
  )

  const body = () => {
    if (loadError && !einvoice) {
      return (
        <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="einvoice-load-error">
          <EuiButton size="s" onClick={() => load()} data-test-subj="einvoice-retry">{t('einvoicing.retry')}</EuiButton>
        </EuiCallOut>
      )
    }
    if (!einvoice || !form) return <EuiSkeletonText lines={6} />
    const snapshot = einvoice.recipient_snapshot
    return (
      <>
        {failureCallout}
        {done && (
          <>
            <EuiCallOut color="success" iconType="check" size="s" title={done} onDismiss={() => setDone('')} data-test-subj="einvoice-action-done" />
            <EuiSpacer size="s" />
          </>
        )}
        <WarningsCallout warnings={warnings} einvoice={einvoice} onDismiss={() => setWarnings([])} />
        {warnings.length > 0 && <EuiSpacer size="s" />}
        {einvoice.credited && (
          <>
            <EuiText size="s" color="subdued"><p data-test-subj="einvoice-credited-help">{t('einvoicing.detail.credited_help')}</p></EuiText>
            <EuiSpacer size="s" />
          </>
        )}
        {einvoice.checks && (
          <>
            <ChecksCallout checks={einvoice.checks} einvoice={einvoice} />
            <EuiSpacer size="m" />
          </>
        )}
        <EuiDescriptionList
          type="column"
          compressed
          data-test-subj="einvoice-facts"
          listItems={[
            { title: t('einvoicing.fields.issued_on'), description: einvoice.issued_on ? formatDay(einvoice.issued_on) : t('einvoicing.detail.date_at_generation') },
            { title: t('einvoicing.fields.series'), description: einvoice.number_text ?? `${einvoice.series} · ${t('einvoicing.detail.number_at_generation')}` },
            { title: t('einvoicing.fields.prices_include_vat'), description: einvoice.prices_include_vat ? t('einvoicing.detail.gross') : t('einvoicing.detail.net') },
            { title: t('einvoicing.fields.payment_method'), description: einvoice.payment_method ? `${paymentMethodText(einvoice.payment_method)}${einvoice.payment_due_date ? ` · ${formatDay(einvoice.payment_due_date)}` : ''}` : '—' },
            ...(einvoice.file_name ? [{ title: t('einvoicing.transmissions.file'), description: <span data-test-subj="einvoice-file-name">{einvoice.file_name}</span> }] : []),
            ...(einvoice.sdi_id ? [{ title: t('einvoicing.columns.sdi_id'), description: einvoice.sdi_id }] : []),
            ...(einvoice.schema_version ? [{ title: t('einvoicing.transmissions.schema'), description: `${einvoice.schema_version} · ${einvoice.spec_version}` }] : []),
            ...(snapshot?.channel ? [{
              title: t('einvoicing.detail.channel'),
              description: snapshot.channel.pec
                ? t('einvoicing.detail.channel_pec', { code: snapshot.channel.recipient_code, pec: snapshot.channel.pec })
                : t('einvoicing.detail.channel_code', { code: snapshot.channel.recipient_code }),
            }] : []),
            ...(einvoice.courtesy_copy_required ? [{
              title: t('einvoicing.detail.courtesy'),
              description: einvoice.courtesy_copy_done_at
                ? t('einvoicing.detail.courtesy_given', { when: formatDateTime(einvoice.courtesy_copy_done_at), by: einvoice.courtesy_copy_done_by || '—' })
                : t('einvoicing.detail.courtesy_pending'),
            }] : []),
            ...(einvoice.certification_override_reason ? [{ title: t('einvoicing.detail.override'), description: einvoice.certification_override_reason }] : []),
            ...(einvoice.discard_reason ? [{ title: t('einvoicing.detail.discard_reason'), description: einvoice.discard_reason }] : []),
            ...(einvoice.notes && !draft ? [{ title: t('einvoicing.fields.notes'), description: einvoice.notes }] : []),
          ]}
        />
        <EuiSpacer size="m" />
        {draft && canIssue && (
          <>
            {headerForm()}
            <EuiSpacer size="m" />
          </>
        )}
        <EuiTitle size="xxs"><h3>{t('einvoicing.lines.title')}</h3></EuiTitle>
        <LinesTable einvoice={einvoice} editable={draft && canIssue && !lines && !einvoice.self_invoice} descriptions={descriptions}
          withoutDdt={linesWith(einvoice.checks, 'deferred_requires_ddt')}
          onDescription={(number, text) => {
            editedRef.current = true
            setDescriptions((previous) => ({ ...previous, [number]: text }))
          }} />
        {draft && canIssue && free && (
          <>
            <EuiSpacer size="s" />
            {lines ? (
              <FreeLinesEditor lines={lines} onChange={(next) => { editedRef.current = true; setLines(next) }} pricesIncludeVat={form.prices_include_vat}
                natures={natures} naturesError={naturesError} customerId={form.customer_id} errors={lineErrors} disabled={Boolean(busy)} />
            ) : (
              <EuiButtonEmpty size="s" iconType="pencil" onClick={() => { editedRef.current = true; setLines(linesFromDraft(einvoice)) }} css={target} data-test-subj="einvoice-edit-lines">
                {t('einvoicing.detail.edit_lines')}
              </EuiButtonEmpty>
            )}
          </>
        )}
        <EuiSpacer size="m" />
        <EuiTitle size="xxs"><h3>{t('einvoicing.detail.summary')}</h3></EuiTitle>
        <SummaryTable einvoice={einvoice} />
        {(einvoice.transmissions?.length > 0 || einvoice.receipts?.length > 0) && <EuiHorizontalRule margin="m" />}
        <TransmissionsTable einvoice={einvoice} busy={busy}
          onDownload={(row) => download(`transmission:${row.id}`, transmissionXmlPath(id, row.id), row.file_name)} />
        {einvoice.receipts?.length > 0 && <EuiSpacer size="m" />}
        <ReceiptsTable einvoice={einvoice} busy={busy}
          onDownload={(row) => download(`receipt:${row.id}`, receiptFilePath(id, row.id), `ricevuta-${row.kind}.xml`)} />
        <EuiSpacer size="m" />
        <LinksList einvoice={einvoice} onOpen={(other) => onOpen?.(other)} />
        {einvoice.retention?.until && (
          <EuiText size="xs" color="subdued"><p data-test-subj="einvoice-retention">
            {t('einvoicing.detail.retention', { years: einvoice.retention.years, until: formatDay(einvoice.retention.until) })}
          </p></EuiText>
        )}
      </>
    )
  }

  const footer = () => {
    if (!einvoice || !canIssue) return null
    const button = (name, label, onClick, props = {}) => (
      <EuiFlexItem grow={false} key={name}>
        <OnlineOnly showReason={false}>
          <EuiButton size="s" isLoading={busy === name} isDisabled={Boolean(busy) && busy !== name} onClick={onClick} css={target}
            data-test-subj={`einvoice-${name.replace(/_/g, '-')}`} {...props}>
            {label}
          </EuiButton>
        </OnlineOnly>
      </EuiFlexItem>
    )
    const errors = einvoice.checks?.errors?.length ?? 0
    return (
      <EuiFlyoutFooter>
        {allowed('mark_sent') && (
          <>
            <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false} wrap>
              <EuiFlexItem style={{ minWidth: 200 }}>
                <EuiFormRow label={t('einvoicing.detail.sdi_id')} helpText={t('einvoicing.detail.sdi_id_help')} display="rowCompressed">
                  <EuiFieldText compressed maxLength={40} value={sdiId} onChange={(event) => setSdiId(event.target.value)} data-test-subj="einvoice-sdi-id" />
                </EuiFormRow>
              </EuiFlexItem>
              {button('mark_sent', t('einvoicing.detail.mark_sent'), markSent, { fill: true })}
            </EuiFlexGroup>
            <EuiSpacer size="s" />
          </>
        )}
        <EuiFlexGroup gutterSize="s" justifyContent="flexEnd" wrap responsive={false}>
          {allowed('delete') && button('delete', t('einvoicing.detail.delete'), remove, { color: 'danger' })}
          {allowed('refresh') && button('refresh', t('einvoicing.detail.refresh'), () => run('refresh', post('refresh'), { success: t('einvoicing.detail.refreshed') }))}
          {allowed('checks') && button('checks', t('einvoicing.detail.recheck'), recheck, { iconType: 'refresh', 'data-test-subj': 'einvoice-recheck' })}
          {allowed('edit') && dirty && (
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty size="s" isDisabled={Boolean(busy)} onClick={() => { apply(einvoice); setFailure(null) }} css={target} data-test-subj="einvoice-reset">
                {t('einvoicing.detail.reset')}
              </EuiButtonEmpty>
            </EuiFlexItem>
          )}
          {allowed('edit') && button('save', t('einvoicing.detail.save'), save, { isDisabled: !dirty || dueWithoutMethod || (Boolean(busy) && busy !== 'save') })}
          {allowed('download') && button('download_xml', t('einvoicing.detail.download_xml'), () => download('download_xml', xmlPath(id), einvoice.file_name || 'fattura.xml'), { iconType: 'download' })}
          {allowed('pdf') && button('pdf', t('einvoicing.detail.pdf'), () => download('pdf', pdfPath(id), 'copia-di-cortesia.pdf'), { iconType: 'document' })}
          {allowed('import_receipt') && button('import_receipt', t('einvoicing.detail.import_receipt'), () => setModal('receipt'), { iconType: 'importAction' })}
          {allowed('courtesy_copy') && button('courtesy_done', t('einvoicing.detail.courtesy_done'), courtesyDone)}
          {allowed('regenerate') && button('regenerate', t('einvoicing.detail.regenerate'), regenerate, { fill: true })}
          {allowed('discard') && button('discard', t('einvoicing.detail.discard'), () => setModal('discard'), { color: 'danger' })}
          {allowed('credit_note') && button('credit_note', t('einvoicing.detail.credit_note'), () => setModal('credit_note'), { color: 'warning' })}
          {allowed('generate') && button('generate', t('einvoicing.detail.generate'), generate, {
            fill: true, isDisabled: errors > 0 || dirty || (Boolean(busy) && busy !== 'generate'), title: errors > 0 ? t('einvoicing.detail.generate_blocked') : undefined,
          })}
        </EuiFlexGroup>
        {allowed('generate') && einvoice.source === 'partita' && (
          <>
            <EuiSpacer size="s" />
            <EuiFlexGroup justifyContent="flexEnd" responsive={false}>
              <EuiFlexItem grow={false}>
                <EuiSwitch compressed label={t('einvoicing.detail.link_payments')} checked={linkPayments}
                  onChange={(event) => setLinkPayments(event.target.checked)} data-test-subj="einvoice-link-payments" />
              </EuiFlexItem>
            </EuiFlexGroup>
          </>
        )}
      </EuiFlyoutFooter>
    )
  }

  return (
    <>
      <EuiFlyout onClose={onClose} size={layout === 'phone' ? 'fill' : 'l'} ownFocus aria-labelledby="einvoice-flyout-title" data-test-subj="einvoice-flyout">
        <EuiFlyoutHeader hasBorder>{header()}</EuiFlyoutHeader>
        <EuiFlyoutBody>{body()}</EuiFlyoutBody>
        {footer()}
      </EuiFlyout>
      {modal === 'discard' && (
        <ReasonModal
          title={t('einvoicing.detail.discard_title', { number: einvoice?.number_text ?? '' })}
          description={t('einvoicing.detail.discard_help')}
          label={t('credits.reason')}
          minLength={REASON_MIN}
          confirmText={t('einvoicing.detail.discard')}
          danger
          testSubj="einvoice-discard"
          onConfirm={discard}
          onCancel={() => setModal(null)}
        />
      )}
      {modal === 'credit_note' && (
        <ReasonModal
          title={t('einvoicing.detail.credit_note_title', { number: einvoice?.number_text ?? '' })}
          description={t('einvoicing.detail.credit_note_help')}
          label={t('credits.reason')}
          minLength={REASON_MIN}
          confirmText={t('einvoicing.detail.credit_note')}
          withDate
          dateLabel={t('einvoicing.fields.issued_on')}
          initialDate={millToday()}
          testSubj="einvoice-credit-note"
          onConfirm={creditNote}
          onCancel={() => setModal(null)}
        />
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
      {dialog}
    </>
  )
}
