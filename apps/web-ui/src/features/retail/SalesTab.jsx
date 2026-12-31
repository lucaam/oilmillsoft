import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Box, Button, Group, NativeSelect, Stack, Text, TextInput, Textarea } from '@mantine/core'
import { can } from '../../capabilities'
import { onDataChanged } from '../../lib/api'
import { formatEuro, formatTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmModal, CustomerPicker, DataTable, DateField, ErrorAlert, FormDrawer, Notice, StatusBadge } from '../../ui'
import { attemptKeys } from '../stock/stockFormat'
import { cancelSale, loadSales, recordDocument, requestInvoice, returnSale, voidSale } from './retailApi'
import { REASON_MAX, SALE_STATUSES, lineLabel, parseUnits, reasonValid, retailErrorText } from './retailModel'
import { RtDocumentFields, Warnings, rtBody, rtValid } from './SaleTab'

const STATUS_TONES = Object.freeze({ draft: 'neutral', confirmed: 'success', voided: 'danger', cancelled: 'neutral' })
const emptyDocument = () => ({ rt_serial: '', number: '', issued_on: millToday(), amount: '' })
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

function ReasonField({ value, onChange, testSubj, disabled }) {
  const { t } = useTranslation()
  const invalid = value !== '' && !reasonValid(value)
  return (
    <Textarea label={t('retail.reason')} description={t('retail.no_personal_data')} autosize minRows={2} maxLength={REASON_MAX} value={value} disabled={disabled}
      error={invalid ? t('retail.reason_invalid') : null} onChange={(event) => onChange(event.currentTarget.value)} data-test-subj={testSubj} />
  )
}

