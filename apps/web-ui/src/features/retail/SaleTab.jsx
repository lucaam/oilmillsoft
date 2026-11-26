import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiConfirmModal,
  EuiFieldSearch,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSpacer,
  EuiStat,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError, onDataChanged } from '../../lib/api'
import { formatDateTime, formatEuro, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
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

export function Warnings({ warnings, testSubj, title }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <EuiCallOut size="s" color="warning" iconType="warning" title={title ?? t('retail.warnings_title')} data-test-subj={testSubj}>
      <ul>{warnings.map((warning, index) => <li key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{retailWarningText(t, warning)}</li>)}</ul>
    </EuiCallOut>
  )
}

// The document of the till copied by the operator (`<prefix>-rt-serial`, `-rt-number`, `-rt-date`,
// `-rt-amount`): serial and number "zzzz-nnnn" as printed, the date (today by default), the amount
// printed (the server refuses another one: `rt_amount_mismatch`).
export function RtDocumentFields({ value, onChange, prefix, disabled, withAmount = true }) {
  const { t } = useTranslation()
  const serialInvalid = value.rt_serial !== '' && !RT_SERIAL.test(value.rt_serial)
  const numberInvalid = value.number !== '' && !RT_NUMBER.test(value.number)
  const amountInvalid = withAmount && value.amount !== '' && centsOf(value.amount) === null
  return (
    <EuiFlexGroup gutterSize="m" wrap>
      <EuiFlexItem style={{ minWidth: 160 }}>
        <EuiFormRow label={t('retail.rt.serial')} isInvalid={serialInvalid} error={serialInvalid ? t('retail.rt.serial_invalid') : undefined}>
          <EuiFieldText value={value.rt_serial} disabled={disabled} onChange={(event) => onChange({ ...value, rt_serial: event.target.value.toUpperCase().trim() })}
            data-test-subj={`${prefix}-rt-serial`} />
        </EuiFormRow>
      </EuiFlexItem>
      <EuiFlexItem style={{ minWidth: 140 }}>
        <EuiFormRow label={t('retail.rt.number')} helpText={t('retail.rt.number_help')} isInvalid={numberInvalid}
          error={numberInvalid ? t('retail.rt.number_invalid') : undefined}>
          <EuiFieldText value={value.number} placeholder="0001-0001" disabled={disabled} onChange={(event) => onChange({ ...value, number: event.target.value.trim() })}
            data-test-subj={`${prefix}-rt-number`} />
        </EuiFormRow>
      </EuiFlexItem>
      <EuiFlexItem style={{ minWidth: 140 }}>
        <EuiFormRow label={t('retail.rt.date')}>
          <EuiFieldText type="date" max={millToday()} value={value.issued_on} disabled={disabled}
            onChange={(event) => onChange({ ...value, issued_on: event.target.value })} data-test-subj={`${prefix}-rt-date`} />
        </EuiFormRow>
      </EuiFlexItem>
      {withAmount && (
        <EuiFlexItem style={{ minWidth: 140 }}>
          <EuiFormRow label={t('retail.rt.amount')} isInvalid={amountInvalid}>
            <EuiFieldText inputMode="decimal" append="€" value={value.amount} disabled={disabled} onChange={(event) => onChange({ ...value, amount: event.target.value })}
              data-test-subj={`${prefix}-rt-amount`} />
          </EuiFormRow>
        </EuiFlexItem>
      )}
    </EuiFlexGroup>
  )
}

export const rtValid = (value) => RT_SERIAL.test(value.rt_serial) && RT_NUMBER.test(value.number)
export const rtBody = (value) => ({
  rt_serial: value.rt_serial, number: value.number, ...(value.issued_on ? { issued_on: value.issued_on } : {}),
  ...(String(value.amount ?? '').trim() ? { amount: fromCents(centsOf(value.amount) ?? 0n) } : {}),
})

