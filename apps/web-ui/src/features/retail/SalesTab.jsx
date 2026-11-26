import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiConfirmModal,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { onDataChanged } from '../../lib/api'
import { formatEuro, formatTime, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { attemptKeys } from '../stock/stockFormat'
import { cancelSale, loadSales, recordDocument, requestInvoice, returnSale, voidSale } from './retailApi'
import { REASON_MAX, SALE_STATUSES, lineLabel, parseUnits, reasonValid, retailErrorText } from './retailModel'
import { RtDocumentFields, Warnings, rtBody, rtValid } from './SaleTab'

const STATUS_COLORS = Object.freeze({ draft: 'hollow', confirmed: 'success', voided: 'danger', cancelled: 'default' })
const emptyDocument = () => ({ rt_serial: '', number: '', issued_on: millToday(), amount: '' })

function ReasonField({ value, onChange, testSubj, disabled }) {
  const { t } = useTranslation()
  const invalid = value !== '' && !reasonValid(value)
  return (
    <EuiFormRow label={t('retail.reason')} helpText={t('retail.no_personal_data')} isInvalid={invalid} error={invalid ? t('retail.reason_invalid') : undefined} fullWidth>
      <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} data-test-subj={testSubj} />
    </EuiFormRow>
  )
}

// The flyout of an action on a sale (`retail-<action>-flyout`): the void with the RT's void document,
// the return of some units with the RT's return document, the document of a sale confirmed without
// it, the invoice asked by a customer. A void asks a confirmation (`retail-void-modal`, the focus on
// "Annulla").
function SaleActionFlyout({ action, sale, onClose, onDone }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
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

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="retail-action-title" data-test-subj={`retail-${action}-flyout`}>
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="retail-action-title">{t(`retail.sales.${action}_title`, { id: sale.id })}</h2></EuiTitle>
        <EuiText size="s" color="subdued"><p>{t(`retail.sales.${action}_help`)}</p></EuiText>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {action === 'return' && (
          <>
            {productLines.map((line) => (
              <EuiFormRow key={line.id} label={lineLabel(line)} helpText={t('retail.sales.returnable', { units: line.units - line.returned_units })}>
                <EuiFieldText inputMode="numeric" value={units[line.id] ?? ''} disabled={busy} onChange={(event) => setUnits({ ...units, [line.id]: event.target.value })}
                  isInvalid={units[line.id] && (parseUnits(units[line.id]) === null || parseUnits(units[line.id]) > line.units - line.returned_units)}
                  data-test-subj={`retail-return-units-${line.id}`} />
              </EuiFormRow>
            ))}
            <EuiSpacer size="m" />
          </>
        )}
        {(action === 'return' || action === 'document' || (action === 'void' && hasDocument)) && (
          <>
            <EuiText size="s"><p>{t(`retail.sales.${action}_document`)}</p></EuiText>
            <EuiSpacer size="s" />
            <RtDocumentFields value={document} onChange={setDocument} prefix={`retail-${action}`} disabled={busy} withAmount={action === 'return'} />
            <EuiSpacer size="m" />
          </>
        )}
        {(action === 'void' || action === 'return') && <ReasonField value={reason} onChange={setReason} testSubj={`retail-${action}-reason`} disabled={busy} />}
        {action === 'invoice' && (
          <EuiFormRow label={t('retail.sale.customer')} helpText={t('retail.sales.invoice_customer_help')} fullWidth>
            <CustomerComboBox value={customerId} isDisabled={busy || Boolean(sale.customer)}
              onChange={(value) => setCustomerId(value === '' || value == null ? null : Number(value))} data-test-subj="retail-invoice-customer" />
          </EuiFormRow>
        )}
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj={`retail-${action}-failed`} /></>}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} css={target} data-test-subj={`retail-${action}-close`}>{t('retail.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton fill color={action === 'void' ? 'danger' : 'primary'} css={target} isLoading={busy} isDisabled={!valid}
                onClick={() => (action === 'void' ? setModal(true) : send())} data-test-subj={`retail-${action}-save`}>
                {t(`retail.sales.${action}_save`)}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
      {modal && (
        <EuiConfirmModal title={t('retail.sales.void_confirm_title', { id: sale.id })} onCancel={() => setModal(false)} onConfirm={send}
          cancelButtonText={t('retail.cancel')} confirmButtonText={t('retail.sales.void_save')} buttonColor="danger" defaultFocusedButton="cancel"
          data-test-subj="retail-void-modal">
          <EuiText size="s"><p>{t('retail.sales.void_confirm_body', { amount: formatEuro(sale.total_amount) })}</p></EuiText>
        </EuiConfirmModal>
      )}
    </EuiFlyout>
  )
}

