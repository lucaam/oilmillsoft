import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Group, Input, NativeSelect, Paper, Radio, SimpleGrid, Skeleton, Stack, Text, TextInput, Textarea, Title } from '@mantine/core'
import { IconPlus, IconX } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatDate, millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { CustomerPicker, DataTable, DateField, DecimalInput, ErrorAlert, FormDrawer, ReasonModal, StatusBadge, notify } from '../../ui'
import { MemberSeriesLink } from '../einvoicing/MemberSeries'
import { PayableBadge } from './IntakesTab'
import { WarningsCallout } from './Warnings'
import {
  PAYMENT_METHODS, REASON_MAX, SHORT_REASON_MIN, VOID_KINDS, errorText, loadPayables, loadPayments, paths, recordPayment, voidPayment, warningText,
} from './purchasesApi'
import { amountOfCents, centsOf, euroText, partyText, supplierSortValue, supplierText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

// a percentage typed in a field (2 decimals, above 0, at most `max`): the API's text, else null
function decimalText(text, places, max) {
  const value = String(text ?? '').trim().replace(',', '.')
  if (!new RegExp(`^\\d{1,3}(\\.\\d{1,${places}})?$`).test(value)) return null
  const number = Number(value)
  return number > 0 && number <= max ? value : null
}

const payableKey = (row) => `${row.kind}-${row.id}`
// every kind of payable has its own field and text: a member's settlement is never sent as an oil purchase
export const ALLOCATION_FIELDS = Object.freeze({ intake: 'intake_id', oil_purchase: 'oil_purchase_id', member_settlement: 'member_settlement_id' })
export const allocationBody = (row, amount) => ({ [ALLOCATION_FIELDS[row.kind]]: row.id, amount })
export function targetText(t, row) {
  if (row.kind === 'intake') return t('purchases.documents.intake_ref', { id: row.id })
  if (row.kind === 'member_settlement') {
    return t('purchases.documents.member_settlement_ref', {
      id: row.id, kind: t(`purchases.settlement_kinds.${row.settlement_kind}`, { defaultValue: row.settlement_kind ?? '' }),
      number: row.member_number ?? '—',
    })
  }
  return t('purchases.documents.oil_ref', { id: row.id })
}
// the target of an allocation of a payment (its id field names the kind)
export function allocationText(t, row) {
  if (row.intake_id) return t('purchases.documents.intake_ref', { id: row.intake_id })
  if (row.member_settlement_id) return t('purchases.documents.member_settlement_short', { id: row.member_settlement_id })
  return t('purchases.documents.oil_ref', { id: row.oil_purchase_id })
}
// the terms of a payable: its legal days, or none (a member's settlement is due on its date)
export const termsText = (t, row) => (row.terms_days === null || row.terms_days === undefined
  ? t('purchases.payables.due_on', { date: formatDate(row.due_date) }) : t('purchases.payables.terms', { days: row.terms_days }))
// an ordinary member's payable (or one whose rate is missing) takes the product's VAT rate (member_vat_rate)
export const needsMemberRate = (row) => row.kind === 'member_settlement' && (row.vat_regime === 'ordinary'
  || (row.warnings || []).some((warning) => warning.code === 'member_vat_rate_pending' && warning.reason === 'vat_rate_required'))

// A payment to a supplier: supplier, amount, method (never in oil), day, reference and notes;
// allocated automatically to the supplier's payables by due date, or by hand on each open payable
// (within its residual, their sum within the payment). 400 cash_limit at or above the threshold
// (D.Lgs. 231/2007 art. 49).
function PaymentFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [form, setForm] = useState({ supplier_id: '', amount: '', method: 'bank_transfer', paid_on: millToday(), reference: '', notes: '',
    member_vat_rate: '' })
  const [mode, setMode] = useState('auto')
  const [payables, setPayables] = useState(null)
  const [shares, setShares] = useState({})
  const [error, setError] = useState(null)
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setError(null)
  }

  useEffect(() => {
    setPayables(null)
    setShares({})
    if (!form.supplier_id) return undefined
    const request = new AbortController()
    loadPayables({ supplier_id: form.supplier_id }, { signal: request.signal }).then((data) => setPayables(data?.results ?? [])).catch((failure) => {
      if (failure?.name !== 'AbortError') setPayables({ error: errorText(failure, 'purchases.payables.load_failed') })
    })
    return () => request.abort()
  }, [form.supplier_id])

  const amount = centsOf(form.amount)
  const rows = Array.isArray(payables) ? payables : []
  const entries = rows.filter((row) => String(shares[payableKey(row)] ?? '').trim() !== '').map((row) => ({ row, cents: centsOf(shares[payableKey(row)]) }))
  const allocated = entries.reduce((sum, entry) => sum + (entry.cents ?? 0), 0)
  const badShare = entries.some((entry) => entry.cents === null || entry.cents <= 0 || entry.cents > centsOf(entry.row.residual))
  const manualOk = mode === 'auto' || (!badShare && entries.length > 0 && amount !== null && allocated <= amount)
  const rateShown = rows.some(needsMemberRate)
  const rate = form.member_vat_rate.trim() === '' ? '' : decimalText(form.member_vat_rate, 2, 100)
  const valid = form.supplier_id && amount !== null && amount > 0 && form.paid_on && manualOk && rate !== null

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    const body = {
      supplier_id: Number(form.supplier_id), amount: amountOfCents(amount), method: form.method, paid_on: form.paid_on,
      ...(form.reference.trim() ? { reference: form.reference.trim() } : {}), ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(rateShown && rate ? { member_vat_rate: rate } : {}),
      ...(mode === 'auto' ? { auto_allocate: true } : {
        auto_allocate: false,
        allocations: entries.map(({ row, cents }) => allocationBody(row, amountOfCents(cents))),
      }),
    }
    const result = await write.run(paths.payments, body, (idempotencyKey) => recordPayment(body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.payments.failed'))
      return
    }
    onSaved(result.data)
    onClose()
  }

  const shareInvalid = (row) => {
    const text = String(shares[payableKey(row)] ?? '').trim()
    return text !== '' && (centsOf(text) === null || centsOf(text) > centsOf(row.residual))
  }

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="payment-cancel">{t('purchases.common.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" type="submit" form="payment-form" loading={write.busy} disabled={!valid} data-test-subj="payment-save">{t('purchases.common.save')}</Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <FormDrawer opened title={t('purchases.payments.new_title')} onClose={onClose} busy={write.busy} footer={footer} data-test-subj="payment-flyout">
      <form id="payment-form" onSubmit={submit} noValidate>
        <Stack gap="md">
          <CustomerPicker label={t('purchases.common.supplier')} withAsterisk value={form.supplier_id}
            onChange={(id) => set('supplier_id')(id ? String(id) : '')} data-test-subj="payment-supplier" />
          <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
            <DecimalInput label={t('purchases.payments.amount')} withAsterisk unit="€" value={form.amount} onChange={set('amount')}
              error={form.amount !== '' && amount === null ? t('purchases.common.invalid_value') : null} data-test-subj="payment-amount" />
            <NativeSelect label={t('purchases.payments.method')} description={form.method === 'cash' ? t('purchases.payments.cash_help') : undefined}
              value={form.method} onChange={(event) => set('method')(event.currentTarget.value)} data-test-subj="payment-method"
              data={PAYMENT_METHODS.map((value) => ({ value, label: t(`purchases.payment_methods.${value}`) }))} />
            <DateField label={t('purchases.payments.paid_on')} withAsterisk max={millToday()} value={form.paid_on} onChange={set('paid_on')} data-test-subj="payment-paid-on" />
          </SimpleGrid>
          <TextInput label={t('purchases.payments.reference')} maxLength={64} value={form.reference} onChange={(event) => set('reference')(event.currentTarget.value)}
            data-test-subj="payment-reference" />
          <Input.Wrapper label={t('purchases.payments.allocation')} description={t(`purchases.payments.${mode}_help`)} inputWrapperOrder={['label', 'input', 'description']}>
            <Group role="group" gap="xs" aria-label={t('purchases.payments.allocation')} my={4}>
              {[['auto', t('purchases.payments.auto'), 'payment-auto'], ['manual', t('purchases.payments.manual'), 'payment-manual']].map(([id, label, subject]) => (
                <Button key={id} variant={mode === id ? 'light' : 'default'} aria-pressed={mode === id} onClick={() => setMode(id)}
                  data-test-subj={subject}>
                  {label}
                </Button>
              ))}
            </Group>
          </Input.Wrapper>
          {form.supplier_id && (
            <Stack gap="xs">
              {payables === null && <Skeleton height={40} />}
              <ErrorAlert error={payables?.error} data-test-subj="payment-payables-error" />
              {Array.isArray(payables) && rows.length === 0 && <Text size="xs" c="dimmed" data-test-subj="payment-payables-empty">{t('purchases.payments.no_payables')}</Text>}
              {rows.map((row) => (
                <Paper key={payableKey(row)} withBorder p="xs" data-test-subj={`payment-payable-${payableKey(row)}`}>
                  <Group gap="sm" align="center" wrap="wrap">
                    <Text size="sm" flex={1} miw={200}>
                      {`${targetText(t, row)} · ${t('purchases.payables.residual_of', { residual: euroText(row.residual), amount: euroText(row.amount) })} · ${t('purchases.payables.due_on', { date: formatDate(row.due_date) })}`}
                    </Text>
                    <PayableBadge payable={row} />
                    {mode === 'manual' && (
                      <DecimalInput w={140} size="xs" unit="€" aria-label={t('purchases.payments.share_for', { target: targetText(t, row) })}
                        value={shares[payableKey(row)] ?? ''} onChange={(value) => setShares((previous) => ({ ...previous, [payableKey(row)]: value }))}
                        error={shareInvalid(row)} data-test-subj={`payment-allocation-${payableKey(row)}`} />
                    )}
                  </Group>
                </Paper>
              ))}
              {rateShown && (
                <DecimalInput label={t('purchases.payments.member_vat_rate')} description={t('purchases.payments.member_vat_rate_help')} unit="%"
                  value={form.member_vat_rate} onChange={set('member_vat_rate')} error={rate === null ? t('purchases.common.invalid_value') : null}
                  data-test-subj="payment-member-vat-rate" />
              )}
              {mode === 'manual' && amount !== null && allocated > amount && (
                <Text size="xs" c="red">{t('purchases.payments.allocated_too_much', { allocated: euroText(amountOfCents(allocated)) })}</Text>
              )}
            </Stack>
          )}
          <Textarea label={t('purchases.common.notes')} autosize minRows={2} value={form.notes} onChange={(event) => set('notes')(event.currentTarget.value)}
            data-test-subj="payment-notes" />
          <ErrorAlert error={error} data-test-subj="payment-error" />
        </Stack>
      </form>
    </FormDrawer>
  )
}

