import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Anchor, Box, Button, Checkbox, Group, List, NativeSelect, Radio, Skeleton, Stack, Switch, Text, Textarea } from '@mantine/core'
import { can } from '../../capabilities'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDate, formatEuro, formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DateField, DecimalInput, ErrorAlert, FormDrawer, StatusBadge } from '../../ui'
import { newIdempotencyKey } from '../credits/creditsApi'
import FreeLinesEditor, { emptyLine, validateLines } from './FreeLinesEditor'
import { CANDIDATE_SOURCES, EINVOICES_PATH, INVOICE_TYPES, MEMBER_SOURCES, NOTES_MAX, PAYMENT_METHODS, REASON_MAX, REASON_MIN, SELF_BILLED_SOURCES, SOURCES, einvoiceLabel, errorDetails, errorText, isPositiveDecimal, loadBilledMarks, loadCandidates, loadCodeTables, loadReplaceable, loadSeries, parsePrice, paymentMethodText, seriesForSource, statusText } from './einvoicingApi'
import { loadBulkSales, loadIntakes, loadOilPurchases } from '../purchases/purchasesApi'

// A new draft, from what it bills:
// - "Partite": the customer's partite from the milling on, as the server lists them (the
//   candidates), TD01 or TD24; one with open charges cannot be billed, nor one already on a live
//   e-invoice (its number and state, and the link that opens it); one certified by another
//   document only by an administrator, whose reason is asked as soon as it is chosen;
// - "Vendita sottoprodotti": one of the customer's sales still without a document;
// - "Libera": the lines typed by the office, gross or net;
// - "Autofattura molenda": the oil of the molenda an exempt producer gave, always TD01 in its
//   own series, at the value per kg typed or the price list's;
// - "Vendita di sfuso": the buyer's bulk sales not voided, TD01 or TD24 (with each sale's DDT);
// - "Acquisto conto proprio": the self-invoice of an exempt producer's approved intakes and priced
//   oil purchases, TD01 in the self-invoice series; for these two the candidates mark the rows
//   already on a live e-invoice, as for the partite (a backend that does not list them leaves the
//   rows unmarked).
// Empty date and series: the server's defaults. The discarded invoice it replaces is optional:
// without one the server links the only discarded invoice that billed the same operations.
// Saved with an Idempotency-Key, online only; the draft opens with its warnings: onCreated(draft).
// Props: { user, onClose, onCreated, onOpen? (id: the e-invoice that already bills a partita),
// initial? ({ source, customerId, replacesId }: the replacement of a discarded invoice) }
export default function NewEInvoiceFlyout({ user, onClose, onCreated, onOpen, initial = {} }) {
  const { t } = useTranslation()
  const sourceLabelId = useId()
  const [source, setSource] = useState(initial.source ?? 'partita')
  const [customerId, setCustomerId] = useState(initial.customerId ? String(initial.customerId) : '')
  const [replacesId, setReplacesId] = useState(initial.replacesId ? String(initial.replacesId) : '')
  const [replaceable, setReplaceable] = useState(null) // the customer's discarded invoices a draft may replace
  const [replaceableError, setReplaceableError] = useState('')
  const [replaceableAttempt, setReplaceableAttempt] = useState(0)
  const [documentType, setDocumentType] = useState('TD01')
  const [issuedOn, setIssuedOn] = useState('')
  const [seriesCode, setSeriesCode] = useState('')
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [ticketIds, setTicketIds] = useState([])
  const [saleId, setSaleId] = useState('')
  // the bulk sales, the intakes and the oil purchases chosen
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
    loadSeries({ signal: request.signal }).then((rows) => setSeries(Array.isArray(rows) ? rows : [])).catch((err) => {
      if (err?.name !== 'AbortError') setSeries([])
    })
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

  useEffect(() => {
    setReplaceable(null)
    setReplaceableError('')
    if (!customerId) return undefined
    const request = new AbortController()
    loadReplaceable(customerId, { signal: request.signal }).then(setReplaceable).catch((err) => {
      if (err?.name !== 'AbortError') setReplaceableError(errorText(err, 'einvoicing.new.replaces_failed'))
    })
    return () => request.abort()
  }, [customerId, replaceableAttempt])
  // an invoice replaces one of its own kind: the mill's invoice another invoice, a self-invoice another
  // self-invoice; a members' settlement (a self-invoice too) only through its own source, never here
  const replaceOptions = (replaceable ?? []).filter((row) => Boolean(row.self_invoice) === selfBilled && !MEMBER_SOURCES.includes(row.source))
  // while the list is read the choice stays as it came (the server checks it anyway)
  const replacesChoice = replaceable === null || replaceOptions.some((row) => String(row.id) === replacesId) ? replacesId : ''
  const replacesShown = !replaceableError && replaceOptions.length > 0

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
    { value: '', label: t('einvoicing.new.default_series') },
    ...series.filter((row) => row.is_active && row.self_invoice === selfBilled && (row.document_types ?? []).includes(type) && seriesForSource(row, source))
      .map((row) => ({ value: row.code, label: row.description ? `${row.code} · ${row.description}` : row.code })),
  ], [series, selfBilled, source, t, type])

  const bodyOf = () => {
    const body = {
      source,
      ...(selfBilled ? {} : { document_type: documentType }),
      ...(issuedOn ? { issued_on: issuedOn } : {}),
      ...(seriesCode ? { series: seriesCode } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      ...(paymentMethod && dueDate ? { payment_due_date: dueDate } : {}),
      ...(replacesChoice ? { replaces_id: Number(replacesChoice) } : {}),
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
        field: err instanceof ApiError ? err.data?.field ?? null : null,
        // already_invoiced: the e-invoice that bills it meanwhile (the candidates were read before)
        einvoiceId: err instanceof ApiError && Number.isInteger(err.data?.einvoice_id) ? err.data.einvoice_id : null,
      })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  // the date the server gives a draft when the field is empty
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
      <Group gap={6} ml={30} mb={4} wrap="wrap">
        <StatusBadge tone="neutral" variant="outline" data-test-subj={`${testSubj}-billed`}>
          {billing.einvoice_number_text ? t('einvoicing.new.billed', values) : t('einvoicing.new.billed_draft', values)}
        </StatusBadge>
        {onOpen && (
          <Anchor component="button" type="button" size="xs" onClick={() => onOpen(billing.einvoice_id)} data-test-subj={`${testSubj}-open`}>
            {t('einvoicing.new.open_billed')}
          </Anchor>
        )}
      </Group>
    )
  }

  const candidatesList = () => {
    if (!customerId || source === 'free') return null
    if (candidatesError) return <ErrorAlert error={candidatesError} data-test-subj="einvoice-new-candidates-error" />
    if (!candidates) return <Stack gap="xs"><Skeleton height={14} /><Skeleton height={14} /></Stack>
    if (!candidates.length) {
      return <Text size="sm" c="dimmed" data-test-subj="einvoice-new-candidates-empty">{t(`einvoicing.new.none_${source}`)}</Text>
    }
    const toggle = (setter) => (id) => setter((previous) => (previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id].sort((a, b) => a - b)))
    if (source === 'bulk_sale') {
      return (
        <Stack gap={6} data-test-subj="einvoice-new-bulk-sales">
          {candidates.map((sale) => {
            const kg = (sale.lines || []).map((line) => `${line.tank_code} ${formatKg(line.kg)}`).join(', ')
            const note = sale.delivery_note?.status === 'issued' ? t('einvoicing.new.bulk_sale_ddt', { number: sale.delivery_note.number, year: sale.delivery_note.year }) : t('einvoicing.new.bulk_sale_no_ddt')
            const testSubj = `einvoice-new-bulk-sale-${sale.id}`
            return (
              <Box key={sale.id}>
                <Checkbox checked={bulkSaleIds.includes(sale.id)} disabled={Boolean(sale.billing)} onChange={() => toggle(setBulkSaleIds)(sale.id)}
                  label={t('einvoicing.new.bulk_sale_label', { id: sale.id, date: formatDate(String(sale.delivered_at ?? '').slice(0, 10)), kg, amount: formatEuro(sale.taxable_amount), note })}
                  data-test-subj={testSubj} />
                {billedNote(sale.billing, testSubj)}
              </Box>
            )
          })}
        </Stack>
      )
    }
    if (source === 'purchase') {
      return (
        <Stack gap={6} data-test-subj="einvoice-new-purchases">
          {candidates.map((row) => {
            const intake = row.target === 'intake'
            const testSubj = intake ? `einvoice-new-intake-${row.id}` : `einvoice-new-oil-${row.id}`
            return (
              <Box key={intake ? `i${row.id}` : `o${row.id}`}>
                {intake ? (
                  <Checkbox checked={intakeIds.includes(row.id)} disabled={Boolean(row.billing)} onChange={() => toggle(setIntakeIds)(row.id)}
                    label={t('einvoicing.new.intake_label', { id: row.id, date: formatDate(String(row.received_at ?? '').slice(0, 10)), kg: formatKg(row.kg, 3), amount: formatEuro(row.amount) })}
                    data-test-subj={testSubj} />
                ) : (
                  <Checkbox checked={oilPurchaseIds.includes(row.id)} disabled={Boolean(row.billing)} onChange={() => toggle(setOilPurchaseIds)(row.id)}
                    label={t('einvoicing.new.oil_purchase_label', { id: row.id, date: formatDate(String(row.purchased_at ?? '').slice(0, 10)), kg: formatKg(row.kg), amount: formatEuro(row.amount) })}
                    data-test-subj={testSubj} />
                )}
                {billedNote(row.billing, testSubj)}
              </Box>
            )
          })}
        </Stack>
      )
    }
    if (source === 'byproduct_sale') {
      return (
        <Stack gap={6} data-test-subj="einvoice-new-sales">
          {candidates.map((sale) => (
            <Radio key={sale.id} checked={saleId === String(sale.id)} onChange={() => setSaleId(String(sale.id))}
              label={t('einvoicing.new.sale_label', { date: formatDate(sale.sold_on), amount: formatEuro(sale.amount), kg: formatKg(sale.kg) })}
              wrapperProps={{ 'data-test-subj': `einvoice-new-sale-${sale.id}` }} />
          ))}
        </Stack>
      )
    }
    return (
      <Stack gap={6} data-test-subj="einvoice-new-tickets">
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
          const Control = selfInvoice ? Radio : Checkbox
          // on a live e-invoice (a draft too) it is billed there: delete the draft, or reverse the
          // invoice with a credit note, first
          const blocked = billed || (!selfInvoice && !closed) || (certified && !canOverride)
          const billedValues = { number: row.einvoice_number_text, id: row.einvoice_id, type: row.einvoice_document_type ?? '', status: statusText(row.einvoice_status) }
          return (
            <Box key={id} data-test-subj={`einvoice-new-candidate-${id}`}>
              {/* as the E2E read them: a radio's subject on its root, a checkbox's on its input */}
              <Control checked={ticketIds.includes(id)} disabled={blocked} onChange={() => toggleTicket(id)} label={`${label}${molenda}`}
                {...(selfInvoice ? { wrapperProps: { 'data-test-subj': `einvoice-new-ticket-${id}` } } : { 'data-test-subj': `einvoice-new-ticket-${id}` })} />
              {(billed || certified) && (
                <Group gap={6} ml={30} mb={4} wrap="wrap">
                  {billed && (
                    <StatusBadge tone="neutral" variant="outline" data-test-subj={`einvoice-new-ticket-${id}-billed`}>
                      {row.einvoice_number_text ? t('einvoicing.new.billed', billedValues) : t('einvoicing.new.billed_draft', billedValues)}
                    </StatusBadge>
                  )}
                  {billed && onOpen && (
                    <Anchor component="button" type="button" size="xs" onClick={() => onOpen(row.einvoice_id)} data-test-subj={`einvoice-new-ticket-${id}-open`}>
                      {t('einvoicing.new.open_billed')}
                    </Anchor>
                  )}
                  {certified && (
                    <StatusBadge tone="warning" data-test-subj={`einvoice-new-ticket-${id}-certified`}
                      title={canOverride ? t('einvoicing.new.override_help') : t('einvoicing.new.override_admins')}>
                      {t('einvoicing.new.certified', { amount: formatEuro(row.certified) })}
                    </StatusBadge>
                  )}
                </Group>
              )}
            </Box>
          )
        })}
        {candidatesLimit !== null && candidates.length >= candidatesLimit && (
          <Text size="xs" c="dimmed" data-test-subj="einvoice-new-candidates-limit">{t('einvoicing.new.candidates_limit', { count: candidatesLimit })}</Text>
        )}
      </Stack>
    )
  }

  // the server's refusal of the chosen invoice goes under its field
  const replacesRefusal = replacesShown && failure?.field === 'replaces_id' ? failure : null
  const replacesField = () => {
    if (replaceableError) {
      return <ErrorAlert error={replaceableError} onRetry={() => setReplaceableAttempt((value) => value + 1)} data-test-subj="einvoice-new-replaces-error" />
    }
    if (!replacesShown) return null
    return (
      <Stack gap={4}>
        <NativeSelect label={t('einvoicing.new.replaces')} description={t('einvoicing.new.replaces_help')} error={replacesRefusal?.text}
          data={[{ value: '', label: t('einvoicing.new.replaces_none') }, ...replaceOptions.map((row) => ({
            value: String(row.id), label: t('einvoicing.new.replaces_option', { type: row.document_type, number: einvoiceLabel(row), amount: formatEuro(row.total_amount) }),
          }))]}
          value={replacesChoice} onChange={(event) => { setReplacesId(event.currentTarget.value); setFailure(null) }} data-test-subj="einvoice-new-replaces" />
        {replacesRefusal?.einvoiceId && onOpen && (
          <Anchor component="button" type="button" size="sm" onClick={() => onOpen(replacesRefusal.einvoiceId)} data-test-subj="einvoice-new-replaces-open">
            {t('einvoicing.detail.open_other')}
          </Anchor>
        )}
      </Stack>
    )
  }

  const footer = (
    <Group justify="space-between">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="einvoice-new-cancel">{t('einvoicing.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" loading={busy} onClick={save} data-test-subj="einvoice-new-save">{t('einvoicing.new.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t('einvoicing.new.title')} size="md" onClose={busy ? () => {} : onClose} footer={footer} data-test-subj="einvoice-new">
      <Stack gap={4}>
        <Text id={sourceLabelId} size="sm" fw={500}>{t('einvoicing.new.source')}</Text>
        <Group gap="xs" role="group" aria-labelledby={sourceLabelId} data-test-subj="einvoice-new-source">
          {SOURCES.map((id) => (
            <Button key={id} variant={source === id ? 'light' : 'default'} aria-pressed={source === id} onClick={() => setSource(id)}
              data-test-subj={`einvoice-new-source-${id}`}>
              {t(`einvoicing.sources.${id}`)}
            </Button>
          ))}
        </Group>
        <Text size="xs" c="dimmed">{t(`einvoicing.new.source_help.${source}`)}</Text>
      </Stack>
      <CustomerPicker label={t('einvoicing.columns.customer')} value={customerId} data-test-subj="einvoice-new-customer"
        onChange={(id) => { setCustomerId(id ? String(id) : ''); setReplacesId('') }} />
      {candidatesList()}
      {selfInvoice && ticketIds.length > 0 && (
        <DecimalInput label={t('einvoicing.new.unit_price')} description={t('einvoicing.new.unit_price_help')} unit="€/kg" value={unitPrice}
          onChange={setUnitPrice} data-test-subj="einvoice-new-unit-price" />
      )}
      {source === 'free' && (
        <>
          <Switch label={t('einvoicing.fields.prices_include_vat')} checked={pricesIncludeVat} onChange={(event) => setPricesIncludeVat(event.currentTarget.checked)}
            data-test-subj="einvoice-new-vat-mode" />
          <FreeLinesEditor lines={lines} onChange={setLines} pricesIncludeVat={pricesIncludeVat} natures={natures} naturesError={naturesError} customerId={customerId}
            errors={lineErrors} disabled={busy} />
        </>
      )}
      {replacesField()}
      <Group gap="md" align="flex-start" wrap="wrap">
        {!selfBilled && (
          <NativeSelect miw={200} label={t('einvoicing.fields.document_type')} description={t(`einvoicing.document_type_help.${documentType}`)}
            data={INVOICE_TYPES.map((value) => ({ value, label: `${value} · ${t(`einvoicing.document_types.${value}`)}` }))}
            value={documentType} onChange={(event) => { setDocumentType(event.currentTarget.value); setSeriesCode('') }} data-test-subj="einvoice-new-type" />
        )}
        <DateField miw={160} label={t('einvoicing.fields.issued_on')} description={dateHelp} max={millToday()} value={issuedOn} onChange={setIssuedOn}
          data-test-subj="einvoice-new-date" />
        <NativeSelect miw={140} label={t('einvoicing.fields.series')} description={seriesCode ? undefined : seriesHelp} data={seriesOptions} value={seriesCode}
          onChange={(event) => setSeriesCode(event.currentTarget.value)} data-test-subj="einvoice-new-series" />
      </Group>
      <Group gap="md" align="flex-start" wrap="wrap">
        <NativeSelect miw={220} label={t('einvoicing.fields.payment_method')}
          data={[{ value: '', label: '—' }, ...PAYMENT_METHODS.map((code) => ({ value: code, label: paymentMethodText(code) }))]}
          value={paymentMethod} onChange={(event) => setPaymentMethod(event.currentTarget.value)} data-test-subj="einvoice-new-payment" />
        <DateField miw={160} label={t('einvoicing.fields.payment_due_date')} value={dueDate} disabled={!paymentMethod} onChange={setDueDate}
          data-test-subj="einvoice-new-due" />
      </Group>
      <Textarea label={t('einvoicing.fields.notes')} description={t('einvoicing.detail.notes_help')} autosize minRows={2} maxLength={NOTES_MAX} value={notes}
        onChange={(event) => setNotes(event.currentTarget.value)} data-test-subj="einvoice-new-notes" />
      {overrideShown && (
        <Textarea label={t('einvoicing.new.override')} description={`${t('einvoicing.new.override_help')} ${t('credits.no_personal_data')}`} autosize minRows={2}
          maxLength={REASON_MAX} value={override} onChange={(event) => setOverride(event.currentTarget.value)} data-test-subj="einvoice-new-override" />
      )}
      {failure && !replacesRefusal && (
        <ErrorAlert error={failure.text} data-test-subj="einvoice-new-error">
          {failure.details?.length > 0 && <List size="sm" listStyleType="none">{failure.details.map((text, index) => <List.Item key={index}>{text}</List.Item>)}</List>}
          {failure.code === 'already_certified' && !canOverride && <Text size="sm">{t('einvoicing.new.override_admins')}</Text>}
          {failure.einvoiceId && onOpen && (
            <Button variant="subtle" size="compact-sm" mt={4} onClick={() => onOpen(failure.einvoiceId)} data-test-subj="einvoice-new-open-other">
              {t('einvoicing.detail.open_other')}
            </Button>
          )}
        </ErrorAlert>
      )}
    </FormDrawer>
  )
}
