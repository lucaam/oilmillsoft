import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Divider, Group, NativeSelect, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { ApiError, apiFetch } from '../../lib/api'
import { formatDate, formatEuro, formatKg, formatNumber, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DateField, ErrorAlert, FormDrawer, Notice, notify } from '../../ui'
import { newIdempotencyKey } from '../credits/creditsApi'
import { PRICE_PATH, SALES_PATH, SALE_METHODS, errorText, parseUnits } from './byproductsApi'
import SaleDocumentSection, { documentBody, emptyDocument } from './SaleDocumentSection'

// A sale of by-products paid on the spot: an optional customer (none for a passer-by, who pays the
// non-member price), the article and the bags, the price of the list in force with its VAT, the
// method and the fiscal document. The server refuses cash at or above the limit (400 cash_limit)
// and asks a confirmation (409 confirmation_required) for an article not verified or the
// customer's cash near the limit (with a note). No undo: an administrator voids a sale.
const PRICE_DELAY_MS = 250
const DOCUMENT_ERROR_CODES = new Set([
  'fiscal_document_required', 'document_reason_required', 'document_amount_required', 'invalid_document', 'document_not_found',
  'document_customer_mismatch', 'document_voided', 'document_duplicate', 'customer_required_for_invoice',
  'document_subtype_required', 'document_note_required',
])

