import { useState } from 'react'
import { Button, Group, Modal, NativeSelect, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { apiFetch } from '../../lib/api'
import { formatEuro } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DecimalInput, ErrorAlert } from '../../ui'
import { compareAmounts, errorText, parseAmount } from './creditsApi'

// the oldest first: by due date, then by the day the credit was opened
export const oldestFirst = (a, b) => (
  String(a.due_date || '').localeCompare(String(b.due_date || ''))
  || String(a.created_at || '').localeCompare(String(b.created_at || ''))
  || a.id - b.id
)
const smaller = (a, b) => (compareAmounts(a, b) <= 0 ? a : b)

// The advance of a payment allocated to one partita the user chooses, the oldest open credit
// first: POST /payments/{id}/allocations/ { credit_id, amount }, at most what is left of the payment
// and the credit's residual (the server checks both, and the cash limit of the partita).
// Props: { payment: { id, unallocated }, credits: the open credits, submissions, onClose, onAllocated }
export default function AllocateModal({ payment, credits, submissions, onClose, onAllocated }) {
  const { t } = useTranslation()
  const sorted = [...credits].sort(oldestFirst)
  const proposed = (credit) => (credit ? smaller(payment.unallocated, credit.residual) : '')
  const [creditId, setCreditId] = useState(sorted[0] ? String(sorted[0].id) : '')
  const [amount, setAmount] = useState(proposed(sorted[0]))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const credit = sorted.find((item) => String(item.id) === creditId)

  const choose = (id) => {
    setCreditId(id)
    setAmount(proposed(sorted.find((item) => String(item.id) === id)))
    setError('')
  }

  const save = async () => {
    if (busy) return
    const value = parseAmount(amount)
    if (!credit || !value) {
      setError(t('credits.allocate.invalid'))
      return
    }
    if (compareAmounts(value, payment.unallocated) > 0 || compareAmounts(value, credit.residual) > 0) {
      setError(t('credits.allocate.too_much', { available: formatEuro(smaller(payment.unallocated, credit.residual)) }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await submissions.send(`allocate:${payment.id}:${credit.id}:${value}`, (idempotencyKey) => apiFetch(`/payments/${payment.id}/allocations/`, {
        method: 'POST', body: { credit_id: credit.id, amount: value }, idempotencyKey,
      }))
      onAllocated()
    } catch (err) {
      setError(errorText(err, 'credits.account.allocate_failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal opened onClose={busy ? () => {} : onClose} title={t('credits.allocate.title', { amount: formatEuro(payment.unallocated) })}
      attributes={{ content: { 'data-test-subj': 'credits-allocate-modal' } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t('credits.allocate.help')}</Text>
        <NativeSelect
          label={t('credits.allocate.credit')}
          data={sorted.map((item) => ({
            value: String(item.id),
            label: t('credits.allocate.credit_option', {
              number: item.queue_number, campaign: item.campaign?.label ?? '', residual: formatEuro(item.residual), due: item.due_date || '—',
            }),
          }))}
          value={creditId}
          onChange={(event) => choose(event.currentTarget.value)}
          data-test-subj="credits-allocate-credit"
        />
        <DecimalInput label={t('credits.allocate.amount')} value={amount} unit="€" onChange={(value) => { setAmount(value); setError('') }}
          data-test-subj="credits-allocate-amount" />
        <ErrorAlert error={error} data-test-subj="credits-allocate-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="credits-allocate-cancel">{t('credits.cancel')}</Button>
          <OnlineOnly>
            <Button loading={busy} onClick={save} data-test-subj="credits-allocate-confirm">{t('credits.account.allocate')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
