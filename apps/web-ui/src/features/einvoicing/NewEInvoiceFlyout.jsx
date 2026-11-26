import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiCheckbox,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiLink,
  EuiRadio,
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
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import FreeLinesEditor, { emptyLine, validateLines } from './FreeLinesEditor'
import {
  CANDIDATE_SOURCES, EINVOICES_PATH, INVOICE_TYPES, NOTES_MAX, PAYMENT_METHODS, REASON_MAX, REASON_MIN, SOURCES, errorDetails, errorText,
  formatDay, isPositiveDecimal, loadCandidates, loadCodeTables, loadSeries, parsePrice, paymentMethodText, statusText,
} from './einvoicingApi'

// A new draft (docs/specs/parere-ondata-g.md §3.2), `einvoice-new`, from what it bills
// (`einvoice-new-source-<source>`):
// - "Partite" (`partita`): the customer's partite from the milling on, as the server lists them
//   (GET /einvoices/candidates/, wave G: `einvoice-new-ticket-<id>`, with their olives' kg and the
//   gross total of their charges, computed so far while open), TD01 or TD24; one with open
//   charges cannot be billed, nor one already on a live e-invoice (a draft too: its number and
//   state `einvoice-new-ticket-<id>-billed`, opened with `einvoice-new-ticket-<id>-open`); one
//   certified by another document (`einvoice-new-ticket-<id>-certified`) only by an administrator,
//   whose reason is asked as soon as it is chosen;
// - "Vendita sottoprodotti" (`byproduct_sale`): one of the customer's sales still without a
//   document (`einvoice-new-sale-<id>`);
// - "Libera" (`free`): the lines typed by the office (FreeLinesEditor), gross or net;
// - "Autofattura molenda" (`self_invoice`): the oil of the molenda an exempt producer gave (the
//   candidates with a molenda delivered, `einvoice-new-ticket-<id>`, the value per kg
//   `einvoice-new-unit-price`, else the price list's), always TD01 in its own series.
// Common fields: type `einvoice-new-type`, date `einvoice-new-date` (empty: the server's default,
// a TD01 of partite the day of their effettuazione, a TD24 the last operation's, else the
// generation's), series `einvoice-new-series` (empty: the default the server names, the series whose
// `default_for` lists the type: GET /einvoices/series/), payment `einvoice-new-payment` and its
// due date `einvoice-new-due`, notes `einvoice-new-notes`. A partita already certified by another
// document (409 already_certified) is billed only by an administrator with a reason
// (`einvoice-new-override`, can(user, 'einvoice.override')). Saved with `einvoice-new-save`
// (Idempotency-Key, online only); the draft opens with its warnings: onCreated(draft).
// Props: { user, onClose, onCreated, onOpen? (id: the e-invoice that already bills a partita) }
export default function NewEInvoiceFlyout({ user, onClose, onCreated, onOpen }) {
  const { t } = useTranslation()
  const { layout, touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const [source, setSource] = useState('partita')
  const [customerId, setCustomerId] = useState('')
  const [documentType, setDocumentType] = useState('TD01')
  const [issuedOn, setIssuedOn] = useState('')
  const [seriesCode, setSeriesCode] = useState('')
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [ticketIds, setTicketIds] = useState([])
  const [saleId, setSaleId] = useState('')
  const [unitPrice, setUnitPrice] = useState('')
  const [pricesIncludeVat, setPricesIncludeVat] = useState(true)
  const [lines, setLines] = useState(() => [emptyLine()])
  const [lineErrors, setLineErrors] = useState({})
  const [override, setOverride] = useState('')
  const [askOverride, setAskOverride] = useState(false)
  const [candidates, setCandidates] = useState(null) // partite (the server's candidates) or sales of the customer
  const [candidatesLimit, setCandidatesLimit] = useState(null)
  const [candidatesError, setCandidatesError] = useState('')
  const [series, setSeries] = useState([])
  const [natures, setNatures] = useState([])
  const [naturesError, setNaturesError] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(null)
  const keyRef = useRef(null)
  const busyRef = useRef(false)
  const selfInvoice = source === 'self_invoice'
  const type = selfInvoice ? 'TD01' : documentType
  const canOverride = can(user, 'einvoice.override')

  useEffect(() => {
    const request = new AbortController()
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch(() => setSeries([]))
    return () => request.abort()
  }, [])
  const day = issuedOn || millToday()
  useEffect(() => {
    if (source !== 'free') return undefined
    const request = new AbortController()
    setNaturesError('')
    loadCodeTables(day, { signal: request.signal }).then((tables) => setNatures(tables?.vat_natures ?? [])).catch((err) => {
      if (err?.name === 'AbortError') return
      setNatures([])
      setNaturesError(errorText(err, 'einvoicing.lines.natures_failed'))
    })
    return () => request.abort()
  }, [source, day])

  // what the customer can be billed for: its partite as the server lists them (the candidates,
  // each with the e-invoice that already bills it: never guessed here) or its sales without a
  // document; a failed read says so, it is never "nothing to bill"
  useEffect(() => {
    setCandidates(null)
    setCandidatesLimit(null)
    setCandidatesError('')
    setTicketIds([])
    setSaleId('')
    if (!customerId || source === 'free') return undefined
    const request = new AbortController()
    const read = async () => {
      if (source === 'byproduct_sale') {
        const data = await apiFetch(`/byproducts/sales/?customer_id=${customerId}&without_document=1&page_size=100`, { signal: request.signal })
        return (data?.results ?? []).filter((sale) => !sale.voided_at)
      }
      if (!CANDIDATE_SOURCES.includes(source)) return []
      const answer = await loadCandidates(customerId, source, { signal: request.signal })
      setCandidatesLimit(Number.isInteger(answer?.limit) ? answer.limit : null)
      return Array.isArray(answer?.results) ? answer.results : []
    }
    read().then(setCandidates).catch((err) => {
      if (err?.name === 'AbortError') return
      setCandidatesError(errorText(err, 'einvoicing.new.candidates_failed'))
    })
    return () => request.abort()
  }, [customerId, source])

  // another source or customer: the refusal and the administrator's reason were about the other one
  useEffect(() => {
    setFailure(null)
    setAskOverride(false)
  }, [source, customerId])

  // a partita certified by another document: the administrator's reason is asked as soon as one is
  // chosen (the server would refuse it with already_certified), the office cannot choose it
  const certifiedIds = useMemo(() => new Set(source === 'partita' ? (candidates ?? [])
    .filter((row) => isPositiveDecimal(row.certified)).map((row) => row.ticket_id) : []), [candidates, source])
  const overrideShown = askOverride || (canOverride && ticketIds.some((id) => certifiedIds.has(id)))

  // the series a draft of this type takes when none is chosen: the server's rule (`default_for`)
  const defaultSeries = useMemo(() => series.find((row) => row.self_invoice === selfInvoice && (row.default_for ?? []).includes(type)) ?? null,
    [series, selfInvoice, type])
  const seriesHelp = defaultSeries
    ? t('einvoicing.new.series_default', { series: defaultSeries.description ? `${defaultSeries.code} · ${defaultSeries.description}` : defaultSeries.code })
    : t('einvoicing.new.series_default_unknown')

  const seriesOptions = useMemo(() => [
    { value: '', text: t('einvoicing.new.default_series') },
    ...series.filter((row) => row.is_active && row.self_invoice === selfInvoice && (row.document_types ?? []).includes(type))
      .map((row) => ({ value: row.code, text: row.description ? `${row.code} · ${row.description}` : row.code })),
  ], [series, selfInvoice, t, type])

  const bodyOf = () => {
    const body = {
      source,
      ...(selfInvoice ? {} : { document_type: documentType }),
      ...(issuedOn ? { issued_on: issuedOn } : {}),
      ...(seriesCode ? { series: seriesCode } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      ...(paymentMethod && dueDate ? { payment_due_date: dueDate } : {}),
    }
    if (source === 'partita') return { ...body, ticket_ids: ticketIds, ...(overrideShown && override.trim() ? { override_reason: override.trim() } : {}) }
    if (source === 'self_invoice') return { ...body, ticket_id: ticketIds[0], ...(unitPrice.trim() ? { unit_price: parsePrice(unitPrice) } : {}) }
    if (source === 'byproduct_sale') return { ...body, sale_id: Number(saleId), ...(askOverride && override.trim() ? { override_reason: override.trim() } : {}) }
    const { errors, body: linesBody } = validateLines(lines, t)
    setLineErrors(errors)
    return linesBody ? { ...body, customer_id: Number(customerId), prices_include_vat: pricesIncludeVat, lines: linesBody } : null
  }

  const incomplete = () => {
    if (!customerId) return t('einvoicing.new.customer_required')
    if ((source === 'partita' || source === 'self_invoice') && !ticketIds.length) return t('einvoicing.new.ticket_required')
    if (source === 'byproduct_sale' && !saleId) return t('einvoicing.new.sale_required')
    if (source === 'self_invoice' && unitPrice.trim() && !parsePrice(unitPrice)) return t('einvoicing.lines.invalid_price')
    if (dueDate && !paymentMethod) return t('einvoicing.detail.due_needs_method')
    if (overrideShown && (override.trim().length < REASON_MIN)) return t('credits.reason_short', { min: REASON_MIN })
    return ''
  }

  const save = async () => {
    if (busyRef.current) return
    const missing = incomplete()
    if (missing) {
      setFailure({ text: missing, details: [] })
      return
    }
    const body = bodyOf()
    if (!body) {
      setFailure({ text: t('einvoicing.new.fix_lines'), details: [] })
      return
    }
    busyRef.current = true
    setBusy(true)
    setFailure(null)
    // the same key while the same body is retried after a network error, a new one otherwise
    const fingerprint = JSON.stringify(body)
    if (keyRef.current?.fingerprint !== fingerprint) keyRef.current = { fingerprint, key: newIdempotencyKey() }
    try {
      const draft = await apiFetch(EINVOICES_PATH, { method: 'POST', body, idempotencyKey: keyRef.current.key })
      keyRef.current = null
      onCreated(draft)
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      // already certified by another document: an administrator may bill it anyway, with a reason
      if (err instanceof ApiError && err.code === 'already_certified' && canOverride) setAskOverride(true)
      setFailure({
        text: errorText(err, 'einvoicing.new.failed'), details: errorDetails(err), code: err?.code ?? null,
        // already_invoiced: the e-invoice that bills it meanwhile (the candidates were read before)
        einvoiceId: err instanceof ApiError && Number.isInteger(err.data?.einvoice_id) ? err.data.einvoice_id : null,
      })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  // the date the server gives a draft when the field is empty (wave G, review F-1)
  const dateHelp = type === 'TD24' ? t('einvoicing.new.date_help_deferred')
    : source === 'partita' ? t('einvoicing.new.date_help_partita') : t('einvoicing.new.date_help')

  const toggleTicket = (id) => setTicketIds((previous) => {
    if (selfInvoice) return [id]
    return previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id].sort((a, b) => a - b)
  })

  const candidatesList = () => {
    if (!customerId || source === 'free') return null
    if (candidatesError) {
      return <EuiCallOut color="danger" iconType="error" size="s" title={candidatesError} data-test-subj="einvoice-new-candidates-error" />
    }
    if (!candidates) return <EuiSkeletonText lines={2} />
    if (!candidates.length) {
      return <EuiCallOut size="s" iconType="iInCircle" title={t(`einvoicing.new.none_${source}`)} data-test-subj="einvoice-new-candidates-empty" />
    }
    if (source === 'byproduct_sale') {
      return (
        <div data-test-subj="einvoice-new-sales">
          {candidates.map((sale) => (
            <EuiRadio key={sale.id} id={`einvoice-new-sale-${sale.id}`} checked={saleId === String(sale.id)} onChange={() => setSaleId(String(sale.id))}
              label={t('einvoicing.new.sale_label', { date: formatDay(sale.sold_on), amount: formatEuro(sale.amount), kg: formatKg(sale.kg) })}
              css={target} data-test-subj={`einvoice-new-sale-${sale.id}`} />
          ))}
        </div>
      )
    }
    return (
      <div data-test-subj="einvoice-new-tickets">
        {candidates.map((row) => {
          const id = row.ticket_id
          const closed = Boolean(row.charges_closed)
          const billed = Boolean(row.einvoice_id)
          const certified = certifiedIds.has(id)
          // the gross of its charges: final once closed, computed so far while open
          const total = row.charges_total == null ? null : formatEuro(row.charges_total)
          const state = closed
            ? (total ? t('einvoicing.new.charges_closed_total', { amount: total }) : t('einvoicing.new.charges_closed'))
            : (total ? t('einvoicing.new.charges_open_total', { amount: total }) : t('einvoicing.new.charges_open'))
          const kg = row.olives_kg == null ? '—' : formatKg(row.olives_kg)
          const label = t('einvoicing.new.ticket_label', { number: row.queue_number, campaign: row.campaign, kg, state })
          const molenda = selfInvoice ? ` · ${t('einvoicing.new.molenda_kg', { kg: formatKg(row.molenda_kg, 3) })}` : ''
          const Control = selfInvoice ? EuiRadio : EuiCheckbox
          // on a live e-invoice (a draft too) it is billed there: delete the draft, or reverse the
          // invoice with a credit note, first
          const blocked = billed || (!selfInvoice && !closed) || (certified && !canOverride)
          const billedValues = { number: row.einvoice_number_text, id: row.einvoice_id, type: row.einvoice_document_type ?? '', status: statusText(row.einvoice_status) }
          return (
            <div key={id} data-test-subj={`einvoice-new-candidate-${id}`}>
              <Control id={`einvoice-new-ticket-${id}`} checked={ticketIds.includes(id)} disabled={blocked}
                onChange={() => toggleTicket(id)} label={`${label}${molenda}`} css={target} data-test-subj={`einvoice-new-ticket-${id}`} />
              {(billed || certified) && (
                <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap css={{ marginLeft: 24, marginBottom: 4 }}>
                  {billed && (
                    <EuiFlexItem grow={false}>
                      <EuiBadge color="hollow" iconType="document" data-test-subj={`einvoice-new-ticket-${id}-billed`}>
                        {row.einvoice_number_text ? t('einvoicing.new.billed', billedValues) : t('einvoicing.new.billed_draft', billedValues)}
                      </EuiBadge>
                    </EuiFlexItem>
                  )}
                  {billed && onOpen && (
                    <EuiFlexItem grow={false}>
                      <EuiText size="xs">
                        <EuiLink onClick={() => onOpen(row.einvoice_id)} css={target} data-test-subj={`einvoice-new-ticket-${id}-open`}>
                          {t('einvoicing.new.open_billed')}
                        </EuiLink>
                      </EuiText>
                    </EuiFlexItem>
                  )}
                  {certified && (
                    <EuiFlexItem grow={false}>
                      <EuiBadge color="warning" data-test-subj={`einvoice-new-ticket-${id}-certified`}
                        title={canOverride ? t('einvoicing.new.override_help') : t('einvoicing.new.override_admins')}>
                        {t('einvoicing.new.certified', { amount: formatEuro(row.certified) })}
                      </EuiBadge>
                    </EuiFlexItem>
                  )}
                </EuiFlexGroup>
              )}
            </div>
          )
        })}
        {candidatesLimit !== null && candidates.length >= candidatesLimit && (
          <EuiText size="xs" color="subdued"><p data-test-subj="einvoice-new-candidates-limit">{t('einvoicing.new.candidates_limit', { count: candidatesLimit })}</p></EuiText>
        )}
      </div>
    )
  }

  return (
    <EuiFlyout onClose={onClose} size={layout === 'phone' ? 'fill' : 'm'} ownFocus aria-labelledby="einvoice-new-title" data-test-subj="einvoice-new">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="einvoice-new-title">{t('einvoicing.new.title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiFormRow fullWidth label={t('einvoicing.new.source')}>
          <EuiButtonGroup
            legend={t('einvoicing.new.source')}
            buttonSize={touch ? 'm' : 's'}
            isFullWidth
            options={SOURCES.map((id) => ({ id, label: t(`einvoicing.sources.${id}`), 'data-test-subj': `einvoice-new-source-${id}` }))}
            idSelected={source}
            onChange={(id) => setSource(id)}
            data-test-subj="einvoice-new-source"
          />
        </EuiFormRow>
        <EuiText size="xs" color="subdued"><p>{t(`einvoicing.new.source_help.${source}`)}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiFormRow fullWidth label={t('einvoicing.columns.customer')}>
          <CustomerComboBox value={customerId} onChange={(id) => setCustomerId(id ? String(id) : '')} data-test-subj="einvoice-new-customer" />
        </EuiFormRow>
        {candidatesList()}
        {selfInvoice && ticketIds.length > 0 && (
          <EuiFormRow label={t('einvoicing.new.unit_price')} helpText={t('einvoicing.new.unit_price_help')}>
            <EuiFieldText inputMode="decimal" append="€/kg" value={unitPrice} onChange={(event) => setUnitPrice(event.target.value)} data-test-subj="einvoice-new-unit-price" />
          </EuiFormRow>
        )}
        {source === 'free' && (
          <>
            <EuiSpacer size="s" />
            <EuiSwitch label={t('einvoicing.fields.prices_include_vat')} checked={pricesIncludeVat} onChange={(event) => setPricesIncludeVat(event.target.checked)}
              data-test-subj="einvoice-new-vat-mode" />
            <EuiSpacer size="s" />
            <FreeLinesEditor lines={lines} onChange={setLines} pricesIncludeVat={pricesIncludeVat} natures={natures} naturesError={naturesError} customerId={customerId}
              errors={lineErrors} disabled={busy} />
          </>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup gutterSize="m" wrap>
          {!selfInvoice && (
            <EuiFlexItem style={{ minWidth: 200 }}>
              <EuiFormRow label={t('einvoicing.fields.document_type')} helpText={t(`einvoicing.document_type_help.${documentType}`)}>
                <EuiSelect options={INVOICE_TYPES.map((value) => ({ value, text: `${value} · ${t(`einvoicing.document_types.${value}`)}` }))}
                  value={documentType} onChange={(event) => { setDocumentType(event.target.value); setSeriesCode('') }} data-test-subj="einvoice-new-type" />
              </EuiFormRow>
            </EuiFlexItem>
          )}
          <EuiFlexItem style={{ minWidth: 160 }}>
            <EuiFormRow label={t('einvoicing.fields.issued_on')} helpText={dateHelp}>
              <EuiFieldText type="date" max={millToday()} value={issuedOn} onChange={(event) => setIssuedOn(event.target.value)} data-test-subj="einvoice-new-date" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 140 }}>
            <EuiFormRow label={t('einvoicing.fields.series')} helpText={seriesCode ? undefined : seriesHelp}>
              <EuiSelect options={seriesOptions} value={seriesCode} onChange={(event) => setSeriesCode(event.target.value)} data-test-subj="einvoice-new-series" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem style={{ minWidth: 220 }}>
            <EuiFormRow label={t('einvoicing.fields.payment_method')}>
              <EuiSelect options={[{ value: '', text: '—' }, ...PAYMENT_METHODS.map((code) => ({ value: code, text: paymentMethodText(code) }))]}
                value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)} data-test-subj="einvoice-new-payment" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 160 }}>
            <EuiFormRow label={t('einvoicing.fields.payment_due_date')}>
              <EuiFieldText type="date" value={dueDate} disabled={!paymentMethod} onChange={(event) => setDueDate(event.target.value)} data-test-subj="einvoice-new-due" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFormRow fullWidth label={t('einvoicing.fields.notes')} helpText={t('einvoicing.detail.notes_help')}>
          <EuiTextArea fullWidth rows={2} maxLength={NOTES_MAX} value={notes} onChange={(event) => setNotes(event.target.value)} data-test-subj="einvoice-new-notes" />
        </EuiFormRow>
        {overrideShown && (
          <EuiFormRow fullWidth label={t('einvoicing.new.override')} helpText={`${t('einvoicing.new.override_help')} ${t('credits.no_personal_data')}`}>
            <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={override} onChange={(event) => setOverride(event.target.value)} data-test-subj="einvoice-new-override" />
          </EuiFormRow>
        )}
        {failure && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut color="danger" iconType="error" size="s" title={failure.text} data-test-subj="einvoice-new-error">
              {failure.details?.length > 0 && <ul>{failure.details.map((text, index) => <li key={index}>{text}</li>)}</ul>}
              {failure.code === 'already_certified' && !canOverride && <p>{t('einvoicing.new.override_admins')}</p>}
              {failure.einvoiceId && onOpen && (
                <EuiButtonEmpty size="xs" onClick={() => onOpen(failure.einvoiceId)} css={target} data-test-subj="einvoice-new-open-other">
                  {t('einvoicing.detail.open_other')}
                </EuiButtonEmpty>
              )}
            </EuiCallOut>
          </>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="einvoice-new-cancel">{t('einvoicing.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={save} css={target} data-test-subj="einvoice-new-save">{t('einvoicing.new.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
