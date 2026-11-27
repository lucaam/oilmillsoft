import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiRadioGroup,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import DataTable from '../../components/DataTable'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { ReasonModal, WarningsCallout } from './PurchaseModals'
import {
  PAYMENT_METHODS, SHORT_REASON_MIN, VOID_KINDS, errorText, loadPayables, loadPayments, paths, recordPayment, voidPayment, warningText,
} from './purchasesApi'
import { amountOfCents, centsOf, dayText, euroText, partyText, supplierSortValue, supplierText } from './purchasesModel'
import { PayableBadge } from './IntakesTab'
import useList from './useList'
import useWrite from './useWrite'

const payableKey = (row) => `${row.kind}-${row.id}`
const targetText = (t, row) => (row.kind === 'intake' ? t('purchases.documents.intake_ref', { id: row.id }) : t('purchases.documents.oil_ref', { id: row.id }))

// A payment to a supplier (`payment-flyout`): the supplier (`payment-supplier`), amount
// (`payment-amount`), method (`payment-method`, never in oil), day (`payment-paid-on`), reference
// and notes; allocated automatically to the supplier's payables by due date (`payment-auto`), or by
// hand on each open payable (`payment-allocation-<kind>-<id>`, within its residual, their sum
// within the payment). 409 cash_limit at or above the threshold (D.Lgs. 231/2007 art. 49).
// `payment-save`.
function PaymentFlyout({ onClose, onSaved }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const [form, setForm] = useState({ supplier_id: '', amount: '', method: 'bank_transfer', paid_on: millToday(), reference: '', notes: '' })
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
  const valid = form.supplier_id && amount !== null && amount > 0 && form.paid_on && manualOk

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    const body = {
      supplier_id: Number(form.supplier_id), amount: amountOfCents(amount), method: form.method, paid_on: form.paid_on,
      ...(form.reference.trim() ? { reference: form.reference.trim() } : {}), ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
      ...(mode === 'auto' ? { auto_allocate: true } : {
        auto_allocate: false,
        allocations: entries.map(({ row, cents }) => ({ [row.kind === 'intake' ? 'intake_id' : 'oil_purchase_id']: row.id, amount: amountOfCents(cents) })),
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

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="payment-title" data-test-subj="payment-flyout">
      <EuiFlyoutHeader hasBorder><EuiTitle size="m"><h2 id="payment-title">{t('purchases.payments.new_title')}</h2></EuiTitle></EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id="payment-form" onSubmit={submit} noValidate>
          <EuiFormRow fullWidth label={t('purchases.common.supplier')}>
            <CustomerComboBox value={form.supplier_id} onChange={(id) => set('supplier_id')(id ? String(id) : '')} data-test-subj="payment-supplier" />
          </EuiFormRow>
          <EuiFlexGroup gutterSize="m" wrap>
            <EuiFlexItem style={{ minWidth: 140 }}>
              <EuiFormRow label={t('purchases.payments.amount')} isInvalid={form.amount !== '' && amount === null}>
                <EuiFieldText inputMode="decimal" append="€" value={form.amount} onChange={(event) => set('amount')(event.target.value)} data-test-subj="payment-amount" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 160 }}>
              <EuiFormRow label={t('purchases.payments.method')} helpText={form.method === 'cash' ? t('purchases.payments.cash_help') : undefined}>
                <EuiSelect value={form.method} onChange={(event) => set('method')(event.target.value)} data-test-subj="payment-method"
                  options={PAYMENT_METHODS.map((value) => ({ value, text: t(`purchases.payment_methods.${value}`) }))} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem style={{ minWidth: 140 }}>
              <EuiFormRow label={t('purchases.payments.paid_on')}>
                <EuiFieldText type="date" max={millToday()} value={form.paid_on} onChange={(event) => set('paid_on')(event.target.value)} data-test-subj="payment-paid-on" />
              </EuiFormRow>
            </EuiFlexItem>
          </EuiFlexGroup>
          <EuiFormRow fullWidth label={t('purchases.payments.reference')}>
            <EuiFieldText fullWidth maxLength={64} value={form.reference} onChange={(event) => set('reference')(event.target.value)} data-test-subj="payment-reference" />
          </EuiFormRow>
          <EuiFormRow fullWidth label={t('purchases.payments.allocation')}>
            <EuiButtonGroup legend={t('purchases.payments.allocation')} isFullWidth buttonSize={touch ? 'm' : 's'} idSelected={mode} onChange={setMode}
              options={[
                { id: 'auto', label: t('purchases.payments.auto'), 'data-test-subj': 'payment-auto' },
                { id: 'manual', label: t('purchases.payments.manual'), 'data-test-subj': 'payment-manual' },
              ]} />
          </EuiFormRow>
          <EuiText size="xs" color="subdued"><p>{t(`purchases.payments.${mode}_help`)}</p></EuiText>
          {form.supplier_id && (
            <>
              <EuiSpacer size="s" />
              {payables === null && <EuiSkeletonText lines={2} />}
              {payables?.error && <EuiCallOut size="s" color="danger" iconType="error" title={payables.error} data-test-subj="payment-payables-error" />}
              {Array.isArray(payables) && rows.length === 0 && <EuiText size="xs" color="subdued"><p data-test-subj="payment-payables-empty">{t('purchases.payments.no_payables')}</p></EuiText>}
              {rows.map((row) => (
                <EuiPanel key={payableKey(row)} hasBorder paddingSize="s" css={{ marginTop: 4 }} data-test-subj={`payment-payable-${payableKey(row)}`}>
                  <EuiFlexGroup gutterSize="s" alignItems="center" wrap responsive={false}>
                    <EuiFlexItem>
                      <EuiText size="s"><p>{`${targetText(t, row)} · ${t('purchases.payables.residual_of', { residual: euroText(row.residual), amount: euroText(row.amount) })} · ${t('purchases.payables.due_on', { date: dayText(row.due_date) })}`}</p></EuiText>
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}><PayableBadge payable={row} /></EuiFlexItem>
                    {mode === 'manual' && (
                      <EuiFlexItem grow={false} style={{ width: 140 }}>
                        <EuiFieldText compressed inputMode="decimal" append="€" aria-label={t('purchases.payments.share_for', { target: targetText(t, row) })}
                          value={shares[payableKey(row)] ?? ''} onChange={(event) => setShares({ ...shares, [payableKey(row)]: event.target.value })}
                          isInvalid={String(shares[payableKey(row)] ?? '').trim() !== '' && (centsOf(shares[payableKey(row)]) === null || centsOf(shares[payableKey(row)]) > centsOf(row.residual))}
                          data-test-subj={`payment-allocation-${payableKey(row)}`} />
                      </EuiFlexItem>
                    )}
                  </EuiFlexGroup>
                </EuiPanel>
              ))}
              {mode === 'manual' && amount !== null && allocated > amount && (
                <EuiText size="xs" color="danger"><p>{t('purchases.payments.allocated_too_much', { allocated: euroText(amountOfCents(allocated)) })}</p></EuiText>
              )}
            </>
          )}
          <EuiFormRow fullWidth label={t('purchases.common.notes')}>
            <EuiTextArea fullWidth rows={2} value={form.notes} onChange={(event) => set('notes')(event.target.value)} data-test-subj="payment-notes" />
          </EuiFormRow>
          {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="payment-error" /></>}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="payment-cancel">{t('purchases.common.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form="payment-form" fill isLoading={write.busy} isDisabled={!valid} css={target} data-test-subj="payment-save">{t('purchases.common.save')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}

// "Pagamenti ai fornitori" (`purchases-tab-payments`): the payables (`payables-table`, rows
// `payable-row-<kind>-<id>`: amount, paid, residual, due date and state open | due_soon | overdue
// | settled, with their warnings; the settled ones on request, `payables-include-settled`) and the
// payments (`payment-table`, rows `payment-row-<id>`: their allocations). New payment
// (`payment-new`, supplier_payments.write); its void (`payment-void-<id>`) with the kind and a
// reason, for the roles of supplier_payment_void_roles (supplier_payments.void).
export default function PaymentsTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState(null)
  const [voidKind, setVoidKind] = useState('')
  const [warnings, setWarnings] = useState([])
  const [includeSettled, setIncludeSettled] = useState(false)
  const [includeVoided, setIncludeVoided] = useState(false)
  const canWrite = can(user, 'supplier_payments.write')
  const canVoid = can(user, 'supplier_payments.void')
  const loadRows = useCallback((signal) => loadPayables({ include_settled: includeSettled }, { signal }), [includeSettled])
  const loadList = useCallback((signal) => loadPayments({ include_voided: includeVoided }, { signal }), [includeVoided])
  const payables = useList(loadRows)
  const payments = useList(loadList)
  const payableItems = useMemo(() => payables.items.map((row) => ({ ...row, key: payableKey(row) })), [payables.items])

  const payableColumns = [
    { field: 'due_date', name: t('purchases.payables.due_date'), render: dayText },
    { field: 'kind', name: t('purchases.payables.target'), render: (_kind, row) => targetText(t, row) },
    // the supplier the row names (number and name), else its id (a backend that sends the id only)
    { field: 'supplier_id', name: t('purchases.common.supplier'), render: (_id, row) => supplierText(row), sortable: supplierSortValue },
    { field: 'delivered_on', name: t('purchases.payables.delivered_on'), render: dayText },
    { field: 'amount', name: t('purchases.payables.amount'), render: euroText },
    { field: 'paid', name: t('purchases.payables.paid'), render: euroText },
    { field: 'residual', name: t('purchases.payables.residual'), render: euroText },
    { field: 'state', name: t('purchases.payables.state'), render: (_state, row) => <PayableBadge payable={row} /> },
    {
      field: 'warnings', name: t('purchases.payables.notes'), sortable: false,
      render: (list, row) => (list || []).map((warning) => warningText({ ...warning, terms_days: row.terms_days })).join(' · ') || t('purchases.payables.terms', { days: row.terms_days }),
    },
  ]
  const paymentColumns = [
    { field: 'paid_on', name: t('purchases.payments.paid_on'), render: dayText },
    { field: 'supplier', name: t('purchases.common.supplier'), render: partyText, sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'amount', name: t('purchases.payments.amount'), render: euroText },
    { field: 'method', name: t('purchases.payments.method'), render: (value) => t(`purchases.payment_methods.${value}`, { defaultValue: value }) },
    { field: 'reference', name: t('purchases.payments.reference'), render: (value) => value || '—' },
    {
      field: 'allocations', name: t('purchases.payments.allocations'), sortable: false,
      render: (allocations, item) => `${(allocations || []).map((row) => `${row.intake_id ? t('purchases.documents.intake_ref', { id: row.intake_id }) : t('purchases.documents.oil_ref', { id: row.oil_purchase_id })} ${euroText(row.amount)}`).join(', ') || '—'} (${t('purchases.payments.allocated', { amount: euroText(item.allocated) })})`,
    },
    {
      field: 'actions', name: t('purchases.common.actions'), sortable: false,
      render: (_value, item) => (item.voided_at ? <EuiBadge color="danger">{t('purchases.common.voided')}</EuiBadge> : canVoid ? (
        <OnlineOnly showReason={false}>
          <EuiButtonEmpty size="s" color="danger" iconType="cross" onClick={() => { setVoidKind(''); setVoiding(item) }} css={target} data-test-subj={`payment-void-${item.id}`}>
            {t('purchases.common.void')}
          </EuiButtonEmpty>
        </OnlineOnly>
      ) : null),
    },
  ]

  return (
    <>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem><EuiText size="s" color="subdued"><p>{t('purchases.payments.description')}</p></EuiText></EuiFlexItem>
        {canWrite && (
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill iconType="plus" onClick={() => setCreating(true)} css={target} data-test-subj="payment-new">{t('purchases.payments.new')}</EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      <WarningsCallout warnings={warnings} testSubj="payment-warnings" />
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('purchases.payables.title')}</h3></EuiTitle></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.payables.include_settled')} checked={includeSettled} onChange={(event) => setIncludeSettled(event.target.checked)}
            data-test-subj="payables-include-settled" />
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <div data-test-subj="payables-table">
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
      </div>
      <EuiSpacer size="l" />
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('purchases.payments.title')}</h3></EuiTitle></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="payment-include-voided" />
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      <div data-test-subj="payment-table">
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
          rowProps={(item) => ({ 'data-test-subj': `payment-row-${item.id}` })}
        />
      </div>
      {creating && (
        <PaymentFlyout onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setWarnings(saved?.result_warnings ?? [])
            addToast({ title: t('purchases.payments.saved', { amount: euroText(saved?.amount) }), color: 'success' })
            payables.reload()
            payments.reload()
          }} />
      )}
      {voiding && (
        <ReasonModal danger minLength={SHORT_REASON_MIN} testSubj="payment-void" extraValid={Boolean(voidKind)}
          title={t('purchases.payments.void_title', { amount: euroText(voiding.amount), date: dayText(voiding.paid_on) })}
          description={t('purchases.payments.void_help')} confirmText={t('purchases.common.void')} onCancel={() => setVoiding(null)}
          onConfirm={async (reason) => {
            const body = { void_kind: voidKind, reason }
            const result = await write.run(paths.paymentVoid(voiding.id), body, (idempotencyKey) => voidPayment(voiding.id, body, { idempotencyKey }))
            if (result.skipped) return
            if (!result.ok) throw new Error(errorText(result.error, 'purchases.payments.void_failed'))
            setVoiding(null)
            addToast({ title: t('purchases.payments.voided'), color: 'success' })
            payables.reload()
            payments.reload()
          }}>
          <EuiSpacer size="s" />
          <EuiFormRow label={t('purchases.payments.void_kind')}>
            <EuiRadioGroup idSelected={voidKind ? `payment-void-kind-${voidKind}` : ''} onChange={(id) => setVoidKind(id.replace('payment-void-kind-', ''))}
              data-test-subj="payment-void-kind" name="payment-void-kind"
              options={VOID_KINDS.map((id) => ({ id: `payment-void-kind-${id}`, label: t(`purchases.void_kinds.${id}`), 'data-test-subj': `payment-void-kind-${id}` }))} />
          </EuiFormRow>
        </ReasonModal>
      )}
    </>
  )
}
