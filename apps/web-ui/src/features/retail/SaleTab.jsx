import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Alert, Box, Button, Group, List, Paper, SimpleGrid, Stack, Switch, Table, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconAlertTriangle, IconCircleCheck, IconPlus, IconTrash } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, onDataChanged } from '../../lib/api'
import { formatDateTime, formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, StatusBadge } from '../../ui'
import { attemptKeys } from '../stock/stockFormat'
import { cancelSale, confirmSale, createSale, loadCatalogue, loadRtStatus } from './retailApi'
import {
  RT_NUMBER,
  RT_SERIAL,
  cartCents,
  centsOf,
  fromCents,
  lineCents,
  lineKey,
  nextNumber,
  parseUnits,
  restOf,
  retailErrorText,
  retailWarningText,
  splitOf,
} from './retailModel'
import RetryButton from '../einvoicing/RetryButton'

// the price of a line as the server computes it (lineCents): unit price, rate, VAT included
const priceOf = (row) => ({ unit_gross: row.unit_gross, unit_price: row.unit_price, vat_rate: row.vat_rate, vat_included: row.vat_included })
// a lot still to classify is never sold to a consumer (its returns still are taken back)
const unclassified = (row) => row.run?.category === 'pending'

// The warnings of an answer of the counter, to read before going on: they stay until the next step.
export function Warnings({ warnings, testSubj, title }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} title={title ?? t('retail.warnings_title')} data-test-subj={testSubj}>
      <List size="sm" spacing={2}>
        {warnings.map((warning, index) => <List.Item key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{retailWarningText(t, warning)}</List.Item>)}
      </List>
    </Alert>
  )
}

// The document of the till copied by the operator: serial and number "zzzz-nnnn" as printed, the
// date (today by default), the amount printed (the server refuses another: `rt_amount_mismatch`).
export function RtDocumentFields({ value, onChange, prefix, disabled, withAmount = true }) {
  const { t } = useTranslation()
  const serialInvalid = value.rt_serial !== '' && !RT_SERIAL.test(value.rt_serial)
  const numberInvalid = value.number !== '' && !RT_NUMBER.test(value.number)
  const amountInvalid = withAmount && value.amount !== '' && centsOf(value.amount) === null
  return (
    <SimpleGrid cols={{ base: 1, xs: 2, md: withAmount ? 4 : 3 }} spacing="sm">
      <TextInput label={t('retail.rt.serial')} value={value.rt_serial} disabled={disabled} error={serialInvalid ? t('retail.rt.serial_invalid') : null}
        onChange={(event) => onChange({ ...value, rt_serial: event.currentTarget.value.toUpperCase().trim() })} data-test-subj={`${prefix}-rt-serial`} />
      <TextInput label={t('retail.rt.number')} description={t('retail.rt.number_help')} placeholder="0001-0001" value={value.number} disabled={disabled}
        error={numberInvalid ? t('retail.rt.number_invalid') : null} onChange={(event) => onChange({ ...value, number: event.currentTarget.value.trim() })}
        data-test-subj={`${prefix}-rt-number`} />
      <DateField label={t('retail.rt.date')} max={millToday()} value={value.issued_on} disabled={disabled} onChange={(issued) => onChange({ ...value, issued_on: issued })}
        data-test-subj={`${prefix}-rt-date`} />
      {withAmount && (
        <DecimalInput label={t('retail.rt.amount')} unit="€" value={value.amount} disabled={disabled} error={amountInvalid}
          onChange={(amount) => onChange({ ...value, amount })} data-test-subj={`${prefix}-rt-amount`} />
      )}
    </SimpleGrid>
  )
}

export const rtValid = (value) => RT_SERIAL.test(value.rt_serial) && RT_NUMBER.test(value.number)
export const rtBody = (value) => ({
  rt_serial: value.rt_serial, number: value.number, ...(value.issued_on ? { issued_on: value.issued_on } : {}),
  ...(String(value.amount ?? '').trim() ? { amount: fromCents(centsOf(value.amount) ?? 0n) } : {}),
})

