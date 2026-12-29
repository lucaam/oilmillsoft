import { useEffect, useState } from 'react'
import { Button, Group, Modal, NativeSelect, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '../../lib/api'
import { formatDate, formatEuro } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert, Notice } from '../../ui'
import { loadBulkSales } from '../purchases/purchasesApi'
import { dayText } from '../purchases/purchasesModel'
import { compareAmounts, errorText, parseAmount } from './creditsApi'

// the oldest first: by due date, then by the day the credit was opened
export const oldestFirst = (a, b) => (
  String(a.due_date || '').localeCompare(String(b.due_date || ''))
  || String(a.created_at || '').localeCompare(String(b.created_at || ''))
  || a.id - b.id
)
const smaller = (a, b) => (compareAmounts(a, b) <= 0 ? a : b)
// a bulk oil sale of the customer still to collect: a sale (not a transfer or a deposit), live, with a residual
const openSale = (sale) => sale.destination === 'sale' && !sale.voided_at && sale.residual != null && compareAmounts(sale.residual, '0') > 0
// the choices of the select: a credit by its id, a bulk sale as "sale-<id>"
const saleKey = (sale) => `sale-${sale.id}`

// The advance of a payment allocated to one partita the user chooses, the oldest open credit
// first, or to a bulk oil sale of the customer still to collect: POST /payments/{id}/allocations/
// { credit_id, amount } or { bulk_sale_id, amount }, at most what is left of the payment and the
// residual (the server checks both, and the cash limit).
// Props: { payment: { id, customer_id, unallocated }, credits: the open credits, submissions, onClose, onAllocated }
export default function AllocateModal({ payment, credits, submissions, onClose, onAllocated }) {
  const { t } = useTranslation()
  const sorted = [...credits].sort(oldestFirst)
  const proposed = (target) => (target ? smaller(payment.unallocated, target.residual) : '')
  const [targetKey, setTargetKey] = useState(sorted[0] ? String(sorted[0].id) : '')
  const [amount, setAmount] = useState(proposed(sorted[0]))
  const [sales, setSales] = useState([])
  const [salesRead, setSalesRead] = useState(false)
  const [salesError, setSalesError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const credit = sorted.find((item) => String(item.id) === targetKey) ?? null
  const sale = sales.find((item) => saleKey(item) === targetKey) ?? null
  const target = credit ?? sale

  // the customer's bulk sales still to collect (purchases.write, as the payments: STAFF)
  useEffect(() => {
    if (!payment.customer_id) return undefined
    const request = new AbortController()
    loadBulkSales({ buyer_id: payment.customer_id }, { signal: request.signal })
      .then((rows) => {
        const open = rows.filter(openSale)
        setSales(open)
        // nothing to propose among the partite: the first sale
        if (sorted.length === 0 && open[0]) {
          setTargetKey((previous) => previous || saleKey(open[0]))
          setAmount((previous) => previous || proposed(open[0]))
        }
      })
      .catch((failure) => {
        if (failure?.name !== 'AbortError') setSalesError(errorText(failure, 'credits.allocate.sales_failed'))
      })
      .finally(() => { if (!request.signal.aborted) setSalesRead(true) })
    return () => request.abort()
    // once per payment: the credits come with it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment.customer_id])

  const choose = (key) => {
    setTargetKey(key)
    setAmount(proposed(sorted.find((item) => String(item.id) === key) ?? sales.find((item) => saleKey(item) === key)))
    setError('')
  }

  const save = async () => {
    if (busy) return
    const value = parseAmount(amount)
    if (!target || !value) {
      setError(t('credits.allocate.invalid'))
      return
    }
    if (compareAmounts(value, payment.unallocated) > 0 || compareAmounts(value, target.residual) > 0) {
      setError(t(sale ? 'credits.allocate.too_much_sale' : 'credits.allocate.too_much', { available: formatEuro(smaller(payment.unallocated, target.residual)) }))
      return
    }
    setBusy(true)
    setError('')
    const body = sale ? { bulk_sale_id: sale.id, amount: value } : { credit_id: credit.id, amount: value }
    try {
      await submissions.send(`allocate:${payment.id}:${targetKey}:${value}`, (idempotencyKey) => apiFetch(`/payments/${payment.id}/allocations/`, {
        method: 'POST', body, idempotencyKey,
      }))
      onAllocated()
    } catch (err) {
      setError(errorText(err, 'credits.account.allocate_failed'))
    } finally {
      setBusy(false)
    }
  }

  const creditOptions = sorted.map((item) => ({
    value: String(item.id),
    label: t('credits.allocate.credit_option', {
      number: item.queue_number, campaign: item.campaign?.label ?? '', residual: formatEuro(item.residual), due: formatDate(item.due_date),
    }),
  }))
  const saleOptions = sales.map((item) => ({
    value: saleKey(item),
    label: t('credits.allocate.sale_option', { id: item.id, day: dayText(item.delivered_at), residual: formatEuro(item.residual) }),
  }))
  // grouped only when there are sales: the partite alone stay a plain list
  const data = saleOptions.length
    ? [...(creditOptions.length ? [{ group: t('credits.allocate.group_credits'), items: creditOptions }] : []),
      { group: t('credits.allocate.group_sales'), items: saleOptions }]
    : creditOptions
  // no partita open and no sale to collect: nothing to allocate the advance to yet
  const nothing = creditOptions.length === 0 && saleOptions.length === 0 && (salesRead || !payment.customer_id)

  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={t('credits.allocate.title', { amount: formatEuro(payment.unallocated) })}
      attributes={{ content: { 'data-test-subj': 'credits-allocate-modal' } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t(saleOptions.length ? 'credits.allocate.help_sales' : 'credits.allocate.help')}</Text>
        {nothing && <Notice tone="info" title={t('credits.allocate.nothing')} data-test-subj="credits-allocate-nothing" />}
        <NativeSelect
          label={t(saleOptions.length ? 'credits.allocate.target' : 'credits.allocate.credit')}
          data={data}
          value={targetKey}
          onChange={(event) => choose(event.currentTarget.value)}
          data-test-subj="credits-allocate-credit"
        />
        {salesError && <Text size="xs" c="dimmed" data-test-subj="credits-allocate-sales-error">{salesError}</Text>}
        <DecimalInput label={t('credits.allocate.amount')} value={amount} unit="€" onChange={(value) => { setAmount(value); setError('') }}
          data-test-subj="credits-allocate-amount" />
        <ErrorAlert error={error} data-test-subj="credits-allocate-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="credits-allocate-cancel">{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button loading={busy} disabled={nothing} onClick={save} data-test-subj="credits-allocate-confirm">{t('credits.account.allocate')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