export default function SaleFlyout({ products, onClose, onSaved }) {
  const { t } = useTranslation()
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
    const controller = new AbortController()
    apiFetch('/admin-policy/credits/', { signal: controller.signal })
      .then((data) => { if (data?.payment_document_policy) setDocumentPolicy(data.payment_document_policy) })
      // unread, `require` stands: the server applies the policy anyway
      .catch(() => {})
    return () => controller.abort()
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
    if (busy) return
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
    if ((acknowledge || []).includes('cash_split_suspect') && !notes.trim()) {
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
      const title = t('byproducts.sale.saved', { amount: formatEuro(sale.amount) })
      if ((sale.warnings || []).some((warning) => warning.code === 'SALE_WITHOUT_DOCUMENT')) notify.warning(title, t('byproducts.sale.saved_without_document'))
      else notify.success(title)
      onSaved?.(sale)
      onClose?.()
    } catch (err) {
      if (err instanceof ApiError) keyRef.current = null // an answer: the next submission is a new one
      if (err instanceof ApiError && err.code === 'confirmation_required') {
        setConfirmation(err.data?.warnings || [])
      } else if (err instanceof ApiError && err.code === 'cash_limit') {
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

  const warningText = (warning) => {
    const article = products.find((item) => item.id === warning.product_id)
    return t(`byproducts.warnings.${warning.code}`, {
      code: article?.code ?? '', total: formatEuro(warning.total), limit: formatEuro(warning.limit),
      from: formatDate(warning.window_from), to: formatDate(warning.window_to),
      defaultValue: warning.code,
    })
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="byprod-sale-cancel">{t('byproducts.cancel')}</Button>
      {/* money is never recorded offline */}
      <OnlineOnly>
        <Button variant="filled" loading={busy} disabled={!product || !unitsValue || Boolean(confirmation)} onClick={() => submit()} data-test-subj="byprod-sale-save">
          {t('byproducts.sale.save')}
        </Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer title={t('byproducts.sale.title')} subtitle={t('byproducts.sale.on_the_spot')} size="md" onClose={onClose} busy={busy} footer={footer}
      data-test-subj="byprod-sale-new">
      {!sellable.length && <Notice title={t('byproducts.sale.no_products')} data-test-subj="byprod-sale-no-products" />}
      <CustomerPicker label={t('byproducts.sale.customer')} description={t('byproducts.sale.customer_help')} value={customerId}
        onChange={(value) => changed(setCustomerId)(value ? String(value) : '')} wrapperProps={{ 'data-test-subj': 'byprod-sale-customer' }} />
      {/* the article on a line of its own: its name is long («NOC25 · Nocciolino in sacchi da 25 kg») */}
      <NativeSelect label={t('byproducts.sale.product')} value={productId} onChange={(event) => changed(setProductId)(event.currentTarget.value)}
        data={sellable.map((item) => ({ value: String(item.id), label: `${item.code} · ${item.name}` }))} data-test-subj="byprod-sale-product" />
      <TextInput label={t('byproducts.sale.units')} required inputMode="numeric" autoComplete="off" value={units} error={units !== '' && !unitsValue}
        rightSection={t('byproducts.units_label')} rightSectionWidth={64} onChange={(event) => changed(setUnits)(event.currentTarget.value)}
        maw={220} data-test-subj="byprod-sale-units" />
      {product?.classification === 'unverified' && <Notice title={t('byproducts.unverified_callout')} data-test-subj="byprod-unverified-callout" />}
      <ErrorAlert error={quoteError || null} data-test-subj="byprod-sale-price-error" />
      {quote && (
        <Stack gap={2} data-test-subj="byprod-sale-price">
          <Text size="sm">
            {t('byproducts.sale.unit_price', { price: formatEuro(quote.unit_price, { maximumFractionDigits: 4 }) })}
            {' · '}
            {t(quote.vat_included ? 'byproducts.sale.vat_included' : 'byproducts.sale.vat_excluded', { rate: formatNumber(quote.vat_rate) })}
            {quote.member_price ? ` · ${t('byproducts.sale.member_price')}` : ''}
          </Text>
          {quote.amount_gross && (
            <Text size="sm">
              <Text span fw={700} data-test-subj="byprod-sale-total">{t('byproducts.sale.total', { amount: formatEuro(quote.amount_gross) })}</Text>
              {' · '}
              {t('byproducts.sale.vat_amount', { amount: formatEuro(quote.vat_amount) })}
              {' · '}
              {formatKg(quote.kg)}
            </Text>
          )}
        </Stack>
      )}
      <Group grow align="flex-start" gap="sm">
        <NativeSelect label={t('credits.payment.method')} description={t('credits.payment.oil_disabled')} value={method}
          onChange={(event) => changed(setMethod)(event.currentTarget.value)}
          data={SALE_METHODS.map((code) => ({ value: code, label: t(`credits.methods.${code}`) }))} data-test-subj="byprod-sale-method" />
        <DateField label={t('byproducts.sale.date')} value={soldOn} max={millToday()} onChange={changed(setSoldOn)} data-test-subj="byprod-sale-date" />
      </Group>
      <TextInput label={t('credits.payment.reference')} description={t('credits.payment.reference_help')} maxLength={64} value={reference}
        onChange={(event) => setReference(event.currentTarget.value)} data-test-subj="byprod-sale-reference" />
      <Divider />
      <Title order={4}>{t('credits.payment.document')}</Title>
      <SaleDocumentSection
        value={documentState}
        onChange={(next) => { changed(setDocumentState)(next); setDocumentError('') }}
        customerId={customerId || null}
        error={documentError}
      />
      <Divider />
      <Textarea label={t('credits.payment.notes')} description={t('credits.no_personal_data')} autosize minRows={2} value={notes}
        onChange={(event) => setNotes(event.currentTarget.value)} data-test-subj="byprod-sale-notes" />
      <ErrorAlert error={cashLimitError || null} data-test-subj="byprod-cash-limit-error" />
      {confirmation && (
        <Notice title={t('byproducts.sale.confirm_title')} data-test-subj="byprod-sale-confirm-callout">
          <Stack gap="xs">
            {confirmation.map((warning) => <Text key={warning.code} size="sm">{warningText(warning)}</Text>)}
            {confirmation.some((warning) => warning.code === 'cash_split_suspect') && <Text size="sm">{t('credits.payment.confirm_note')}</Text>}
            <OnlineOnly>
              <Button size="sm" color="yellow" loading={busy} onClick={() => submit(confirmation.map((warning) => warning.code))} data-test-subj="byprod-sale-confirm">
                {t('byproducts.sale.confirm')}
              </Button>
            </OnlineOnly>
          </Stack>
        </Notice>
      )}
      <ErrorAlert error={error || null} data-test-subj="byprod-sale-error" />
    </FormDrawer>
  )
}