// The quick sale of the counter: the articles of the mill's lots in stock and the by-products of
// the day's price list, the cart with its units, the payment split (cash, POS, not collected),
// the customer only for an invoice. "Prenota" makes the draft that books the units, then the
// document the till printed confirms it, or the sale is confirmed with the document still to be
// issued (the reconciliation item RETAIL_WITHOUT_RT_DOCUMENT).
export default function SaleTab({ user }) {
  const { t } = useTranslation()
  const canSell = can(user, 'retail.sell')
  const [catalogue, setCatalogue] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [cart, setCart] = useState([])
  const [payment, setPayment] = useState({ cash: '', electronic: '', notCollected: '', auto: true })
  const [customerId, setCustomerId] = useState(null)
  const [invoice, setInvoice] = useState(false)
  const [notes, setNotes] = useState('')
  const [draft, setDraft] = useState(null)
  const [rtDocument, setRtDocument] = useState({ rt_serial: '', number: '', issued_on: millToday(), amount: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toConfirm, setToConfirm] = useState([])
  const [warnings, setWarnings] = useState([])
  const [done, setDone] = useState(null)
  const [pendingModal, setPendingModal] = useState(false)
  const keys = useRef(attemptKeys())

  const load = useCallback(async (signal) => {
    setLoadError('')
    try {
      const data = await loadCatalogue(customerId ?? undefined, { signal })
      // the customer it is priced for: a sale is booked only at the prices of its own customer
      setCatalogue({ ...data, customerId })
    } catch (failure) {
      if (failure.name !== 'AbortError') setLoadError(retailErrorText(t, failure, 'retail.sale.load_failed'))
    }
  }, [customerId, t])

  const loadSerial = useCallback(async (signal) => {
    try {
      const status = await loadRtStatus(undefined, { signal })
      const last = status?.last_document
      if (last) setRtDocument((previous) => ({ ...previous, rt_serial: previous.rt_serial || last.rt_serial, number: previous.number || nextNumber(last.number) }))
    } catch {
      // only a suggestion: without it the operator types the serial and the number
    }
  }, [])

  useEffect(() => {
    const request = new AbortController()
    loadSerial(request.signal)
    return () => request.abort()
  }, [loadSerial])

  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    const stop = onDataChanged(['finished_goods.', 'retail.'], () => { if (!draft) load() })
    return () => {
      request.abort()
      stop?.()
    }
  }, [load, draft])

  const products = useMemo(() => (catalogue?.products || []).map((row) => ({ ...row, key: `${row.article.id}-${row.run.id}` })), [catalogue])
  const byproducts = useMemo(() => (catalogue?.byproducts || []).map((row) => ({ ...row, key: `bp-${row.byproduct.id}` })), [catalogue])
  // the cart at the prices of the catalogue on screen: a new customer reprices its lines
  const rowsByKey = new Map([...products, ...byproducts].map((row) => [row.key, row]))
  const lines = cart.map((line) => {
    const row = rowsByKey.get(line.key)
    return row ? { ...line, ...priceOf(row) } : line
  })
  const pricesReady = catalogue !== null && catalogue.customerId === customerId

  const totalCents = cartCents(lines)
  const total = fromCents(totalCents)
  const cash = payment.auto ? total : payment.cash
  const electronic = payment.auto ? '0.00' : payment.electronic
  const split = splitOf(totalCents, { cash, electronic, notCollected: payment.notCollected })
  const cartValid = pricesReady && cart.length > 0 && cart.every((line) => {
    const units = parseUnits(line.units)
    return units !== null && units <= line.available
  })
  const needsNote = toConfirm.some((warning) => warning.code === 'cash_split_suspect')

  const add = (row) => {
    if (unclassified(row)) return
    const price = priceOf(row)
    const entry = row.byproduct
      ? { byproduct_id: row.byproduct.id, label: row.byproduct.name, ...price, available: row.available_units }
      : { article_id: row.article.id, run_id: row.run.id, label: `${row.article.name} · ${row.run.lot_code}`, ...price,
          available: row.available_units }
    const key = lineKey(entry)
    setCart((previous) => {
      const found = previous.find((line) => line.key === key)
      if (found) return previous.map((line) => (line.key === key ? { ...line, units: String((parseUnits(line.units) || 0) + 1) } : line))
      return [...previous, { ...entry, key, units: '1' }]
    })
    setError('')
    setToConfirm([])
  }

  const reset = () => {
    setCart([])
    setPayment({ cash: '', electronic: '', notCollected: '', auto: true })
    setCustomerId(null)
    setInvoice(false)
    setNotes('')
    setDraft(null)
    setToConfirm([])
    setWarnings([])
    setError('')
    setRtDocument((previous) => ({ ...previous, number: nextNumber(previous.number) || '', issued_on: millToday(), amount: '' }))
  }

  const book = async (event, acknowledge = []) => {
    event?.preventDefault?.()
    if (busy || !cartValid || !split) return
    setBusy(true)
    setError('')
    const body = {
      lines: cart.map((line) => (line.byproduct_id ? { byproduct_id: line.byproduct_id, units: parseUnits(line.units) }
        : { article_id: line.article_id, run_id: line.run_id, units: parseUnits(line.units) })),
      ...split, invoice_requested: invoice && customerId !== null, acknowledge,
      ...(customerId !== null ? { customer_id: customerId } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}),
    }
    try {
      const answer = await createSale(body, { idempotencyKey: keys.current.keyFor(body) })
      keys.current.settle()
      setDraft(answer.sale)
      setWarnings(answer.warnings || [])
      setToConfirm([])
      setRtDocument((previous) => ({ ...previous, amount: answer.sale.total_amount }))
    } catch (failure) {
      keys.current.settle(failure)
      if (failure instanceof ApiError && failure.code === 'confirmation_required') setToConfirm(failure.data?.warnings || [])
      else setError(retailErrorText(t, failure, 'retail.sale.draft_failed'))
    } finally {
      setBusy(false)
    }
  }

  const confirm = async (pending = false) => {
    if (busy || !draft || (!pending && !rtValid(rtDocument))) return
    setBusy(true)
    setError('')
    setPendingModal(false)
    const body = pending ? { rt_document_pending: true } : rtBody(rtDocument)
    try {
      const answer = await confirmSale(draft.id, body, { idempotencyKey: keys.current.keyFor({ id: draft.id, ...body }) })
      keys.current.settle()
      setDone({ sale: answer.sale, warnings: [...warnings.filter((warning) => warning.severity !== 'info'), ...(answer.warnings || [])] })
      reset()
      load()
    } catch (failure) {
      keys.current.settle(failure)
      setError(retailErrorText(t, failure, 'retail.sale.confirm_failed'))
    } finally {
      setBusy(false)
    }
  }

  const discard = async () => {
    if (busy || !draft) return
    setBusy(true)
    try {
      await cancelSale(draft.id)
      reset()
      load()
    } catch (failure) {
      setError(retailErrorText(t, failure, 'retail.sale.cancel_failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!canSell) return null
  if (loadError && !catalogue) {
    return <ErrorAlert error={loadError} data-test-subj="retail-sale-error">
        <RetryButton onClick={() => load()} testSubj="retail-sale-retry" label={t('retail.retry')} />
      </ErrorAlert>
  }

  const addButton = (row) => (
    <ActionIcon variant="light" aria-label={t('retail.sale.add')} onClick={() => add(row)} disabled={Boolean(draft) || unclassified(row)} data-test-subj={`retail-add-${row.key}`}>
      <IconPlus size={20} />
    </ActionIcon>
  )
  const productColumns = [
    { field: 'article', name: t('retail.sale.article'), render: (article, row) => (
      <Group gap={6} wrap="wrap" data-test-subj={`retail-product-${row.key}`}>
        <Text size="sm" fw={700}>{article.name}</Text>
        {article.format?.code && <StatusBadge variant="outline" size="sm">{article.format.code}</StatusBadge>}
        {unclassified(row) && <StatusBadge tone="warning" size="sm">{t('retail.sale.category_pending')}</StatusBadge>}
      </Group>
    ) },
    { field: 'run', name: t('retail.sale.lot'), render: (run) => `${run.lot_code}${run.best_before ? ` · ${t('retail.sale.tmc', { date: formatDateTime(run.best_before, { dateStyle: 'short' }) })}` : ''}` },
    { field: 'available_units', name: t('retail.sale.available'), align: 'right', render: (units, row) => <span data-test-subj={`retail-available-${row.key}`}>{units}</span> },
    { field: 'unit_gross', name: t('retail.sale.unit_price'), align: 'right', render: (value) => formatEuro(value) },
    { id: 'add', name: t('retail.sale.add'), hideable: false, render: addButton },
  ]
  const byproductColumns = [
    { field: 'byproduct', name: t('retail.sale.byproduct'), render: (product) => product.name },
    { field: 'available_units', name: t('retail.sale.available'), align: 'right' },
    { field: 'unit_gross', name: t('retail.sale.unit_price'), align: 'right', render: (value) => formatEuro(value) },
    { id: 'add', name: t('retail.sale.add'), hideable: false, render: addButton },
  ]
  const locked = Boolean(draft)

  return (
    <Stack gap="md" data-test-subj="retail-sale-tab">
      {done && (
        <Alert color="green" variant="light" icon={<IconCircleCheck size={18} />} data-test-subj="retail-sale-done"
          title={done.sale.fiscal_document
            ? t('retail.sale.done', { id: done.sale.id, number: done.sale.fiscal_document.number, amount: formatEuro(done.sale.total_amount) })
            : t('retail.sale.done_pending', { id: done.sale.id, amount: formatEuro(done.sale.total_amount) })}>
          <Stack gap="xs">
            <Warnings warnings={done.warnings} testSubj="retail-sale-done-warnings" />
            <Group>
              <Button variant="subtle" size="compact-sm" onClick={() => setDone(null)} data-test-subj="retail-sale-done-close">{t('retail.sale.new_sale')}</Button>
            </Group>
          </Stack>
        </Alert>
      )}
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Paper withBorder p="md">
          <Stack gap="sm">
            <div>
              <Title order={3} size="h5">{t('retail.sale.catalogue_title')}</Title>
              <Text size="xs" c="dimmed">{catalogue?.price_list ? t('retail.sale.price_list', { name: catalogue.price_list.name }) : t('retail.sale.no_price_list')}</Text>
            </div>
            <Box data-test-subj="retail-products">
              <DataTable
                items={products}
                itemId="key"
                columns={productColumns}
                loading={!catalogue}
                searchProps={{ placeholder: t('retail.sale.search'), 'data-test-subj': 'retail-search' }}
                searchFields={['article.code', 'article.name', 'article.format.code', 'run.lot_code']}
                noItemsMessage={t('retail.sale.no_products')}
              />
            </Box>
            {byproducts.length > 0 && (
              <Box data-test-subj="retail-byproducts">
                <DataTable items={byproducts} itemId="key" columns={byproductColumns} searchable={false} />
              </Box>
            )}
          </Stack>
        </Paper>
        <Paper withBorder p="md" data-test-subj="retail-cart">
          <Stack gap="sm">
            <Title order={3} size="h5">{t('retail.sale.cart_title')}</Title>
            <Table verticalSpacing={6} fz="sm" tabularNums data-test-subj="retail-cart-lines">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t('retail.sale.line')}</Table.Th>
                  <Table.Th w={110}>{t('retail.sale.units')}</Table.Th>
                  <Table.Th ta="right">{t('retail.sale.line_total')}</Table.Th>
                  <Table.Th w={48} />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {lines.length === 0 && (
                  <Table.Tr><Table.Td colSpan={4}><Text size="sm" c="dimmed">{t('retail.sale.cart_empty')}</Text></Table.Td></Table.Tr>
                )}
                {lines.map((line) => {
                  const units = parseUnits(line.units)
                  const cents = units ? lineCents(line, units) : null
                  return (
                    <Table.Tr key={line.key}>
                      <Table.Td>{line.label}</Table.Td>
                      <Table.Td>
                        <TextInput inputMode="numeric" value={line.units} disabled={locked || busy} error={units === null || units > line.available}
                          onChange={(event) => {
                            const { value } = event.currentTarget
                            setCart((previous) => previous.map((item) => (item.key === line.key ? { ...item, units: value } : item)))
                          }}
                          aria-label={t('retail.sale.units')} data-test-subj={`retail-cart-units-${line.key}`} />
                      </Table.Td>
                      <Table.Td ta="right">{cents !== null ? formatEuro(fromCents(cents)) : '—'}</Table.Td>
                      <Table.Td>
                        <ActionIcon variant="subtle" color="red" aria-label={t('retail.sale.remove')} disabled={locked || busy}
                          onClick={() => setCart((previous) => previous.filter((item) => item.key !== line.key))} data-test-subj={`retail-cart-remove-${line.key}`}>
                          <IconTrash size={18} />
                        </ActionIcon>
                      </Table.Td>
                    </Table.Tr>
                  )
                })}
              </Table.Tbody>
            </Table>
            <div data-test-subj="retail-total">
              <Text fz={28} fw={700} lh={1.2}>{formatEuro(total)}</Text>
              <Text size="sm" c="dimmed">{t('retail.sale.total')}</Text>
            </div>
            <form onSubmit={(event) => book(event)} noValidate>
              <Stack gap="sm">
                <Group gap="sm">
                  <Button variant="default" disabled={locked} onClick={() => setPayment({ cash: total, electronic: '0.00', notCollected: '', auto: false })}
                    data-test-subj="retail-pay-all-cash">{t('retail.sale.all_cash')}</Button>
                  <Button variant="default" disabled={locked} onClick={() => setPayment({ cash: '0.00', electronic: total, notCollected: '', auto: false })}
                    data-test-subj="retail-pay-all-pos">{t('retail.sale.all_pos')}</Button>
                </Group>
                <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="sm">
                  <DecimalInput label={t('retail.sale.cash')} unit="€" value={cash} disabled={locked || busy} error={!split && cart.length > 0}
                    onChange={(value) => setPayment({ ...payment, auto: false, cash: value, electronic: restOf(totalCents, value) })} data-test-subj="retail-pay-cash" />
                  <DecimalInput label={t('retail.sale.electronic')} unit="€" value={electronic} disabled={locked || busy} error={!split && cart.length > 0}
                    onChange={(value) => setPayment({ ...payment, auto: false, cash: payment.auto ? total : payment.cash, electronic: value })} data-test-subj="retail-pay-electronic" />
                  <DecimalInput label={t('retail.sale.not_collected')} unit="€" value={payment.notCollected} disabled={locked || busy}
                    onChange={(value) => setPayment({ ...payment, auto: false, cash: payment.auto ? total : payment.cash, notCollected: value })}
                    data-test-subj="retail-pay-not-collected" />
                </SimpleGrid>
                {!split && cart.length > 0 && <Text size="xs" c="red" data-test-subj="retail-pay-mismatch">{t('retail.sale.split_mismatch', { total: formatEuro(total) })}</Text>}
                <CustomerPicker label={t('retail.sale.customer')} description={t('retail.sale.customer_help')} value={customerId ?? ''} disabled={locked || busy}
                  onChange={(value) => {
                    const id = value === '' || value == null ? null : Number(value)
                    setCustomerId(id)
                    if (id === null) setInvoice(false)
                    // the customer's prices change the total: the payment is proposed again, all in cash
                    setPayment({ cash: '', electronic: '', notCollected: '', auto: true })
                  }} data-test-subj="retail-customer" />
                <Switch label={t('retail.sale.invoice')} checked={invoice} disabled={customerId === null || locked} onChange={(event) => setInvoice(event.currentTarget.checked)}
                  data-test-subj="retail-invoice" />
                {(needsNote || notes) && (
                  <Textarea label={t('retail.sale.notes')} description={t('retail.no_personal_data')} autosize minRows={2} value={notes} disabled={locked}
                    onChange={(event) => setNotes(event.currentTarget.value)} data-test-subj="retail-notes" />
                )}
                {toConfirm.length > 0 && (
                  <>
                    <Warnings warnings={toConfirm} testSubj="retail-to-confirm" title={t('retail.sale.confirm_warnings')} />
                    <Group>
                      <Button color="yellow" disabled={needsNote && !notes.trim()} onClick={() => book(null, toConfirm.map((warning) => warning.code))}
                        data-test-subj="retail-acknowledge">{t('retail.sale.acknowledge')}</Button>
                    </Group>
                  </>
                )}
                <ErrorAlert error={error} data-test-subj="retail-sale-failed" />
                {!draft && (
                  <OnlineOnly>
                    <Button type="submit" fullWidth loading={busy} disabled={!cartValid || !split} data-test-subj="retail-draft">
                      {t('retail.sale.book')}
                    </Button>
                  </OnlineOnly>
                )}
              </Stack>
            </form>
            {draft && (
              <Paper bg="var(--mantine-color-default-hover)" p="md" data-test-subj="retail-draft-panel">
                <Stack gap="sm">
                  <div>
                    <Title order={4} size="h6">{t('retail.sale.draft_title', { id: draft.id, amount: formatEuro(draft.total_amount) })}</Title>
                    <Text size="xs" c="dimmed">{t('retail.sale.draft_help', { until: formatDateTime(draft.expires_at) })}</Text>
                  </div>
                  <Warnings warnings={warnings.filter((warning) => warning.severity !== 'info')} testSubj="retail-draft-warnings" />
                  <RtDocumentFields value={rtDocument} onChange={setRtDocument} prefix="retail" disabled={busy} />
                  <Group gap="sm" wrap="wrap">
                    <OnlineOnly>
                      <Button loading={busy} disabled={!rtValid(rtDocument)} onClick={() => confirm(false)} data-test-subj="retail-confirm">
                        {t('retail.sale.confirm')}
                      </Button>
                    </OnlineOnly>
                    <OnlineOnly>
                      <Button color="yellow" variant="light" disabled={busy} onClick={() => setPendingModal(true)} data-test-subj="retail-confirm-pending">
                        {t('retail.sale.confirm_pending')}
                      </Button>
                    </OnlineOnly>
                    <Button variant="subtle" color="red" disabled={busy} onClick={discard} data-test-subj="retail-cancel-draft">
                      {t('retail.sale.discard')}
                    </Button>
                  </Group>
                </Stack>
              </Paper>
            )}
          </Stack>
        </Paper>
      </SimpleGrid>
      {pendingModal && (
        <ConfirmModal title={t('retail.sale.pending_title')} confirmLabel={t('retail.sale.pending_confirm')} cancelLabel={t('retail.cancel')} danger
          onClose={() => setPendingModal(false)} onConfirm={() => confirm(true)} data-test-subj="retail-pending-modal">
          {t('retail.sale.pending_body')}
        </ConfirmModal>
      )}
    </Stack>
  )
}
