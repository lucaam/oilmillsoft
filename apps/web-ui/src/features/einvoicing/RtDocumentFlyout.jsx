import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ActionIcon, Anchor, Box, Button, Checkbox, Group, SegmentedControl, Select, SimpleGrid, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError, apiFetch, fetchAll } from '../../lib/api'
import { formatDate, formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DateField, DecimalInput, ErrorAlert, FormDrawer, notify } from '../../ui'
import { loadAccount, newIdempotencyKey, parseAmount, sumAmounts } from '../credits/creditsApi'
import { RT_DOCUMENTS_PATH, RT_KINDS, RT_NUMBER_RE, RT_SERIAL_RE, codeText, errorText, isZeroRate, itemText, parseMoney, parseRate } from './einvoicingApi'

let rowKey = 1
const emptyRow = () => ({ key: `vat-${rowKey++}`, vat_rate: '', nature: '', taxable: '', vat: '' })
const AMOUNT_FIELDS = Object.freeze(['amount_cash', 'amount_electronic', 'amount_not_collected'])
// the refusals of a void or a return that name one field: shown on the field itself
const FIELD_ERRORS = Object.freeze(['issued_on', 'customer_id'])
// an original is a sale of the cash register (a void or a return is never voided or returned)
const isSale = (row) => !row?.rt_document_kind || row.rt_document_kind === 'sale'
// the document of a counter sale, of any state of the sale: its void and its return are the
// counter's (409 use_source_action)
const isCounterSale = (row) => row?.retail_sale_id != null
// the counter's sales of a document's day: the sale's own, else the document's
const counterSalesPath = (row) => {
  const day = row?.sold_on ?? row?.issued_on
  return day ? `/retail?tab=sales&date=${day}` : '/retail?tab=sales'
}

// the server already searched: Select must not filter the options again on their label
const KEEP_ALL = ({ options }) => options

