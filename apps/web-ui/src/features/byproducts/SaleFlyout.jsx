import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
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
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { ApiError, apiFetch } from '../../lib/api'
import { formatEuro, formatKg, formatNumber, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { newIdempotencyKey } from '../credits/creditsApi'
import { PRICE_PATH, SALES_PATH, SALE_METHODS, errorText, parseUnits } from './byproductsApi'
import SaleDocumentSection, { documentBody, emptyDocument } from './SaleDocumentSection'

// A sale of by-products paid on the spot (docs/specs/amministrazione-sian-pacchetti.md §10.3,
// §10.5; domain opinion of wave F §3): an optional customer (`byprod-sale-customer`: none for a
// passer-by, who pays the non-member price), the article and the bags (`byprod-sale-units`), the
// price of the list in force with its VAT and the gross total (`byprod-sale-total`), the method
// (`byprod-sale-method`), the fiscal document (the payments' section, `payment-document-*`) and
// the save (`byprod-sale-save`). The server refuses cash at or above the limit (400 cash_limit,
// `byprod-cash-limit-error`) and asks a confirmation (409 confirmation_required) for an article
// not verified (`byproduct_unverified`) or the customer's cash near the limit
// (`cash_split_suspect`, with a note). No undo: an administrator voids a sale.
// Props: { products, onClose, onSaved(sale) } (the opener checks can(user, 'byproducts.write')).
const PRICE_DELAY_MS = 250
const CASH_LIMIT_CODES = new Set(['cash_limit'])
const DOCUMENT_ERROR_CODES = new Set([
  'fiscal_document_required', 'document_reason_required', 'document_amount_required', 'invalid_document', 'document_not_found',
  'document_customer_mismatch', 'document_voided', 'document_duplicate', 'customer_required_for_invoice',
  'document_subtype_required', 'document_note_required',
])

export default function SaleFlyout({ products, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const sellable = useMemo(() => products.filter((product) => product.is_active && product.classification !== 'waste'), [products])
  const [customerId, setCustomerId] = useState('')
  const [productId, setProductId] = useState(sellable[0] ? String(sellable[0].id) : '')
  const [units, setUnits] = useState('')
  const [soldOn, setSoldOn] = useState(millToday())
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [documentState, setDocumentState] = useState(emptyDocument)
  const [documentPolicy, setDocumentPolicy] = useState('require')
  const [quote, setQuote] = useState(null)
  const [quoteError, setQuoteError] = useState('')
  const [documentError, setDocumentError] = useState('')
  const [cashLimitError, setCashLimitError] = useState('')
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState(null)
  const [busy, setBusy] = useState(false)
  const keyRef = useRef(null)

  const product = sellable.find((item) => String(item.id) === productId) ?? null
  const unitsValue = parseUnits(units)

  useEffect(() => {
    let cancelled = false
    apiFetch('/admin-policy/credits/')
      .then((data) => { if (!cancelled && data?.payment_document_policy) setDocumentPolicy(data.payment_document_policy) })
      .catch(() => {}) // the server applies the policy anyway: `require` is the prudent reading
    return () => { cancelled = true }
  }, [])

  // the price of the list in force for this customer (or a passer-by), with the VAT of the line
  useEffect(() => {
    setQuote(null)
    setQuoteError('')
    if (!product) return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const query = new URLSearchParams({ product_id: String(product.id), date: soldOn })
      if (customerId) query.set('customer_id', String(customerId))
      if (unitsValue) query.set('units', String(unitsValue))
      try {
        setQuote(await apiFetch(`${PRICE_PATH}?${query}`, { signal: controller.signal }))
      } catch (err) {
        if (err?.name !== 'AbortError') setQuoteError(errorText(err, 'byproducts.sale.price_failed'))
      }
    }, PRICE_DELAY_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [product, customerId, soldOn, unitsValue])

  const changed = (setter) => (value) => {
    setter(value)
    setConfirmation(null)
    keyRef.current = null // another request: a new key
  }

  const submit = async (acknowledge = null) => {
    setError('')
    setCashLimitError('')
    setDocumentError('')
    if (!product || !unitsValue) {
      setError(t('byproducts.sale.invalid_lines'))
      return
    }
    const document = documentBody(documentState, { policy: documentPolicy, t, customerId: customerId || null })
    if (document.message) {
      setDocumentError(document.message)
      return
    }
    const needsNote = (acknowledge || []).includes('cash_split_suspect')
    if (needsNote && !notes.trim()) {
      setError(t('credits.payment.note_required'))
      return
    }
    const body = {
      lines: [{ product_id: product.id, units: unitsValue }],
      method,
      sold_on: soldOn,
      ...(customerId ? { customer_id: Number(customerId) } : {}),
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...document.body,
      ...(acknowledge ? { acknowledge } : {}),
    }
    keyRef.current = keyRef.current ?? newIdempotencyKey()
    setBusy(true)
    try {
      const sale = await apiFetch(SALES_PATH, { method: 'POST', body, idempotencyKey: keyRef.current })
      keyRef.current = null
      const withoutDocument = (sale.warnings || []).some((warning) => warning.code === 'SALE_WITHOUT_DOCUMENT')
      addToast({
        title: t('byproducts.sale.saved', { amount: formatEuro(sale.amount) }),
        text: withoutDocument ? t('byproducts.sale.saved_without_document') : undefined,
        color: withoutDocument ? 'warning' : 'success',
      })
      onSaved?.(sale)
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null // an answer: the next submission is a new one
      if (err instanceof ApiError && err.code === 'confirmation_required') {
        setConfirmation(err.data?.warnings || [])
      } else if (err instanceof ApiError && CASH_LIMIT_CODES.has(err.code)) {
        setCashLimitError(errorText(err, 'byproducts.sale.save_failed'))
      } else if (err instanceof ApiError && DOCUMENT_ERROR_CODES.has(err.code)) {
        setDocumentError(errorText(err, 'byproducts.sale.save_failed'))
      } else {
        setError(errorText(err, 'byproducts.sale.save_failed'))
      }
    } finally {
      setBusy(false)
    }
  }

  const productOptions = sellable.map((item) => ({ value: String(item.id), text: `${item.code} · ${item.name}` }))
  const methodOptions = SALE_METHODS.map((code) => ({ value: code, text: t(`credits.methods.${code}`) }))
  const warningText = (warning) => {
    const article = products.find((item) => item.id === warning.product_id)
    return t(`byproducts.warnings.${warning.code}`, {
      code: article?.code ?? '', total: formatEuro(warning.total), limit: formatEuro(warning.limit), days: warning.window_days,
      defaultValue: warning.code,
    })
  }

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="byprod-sale-title" data-test-subj="byprod-sale-new">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="s"><h2 id="byprod-sale-title">{t('byproducts.sale.title')}</h2></EuiTitle>
        <EuiText size="xs" color="subdued"><p>{t('byproducts.sale.on_the_spot')}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {!sellable.length && <EuiCallOut color="warning" title={t('byproducts.sale.no_products')} data-test-subj="byprod-sale-no-products" />}
        <EuiFormRow label={t('byproducts.sale.customer')} helpText={t('byproducts.sale.customer_help')} fullWidth>
          <CustomerComboBox value={customerId} onChange={(value) => changed(setCustomerId)(value ? String(value) : '')} data-test-subj="byprod-sale-customer" />
        </EuiFormRow>
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem grow={2}>
            <EuiFormRow label={t('byproducts.sale.product')}>
              <EuiSelect options={productOptions} value={productId} onChange={(event) => changed(setProductId)(event.target.value)} data-test-subj="byprod-sale-product" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={1}>
            <EuiFormRow label={t('byproducts.sale.units')} isInvalid={units !== '' && !unitsValue}>
              <EuiFieldText value={units} inputMode="numeric" isInvalid={units !== '' && !unitsValue}
                onChange={(event) => changed(setUnits)(event.target.value)} append={t('byproducts.units_label')} data-test-subj="byprod-sale-units" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        {product?.classification === 'unverified' && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut color="warning" iconType="warning" size="s" title={t('byproducts.unverified_callout')} data-test-subj="byprod-unverified-callout" />
          </>
        )}
        <EuiSpacer size="s" />
        {quoteError && <EuiCallOut color="danger" size="s" title={quoteError} data-test-subj="byprod-sale-price-error" />}
        {quote && (
          <EuiText size="s" data-test-subj="byprod-sale-price">
            <p>
              {t('byproducts.sale.unit_price', { price: formatEuro(quote.unit_price, { maximumFractionDigits: 4 }) })}
              {' · '}
              {t(quote.vat_included ? 'byproducts.sale.vat_included' : 'byproducts.sale.vat_excluded', { rate: formatNumber(quote.vat_rate) })}
              {quote.member_price ? ` · ${t('byproducts.sale.member_price')}` : ''}
            </p>
            {quote.amount_gross && (
              <p>
                <strong data-test-subj="byprod-sale-total">{t('byproducts.sale.total', { amount: formatEuro(quote.amount_gross) })}</strong>
                {' · '}
                {t('byproducts.sale.vat_amount', { amount: formatEuro(quote.vat_amount) })}
                {' · '}
                {formatKg(quote.kg)}
              </p>
            )}
          </EuiText>
        )}
        <EuiSpacer size="m" />
        <EuiFlexGroup gutterSize="m" wrap>
          <EuiFlexItem>
            <EuiFormRow label={t('credits.payment.method')} helpText={t('credits.payment.oil_disabled')}>
              <EuiSelect options={methodOptions} value={method} onChange={(event) => changed(setMethod)(event.target.value)} data-test-subj="byprod-sale-method" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem>
            <EuiFormRow label={t('byproducts.sale.date')}>
              <EuiFieldText type="date" value={soldOn} max={millToday()} onChange={(event) => changed(setSoldOn)(event.target.value)} data-test-subj="byprod-sale-date" />
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <EuiFormRow label={t('credits.payment.reference')} helpText={t('credits.payment.reference_help')}>
          <EuiFieldText value={reference} maxLength={64} onChange={(event) => setReference(event.target.value)} data-test-subj="byprod-sale-reference" />
        </EuiFormRow>

        <EuiHorizontalRule margin="m" />
        <EuiTitle size="xxs"><h3>{t('credits.payment.document')}</h3></EuiTitle>
        <EuiSpacer size="s" />
        <SaleDocumentSection
          value={documentState}
          onChange={(next) => { changed(setDocumentState)(next); setDocumentError('') }}
          customerId={customerId || null}
          error={documentError}
        />

        <EuiHorizontalRule margin="m" />
        <EuiFormRow label={t('credits.payment.notes')} helpText={t('credits.no_personal_data')}>
          <EuiTextArea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} data-test-subj="byprod-sale-notes" />
        </EuiFormRow>
        {cashLimitError && <EuiCallOut color="danger" title={cashLimitError} data-test-subj="byprod-cash-limit-error" />}
        {confirmation && (
          <EuiCallOut color="warning" title={t('byproducts.sale.confirm_title')} data-test-subj="byprod-sale-confirm-callout">
            {confirmation.map((warning) => <p key={warning.code}>{warningText(warning)}</p>)}
            {confirmation.some((warning) => warning.code === 'cash_split_suspect') && <p>{t('credits.payment.confirm_note')}</p>}
            <OnlineOnly>
              <EuiButton size="s" color="warning" isLoading={busy} onClick={() => submit(confirmation.map((warning) => warning.code))}
                data-test-subj="byprod-sale-confirm">
                {t('byproducts.sale.confirm')}
              </EuiButton>
            </OnlineOnly>
          </EuiCallOut>
        )}
        {error && <EuiCallOut color="danger" title={error} data-test-subj="byprod-sale-error" />}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween">
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="byprod-sale-cancel">{t('byproducts.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            {/* money is never recorded offline (fase-2-ux-offline.md §3.1) */}
            <OnlineOnly>
              <EuiButton fill isLoading={busy} isDisabled={!product || !unitsValue || Boolean(confirmation)} onClick={() => submit()}
                data-test-subj="byprod-sale-save">
                {t('byproducts.sale.save')}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