// The drawer of an action on a sale (`retail-<action>-flyout`): the void with the RT's void
// document, the return of some units with the RT's return document, the document of a sale
// confirmed without it, the invoice asked by a customer. A void asks a confirmation first.
function SaleActionFlyout({ action, sale, onClose, onDone }) {
  const { t } = useTranslation()
  const [document, setDocument] = useState(emptyDocument)
  const [reason, setReason] = useState('')
  const [units, setUnits] = useState({})
  const [customerId, setCustomerId] = useState(sale.customer?.id ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(false)
  const keys = useRef(attemptKeys())
  const hasDocument = Boolean(sale.fiscal_document) && !sale.fiscal_document.voided
  const productLines = sale.lines.filter((line) => line.kind === 'finished_product' && line.units > line.returned_units)
  const returnLines = productLines.map((line) => ({ line, units: parseUnits(units[line.id]) })).filter((entry) => entry.units)
  const returnValid = returnLines.length > 0 && returnLines.every((entry) => entry.units <= entry.line.units - entry.line.returned_units)

  const valid = {
    void: reasonValid(reason) && (!hasDocument || rtValid(document)),
    return: reasonValid(reason) && rtValid(document) && returnValid,
    document: rtValid(document),
    invoice: customerId !== null,
  }[action]

  const send = async () => {
    if (busy || !valid) return
    setBusy(true)
    setError('')
    setModal(false)
    let request
    if (action === 'void') request = { call: voidSale, body: { reason: reason.trim(), ...(hasDocument ? rtBody({ ...document, amount: '' }) : {}) } }
    else if (action === 'return') {
      request = { call: returnSale, body: { reason: reason.trim(), ...rtBody(document), lines: returnLines.map((entry) => ({ line_id: entry.line.id, units: entry.units })) } }
    } else if (action === 'document') request = { call: recordDocument, body: rtBody(document) }
    else request = { call: requestInvoice, body: { customer_id: customerId } }
    try {
      const answer = await request.call(sale.id, request.body, { idempotencyKey: keys.current.keyFor({ id: sale.id, action, ...request.body }) })
      keys.current.settle()
      onDone(answer)
    } catch (failure) {
      keys.current.settle(failure)
      setError(retailErrorText(t, failure, `retail.sales.${action}_failed`))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="space-between">
      <Button variant="default" onClick={onClose} data-test-subj={`retail-${action}-close`}>{t('retail.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" color={action === 'void' ? 'red' : undefined} loading={busy} disabled={!valid}
          onClick={() => (action === 'void' ? setModal(true) : send())} data-test-subj={`retail-${action}-save`}>
          {t(`retail.sales.${action}_save`)}
        </Button>
      </OnlineOnly>
    </Group>
  )

  return (
    <>
      <FormDrawer title={t(`retail.sales.${action}_title`, { id: sale.id })} subtitle={t(`retail.sales.${action}_help`)} size="md" onClose={onClose}
        footer={footer} data-test-subj={`retail-${action}-flyout`}>
        {action === 'return' && productLines.map((line) => {
          const value = units[line.id] ?? ''
          const parsed = parseUnits(value)
          return (
            <TextInput key={line.id} label={lineLabel(line)} description={t('retail.sales.returnable', { units: line.units - line.returned_units })} inputMode="numeric"
              value={value} disabled={busy} error={Boolean(value) && (parsed === null || parsed > line.units - line.returned_units)}
              onChange={(event) => {
                const { value: typed } = event.currentTarget
                setUnits((previous) => ({ ...previous, [line.id]: typed }))
              }}
              data-test-subj={`retail-return-units-${line.id}`} />
          )
        })}
        {(action === 'return' || action === 'document' || (action === 'void' && hasDocument)) && (
          <Stack gap="xs">
            <Text size="sm">{t(`retail.sales.${action}_document`)}</Text>
            <RtDocumentFields value={document} onChange={setDocument} prefix={`retail-${action}`} disabled={busy} withAmount={action === 'return'} />
          </Stack>
        )}
        {(action === 'void' || action === 'return') && <ReasonField value={reason} onChange={setReason} testSubj={`retail-${action}-reason`} disabled={busy} />}
        {action === 'invoice' && (
          <CustomerPicker label={t('retail.sale.customer')} description={t('retail.sales.invoice_customer_help')} value={customerId ?? ''}
            disabled={busy || Boolean(sale.customer)} onChange={(value) => setCustomerId(value === '' || value == null ? null : Number(value))}
            data-test-subj="retail-invoice-customer" />
        )}
        <ErrorAlert error={error} data-test-subj={`retail-${action}-failed`} />
      </FormDrawer>
      {modal && (
        <ConfirmModal title={t('retail.sales.void_confirm_title', { id: sale.id })} confirmLabel={t('retail.sales.void_save')} cancelLabel={t('retail.cancel')} danger
          onClose={() => setModal(false)} onConfirm={send} data-test-subj="retail-void-modal">
          {t('retail.sales.void_confirm_body', { amount: formatEuro(sale.total_amount) })}
        </ConfirmModal>
      )}
    </>
  )
}

// The sales of a day (`?date=`, today by default): drafts, confirmed, voided, with their document
// (or "da emettere"), the payment split and the actions the user may do: the document recorded
// later, the invoice, the return and the void (can(user, 'retail.void'), the policy
// retail_void_roles), a draft discarded.
export default function SalesTab({ user }) {
  const { t } = useTranslation()
  const canVoid = can(user, 'retail.void')
  const canInvoice = can(user, 'einvoice.issue')
  const [params, setParams] = useSearchParams()
  const day = DAY_RE.test(params.get('date') ?? '') ? params.get('date') : millToday()
  const setDay = (value) => setParams((previous) => {
    const next = new URLSearchParams(previous)
    if (DAY_RE.test(value)) next.set('date', value)
    else next.delete('date')
    return next
  }, { replace: true })
  const [status, setStatus] = useState('')
  const [sales, setSales] = useState(null)
  // the read's error and an action's apart: a reload must not clear why an action was refused
  const [loadError, setLoadError] = useState('')
  const [refusal, setRefusal] = useState(null) // { day, status, text }
  // a refusal speaks of the list it was made in: another day or status does not show it
  const error = refusal?.day === day && refusal?.status === status ? refusal.text : ''
  const setError = (text) => setRefusal(text ? { day, status, text } : null)
  const [action, setAction] = useState(null)
  const [result, setResult] = useState(null)

  const load = useCallback(async (signal) => {
    setLoadError('')
    try {
      setSales(await loadSales({ date: day, status }, { signal }))
    } catch (failure) {
      if (failure.name !== 'AbortError') setLoadError(retailErrorText(t, failure, 'retail.sales.load_failed'))
    }
  }, [day, status, t])

  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    const stop = onDataChanged(['retail.'], () => load())
    return () => {
      request.abort()
      stop?.()
    }
  }, [load])

  const discard = async (sale) => {
    setError('')
    try {
      await cancelSale(sale.id)
      load()
    } catch (failure) {
      setError(retailErrorText(t, failure, 'retail.sale.cancel_failed'))
    }
  }

  const actionButton = (sale, name, label, { color } = {}) => (
    <Button key={name} variant="subtle" size="compact-sm" color={color} onClick={() => (name === 'cancel' ? discard(sale) : setAction({ name, sale }))}
      data-test-subj={`retail-sale-${name}-${sale.id}`}>
      {label}
    </Button>
  )
  const columns = [
    { field: 'id', name: t('retail.sales.number'), render: (id, sale) => (
      <div>
        <Text size="sm" fw={600} data-test-subj={`retail-sale-row-${id}`}>{`#${id}`}{sale.customer ? ` · ${sale.customer.customer_number}` : ''}</Text>
        <Text size="xs" c="dimmed">{formatTime(sale.confirmed_at || sale.created_at)}</Text>
      </div>
    ) },
    { field: 'lines', name: t('retail.sales.lines'), render: (lines) => lines.map((line) => `${line.units}× ${lineLabel(line)}${line.returned_units ? ` (${t('retail.sales.returned', { count: line.returned_units })})` : ''}`).join('; ') },
    { field: 'total_amount', name: t('retail.sales.total'), align: 'right', render: (value) => formatEuro(value) },
    { field: 'amount_cash', name: t('retail.sales.payment'), render: (_value, sale) => t('retail.sales.split', {
      cash: formatEuro(sale.amount_cash), electronic: formatEuro(sale.amount_electronic) }) },
    { field: 'fiscal_document', name: t('retail.sales.document'), render: (document, sale) => {
      if (sale.rt_document_pending) return <StatusBadge tone="warning" data-test-subj={`retail-sale-pending-${sale.id}`}>{t('retail.sales.document_pending')}</StatusBadge>
      if (!document) return '—'
      return <span data-test-subj={`retail-sale-document-number-${sale.id}`}>{document.number}{document.voided ? ` (${t('retail.sales.document_voided')})` : ''}</span>
    } },
    { field: 'status', name: t('retail.sales.status'), render: (value, sale) => (
      <StatusBadge tone={STATUS_TONES[value]} data-test-subj={`retail-sale-status-${sale.id}`}>{t(`retail.statuses.${value}`)}</StatusBadge>
    ) },
    { id: 'actions', name: t('retail.sales.actions'), hideable: false, render: (sale) => (
      <Group gap={4} wrap="wrap">
        {sale.status === 'draft' && actionButton(sale, 'cancel', t('retail.sale.discard'), { color: 'red' })}
        {sale.status === 'confirmed' && sale.rt_document_pending && actionButton(sale, 'document', t('retail.sales.document_action'))}
        {sale.status === 'confirmed' && canInvoice && !sale.einvoice && actionButton(sale, 'invoice', t('retail.sales.invoice_action'))}
        {sale.status === 'confirmed' && canVoid && sale.fiscal_document && !sale.fiscal_document.voided
          && sale.lines.some((line) => line.kind === 'finished_product' && line.units > line.returned_units) && actionButton(sale, 'return', t('retail.sales.return_action'))}
        {sale.status === 'confirmed' && canVoid && sale.returns.length === 0 && actionButton(sale, 'void', t('retail.sales.void_action'), { color: 'red' })}
      </Group>
    ) },
  ]

  return (
    <Stack gap="md" data-test-subj="retail-sales-tab">
      <Group gap="md" align="flex-end" wrap="wrap">
        <DateField label={t('retail.sales.day')} max={millToday()} value={day} onChange={setDay} data-test-subj="retail-sales-date" />
        <NativeSelect label={t('retail.sales.status')} value={status} onChange={(event) => setStatus(event.currentTarget.value)} data-test-subj="retail-sales-status"
          data={[{ value: '', label: t('retail.sales.all_statuses') }, ...SALE_STATUSES.map((value) => ({ value, label: t(`retail.statuses.${value}`) }))]} />
      </Group>
      {result && (
        <Notice tone="success" title={t(`retail.sales.${result.action}_done`, { id: result.id })} data-test-subj="retail-sales-done">
          <Stack gap="xs">
            <Warnings warnings={result.warnings} testSubj="retail-sales-done-warnings" />
            <Group>
              <Button variant="subtle" size="compact-sm" onClick={() => setResult(null)} data-test-subj="retail-sales-done-close">{t('ui.close')}</Button>
            </Group>
          </Stack>
        </Notice>
      )}
      <ErrorAlert error={error || loadError} data-test-subj="retail-sales-error" />
      {/* a failed read is never "no sales": without an answer the list is not drawn */}
      {(sales || !loadError) && (
        <Box data-test-subj="retail-sales-table">
          <DataTable items={sales || []} itemId="id" columns={columns} loading={sales === null} searchable={false} noItemsMessage={t('retail.sales.empty')} />
        </Box>
      )}
      {action && (
        <SaleActionFlyout action={action.name} sale={action.sale} onClose={() => setAction(null)}
          onDone={(answer) => {
            setResult({ action: action.name, id: action.sale.id, warnings: answer.warnings || [] })
            setAction(null)
            load()
          }} />
      )}
    </Stack>
  )
}