// A commercial document of the cash register (the `manual` RT adapter): the operator copies what
// the till printed; the software never sends anything to the AdE, the RT does.
// - the kind: a sale; a void or a return of an earlier sale, for the administrators, naming the
//   original (the sales among the commercial documents; a counter sale's is listed but voided and
//   returned at the counter), never dated before it nor of another customer (400
//   date_before_original, rt_customer_mismatch: on the field they name);
// - the RT's serial, the number "zzzz-nnnn", the date (never future);
// - the gross amounts by payment (the electronic part is compared with the POS payments), the
//   optional VAT breakdown adding up to the total; the customer, and for a sale the partite it
//   certifies and the payments it documents.
// Saved with an Idempotency-Key, online only. Props: { user, onClose, onSaved }
export default function RtDocumentFlyout({ user, onClose, onSaved }) {
  const { t } = useTranslation()
  const canVoid = can(user, 'einvoice.override')
  const [kind, setKind] = useState('sale')
  const [serial, setSerial] = useState('')
  const [number, setNumber] = useState('')
  const [issuedOn, setIssuedOn] = useState(millToday())
  const [amounts, setAmounts] = useState({ amount_cash: '', amount_electronic: '', amount_not_collected: '' })
  const [rows, setRows] = useState([])
  const [customerId, setCustomerId] = useState('')
  const [credits, setCredits] = useState([])
  const [shares, setShares] = useState({})
  const [payments, setPayments] = useState([])
  const [paymentIds, setPaymentIds] = useState([])
  const [linksError, setLinksError] = useState('')
  const [originalOptions, setOriginalOptions] = useState([])
  const [originalsError, setOriginalsError] = useState('')
  const [original, setOriginal] = useState([])
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [counterRefusal, setCounterRefusal] = useState(false)
  const [fieldErrors, setFieldErrors] = useState({}) // { issued_on, customer_id }: the server's refusals
  const keyRef = useRef(null)
  const busyRef = useRef(false)
  const sale = kind === 'sale'
  const [originalRows, setOriginalRows] = useState({})
  const originalRow = !sale && original.length ? originalRows[original[0].value] ?? null : null
  const clearField = (field) => setFieldErrors((previous) => (previous[field] ? { ...previous, [field]: undefined } : previous))

  // a sale's links: the customer's open partite and its payments still without a document
  useEffect(() => {
    setCredits([])
    setShares({})
    setPayments([])
    setPaymentIds([])
    setLinksError('')
    if (!customerId || !sale) return undefined
    let cancelled = false
    Promise.all([
      loadAccount(customerId),
      fetchAll(`/payments/?customer_id=${customerId}&without_document=1`),
    ]).then(([account, rowsPaid]) => {
      if (cancelled) return
      setCredits((account?.credits ?? []).filter((credit) => credit.status !== 'cancelled'))
      setPayments(rowsPaid.filter((payment) => !payment.voided_at))
    }).catch((err) => {
      if (!cancelled) setLinksError(errorText(err, 'einvoicing.rt.links_failed'))
    })
    return () => { cancelled = true }
  }, [customerId, sale])

  const searchOriginals = async (term) => {
    try {
      const query = new URLSearchParams({ kind: 'commercial', include_voided: 'false', page_size: '20' })
      if (term?.trim()) query.set('q', term.trim())
      const data = await apiFetch(`/fiscal-documents/?${query}`)
      setOriginalsError('')
      const sales = (data?.results ?? []).filter(isSale)
      // the rows by id: an option carries only its label and value
      setOriginalRows((previous) => ({ ...previous, ...Object.fromEntries(sales.map((row) => [row.id, row])) }))
      setOriginalOptions(sales.map((row) => {
        const label = t('einvoicing.rt.original_option', { number: row.number, serial: row.rt_serial || '—', date: formatDate(row.issued_on), amount: formatEuro(row.amount) })
        return isCounterSale(row) ? { value: row.id, label: t('einvoicing.rt.counter_option', { label }), disabled: true } : { value: row.id, label }
      }))
    } catch (err) {
      // a failed search is never "no document": it says so under the field
      setOriginalOptions([])
      setOriginalsError(errorText(err, 'einvoicing.rt.originals_failed'))
    }
  }

  const values = useMemo(() => Object.fromEntries(Object.entries(amounts).map(([field, value]) => [field, value.trim() ? parseMoney(value) : '0.00'])), [amounts])
  const invalidAmount = Object.values(values).some((value) => value === null)
  const total = invalidAmount ? null : sumAmounts(Object.values(values))

  const bodyOf = () => {
    if (!RT_SERIAL_RE.test(serial.trim().toUpperCase())) return t('einvoicing.codes.rt_serial_required')
    if (!RT_NUMBER_RE.test(number.trim())) return t('einvoicing.codes.invalid_rt_number')
    if (!issuedOn || issuedOn > millToday()) return t('einvoicing.codes.date_in_future')
    if (invalidAmount || !total || total === '0.00') return t('einvoicing.codes.amount_required')
    if (!sale && !original.length) return t('einvoicing.codes.rt_original_required')
    // as the server checks it (date_before_original): never before the original's day
    if (originalRow?.issued_on && issuedOn < originalRow.issued_on) {
      return { fieldError: { issued_on: codeText('date_before_original', { original_date: originalRow.issued_on }) } }
    }
    const breakdown = []
    for (const row of rows) {
      const rate = parseRate(row.vat_rate)
      const taxable = parseMoney(row.taxable)
      const vat = parseMoney(row.vat)
      if (rate === null || taxable === null || vat === null || (isZeroRate(rate) && !row.nature.trim())) return t('einvoicing.codes.invalid_vat_breakdown')
      breakdown.push({ vat_rate: rate, taxable, vat, ...(isZeroRate(rate) ? { nature: row.nature.trim().toUpperCase() } : {}) })
    }
    const links = Object.entries(shares).filter(([, share]) => String(share).trim())
      .map(([creditId, share]) => ({ credit_id: Number(creditId), amount: parseAmount(share) }))
    if (links.some((link) => !link.amount)) return t('credits.payment.invalid_allocation')
    return {
      rt_document_kind: kind,
      rt_serial: serial.trim().toUpperCase(),
      number: number.trim(),
      issued_on: issuedOn,
      ...values,
      ...(breakdown.length ? { vat_breakdown: breakdown } : {}),
      ...(customerId ? { customer_id: Number(customerId) } : {}),
      ...(sale && links.length ? { credits: links } : {}),
      ...(sale && paymentIds.length ? { payment_ids: paymentIds } : {}),
      ...(!sale ? { rt_original_id: original[0].value } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    }
  }

  const save = async () => {
    if (busyRef.current) return
    const body = bodyOf()
    if (typeof body === 'string') {
      setError(body)
      return
    }
    if (body.fieldError) {
      setFieldErrors(body.fieldError)
      setError(t('einvoicing.rt.fix_fields'))
      return
    }
    busyRef.current = true
    setBusy(true)
    setError('')
    setCounterRefusal(false)
    setFieldErrors({})
    const fingerprint = JSON.stringify(body)
    if (keyRef.current?.fingerprint !== fingerprint) keyRef.current = { fingerprint, key: newIdempotencyKey() }
    try {
      const document = await apiFetch(RT_DOCUMENTS_PATH, { method: 'POST', body, idempotencyKey: keyRef.current.key })
      keyRef.current = null
      const warnings = (document.warnings ?? []).map(itemText).join(' ')
      if (warnings) notify.warning(t('einvoicing.rt.saved', { number: document.number }), warnings)
      else notify.success(t('einvoicing.rt.saved', { number: document.number }))
      onSaved?.(document)
      onClose()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      // date_before_original, rt_customer_mismatch: on the field they name
      const field = err instanceof ApiError && FIELD_ERRORS.includes(err.data?.field) ? err.data.field : null
      setFieldErrors(field ? { [field]: errorText(err, 'einvoicing.rt.failed') } : {})
      setError(field ? t('einvoicing.rt.fix_fields') : errorText(err, 'einvoicing.rt.failed'))
      setCounterRefusal(err instanceof ApiError && err.code === 'use_source_action')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const setAmount = (field) => (value) => setAmounts((previous) => ({ ...previous, [field]: value }))
  // the original of a void or a return; a void has its amounts, so empty ones start from its split
  const pickOriginal = (selection) => {
    setOriginal(selection)
    clearField('issued_on')
    clearField('customer_id')
    const row = selection.length ? originalRows[selection[0].value] : null
    if (kind !== 'void' || !row || AMOUNT_FIELDS.every((field) => row[field] === null || row[field] === undefined)) return
    setAmounts((previous) => (AMOUNT_FIELDS.some((field) => previous[field].trim())
      ? previous
      : Object.fromEntries(AMOUNT_FIELDS.map((field) => [field, row[field] ?? '']))))
  }
  const setRow = (key, field, value) => setRows((previous) => previous.map((row) => (row.key === key ? { ...row, [field]: value } : row)))
  const kinds = canVoid ? RT_KINDS : ['sale']
  // the counter sales among the originals offered: their day when they share one
  const counterRows = originalOptions.filter((option) => option.disabled).map((option) => originalRows[option.value])
  const counterDays = new Set(counterRows.map((row) => row?.sold_on ?? row?.issued_on))
  const counterHintPath = counterSalesPath(counterDays.size === 1 ? counterRows[0] : null)

  return (
    <FormDrawer
      title={t('einvoicing.rt.title')}
      subtitle={t('einvoicing.rt.description')}
      size="md"
      onClose={busy ? () => {} : onClose}
      data-test-subj="einvoice-rt"
      footer={(
        <Group justify="space-between">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="einvoice-rt-cancel">{t('einvoicing.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" loading={busy} onClick={save} data-test-subj="einvoice-rt-save">{t('einvoicing.rt.save')}</Button>
          </OnlineOnly>
        </Group>
      )}
    >
      {kinds.length > 1 && (
        <Stack gap={4}>
          <Text size="sm" fw={500}>{t('einvoicing.rt.kind')}</Text>
          <SegmentedControl
            fullWidth
            value={kind}
            onChange={(id) => { setKind(id); setFieldErrors({}) }}
            data={kinds.map((id) => ({ value: id, label: <span data-test-subj={`einvoice-rt-kind-${id}`}>{t(`einvoicing.rt.kinds.${id}`)}</span> }))}
            aria-label={t('einvoicing.rt.kind')}
            data-test-subj="einvoice-rt-kind"
          />
        </Stack>
      )}
      {!sale && (
        <Select
          label={t('einvoicing.rt.original')}
          description={t('einvoicing.rt.original_help')}
          error={originalsError || null}
          searchable
          clearable
          filter={KEEP_ALL}
          data={originalOptions.map((option) => ({ value: String(option.value), label: option.label, disabled: option.disabled }))}
          value={original.length ? String(original[0].value) : null}
          onSearchChange={(text) => { if (text !== original[0]?.label) searchOriginals(text) }}
          onDropdownOpen={() => { if (!originalOptions.length) searchOriginals('') }}
          onChange={(value) => {
            const option = originalOptions.find((item) => String(item.value) === value)
            pickOriginal(option ? [option] : [])
          }}
          nothingFoundMessage={t('einvoicing.rt.originals_none')}
          data-test-subj="einvoice-rt-original"
        />
      )}
      {!sale && originalOptions.some((option) => option.disabled) && (
        <Text size="xs" c="dimmed" data-test-subj="einvoice-rt-counter-hint">
          {t('einvoicing.rt.counter_hint')}{' '}
          <Anchor component={Link} to={counterHintPath} size="xs" data-test-subj="einvoice-rt-counter-open">{t('einvoicing.rt.counter_open')}</Anchor>
        </Text>
      )}
      <Group gap="md" align="flex-start" wrap="wrap">
        <TextInput miw={160} label={t('einvoicing.rt.serial')} description={t('einvoicing.rt.serial_help')} maxLength={20} value={serial}
          onChange={(event) => setSerial(event.currentTarget.value.toUpperCase())} data-test-subj="einvoice-rt-serial" />
        <TextInput miw={140} label={t('einvoicing.rt.number')} description={t('einvoicing.rt.number_help')} maxLength={9} placeholder="0001-0001" value={number}
          onChange={(event) => setNumber(event.currentTarget.value)} data-test-subj="einvoice-rt-number" />
        <DateField miw={150} label={t('einvoicing.rt.date')} error={fieldErrors.issued_on || null}
          description={originalRow ? t('einvoicing.rt.date_from_original', { date: formatDate(originalRow.issued_on) }) : undefined}
          min={originalRow?.issued_on || undefined} max={millToday()} value={issuedOn}
          onChange={(value) => { setIssuedOn(value); clearField('issued_on') }} data-test-subj="einvoice-rt-date" />
      </Group>
      {/* the three on a row, the fields at the bottom of their cells: «Pagamento elettronico», the
          document's own words, can take two lines without lowering its field */}
      <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md" style={{ alignItems: 'end' }}>
        {[['amount_cash', 'cash'], ['amount_electronic', 'electronic'], ['amount_not_collected', 'not-collected']].map(([field, subj]) => (
          <DecimalInput key={field} label={t(`einvoicing.rt.${field}`)} unit="€" value={amounts[field]} error={values[field] === null}
            onChange={setAmount(field)} data-test-subj={`einvoice-rt-${subj}`} />
        ))}
      </SimpleGrid>
      <Box>
        <Text size="sm" fw={600} data-test-subj="einvoice-rt-total">{t('einvoicing.rt.total', { amount: total ? formatEuro(total) : '—' })}</Text>
        <Text size="xs" c="dimmed">{t('einvoicing.rt.pos_help')}</Text>
      </Box>
      <Stack gap="xs">
        <Title order={4} size="h6">{t('einvoicing.rt.breakdown')}</Title>
        {rows.map((row, index) => (
          <Group key={row.key} gap="xs" align="flex-end" wrap="wrap">
            <DecimalInput w={100} label={t('einvoicing.lines.vat_rate')} unit="%" value={row.vat_rate} onChange={(value) => setRow(row.key, 'vat_rate', value)}
              data-test-subj={`einvoice-rt-vat-${index}-rate`} />
            {isZeroRate(row.vat_rate) && (
              <TextInput w={90} label={t('einvoicing.lines.vat_nature')} maxLength={4} value={row.nature}
                onChange={(event) => setRow(row.key, 'nature', event.currentTarget.value.toUpperCase())} data-test-subj={`einvoice-rt-vat-${index}-nature`} />
            )}
            <DecimalInput w={120} label={t('einvoicing.columns.taxable')} unit="€" value={row.taxable} onChange={(value) => setRow(row.key, 'taxable', value)}
              data-test-subj={`einvoice-rt-vat-${index}-taxable`} />
            <DecimalInput w={120} label={t('einvoicing.columns.vat')} unit="€" value={row.vat} onChange={(value) => setRow(row.key, 'vat', value)}
              data-test-subj={`einvoice-rt-vat-${index}-vat`} />
            <ActionIcon variant="light" color="red" size="input-sm" aria-label={t('einvoicing.lines.remove')}
              onClick={() => setRows((previous) => previous.filter((item) => item.key !== row.key))} data-test-subj={`einvoice-rt-vat-${index}-remove`}>
              <IconTrash size={18} />
            </ActionIcon>
          </Group>
        ))}
        <Group>
          <Button variant="subtle" leftSection={<IconPlus size={16} />} onClick={() => setRows((previous) => [...previous, emptyRow()])} data-test-subj="einvoice-rt-vat-add">
            {t('einvoicing.rt.add_rate')}
          </Button>
        </Group>
      </Stack>
      <CustomerPicker label={t('einvoicing.rt.customer')} description={sale ? t('einvoicing.rt.customer_help') : t('einvoicing.rt.customer_help_original')}
        error={fieldErrors.customer_id || null} value={customerId}
        onChange={(id) => { setCustomerId(id ? String(id) : ''); clearField('customer_id') }} data-test-subj="einvoice-rt-customer" />
      <ErrorAlert error={linksError} data-test-subj="einvoice-rt-links-error" />
      {sale && credits.length > 0 && (
        <Stack gap="xs" data-test-subj="einvoice-rt-credits">
          <Title order={4} size="h6">{t('einvoicing.rt.credits')}</Title>
          {credits.map((credit) => (
            <DecimalInput key={credit.id} label={t('credits.fiscal.link_row', { number: credit.queue_number, amount: formatEuro(credit.amount_due) })} unit="€"
              value={shares[credit.id] ?? ''} onChange={(value) => setShares((previous) => ({ ...previous, [credit.id]: value }))}
              data-test-subj={`einvoice-rt-credit-${credit.id}`} />
          ))}
        </Stack>
      )}
      {sale && payments.length > 0 && (
        <Stack gap="xs" data-test-subj="einvoice-rt-payments">
          <Title order={4} size="h6">{t('einvoicing.rt.payments')}</Title>
          {payments.map((payment) => (
            <Checkbox key={payment.id} checked={paymentIds.includes(payment.id)}
              label={t('reconciliation.link.payment_option', { date: formatDate(payment.received_on), amount: formatEuro(payment.amount) })}
              onChange={() => setPaymentIds((previous) => (previous.includes(payment.id) ? previous.filter((id) => id !== payment.id) : [...previous, payment.id]))}
              data-test-subj={`einvoice-rt-payment-${payment.id}`} />
          ))}
        </Stack>
      )}
      <Textarea label={t('einvoicing.fields.notes')} autosize minRows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.currentTarget.value)}
        data-test-subj="einvoice-rt-notes" />
      <ErrorAlert error={error} data-test-subj="einvoice-rt-error">
        {counterRefusal && (
          <Anchor component={Link} to={counterSalesPath(originalRow)} size="sm" data-test-subj="einvoice-rt-error-counter-open">{t('einvoicing.rt.counter_open')}</Anchor>
        )}
      </ErrorAlert>
    </FormDrawer>
  )
}
