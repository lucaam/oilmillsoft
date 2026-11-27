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
  CANDIDATE_SOURCES, EINVOICES_PATH, INVOICE_TYPES, NOTES_MAX, PAYMENT_METHODS, REASON_MAX, REASON_MIN, SELF_BILLED_SOURCES, SOURCES, errorDetails,
  errorText, formatDay, isPositiveDecimal, loadBilledMarks, loadCandidates, loadCodeTables, loadSeries, parsePrice, paymentMethodText, statusText,
} from './einvoicingApi'
// WH-P: what a buyer of bulk oil and an exempt supplier of the own account can be billed for
import { loadBulkSales, loadIntakes, loadOilPurchases } from '../purchases/purchasesApi'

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
//   `einvoice-new-unit-price`, else the price list's), always TD01 in its own series;
// - "Vendita di sfuso" (`bulk_sale`, WH-P): the buyer's bulk oil sales not voided
//   (`einvoice-new-bulk-sale-<id>`), TD01 or TD24 (a TD24 needs each sale's DDT; with the policy
//   bulk_sale_invoice_mode `ask` the type is always sent from the select);
// - "Acquisto conto proprio" (`purchase`, WH-P): the self-invoice of an exempt producer
//   (`einvoice-new-intake-<id>` its approved intakes, `einvoice-new-oil-<id>` its priced oil
//   purchases), always TD01 in the self-invoice series (AF), at the compensation rates;
//   for these two the candidates of the source (GET /einvoices/candidates/?source=) mark the rows
//   already on a live e-invoice, as for the partite: not chosen, with the e-invoice's number and
//   state (`<row>-billed`) and its link (`<row>-open`); a backend that does not list them yet (400
//   invalid_source) leaves the rows unmarked.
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
  // WH-P: the bulk sales, the intakes and the oil purchases chosen
  const [bulkSaleIds, setBulkSaleIds] = useState([])
  const [intakeIds, setIntakeIds] = useState([])
  const [oilPurchaseIds, setOilPurchaseIds] = useState([])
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
  // billed by the mill for its supplier (molenda, own account purchases): TD01, self-invoice series
  const selfBilled = SELF_BILLED_SOURCES.includes(source)
  const type = selfBilled ? 'TD01' : documentType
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
    setBulkSaleIds([])
    setIntakeIds([])
    setOilPurchaseIds([])
    if (!customerId || source === 'free') return undefined
    const request = new AbortController()
    const read = async () => {
      if (source === 'bulk_sale') {
        const [sales, marks] = await Promise.all([
          loadBulkSales({ buyer_id: customerId }, { signal: request.signal }),
          loadBilledMarks(customerId, source, { signal: request.signal }),
        ])
        return sales.filter((sale) => sale.destination === 'sale' && !sale.voided_at)
          .map((sale) => ({ ...sale, billing: marks?.get(`sale:${sale.id}`) ?? null }))
      }
      if (source === 'purchase') {
        const [intakes, purchases, marks] = await Promise.all([
          loadIntakes({ supplier_id: customerId, price_status: 'approved' }, { signal: request.signal }),
          loadOilPurchases({ supplier_id: customerId }, { signal: request.signal }),
          loadBilledMarks(customerId, source, { signal: request.signal }),
        ])
        return [
          ...intakes.map((row) => ({ ...row, target: 'intake', billing: marks?.get(`intake:${row.id}`) ?? null })),
          ...purchases.filter((row) => row.amount != null).map((row) => ({ ...row, target: 'oil', billing: marks?.get(`oil:${row.id}`) ?? null })),
        ]
      }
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
  const defaultSeries = useMemo(() => series.find((row) => row.self_invoice === selfBilled && (row.default_for ?? []).includes(type)) ?? null,
    [series, selfBilled, type])
  const seriesHelp = defaultSeries
    ? t('einvoicing.new.series_default', { series: defaultSeries.description ? `${defaultSeries.code} · ${defaultSeries.description}` : defaultSeries.code })
    : t('einvoicing.new.series_default_unknown')

  const seriesOptions = useMemo(() => [
    { value: '', text: t('einvoicing.new.default_series') },
    ...series.filter((row) => row.is_active && row.self_invoice === selfBilled && (row.document_types ?? []).includes(type))
      .map((row) => ({ value: row.code, text: row.description ? `${row.code} · ${row.description}` : row.code })),
  ], [series, selfBilled, t, type])

  const bodyOf = () => {
    const body = {
      source,
      ...(selfBilled ? {} : { document_type: documentType }),
      ...(issuedOn ? { issued_on: issuedOn } : {}),
      ...(seriesCode ? { series: seriesCode } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      ...(paymentMethod && dueDate ? { payment_due_date: dueDate } : {}),
    }
    if (source === 'partita') return { ...body, ticket_ids: ticketIds, ...(overrideShown && override.trim() ? { override_reason: override.trim() } : {}) }
    if (source === 'self_invoice') return { ...body, ticket_id: ticketIds[0], ...(unitPrice.trim() ? { unit_price: parsePrice(unitPrice) } : {}) }
    if (source === 'byproduct_sale') return { ...body, sale_id: Number(saleId), ...(askOverride && override.trim() ? { override_reason: override.trim() } : {}) }
    if (source === 'bulk_sale') return { ...body, sale_ids: bulkSaleIds }
    if (source === 'purchase') return { ...body, ...(intakeIds.length ? { intake_ids: intakeIds } : {}), ...(oilPurchaseIds.length ? { oil_purchase_ids: oilPurchaseIds } : {}) }
    const { errors, body: linesBody } = validateLines(lines, t)
    setLineErrors(errors)
    return linesBody ? { ...body, customer_id: Number(customerId), prices_include_vat: pricesIncludeVat, lines: linesBody } : null
  }

  const incomplete = () => {
    if (!customerId) return t('einvoicing.new.customer_required')
    if ((source === 'partita' || source === 'self_invoice') && !ticketIds.length) return t('einvoicing.new.ticket_required')
    if (source === 'byproduct_sale' && !saleId) return t('einvoicing.new.sale_required')
    if (source === 'bulk_sale' && !bulkSaleIds.length) return t('einvoicing.new.bulk_sale_required')
    if (source === 'purchase' && !intakeIds.length && !oilPurchaseIds.length) return t('einvoicing.new.purchase_required')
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

  // the live e-invoice that already bills a row (a draft too): its number or "bozza" and state, and
  // the link that opens it (`<testSubj>-billed`, `<testSubj>-open`)
  const billedNote = (billing, testSubj) => {
    if (!billing?.einvoice_id) return null
    const values = { number: billing.einvoice_number_text, id: billing.einvoice_id, type: billing.einvoice_document_type ?? '', status: statusText(billing.einvoice_status) }
    return (
      <EuiFlexGroup gutterSize="xs" alignItems="center" responsive={false} wrap css={{ marginLeft: 24, marginBottom: 4 }}>
        <EuiFlexItem grow={false}>
          <EuiBadge color="hollow" iconType="document" data-test-subj={`${testSubj}-billed`}>
            {billing.einvoice_number_text ? t('einvoicing.new.billed', values) : t('einvoicing.new.billed_draft', values)}
          </EuiBadge>
        </EuiFlexItem>
        {onOpen && (
          <EuiFlexItem grow={false}>
            <EuiText size="xs">
              <EuiLink onClick={() => onOpen(billing.einvoice_id)} css={target} data-test-subj={`${testSubj}-open`}>{t('einvoicing.new.open_billed')}</EuiLink>
            </EuiText>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    )
  }

  const candidatesList = () => {
    if (!customerId || source === 'free') return null
    if (candidatesError) {
      return <EuiCallOut color="danger" iconType="error" size="s" title={candidatesError} data-test-subj="einvoice-new-candidates-error" />
    }
    if (!candidates) return <EuiSkeletonText lines={2} />
    if (!candidates.length) {
      return <EuiCallOut size="s" iconType="iInCircle" title={t(`einvoicing.new.none_${source}`)} data-test-subj="einvoice-new-candidates-empty" />
    }
    const toggle = (setter) => (id) => setter((previous) => (previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id].sort((a, b) => a - b)))
    if (source === 'bulk_sale') {
      return (
        <div data-test-subj="einvoice-new-bulk-sales">
          {candidates.map((sale) => {
            const kg = (sale.lines || []).map((line) => `${line.tank_code} ${formatKg(line.kg)}`).join(', ')
            const note = sale.delivery_note?.status === 'issued' ? t('einvoicing.new.bulk_sale_ddt', { number: sale.delivery_note.number, year: sale.delivery_note.year }) : t('einvoicing.new.bulk_sale_no_ddt')
            const testSubj = `einvoice-new-bulk-sale-${sale.id}`
            return (
              <div key={sale.id}>
                <EuiCheckbox id={testSubj} checked={bulkSaleIds.includes(sale.id)} disabled={Boolean(sale.billing)} onChange={() => toggle(setBulkSaleIds)(sale.id)}
                  label={t('einvoicing.new.bulk_sale_label', { id: sale.id, date: formatDay(String(sale.delivered_at ?? '').slice(0, 10)), kg, amount: formatEuro(sale.taxable_amount), note })}
                  css={target} data-test-subj={testSubj} />
                {billedNote(sale.billing, testSubj)}
              </div>
            )
          })}
        </div>
      )
    }
    if (source === 'purchase') {
      return (
        <div data-test-subj="einvoice-new-purchases">
          {candidates.map((row) => {
            const intake = row.target === 'intake'
            const testSubj = intake ? `einvoice-new-intake-${row.id}` : `einvoice-new-oil-${row.id}`
            return (
              <div key={intake ? `i${row.id}` : `o${row.id}`}>
                {intake ? (
                  <EuiCheckbox id={testSubj} checked={intakeIds.includes(row.id)} disabled={Boolean(row.billing)} onChange={() => toggle(setIntakeIds)(row.id)}
                    label={t('einvoicing.new.intake_label', { id: row.id, date: formatDay(String(row.received_at ?? '').slice(0, 10)), kg: formatKg(row.kg, 3), amount: formatEuro(row.amount) })}
                    css={target} data-test-subj={testSubj} />
                ) : (
                  <EuiCheckbox id={testSubj} checked={oilPurchaseIds.includes(row.id)} disabled={Boolean(row.billing)} onChange={() => toggle(setOilPurchaseIds)(row.id)}
                    label={t('einvoicing.new.oil_purchase_label', { id: row.id, date: formatDay(String(row.purchased_at ?? '').slice(0, 10)), kg: formatKg(row.kg), amount: formatEuro(row.amount) })}
                    css={target} data-test-subj={testSubj} />
                )}
                {billedNote(row.billing, testSubj)}
              </div>
            )
          })}
        </div>
      )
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
          {!selfBilled && (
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