// "Pagamenti ai fornitori": the payables (amount, paid, residual, due date and state open | due_soon |
// overdue | settled, with their warnings; the settled ones on request) and the payments with their
// allocations. A new payment (supplier_payments.write); its void with the kind and a reason, for the
// roles of supplier_payment_void_roles (supplier_payments.void).
export default function PaymentsTab({ user }) {
  const { t } = useTranslation()
  const write = useWrite()
  const offline = useOnlineOnly()
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [voidKind, setVoidKind] = useState('')
  const [warnings, setWarnings] = useState([])
  const [includeSettled, setIncludeSettled] = useState(false)
  const [includeVoided, setIncludeVoided] = useState(false)
  const canWrite = can(user, 'supplier_payments.write')
  const canVoid = can(user, 'supplier_payments.void')
  // the members' series off: the way to its switch, for who can turn it on
  const seriesLink = (warning) => (warning.reason === 'member_series_missing' && can(user, 'cooperative.settlement')
    ? <>{' '}<MemberSeriesLink data-test-subj="payment-warnings-member-series" /></> : null)
  const loadRows = useCallback((signal) => loadPayables({ include_settled: includeSettled }, { signal }), [includeSettled])
  const loadList = useCallback((signal) => loadPayments({ include_voided: includeVoided }, { signal }), [includeVoided])
  const payables = useList(loadRows)
  const payments = useList(loadList)
  const payableItems = useMemo(() => payables.items.map((row) => ({ ...row, key: payableKey(row) })), [payables.items])

  const voidIt = async (reason) => {
    if (!voidKind) throw t('purchases.errors.void_kind_required')
    const body = { void_kind: voidKind, reason }
    const result = await write.run(paths.paymentVoid(voiding.id), body, (idempotencyKey) => voidPayment(voiding.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) throw errorText(result.error, 'purchases.payments.void_failed')
    setVoiding(null)
    notify.success(t('purchases.payments.voided'))
    payables.reload()
    payments.reload()
  }

  const payableColumns = [
    { field: 'due_date', name: t('purchases.payables.due_date'), render: (day) => formatDate(day) },
    { field: 'kind', name: t('purchases.payables.target'), render: (_kind, row) => targetText(t, row) },
    // the supplier the row names (number and name), else its id (a backend that sends the id only)
    { field: 'supplier_id', name: t('purchases.common.supplier'), render: (_id, row) => supplierText(row), sortable: supplierSortValue },
    { field: 'delivered_on', name: t('purchases.payables.delivered_on'), render: (day) => formatDate(day), defaultHidden: true },
    { field: 'amount', name: t('purchases.payables.amount'), align: 'right', render: euroText },
    { field: 'paid', name: t('purchases.payables.paid'), align: 'right', render: euroText, defaultHidden: true },
    { field: 'residual', name: t('purchases.payables.residual'), align: 'right', render: euroText },
    { field: 'state', name: t('purchases.payables.state'), render: (_state, row) => <PayableBadge payable={row} /> },
    {
      field: 'warnings', name: t('purchases.payables.notes'), sortable: false,
      render: (list, row) => (list || []).map((warning) => warningText({ ...warning, terms_days: row.terms_days })).join(' · ') || termsText(t, row),
    },
  ]
  const paymentColumns = [
    { field: 'paid_on', name: t('purchases.payments.paid_on'), render: (day, item) => (
      <Group gap={6} wrap="nowrap">
        <span>{formatDate(day)}</span>
        {item.voided_at && <StatusBadge tone="danger">{t('purchases.common.voided')}</StatusBadge>}
      </Group>
    ) },
    { field: 'supplier', name: t('purchases.common.supplier'), render: partyText, sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'amount', name: t('purchases.payments.amount'), align: 'right', render: euroText },
    { field: 'method', name: t('purchases.payments.method'), render: (value) => t(`purchases.payment_methods.${value}`, { defaultValue: value }) },
    { field: 'reference', name: t('purchases.payments.reference'), render: (value) => value || '—' },
    {
      field: 'allocations', name: t('purchases.payments.allocations'), sortable: false,
      render: (allocations, item) => `${(allocations || []).map((row) => `${allocationText(t, row)} ${euroText(row.amount)}`).join(', ') || '—'} (${t('purchases.payments.allocated', { amount: euroText(item.allocated) })})`,
    },
  ]

  return (
    <Stack gap="md">
      <Group justify="flex-end" align="center" wrap="wrap">
        {canWrite && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)} data-test-subj="payment-new">{t('purchases.payments.new')}</Button>
          </OnlineOnly>
        )}
      </Group>
      <WarningsCallout warnings={warnings} testSubj="payment-warnings" extra={seriesLink} />
      <Stack gap="xs">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={3} size="h5">{t('purchases.payables.title')}</Title>
          <Checkbox label={t('purchases.payables.include_settled')} checked={includeSettled} onChange={(event) => setIncludeSettled(event.currentTarget.checked)}
            data-test-subj="payables-include-settled" />
        </Group>
        <Box data-test-subj="payables-table">
          <DataTable
            tableId="purchases-payables"
            loading={payables.loading && !payables.loaded}
            error={payables.error && payableItems.length === 0 ? errorText(payables.error, 'purchases.payables.load_failed') : undefined}
            onRetry={payables.reload}
            items={payableItems}
            itemId="key"
            columns={payableColumns}
            searchable={false}
            initialSort={{ field: 'due_date', direction: 'asc' }}
            caption={t('purchases.payables.title')}
            noItemsMessage={t('purchases.payables.empty')}
            rowProps={(row) => ({ 'data-test-subj': `payable-row-${row.key}`, 'data-state': row.state })}
          />
        </Box>
      </Stack>
      <Stack gap="xs">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={3} size="h5">{t('purchases.payments.title')}</Title>
          <Checkbox label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
            data-test-subj="payment-include-voided" />
        </Group>
        <Box data-test-subj="payment-table">
          <DataTable
            tableId="purchases-payments"
            loading={payments.loading && !payments.loaded}
            error={payments.error && payments.items.length === 0 ? errorText(payments.error, 'purchases.payments.load_failed') : undefined}
            onRetry={payments.reload}
            items={payments.items}
            columns={paymentColumns}
            caption={t('purchases.payments.title')}
            searchProps={{ placeholder: t('purchases.payments.search') }}
            noItemsMessage={t('purchases.payments.empty')}
            actions={canVoid ? [{
              name: t('purchases.common.void'), icon: IconX, color: 'danger', isPrimary: true, type: 'button', available: (item) => !item.voided_at,
              enabled: () => !offline.disabled, onClick: (item) => { setVoidKind(''); setVoiding(item) }, 'data-test-subj': (item) => `payment-void-${item.id}`,
            }] : undefined}
            rowProps={(item) => ({ 'data-test-subj': `payment-row-${item.id}` })}
          />
        </Box>
      </Stack>
      {creating && (
        <PaymentFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setWarnings(saved?.result_warnings ?? [])
            notify.success(t('purchases.payments.saved', { amount: euroText(saved?.amount) }))
            payables.reload()
            payments.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal testSubj="payment-void" title={t('purchases.payments.void_title', { amount: euroText(voiding.amount), date: formatDate(voiding.paid_on) })}
          description={t('purchases.payments.void_help')} label={t('purchases.common.reason')} confirmLabel={t('purchases.common.void')}
          minLength={SHORT_REASON_MIN} maxLength={REASON_MAX} onClose={() => setVoiding(null)} onConfirm={voidIt}>
          <Radio.Group label={t('purchases.payments.void_kind')} value={voidKind} onChange={setVoidKind} data-test-subj="payment-void-kind">
            <Stack gap={6} mt={4}>
              {VOID_KINDS.map((id) => (
                <Radio key={id} value={id} label={t(`purchases.void_kinds.${id}`)} wrapperProps={{ 'data-test-subj': `payment-void-kind-${id}` }} />
              ))}
            </Stack>
          </Radio.Group>
        </ReasonModal>
      )}
    </Stack>
  )
}
