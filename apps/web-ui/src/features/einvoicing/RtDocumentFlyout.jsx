import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiButtonIcon,
  EuiCallOut,
  EuiCheckbox,
  EuiComboBox,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { fetchCounted, loadAccount, newIdempotencyKey, parseAmount, sumAmounts } from '../credits/creditsApi'
import {
  RT_DOCUMENTS_PATH, RT_KINDS, RT_NUMBER_RE, RT_SERIAL_RE, codeText, errorText, formatDay, isZeroRate, itemText, parseMoney, parseRate,
} from './einvoicingApi'

let rowKey = 1
const emptyRow = () => ({ key: `vat-${rowKey++}`, vat_rate: '', nature: '', taxable: '', vat: '' })
const AMOUNT_FIELDS = Object.freeze(['amount_cash', 'amount_electronic', 'amount_not_collected'])
// the refusals of a void or a return that name one field (wave G): shown on the field itself
const FIELD_ERRORS = Object.freeze(['issued_on', 'customer_id'])
// an original is a sale of the cash register (a void or a return is never voided or returned)
const isSale = (row) => !row?.rt_document_kind || row.rt_document_kind === 'sale'

// A commercial document of the cash register (docs/specs/parere-ondata-g.md §3.6, the `manual` RT
// adapter): the operator copies what the till printed. The software never sends anything to the
// AdE: the RT does. `einvoice-rt` (opened from EInvoicesPage, einvoice.issue):
// - the kind (`einvoice-rt-kind-<kind>`): a sale; a void or a return of an earlier sale, for the
//   administrators (can(user, 'einvoice.override')), naming the original (`einvoice-rt-original`:
//   the sales among the commercial documents, by their `rt_document_kind`; a void starts from
//   the original's amounts by payment), never dated before it nor of another customer (400
//   date_before_original, rt_customer_mismatch: on the field they name);
// - the RT's serial (`einvoice-rt-serial`), the number "zzzz-nnnn" (`einvoice-rt-number`: the
//   day's closing and the document), the date (`einvoice-rt-date`, never future);
// - the gross amounts by payment: cash, electronic (the POS: the reconciliation compares it with
//   the POS payments, RT_POS_MISMATCH), not collected (`einvoice-rt-cash`, `-electronic`,
//   `-not-collected`), their total `einvoice-rt-total`;
// - the VAT breakdown, optional (`einvoice-rt-vat-<i>-<field>`, `einvoice-rt-vat-add`), adding up
//   to the total; the customer (`einvoice-rt-customer`), and for a sale the partite it certifies
//   (`einvoice-rt-credit-<id>`) and the payments it documents (`einvoice-rt-payment-<id>`).
// Saved with `einvoice-rt-save` (Idempotency-Key, online only). Props: { user, onClose, onSaved }
export default function RtDocumentFlyout({ user, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { layout, touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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
      fetchCounted(`/payments/?customer_id=${customerId}&without_document=1`),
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
      // the rows by id: the option itself carries only its label and value (EUI spreads the rest)
      setOriginalRows((previous) => ({ ...previous, ...Object.fromEntries(sales.map((row) => [row.id, row])) }))
      setOriginalOptions(sales.map((row) => ({
        value: row.id, label: t('einvoicing.rt.original_option', { number: row.number, serial: row.rt_serial || '—', date: formatDay(row.issued_on), amount: formatEuro(row.amount) }),
      })))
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
    setFieldErrors({})
    const fingerprint = JSON.stringify(body)
    if (keyRef.current?.fingerprint !== fingerprint) keyRef.current = { fingerprint, key: newIdempotencyKey() }
    try {
      const document = await apiFetch(RT_DOCUMENTS_PATH, { method: 'POST', body, idempotencyKey: keyRef.current.key })
      keyRef.current = null
      addToast({
        title: t('einvoicing.rt.saved', { number: document.number }),
        text: (document.warnings ?? []).map(itemText).join(' '),
        color: document.warnings?.length ? 'warning' : 'success',
      })
      onSaved?.(document)
      onClose()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null
      // date_before_original, rt_customer_mismatch: on the field they name
      const field = err instanceof ApiError && FIELD_ERRORS.includes(err.data?.field) ? err.data.field : null
      setFieldErrors(field ? { [field]: errorText(err, 'einvoicing.rt.failed') } : {})
      setError(field ? t('einvoicing.rt.fix_fields') : errorText(err, 'einvoicing.rt.failed'))
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const setAmount = (field) => (event) => setAmounts((previous) => ({ ...previous, [field]: event.target.value }))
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

  return (
    <EuiFlyout onClose={onClose} size={layout === 'phone' ? 'fill' : 'm'} ownFocus aria-labelledby="einvoice-rt-title" data-test-subj="einvoice-rt">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="einvoice-rt-title">{t('einvoicing.rt.title')}</h2></EuiTitle>
        <EuiText size="xs" color="subdued"><p>{t('einvoicing.rt.description')}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {kinds.length > 1 && (
          <EuiFormRow fullWidth label={t('einvoicing.rt.kind')}>
            <EuiButtonGroup legend={t('einvoicing.rt.kind')} isFullWidth buttonSize={touch ? 'm' : 's'}
              options={kinds.map((id) => ({ id, label: t(`einvoicing.rt.kinds.${id}`), 'data-test-subj': `einvoice-rt-kind-${id}` }))}
              idSelected={kind} onChange={(id) => { setKind(id); setFieldErrors({}) }} data-test-subj="einvoice-rt-kind" />
          </EuiFormRow>
        )}
        {!sale && (
          <EuiFormRow fullWidth label={t('einvoicing.rt.original')} helpText={t('einvoicing.rt.original_help')}
            isInvalid={Boolean(originalsError)} error={originalsError || undefined}>
            <EuiComboBox fullWidth async singleSelection={{ asPlainText: true }} options={originalOptions} selectedOptions={original}
              onSearchChange={searchOriginals} onFocus={() => { if (!originalOptions.length) searchOriginals('') }} onChange={pickOriginal}
              data-test-subj="einvoice-rt-original" />
          </EuiFormRow>
        )}
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem style={{ minWidth: 160 }}>
            <EuiFormRow label={t('einvoicing.rt.serial')} helpText={t('einvoicing.rt.serial_help')}>
              <EuiFieldText maxLength={20} value={serial} onChange={(event) => setSerial(event.target.value.toUpperCase())} data-test-subj="einvoice-rt-serial" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 140 }}>
            <EuiFormRow label={t('einvoicing.rt.number')} helpText={t('einvoicing.rt.number_help')}>
              <EuiFieldText maxLength={9} placeholder="0001-0001" value={number} onChange={(event) => setNumber(event.target.value)} data-test-subj="einvoice-rt-number" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem style={{ minWidth: 150 }}>
            <EuiFormRow label={t('einvoicing.fields.issued_on')} isInvalid={Boolean(fieldErrors.issued_on)} error={fieldErrors.issued_on || undefined}
              helpText={originalRow ? t('einvoicing.rt.date_from_original', { date: formatDay(originalRow.issued_on) }) : undefined}>
              <EuiFieldText type="date" min={originalRow?.issued_on || undefined} max={millToday()} value={issuedOn} isInvalid={Boolean(fieldErrors.issued_on)}
                onChange={(event) => { setIssuedOn(event.target.value); clearField('issued_on') }} data-test-subj="einvoice-rt-date" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFlexGroup gutterSize="m" wrap>
          {[['amount_cash', 'cash'], ['amount_electronic', 'electronic'], ['amount_not_collected', 'not-collected']].map(([field, subj]) => (
            <EuiFlexItem key={field} style={{ minWidth: 140 }}>
              <EuiFormRow label={t(`einvoicing.rt.${field}`)} isInvalid={values[field] === null}>
                <EuiFieldText inputMode="decimal" append="€" value={amounts[field]} isInvalid={values[field] === null} onChange={setAmount(field)}
                  data-test-subj={`einvoice-rt-${subj}`} />
              </EuiFormRow>
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
        <EuiText size="s"><p data-test-subj="einvoice-rt-total">{t('einvoicing.rt.total', { amount: total ? formatEuro(total) : '—' })}</p></EuiText>
        <EuiText size="xs" color="subdued"><p>{t('einvoicing.rt.pos_help')}</p></EuiText>
        <EuiSpacer size="m" />
        <EuiTitle size="xxs"><h3>{t('einvoicing.rt.breakdown')}</h3></EuiTitle>
        {rows.map((row, index) => (
          <EuiFlexGroup key={row.key} gutterSize="s" alignItems="flexEnd" wrap responsive={false}>
            <EuiFlexItem style={{ minWidth: 90 }}>
              <EuiFormRow label={t('einvoicing.lines.vat_rate')}>
                <EuiFieldText inputMode="decimal" append="%" value={row.vat_rate} onChange={(event) => setRow(row.key, 'vat_rate', event.target.value)} data-test-subj={`einvoice-rt-vat-${index}-rate`} />
              </EuiFormRow>
            </EuiFlexItem>
            {isZeroRate(row.vat_rate) && (
              <EuiFlexItem style={{ minWidth: 90 }}>
                <EuiFormRow label={t('einvoicing.lines.vat_nature')}>
                  <EuiFieldText maxLength={4} value={row.nature} onChange={(event) => setRow(row.key, 'nature', event.target.value.toUpperCase())} data-test-subj={`einvoice-rt-vat-${index}-nature`} />
                </EuiFormRow>
              </EuiFlexItem>
            )}
            <EuiFlexItem style={{ minWidth: 110 }}>
              <EuiFormRow label={t('einvoicing.columns.taxable')}>
                <EuiFieldText inputMode="decimal" append="€" value={row.taxable} onChange={(event) => setRow(row.key, 'taxable', event.target.value)} data-test-subj={`einvoice-rt-vat-${index}-taxable`} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 110 }}>
              <EuiFormRow label={t('einvoicing.columns.vat')}>
                <EuiFieldText inputMode="decimal" append="€" value={row.vat} onChange={(event) => setRow(row.key, 'vat', event.target.value)} data-test-subj={`einvoice-rt-vat-${index}-vat`} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiButtonIcon iconType="trash" color="danger" display="base" aria-label={t('einvoicing.lines.remove')} css={target}
                onClick={() => setRows((previous) => previous.filter((item) => item.key !== row.key))} data-test-subj={`einvoice-rt-vat-${index}-remove`} />
            </EuiFlexItem>
          </EuiFlexGroup>
        ))}
        <EuiButtonEmpty size="s" iconType="plusInCircle" onClick={() => setRows((previous) => [...previous, emptyRow()])} css={target} data-test-subj="einvoice-rt-vat-add">
          {t('einvoicing.rt.add_rate')}
        </EuiButtonEmpty>
        <EuiSpacer size="m" />
        <EuiFormRow fullWidth label={t('einvoicing.rt.customer')} helpText={sale ? t('einvoicing.rt.customer_help') : t('einvoicing.rt.customer_help_original')}
          isInvalid={Boolean(fieldErrors.customer_id)} error={fieldErrors.customer_id || undefined}>
          <CustomerComboBox value={customerId} onChange={(id) => { setCustomerId(id ? String(id) : ''); clearField('customer_id') }} data-test-subj="einvoice-rt-customer" />
        </EuiFormRow>
        {linksError && <EuiCallOut color="danger" size="s" iconType="error" title={linksError} data-test-subj="einvoice-rt-links-error" />}
        {sale && credits.length > 0 && (
          <div data-test-subj="einvoice-rt-credits">
            <EuiTitle size="xxs"><h3>{t('einvoicing.rt.credits')}</h3></EuiTitle>
            {credits.map((credit) => (
              <EuiFormRow key={credit.id} display="columnCompressed"
                label={t('credits.fiscal.link_row', { number: credit.queue_number, amount: formatEuro(credit.amount_due) })}>
                <EuiFieldText compressed inputMode="decimal" value={shares[credit.id] ?? ''}
                  onChange={(event) => setShares((previous) => ({ ...previous, [credit.id]: event.target.value }))} data-test-subj={`einvoice-rt-credit-${credit.id}`} />
              </EuiFormRow>
            ))}
          </div>
        )}
        {sale && payments.length > 0 && (
          <div data-test-subj="einvoice-rt-payments">
            <EuiSpacer size="s" />
            <EuiTitle size="xxs"><h3>{t('einvoicing.rt.payments')}</h3></EuiTitle>
            {payments.map((payment) => (
              <EuiCheckbox key={payment.id} id={`einvoice-rt-payment-${payment.id}`} checked={paymentIds.includes(payment.id)}
                label={t('reconciliation.link.payment_option', { date: payment.received_on, amount: formatEuro(payment.amount) })}
                onChange={() => setPaymentIds((previous) => (previous.includes(payment.id) ? previous.filter((id) => id !== payment.id) : [...previous, payment.id]))}
                css={target} data-test-subj={`einvoice-rt-payment-${payment.id}`} />
            ))}
          </div>
        )}
        <EuiSpacer size="m" />
        <EuiFormRow fullWidth label={t('einvoicing.fields.notes')}>
          <EuiTextArea fullWidth rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} data-test-subj="einvoice-rt-notes" />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="einvoice-rt-error" />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="einvoice-rt-cancel">{t('einvoicing.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill isLoading={busy} onClick={save} css={target} data-test-subj="einvoice-rt-save">{t('einvoicing.rt.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