// The sales of a day (`retail-sales-tab`): drafts, confirmed, voided, with their document (or
// "da emettere"), the payment split and the actions the user may do: the document recorded later, the
// invoice, the return and the void (can(user, 'retail.void'): the policy retail_void_roles), a draft
// discarded.
export default function SalesTab({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const target = touch ? TOUCH_TARGET : undefined
  const canVoid = can(user, 'retail.void')
  const canInvoice = can(user, 'einvoice.issue')
  const [day, setDay] = useState(millToday())
  const [status, setStatus] = useState('')
  const [sales, setSales] = useState(null)
  const [error, setError] = useState('')
  const [action, setAction] = useState(null)
  const [result, setResult] = useState(null)

  const load = useCallback(async (signal) => {
    setError('')
    try {
      setSales(await loadSales({ date: day, status }, { signal }))
    } catch (failure) {
      if (failure.name !== 'AbortError') setError(retailErrorText(t, failure, 'retail.sales.load_failed'))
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
    try {
      await cancelSale(sale.id)
      load()
    } catch (failure) {
      setError(retailErrorText(t, failure, 'retail.sale.cancel_failed'))
    }
  }

  const columns = [
    { field: 'id', name: t('retail.sales.number'), width: '90px', render: (id, sale) => <span data-test-subj={`retail-sale-row-${id}`}>{`#${id}`}{sale.customer ? ` · ${sale.customer.customer_number}` : ''}</span> },
    { field: 'created_at', name: t('retail.sales.time'), width: '80px', render: (value, sale) => formatTime(sale.confirmed_at || value) },
    { field: 'lines', name: t('retail.sales.lines'), render: (lines) => lines.map((line) => `${line.units}× ${lineLabel(line)}${line.returned_units ? ` (${t('retail.sales.returned', { units: line.returned_units })})` : ''}`).join('; ') },
    { field: 'total_amount', name: t('retail.sales.total'), width: '100px', render: (value) => formatEuro(value) },
    { field: 'amount_cash', name: t('retail.sales.payment'), render: (_value, sale) => t('retail.sales.split', {
      cash: formatEuro(sale.amount_cash), electronic: formatEuro(sale.amount_electronic) }) },
    { field: 'fiscal_document', name: t('retail.sales.document'), render: (document, sale) => {
      if (sale.rt_document_pending) return <EuiBadge color="warning" data-test-subj={`retail-sale-pending-${sale.id}`}>{t('retail.sales.document_pending')}</EuiBadge>
      if (!document) return '—'
      return <span data-test-subj={`retail-sale-document-number-${sale.id}`}>{document.number}{document.voided ? ` (${t('retail.sales.document_voided')})` : ''}</span>
    } },
    { field: 'status', name: t('retail.sales.status'), width: '110px', render: (value, sale) => (
      <EuiBadge color={STATUS_COLORS[value]} data-test-subj={`retail-sale-status-${sale.id}`}>{t(`retail.statuses.${value}`)}</EuiBadge>
    ) },
    { name: t('retail.sales.actions'), render: (sale) => (
      <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
        {sale.status === 'draft' && (
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" color="danger" css={target} onClick={() => discard(sale)} data-test-subj={`retail-sale-cancel-${sale.id}`}>{t('retail.sale.discard')}</EuiButtonEmpty>
          </EuiFlexItem>
        )}
        {sale.status === 'confirmed' && sale.rt_document_pending && (
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" css={target} onClick={() => setAction({ name: 'document', sale })} data-test-subj={`retail-sale-document-${sale.id}`}>{t('retail.sales.document_action')}</EuiButtonEmpty>
          </EuiFlexItem>
        )}
        {sale.status === 'confirmed' && canInvoice && !sale.einvoice && (
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" css={target} onClick={() => setAction({ name: 'invoice', sale })} data-test-subj={`retail-sale-invoice-${sale.id}`}>{t('retail.sales.invoice_action')}</EuiButtonEmpty>
          </EuiFlexItem>
        )}
        {sale.status === 'confirmed' && canVoid && sale.fiscal_document && !sale.fiscal_document.voided && sale.lines.some((line) => line.kind === 'finished_product' && line.units > line.returned_units) && (
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" css={target} onClick={() => setAction({ name: 'return', sale })} data-test-subj={`retail-sale-return-${sale.id}`}>{t('retail.sales.return_action')}</EuiButtonEmpty>
          </EuiFlexItem>
        )}
        {sale.status === 'confirmed' && canVoid && sale.returns.length === 0 && (
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" color="danger" css={target} onClick={() => setAction({ name: 'void', sale })} data-test-subj={`retail-sale-void-${sale.id}`}>{t('retail.sales.void_action')}</EuiButtonEmpty>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    ) },
  ]

  return (
    <div data-test-subj="retail-sales-tab">
      <EuiFlexGroup gutterSize="m" wrap alignItems="flexEnd">
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('retail.sales.day')}>
            <EuiFieldText type="date" max={millToday()} value={day} onChange={(event) => setDay(event.target.value)} data-test-subj="retail-sales-date" />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiFormRow label={t('retail.sales.status')}>
            <EuiSelect value={status} onChange={(event) => setStatus(event.target.value)} data-test-subj="retail-sales-status"
              options={[{ value: '', text: t('retail.sales.all_statuses') }, ...SALE_STATUSES.map((value) => ({ value, text: t(`retail.statuses.${value}`) }))]} />
          </EuiFormRow>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {result && (
        <>
          <EuiCallOut color="success" iconType="check" title={t(`retail.sales.${result.action}_done`, { id: result.id })} data-test-subj="retail-sales-done">
            <Warnings warnings={result.warnings} testSubj="retail-sales-done-warnings" />
            <EuiButtonEmpty size="s" onClick={() => setResult(null)} data-test-subj="retail-sales-done-close">{t('retail.close')}</EuiButtonEmpty>
          </EuiCallOut>
          <EuiSpacer size="m" />
        </>
      )}
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="retail-sales-error" /><EuiSpacer size="m" /></>}
      <EuiBasicTable items={sales || []} itemId="id" columns={columns} tableLayout="auto" responsiveBreakpoint="m"
        noItemsMessage={sales ? t('retail.sales.empty') : t('retail.loading')} data-test-subj="retail-sales-table" />
      {action && (
        <SaleActionFlyout action={action.name} sale={action.sale} onClose={() => setAction(null)}
          onDone={(answer) => {
            setResult({ action: action.name, id: action.sale.id, warnings: answer.warnings || [] })
            setAction(null)
            load()
          }} />
      )}
    </div>
  )
}