// The quick sale of the counter (§5.2 points 1-4; `retail-sale-tab`): the articles of the mill's lots
// in stock and the by-products of the day's price list (`retail-add-<article>-<lot>`,
// `retail-add-bp-<id>`), the cart with its units, the payment split (cash, POS, not collected), the
// customer only for an invoice; "Prenota" makes the draft that books the units, then the document the
// till printed confirms it (`retail-confirm`), or the sale is confirmed with the document still to be
// issued (`retail-confirm-pending`, the item RETAIL_WITHOUT_RT_DOCUMENT). Usable on a tablet: 48 px
// targets in touch mode.
export default function SaleTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const canSell = can(user, 'retail.sell')
  const [catalogue, setCatalogue] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [search, setSearch] = useState('')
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
      const data = await loadCatalogue({ signal })
      setCatalogue(data)
    } catch (failure) {
      if (failure.name !== 'AbortError') setLoadError(retailErrorText(t, failure, 'retail.sale.load_failed'))
    }
  }, [t])

  const loadSerial = useCallback(async (signal) => {
    try {
      const status = await loadRtStatus(undefined, { signal })
      const last = status?.last_document
      if (last) setRtDocument((previous) => ({ ...previous, rt_serial: previous.rt_serial || last.rt_serial, number: previous.number || nextNumber(last.number) }))
    } catch {
      // the suggestion only: the operator types the serial
    }
  }, [])

  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    loadSerial(request.signal)
    const stop = onDataChanged(['finished_goods.', 'retail.'], () => { if (!draft) load() })
    return () => {
      request.abort()
      stop?.()
    }
  }, [load, loadSerial, draft])

  const totalCents = cartCents(cart)
  const total = fromCents(totalCents)
  const cash = payment.auto ? total : payment.cash
  const electronic = payment.auto ? '0.00' : payment.electronic
  const split = splitOf(totalCents, { cash, electronic, notCollected: payment.notCollected })
  const cartValid = cart.length > 0 && cart.every((line) => {
    const units = parseUnits(line.units)
    return units !== null && units <= line.available
  })
  const needsNote = toConfirm.some((warning) => warning.code === 'cash_split_suspect')

  const products = useMemo(() => {
    const words = search.trim().toLowerCase()
    const rows = (catalogue?.products || []).map((row) => ({ ...row, key: `${row.article.id}-${row.run.id}` }))
    if (!words) return rows
    return rows.filter((row) => `${row.article.code} ${row.article.name} ${row.article.format?.code ?? ''} ${row.run.lot_code}`.toLowerCase().includes(words))
  }, [catalogue, search])
  const byproducts = useMemo(() => (catalogue?.byproducts || []).map((row) => ({ ...row, key: `bp-${row.byproduct.id}` })), [catalogue])

  const add = (row) => {
    // the price of the line as the server computes it (lineCents): unit price, rate, VAT included
    const price = { unit_gross: row.unit_gross, unit_price: row.unit_price, vat_rate: row.vat_rate, vat_included: row.vat_included }
    const entry = row.byproduct
      ? { byproduct_id: row.byproduct.id, label: row.byproduct.name, ...price, available: row.available_units }
      : { article_id: row.article.id, run_id: row.run.id, label: `${row.article.name} · ${row.run.lot_code}`, ...price,
          available: row.available_units, pending: row.category_pending }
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
    return (
      <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="retail-sale-error">
        <EuiButton size="s" onClick={() => load()} data-test-subj="retail-sale-retry">{t('retail.retry')}</EuiButton>
      </EuiCallOut>
    )
  }

  const productColumns = [
    { field: 'article', name: t('retail.sale.article'), render: (article, row) => (
      <span data-test-subj={`retail-product-${row.key}`}>
        <strong>{article.name}</strong> <EuiBadge color="hollow">{article.format?.code}</EuiBadge>
        {row.category_pending && <EuiBadge color="warning">{t('retail.sale.category_pending')}</EuiBadge>}
      </span>
    ) },
    { field: 'run', name: t('retail.sale.lot'), render: (run) => `${run.lot_code}${run.best_before ? ` · ${t('retail.sale.tmc', { date: formatDateTime(run.best_before, { dateStyle: 'short' }) })}` : ''}` },
    { field: 'available_units', name: t('retail.sale.available'), width: '110px', render: (units, row) => <span data-test-subj={`retail-available-${row.key}`}>{units}</span> },
    { field: 'unit_gross', name: t('retail.sale.unit_price'), width: '110px', render: (value) => formatEuro(value) },
    { name: '', width: '70px', render: (row) => (
      <EuiButtonIcon iconType="plusInCircle" display="base" size="m" aria-label={t('retail.sale.add')} onClick={() => add(row)} isDisabled={Boolean(draft)}
        css={target} data-test-subj={`retail-add-${row.key}`} />
    ) },
  ]
  const byproductColumns = [
    { field: 'byproduct', name: t('retail.sale.byproduct'), render: (product) => product.name },
    { field: 'available_units', name: t('retail.sale.available'), width: '110px' },
    { field: 'unit_gross', name: t('retail.sale.unit_price'), width: '110px', render: (value) => formatEuro(value) },
    { name: '', width: '70px', render: (row) => (
      <EuiButtonIcon iconType="plusInCircle" display="base" size="m" aria-label={t('retail.sale.add')} onClick={() => add(row)} isDisabled={Boolean(draft)}
        css={target} data-test-subj={`retail-add-${row.key}`} />
    ) },
  ]
  const cartColumns = [
    { field: 'label', name: t('retail.sale.line') },
    { field: 'units', name: t('retail.sale.units'), width: '130px', render: (units, line) => {
      const value = parseUnits(units)
      return (
        <EuiFieldText compressed={!touch} inputMode="numeric" value={units} disabled={Boolean(draft) || busy} isInvalid={value === null || value > line.available}
          onChange={(event) => setCart((previous) => previous.map((item) => (item.key === line.key ? { ...item, units: event.target.value } : item)))}
          aria-label={t('retail.sale.units')} data-test-subj={`retail-cart-units-${line.key}`} />
      )
    } },
    { field: 'unit_gross', name: t('retail.sale.line_total'), width: '120px', render: (_unit, line) => {
      const units = parseUnits(line.units)
      const cents = units ? lineCents(line, units) : null
      return cents !== null ? formatEuro(fromCents(cents)) : '—'
    } },
    { name: '', width: '60px', render: (line) => (
      <EuiButtonIcon iconType="trash" color="danger" aria-label={t('retail.sale.remove')} isDisabled={Boolean(draft) || busy} css={target}
        onClick={() => setCart((previous) => previous.filter((item) => item.key !== line.key))} data-test-subj={`retail-cart-remove-${line.key}`} />
    ) },
  ]

  return (
    <div data-test-subj="retail-sale-tab">
      {done && (
        <>
          <EuiCallOut color="success" iconType="check" data-test-subj="retail-sale-done"
            title={done.sale.fiscal_document
              ? t('retail.sale.done', { id: done.sale.id, number: done.sale.fiscal_document.number, amount: formatEuro(done.sale.total_amount) })
              : t('retail.sale.done_pending', { id: done.sale.id, amount: formatEuro(done.sale.total_amount) })}>
            <Warnings warnings={done.warnings} testSubj="retail-sale-done-warnings" />
            <EuiSpacer size="s" />
            <EuiButtonEmpty size="s" onClick={() => setDone(null)} data-test-subj="retail-sale-done-close">{t('retail.sale.new_sale')}</EuiButtonEmpty>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      <EuiFlexGroup gutterSize="l" wrap>
        <EuiFlexItem style={{ minWidth: 320 }} grow={3}>
          <EuiPanel hasBorder paddingSize="m">
            <EuiTitle size="xs"><h3>{t('retail.sale.catalogue_title')}</h3></EuiTitle>
            <EuiText size="xs" color="subdued">
              <p>{catalogue?.price_list ? t('retail.sale.price_list', { name: catalogue.price_list.name }) : t('retail.sale.no_price_list')}</p>
            </EuiText>
            <EuiSpacer size="s" />
            <EuiFieldSearch fullWidth value={search} placeholder={t('retail.sale.search')} onChange={(event) => setSearch(event.target.value)}
              data-test-subj="retail-search" />
            <EuiSpacer size="s" />
            <EuiBasicTable items={products} itemId="key" columns={productColumns} tableLayout="auto" responsiveBreakpoint="s"
              noItemsMessage={catalogue ? t('retail.sale.no_products') : t('retail.loading')} data-test-subj="retail-products" />
            {byproducts.length > 0 && (
              <>
                <EuiSpacer size="m" />
                <EuiBasicTable items={byproducts} itemId="key" columns={byproductColumns} tableLayout="auto" responsiveBreakpoint="s"
                  data-test-subj="retail-byproducts" />
              </>
            )}
          </EuiPanel>
        </EuiFlexItem>
        <EuiFlexItem style={{ minWidth: 320 }} grow={2}>
          <EuiPanel hasBorder paddingSize="m" data-test-subj="retail-cart">
            <EuiTitle size="xs"><h3>{t('retail.sale.cart_title')}</h3></EuiTitle>
            <EuiSpacer size="s" />
            <EuiBasicTable items={cart} itemId="key" columns={cartColumns} tableLayout="auto" responsiveBreakpoint="s"
              noItemsMessage={t('retail.sale.cart_empty')} data-test-subj="retail-cart-lines" />
            <EuiSpacer size="m" />
            <EuiStat title={formatEuro(total)} description={t('retail.sale.total')} titleSize="m" data-test-subj="retail-total" />
            <EuiSpacer size="m" />
            <EuiForm component="form" onSubmit={(event) => book(event)}>
              <EuiFlexGroup gutterSize="s" wrap responsive={false}>
                <EuiFlexItem grow={false}>
                  <EuiButton size="s" css={target} disabled={Boolean(draft)} onClick={() => setPayment({ cash: total, electronic: '0.00', notCollected: '', auto: false })}
                    data-test-subj="retail-pay-all-cash">{t('retail.sale.all_cash')}</EuiButton>
                </EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <EuiButton size="s" css={target} disabled={Boolean(draft)} onClick={() => setPayment({ cash: '0.00', electronic: total, notCollected: '', auto: false })}
                    data-test-subj="retail-pay-all-pos">{t('retail.sale.all_pos')}</EuiButton>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiSpacer size="s" />
              <EuiFlexGroup gutterSize="s" wrap>
                <EuiFlexItem>
                  <EuiFormRow label={t('retail.sale.cash')} isInvalid={!split && cart.length > 0}>
                    <EuiFieldText inputMode="decimal" append="€" value={cash} disabled={Boolean(draft) || busy}
                      onChange={(event) => setPayment({ ...payment, auto: false, cash: event.target.value, electronic: restOf(totalCents, event.target.value) })}
                      data-test-subj="retail-pay-cash" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('retail.sale.electronic')} isInvalid={!split && cart.length > 0}>
                    <EuiFieldText inputMode="decimal" append="€" value={electronic} disabled={Boolean(draft) || busy}
                      onChange={(event) => setPayment({ ...payment, auto: false, cash: payment.auto ? total : payment.cash, electronic: event.target.value })}
                      data-test-subj="retail-pay-electronic" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiFormRow label={t('retail.sale.not_collected')}>
                    <EuiFieldText inputMode="decimal" append="€" value={payment.notCollected} disabled={Boolean(draft) || busy}
                      onChange={(event) => setPayment({ ...payment, auto: false, cash: payment.auto ? total : payment.cash, notCollected: event.target.value })}
                      data-test-subj="retail-pay-not-collected" />
                  </EuiFormRow>
                </EuiFlexItem>
              </EuiFlexGroup>
              {!split && cart.length > 0 && <EuiText size="xs" color="danger" data-test-subj="retail-pay-mismatch"><p>{t('retail.sale.split_mismatch', { total: formatEuro(total) })}</p></EuiText>}
              <EuiSpacer size="s" />
              <EuiFormRow label={t('retail.sale.customer')} helpText={t('retail.sale.customer_help')} fullWidth>
                <CustomerComboBox value={customerId} isDisabled={Boolean(draft) || busy}
                  onChange={(value) => {
                    const id = value === '' || value == null ? null : Number(value)
                    setCustomerId(id)
                    if (id === null) setInvoice(false)
                  }} data-test-subj="retail-customer" />
              </EuiFormRow>
              <EuiSwitch label={t('retail.sale.invoice')} checked={invoice} disabled={customerId === null || Boolean(draft)} onChange={(event) => setInvoice(event.target.checked)}
                data-test-subj="retail-invoice" />
              {(needsNote || notes) && (
                <>
                  <EuiSpacer size="s" />
                  <EuiFormRow label={t('retail.sale.notes')} helpText={t('retail.no_personal_data')} fullWidth>
                    <EuiTextArea fullWidth rows={2} value={notes} disabled={Boolean(draft)} onChange={(event) => setNotes(event.target.value)} data-test-subj="retail-notes" />
                  </EuiFormRow>
                </>
              )}
              {toConfirm.length > 0 && (
                <>
                  <EuiSpacer size="s" />
                  <Warnings warnings={toConfirm} testSubj="retail-to-confirm" title={t('retail.sale.confirm_warnings')} />
                  <EuiSpacer size="s" />
                  <EuiButton color="warning" css={target} isDisabled={needsNote && !notes.trim()} onClick={() => book(null, toConfirm.map((warning) => warning.code))}
                    data-test-subj="retail-acknowledge">{t('retail.sale.acknowledge')}</EuiButton>
                </>
              )}
              {error && <><EuiSpacer size="s" /><EuiCallOut color="danger" iconType="error" size="s" title={error} data-test-subj="retail-sale-failed" /></>}
              {!draft && (
                <>
                  <EuiSpacer size="m" />
                  <OnlineOnly>
                    <EuiButton type="submit" fill fullWidth css={target} isLoading={busy} isDisabled={!cartValid || !split} data-test-subj="retail-draft">
                      {t('retail.sale.book')}
                    </EuiButton>
                  </OnlineOnly>
                </>
              )}
            </EuiForm>
            {draft && (
              <>
                <EuiSpacer size="m" />
                <EuiPanel color="subdued" paddingSize="m" data-test-subj="retail-draft-panel">
                  <EuiTitle size="xxs"><h4>{t('retail.sale.draft_title', { id: draft.id, amount: formatEuro(draft.total_amount) })}</h4></EuiTitle>
                  <EuiText size="xs" color="subdued"><p>{t('retail.sale.draft_help', { until: formatDateTime(draft.expires_at) })}</p></EuiText>
                  <Warnings warnings={warnings.filter((warning) => warning.severity !== 'info')} testSubj="retail-draft-warnings" />
                  <EuiSpacer size="s" />
                  <RtDocumentFields value={rtDocument} onChange={setRtDocument} prefix="retail" disabled={busy} />
                  <EuiSpacer size="s" />
                  <EuiFlexGroup gutterSize="s" wrap responsive={false}>
                    <EuiFlexItem grow={false}>
                      <OnlineOnly>
                        <EuiButton fill css={target} isLoading={busy} isDisabled={!rtValid(rtDocument)} onClick={() => confirm(false)} data-test-subj="retail-confirm">
                          {t('retail.sale.confirm')}
                        </EuiButton>
                      </OnlineOnly>
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <OnlineOnly>
                        <EuiButton color="warning" css={target} isDisabled={busy} onClick={() => setPendingModal(true)} data-test-subj="retail-confirm-pending">
                          {t('retail.sale.confirm_pending')}
                        </EuiButton>
                      </OnlineOnly>
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <EuiButtonEmpty color="danger" css={target} isDisabled={busy} onClick={discard} data-test-subj="retail-cancel-draft">
                        {t('retail.sale.discard')}
                      </EuiButtonEmpty>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                </EuiPanel>
              </>
            )}
          </EuiPanel>
        </EuiFlexItem>
      </EuiFlexGroup>
      {pendingModal && (
        <EuiConfirmModal title={t('retail.sale.pending_title')} onCancel={() => setPendingModal(false)} onConfirm={() => confirm(true)}
          cancelButtonText={t('retail.cancel')} confirmButtonText={t('retail.sale.pending_confirm')} buttonColor="warning" defaultFocusedButton="cancel"
          data-test-subj="retail-pending-modal">
          <EuiText size="s"><p>{t('retail.sale.pending_body')}</p></EuiText>
        </EuiConfirmModal>
      )}
    </div>
  )
}
