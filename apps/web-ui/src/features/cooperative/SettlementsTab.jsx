import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCallOut,
  EuiCheckbox,
  EuiDatePicker,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiPanel,
  EuiSelect,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import moment from 'moment'
import { onDataChanged } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { formatPercent, formatPricePerKg, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import useWrite from '../purchases/useWrite'
import ConfirmationFields from './ConfirmationFields'
import ReasonModal from './ReasonModal'
import {
  approvePlan,
  computePlan,
  createAdvance,
  createAdjustment,
  createPaymentInvoice,
  createPlan,
  loadMembers,
  loadPlans,
  loadSettlements,
  paySettlement,
  paymentInvoicePath,
  settlementPayPath,
  statementPdfPath,
  updatePlan,
  voidSettlement,
} from './cooperativeApi'
import { centsOf } from '../purchases/purchasesModel'
import {
  CERTIFICATIONS,
  METHODS,
  OIL_CATEGORIES,
  PAYMENT_METHODS,
  amountValue,
  confirmationWarnings,
  cooperativeErrorText,
  cooperativeWarningText,
  dayText,
  decimalValue,
  euro,
  kg,
  poolsBody,
  priceValue,
  reasonValid,
} from './cooperativeModel'

const NEW_POOL = Object.freeze({ category: '', is_organic: false, certification: '', method: 'per_kg_olives', unit_price: '', grid: '' })
// the warnings a settlement's row names
const NOTE_CODES = Object.freeze(['negative_balance', 'MEMBER_INVOICE_MISSING', 'member_payment_terms_198', 'member_vat_rate_pending'])
// the payment's warnings worth a toast of their own (the draft not made, a ristorno of the services)
const PAYMENT_WARNINGS = Object.freeze(['member_invoice_not_created', 'ristorno_service_credit_note', 'cooperative_vat_regime_unknown'])
const STATE_COLORS = { open: 'primary', due_soon: 'warning', overdue: 'danger', settled: 'success', debit: 'warning' }

// "0.50=1.00; 0.80=0.95" ↔ [{acidity_max, coefficient}]
export const gridText = (grid) => (grid || []).map((band) => `${band.acidity_max}=${band.coefficient}`).join('; ')
export function gridBands(text) {
  const value = String(text ?? '').trim()
  if (!value) return []
  return value.split(';').map((part) => {
    const [acidity, coefficient] = part.split('=').map((item) => (item ?? '').trim())
    return { acidity_max: acidity, coefficient }
  })
}
const poolRows = (pools) => pools.map((pool) => ({ category: pool.category || '', is_organic: pool.is_organic, certification: pool.certification || '',
  method: pool.method, unit_price: pool.unit_price, grid: gridText(pool.quality_grid) }))
const bodyOf = (rows) => poolsBody(rows.map((row) => ({ ...row, quality_grid: gridBands(row.grid) })))

// The settlement of the campaign (WH-C §2.2 points 4-5, cooperative.settlement: ADMINS): the plan with its
// pools and prices (`cooperative-plan-*`), its computation and approval (the balances), the adjustments;
// the advances (`cooperative-advance-*`, above advance_max_ratio a confirmation with a reason); what the
// cooperative owes its members (`cooperative-settlements-table`) and their payment
// (`cooperative-settlement-pay-<id>` → `cooperative-pay-modal`), with the draft e-invoice on the member's
// behalf when the cooperative issues it. Contract: { user, campaign, overview }.
export default function SettlementsTab({ campaign, overview }) {
  const { t } = useTranslation()
  const [plans, setPlans] = useState([])
  const [settlements, setSettlements] = useState([])
  const [members, setMembers] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [paying, setPaying] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [invoicing, setInvoicing] = useState(null)
  // a payment of the goods without its invoice on the member's behalf (member_invoice_not_created)
  const invoiceDue = (row) => overview?.member_invoice_mode !== 'member_issues' && row.nature !== 'service'
    && row.payable?.vat_regime !== 'private'
  const controller = useRef(null)
  const campaignId = campaign?.id

  const load = useCallback(async () => {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    try {
      const [planData, settlementRows, memberRows] = await Promise.all([
        loadPlans(campaignId, { signal: request.signal }), loadSettlements(campaignId, {}, { signal: request.signal }),
        loadMembers({}, { signal: request.signal }),
      ])
      setPlans(planData?.results ?? [])
      setSettlements(settlementRows)
      setMembers(memberRows)
      setError('')
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setError(cooperativeErrorText(t, failure, 'cooperative.settlements.load_failed'))
    } finally {
      if (!request.signal.aborted) setLoaded(true)
    }
  }, [campaignId, t])

  useEffect(() => {
    load()
    const stop = onDataChanged(['cooperative.', 'purchases.'], () => load())
    return () => {
      stop()
      controller.current?.abort()
    }
  }, [load])

  const regular = plans.find((plan) => plan.kind === 'regular')
  const adjustments = plans.filter((plan) => plan.kind === 'adjustment')

  // the statement is the member's personal data: downloaded with the server's name (lib/download.js)
  const download = async (member) => {
    try {
      await downloadApiFile(statementPdfPath(member.id, campaignId), `prospetto-socio-${member.number}.pdf`)
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.settlements.statement_failed'))
    }
  }

  const columns = [
    { field: 'kind', name: t('cooperative.settlements.kind'), render: (kind) => t(`cooperative.settlement_kinds.${kind}`) },
    { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
    { field: 'amount', name: t('cooperative.settlements.amount'), render: euro },
    {
      // what the cooperative owes: the VAT on the member's behalf included (member_price_vat_mode)
      field: 'payable', name: t('cooperative.settlements.payable'), render: (payable, row) => (
        <span data-test-subj={`cooperative-settlement-payable-${row.id}`}>
          {euro(payable?.amount)}
          {payable?.vat_rate ? ` · ${t('cooperative.settlements.vat_at', { rate: formatPercent(payable.vat_rate, 2) })}` : ''}
          {payable?.vat_pending ? ` · ${t('cooperative.settlements.vat_pending')}` : ''}
        </span>
      ),
    },
    { field: 'due_on', name: t('cooperative.settlements.due_on'), render: dayText },
    { field: 'payable', name: t('cooperative.settlements.paid'), render: (payable) => euro(payable?.paid) },
    { field: 'payable', name: t('cooperative.settlements.residual'), render: (payable) => euro(payable?.residual) },
    {
      field: 'payable', name: t('cooperative.settlements.state'), render: (payable, row) => (payable ? (
        <EuiBadge color={STATE_COLORS[payable.state] ?? 'default'} data-test-subj={`cooperative-settlement-state-${row.id}`}>
          {t(`cooperative.payable_states.${payable.state}`)}
        </EuiBadge>
      ) : '—'),
    },
    {
      field: 'payments', name: t('cooperative.settlements.invoices'), render: (payments, row) => (
        <EuiFlexGroup gutterSize="xs" direction="column" responsive={false}>
          {payments.filter((payment) => !payment.voided).map((payment) => (
            <EuiFlexItem key={payment.supplier_payment_id} grow={false}>
              {payment.einvoice_id ? (
                <span>{payment.einvoice_number || t('cooperative.settlements.einvoice_draft', { id: payment.einvoice_id })}</span>
              ) : invoiceDue(row) ? (
                <OnlineOnly showReason={false}>
                  <EuiButtonEmpty size="xs" iconType="document" onClick={() => setInvoicing({ settlement: row, payment })}
                    data-test-subj={`cooperative-payment-invoice-${payment.supplier_payment_id}`}>
                    {t('cooperative.settlements.create_invoice', { date: dayText(payment.paid_on) })}
                  </EuiButtonEmpty>
                </OnlineOnly>
              ) : <span>—</span>}
            </EuiFlexItem>
          ))}
        </EuiFlexGroup>
      ),
    },
    {
      field: 'payable', name: t('cooperative.settlements.notes'), render: (payable) => (payable?.warnings ?? [])
        .filter((warning) => NOTE_CODES.includes(warning.code))
        .map((warning) => cooperativeWarningText(t, warning)).join(' ') || '—',
    },
    {
      name: t('cooperative.actions'), render: (row) => (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          {row.payable && Number(row.payable.residual) > 0 && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" iconType="payment" onClick={() => setPaying(row)} data-test-subj={`cooperative-settlement-pay-${row.id}`}>{t('cooperative.settlements.pay')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          {row.kind === 'advance' && Number(row.payable?.paid ?? 0) === 0 && regular?.status !== 'approved' && (
            <EuiFlexItem grow={false}>
              <OnlineOnly showReason={false}>
                <EuiButtonEmpty size="s" color="danger" onClick={() => setVoiding(row)} data-test-subj={`cooperative-settlement-void-${row.id}`}>{t('cooperative.void')}</EuiButtonEmpty>
              </OnlineOnly>
            </EuiFlexItem>
          )}
          <EuiFlexItem grow={false}>
            <EuiButtonIcon iconType="document" aria-label={t('cooperative.settlements.statement')} onClick={() => download(row.member)}
              data-test-subj={`cooperative-settlement-statement-${row.id}`} />
          </EuiFlexItem>
        </EuiFlexGroup>
      ),
    },
  ]

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('cooperative.settlements.description', { ratio: overview?.advance_max_ratio ?? '' })}</p></EuiText>
      <EuiSpacer size="m" />
      {error && <><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-settlements-error" /><EuiSpacer size="m" /></>}
      {loaded && !regular && <PlanForm campaignId={campaignId} onSaved={load} />}
      {regular && <PlanView plan={regular} onChanged={load} />}
      {adjustments.map((plan) => <div key={plan.id}><EuiSpacer size="m" /><PlanView plan={plan} onChanged={load} /></div>)}
      {regular && regular.status === 'draft' && (
        <>
          <EuiSpacer size="l" />
          <AdvanceForm plan={regular} members={members} campaignId={campaignId} onSaved={load} />
        </>
      )}
      <EuiSpacer size="l" />
      <EuiTitle size="xs"><h3>{t('cooperative.settlements.payables')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiBasicTable
        tableCaption={t('cooperative.settlements.payables')}
        items={settlements}
        columns={columns}
        loading={!loaded}
        noItemsMessage={t('cooperative.settlements.empty')}
        rowProps={(row) => ({ 'data-test-subj': `cooperative-settlement-row-${row.id}`, 'data-kind': row.kind })}
        data-test-subj="cooperative-settlements-table"
      />
      {paying && <PayModal settlement={paying} invoiceMode={overview?.member_invoice_mode} onClose={() => setPaying(null)}
        onSaved={() => { setPaying(null); load() }} />}
      {invoicing && <PaymentInvoiceModal {...invoicing} onClose={() => setInvoicing(null)} onSaved={() => { setInvoicing(null); load() }} />}
      {voiding && (
        <ReasonModal title={t('cooperative.settlements.void_title')} testSubj="cooperative-settlement-void-modal"
          onConfirm={async (reason) => { await voidSettlement(voiding.id, { reason }); setVoiding(null); load() }} onClose={() => setVoiding(null)} />
      )}
    </>
  )
}

function PoolsEditor({ rows, onChange }) {
  const { t } = useTranslation()
  const set = (index, key, value) => onChange(rows.map((row, position) => (position === index ? { ...row, [key]: value } : row)))
  return (
    <>
      {rows.map((row, index) => (
        <EuiPanel key={index} paddingSize="s" color="subdued" data-test-subj={`cooperative-pool-${index}`}>
          <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false} wrap>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('cooperative.plans.category')} display="rowCompressed">
                <EuiSelect compressed options={OIL_CATEGORIES.map((value) => ({ value, text: t(`cooperative.oil_categories.${value || 'any'}`) }))}
                  value={row.category} onChange={(event) => set(index, 'category', event.target.value)} data-test-subj={`cooperative-pool-${index}-category`} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('cooperative.plans.certification')} display="rowCompressed">
                <EuiSelect compressed options={CERTIFICATIONS.map((value) => ({ value, text: t(`cooperative.certifications.${value || 'none'}`) }))}
                  value={row.certification} onChange={(event) => set(index, 'certification', event.target.value)} data-test-subj={`cooperative-pool-${index}-certification`} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t('cooperative.plans.method')} display="rowCompressed">
                <EuiSelect compressed options={METHODS.map((value) => ({ value, text: t(`cooperative.methods.${value}`) }))} value={row.method}
                  onChange={(event) => set(index, 'method', event.target.value)} data-test-subj={`cooperative-pool-${index}-method`} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <EuiFormRow label={t(`cooperative.plans.price_${row.method}`)} display="rowCompressed" isInvalid={row.unit_price !== '' && !priceValue(row.unit_price)}>
                <EuiFieldText compressed value={row.unit_price} inputMode="decimal" append="€" onChange={(event) => set(index, 'unit_price', event.target.value)}
                  data-test-subj={`cooperative-pool-${index}-price`} />
              </EuiFormRow>
            </EuiFlexItem>
            {['per_quality', 'points'].includes(row.method) && (
              <EuiFlexItem>
                <EuiFormRow label={t('cooperative.plans.grid')} helpText={t('cooperative.plans.grid_help')} display="rowCompressed">
                  <EuiFieldText compressed value={row.grid} onChange={(event) => set(index, 'grid', event.target.value)} data-test-subj={`cooperative-pool-${index}-grid`} />
                </EuiFormRow>
              </EuiFlexItem>
            )}
            <EuiFlexItem grow={false}>
              <EuiCheckbox id={`cooperative-pool-${index}-organic`} label={t('cooperative.plans.organic')} checked={row.is_organic}
                onChange={(event) => set(index, 'is_organic', event.target.checked)} data-test-subj={`cooperative-pool-${index}-organic`} />
            </EuiFlexItem>
            {rows.length > 1 && (
              <EuiFlexItem grow={false}>
                <EuiButtonIcon iconType="trash" color="danger" aria-label={t('cooperative.plans.remove_pool')} onClick={() => onChange(rows.filter((_row, position) => position !== index))}
                  data-test-subj={`cooperative-pool-${index}-remove`} />
              </EuiFlexItem>
            )}
          </EuiFlexGroup>
        </EuiPanel>
      ))}
      <EuiSpacer size="s" />
      <EuiButtonEmpty size="s" iconType="plus" onClick={() => onChange([...rows, { ...NEW_POOL }])} data-test-subj="cooperative-pool-add">{t('cooperative.plans.add_pool')}</EuiButtonEmpty>
    </>
  )
}

function PlanForm({ campaignId, onSaved }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState([{ ...NEW_POOL }])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const pools = bodyOf(rows)
  const save = async (event) => {
    event?.preventDefault?.()
    if (!pools) return
    setSaving(true)
    setError('')
    try {
      await createPlan({ campaign_id: campaignId, pools })
      onSaved()
    } catch (failure) {
      setError(cooperativeErrorText(t, failure, 'cooperative.plans.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <EuiPanel hasBorder data-test-subj="cooperative-plan-form">
      <EuiTitle size="xs"><h3>{t('cooperative.plans.new')}</h3></EuiTitle>
      <EuiText size="xs" color="subdued"><p>{t('cooperative.plans.price_note')}</p></EuiText>
      <EuiSpacer size="s" />
      <EuiForm component="form" onSubmit={save}>
        <PoolsEditor rows={rows} onChange={setRows} />
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-plan-form-error" /></>}
        <EuiSpacer size="m" />
        <OnlineOnly>
          <EuiButton fill type="submit" isLoading={saving} isDisabled={!pools} data-test-subj="cooperative-plan-create">{t('cooperative.plans.create')}</EuiButton>
        </OnlineOnly>
      </EuiForm>
    </EuiPanel>
  )
}

function PlanView({ plan, onChanged }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const [editing, setEditing] = useState(null)
  const [warnings, setWarnings] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const draft = plan.status === 'draft'
  const run = async (name, call, successKey) => {
    setBusy(name)
    setError('')
    try {
      const result = await call()
      if (successKey) addToast({ title: t(successKey), color: 'success' })
      return result
    } catch (failure) {
      const pending = confirmationWarnings(failure)
      if (pending && name === 'approve') setWarnings(pending)
      else setError(cooperativeErrorText(t, failure, 'cooperative.request_failed'))
      return null
    } finally {
      setBusy('')
      onChanged()
    }
  }
  const compute = () => run('compute', () => computePlan(plan.id), 'cooperative.plans.computed')
  const approve = async () => {
    const body = warnings ? { acknowledge: warnings.map((warning) => warning.code), reason: reason.trim() } : {}
    const result = await run('approve', () => approvePlan(plan.id, body), 'cooperative.plans.approved')
    if (result) setWarnings(null)
  }
  const savePrices = async () => {
    const pools = bodyOf(editing)
    if (!pools) return
    const result = await run('prices', () => updatePlan(plan.id, { pools }), 'cooperative.plans.saved')
    if (result) setEditing(null)
  }
  const adjust = () => run('adjust', () => createAdjustment(plan.id, {}), 'cooperative.plans.adjustment_created')
  const errors = (plan.warnings || []).filter((warning) => warning.severity === 'error')
  const title = plan.kind === 'regular' ? t('cooperative.plans.title', { campaign: plan.campaign.label }) : t('cooperative.plans.adjustment_title', { id: plan.id })

  return (
    <EuiPanel hasBorder data-test-subj={plan.kind === 'regular' ? 'cooperative-plan' : `cooperative-adjustment-${plan.id}`}>
      <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{title}</h3></EuiTitle></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiBadge color={draft ? 'warning' : 'success'} data-test-subj="cooperative-plan-status">{t(`cooperative.plan_statuses.${plan.status}`)}</EuiBadge>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      {editing ? (
        <>
          <PoolsEditor rows={editing} onChange={setEditing} />
          <EuiSpacer size="s" />
          <EuiFlexGroup gutterSize="s" responsive={false}>
            <EuiFlexItem grow={false}><EuiButtonEmpty size="s" onClick={() => setEditing(null)} data-test-subj="cooperative-plan-prices-cancel">{t('cooperative.cancel')}</EuiButtonEmpty></EuiFlexItem>
            <EuiFlexItem grow={false}>
              <OnlineOnly><EuiButton size="s" fill onClick={savePrices} isLoading={busy === 'prices'} isDisabled={!bodyOf(editing)} data-test-subj="cooperative-plan-prices-save">{t('cooperative.save')}</EuiButton></OnlineOnly>
            </EuiFlexItem>
          </EuiFlexGroup>
        </>
      ) : (
        <EuiText size="s" data-test-subj="cooperative-plan-pools">
          <ul>
            {plan.pools.map((pool) => (
              <li key={pool.id}>
                {t('cooperative.plans.pool_text', {
                  category: t(`cooperative.oil_categories.${pool.category || 'any'}`), method: t(`cooperative.methods.${pool.method}`),
                  price: formatPricePerKg(pool.unit_price), organic: pool.is_organic ? t('cooperative.plans.organic') : t('cooperative.plans.conventional'),
                })}
              </li>
            ))}
          </ul>
        </EuiText>
      )}
      <EuiSpacer size="s" />
      <EuiBasicTable
        tableCaption={title}
        items={plan.members}
        noItemsMessage={t('cooperative.plans.no_lines')}
        rowProps={(row) => ({ 'data-test-subj': `cooperative-plan-member-${row.member.number}` })}
        columns={[
          { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
          { field: 'kg', name: t('cooperative.contributions.kg'), render: (value) => kg(value) },
          { field: 'value', name: t('cooperative.plans.value'), render: euro },
          ...(plan.kind === 'regular' ? [
            { field: 'advances', name: t('cooperative.plans.advances'), render: euro },
            { field: 'balance', name: t('cooperative.plans.balance'), render: euro },
          ] : []),
        ]}
        data-test-subj="cooperative-plan-members"
      />
      <EuiText size="xs" color="subdued"><p data-test-subj="cooperative-plan-total">{t('cooperative.plans.total', { kg: kg(plan.total_kg), value: euro(plan.total_value) })}</p></EuiText>
      {errors.length > 0 && (
        <EuiCallOut size="s" color="danger" iconType="error" title={t('cooperative.plans.errors', { count: errors.length })} data-test-subj="cooperative-plan-errors">
          <ul>{errors.map((item) => <li key={`${item.code}-${item.intake_id}`}>{t(`cooperative.errors.${item.code}`, { defaultValue: item.code, member_number: item.member_number })}</li>)}</ul>
        </EuiCallOut>
      )}
      <ConfirmationFields warnings={warnings} reason={reason} onReason={setReason} testSubj="cooperative-plan-confirm" />
      {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="cooperative-plan-error" /></>}
      <EuiSpacer size="m" />
      <EuiFlexGroup gutterSize="s" responsive={false} wrap>
        {draft && (
          <>
            <EuiFlexItem grow={false}>
              <OnlineOnly><EuiButton size="s" onClick={compute} isLoading={busy === 'compute'} data-test-subj="cooperative-plan-compute">{t('cooperative.plans.compute')}</EuiButton></OnlineOnly>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <OnlineOnly><EuiButton size="s" onClick={() => setEditing(poolRows(plan.pools))} isDisabled={Boolean(editing)} data-test-subj="cooperative-plan-prices">{t('cooperative.plans.edit_prices')}</EuiButton></OnlineOnly>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton size="s" fill color="success" onClick={approve} isLoading={busy === 'approve'} isDisabled={Boolean(warnings) && !reasonValid(reason)}
                  data-test-subj="cooperative-plan-approve">{warnings ? t('cooperative.confirm.save') : t('cooperative.plans.approve')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          </>
        )}
        {!draft && plan.kind === 'regular' && (
          <EuiFlexItem grow={false}>
            <OnlineOnly><EuiButton size="s" iconType="refresh" onClick={adjust} isLoading={busy === 'adjust'} data-test-subj="cooperative-plan-adjust">{t('cooperative.plans.adjust')}</EuiButton></OnlineOnly>
          </EuiFlexItem>
        )}
      </EuiFlexGroup>
    </EuiPanel>
  )
}

function AdvanceForm({ plan, members, campaignId, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const candidates = plan.members.length ? plan.members.map((row) => row.member) : members.filter((member) => member.status === 'active')
    .map((member) => ({ id: member.id, number: member.number, full_name: member.customer.full_name }))
  const [form, setForm] = useState({ member_id: '', basis: 'flat', amount: '', rate_per_kg: '' })
  const [warnings, setWarnings] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const memberId = form.member_id || String(candidates[0]?.id ?? '')
  const set = (key) => (event) => {
    setForm((previous) => ({ ...previous, [key]: event.target.value }))
    setWarnings(null)
    setError('')
  }
  const amount = form.basis === 'flat' ? amountValue(form.amount) : priceValue(form.rate_per_kg)
  const valid = memberId && amount && (!warnings || reasonValid(reason))
  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid) return
    setSaving(true)
    setError('')
    const body = { member_id: Number(memberId), campaign_id: campaignId, plan_id: plan.id, basis: form.basis }
    if (form.basis === 'flat') body.amount = amount
    else body.rate_per_kg = amount
    if (warnings) {
      body.acknowledge = warnings.map((warning) => warning.code)
      body.reason = reason.trim()
    }
    try {
      const saved = await createAdvance(body)
      addToast({ title: t('cooperative.advances.saved', { amount: euro(saved.amount) }), color: 'success' })
      setForm((previous) => ({ ...previous, amount: '', rate_per_kg: '' }))
      setWarnings(null)
      setReason('')
      onSaved()
    } catch (failure) {
      const pending = confirmationWarnings(failure)
      if (pending) setWarnings(pending)
      else setError(cooperativeErrorText(t, failure, 'cooperative.advances.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <EuiPanel hasBorder data-test-subj="cooperative-advance-form">
      <EuiTitle size="xs"><h3>{t('cooperative.advances.title')}</h3></EuiTitle>
      <EuiSpacer size="s" />
      <EuiForm component="form" onSubmit={save}>
        <EuiFlexGroup gutterSize="s" alignItems="flexEnd" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.contributions.member')}>
              <EuiSelect options={candidates.map((member) => ({ value: member.id, text: `${member.number} - ${member.full_name}` }))} value={memberId}
                onChange={set('member_id')} data-test-subj="cooperative-advance-member" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow label={t('cooperative.advances.basis')}>
              <EuiSelect options={['flat', 'per_kg'].map((value) => ({ value, text: t(`cooperative.advances.basis_${value}`) }))} value={form.basis}
                onChange={set('basis')} data-test-subj="cooperative-advance-basis" />
            </EuiFormRow>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            {form.basis === 'flat' ? (
              <EuiFormRow label={t('cooperative.advances.amount')} isInvalid={form.amount !== '' && !amountValue(form.amount)}>
                <EuiFieldText value={form.amount} inputMode="decimal" append="€" onChange={set('amount')} data-test-subj="cooperative-advance-amount" />
              </EuiFormRow>
            ) : (
              <EuiFormRow label={t('cooperative.advances.rate')} isInvalid={form.rate_per_kg !== '' && !priceValue(form.rate_per_kg)}>
                <EuiFieldText value={form.rate_per_kg} inputMode="decimal" append="€/kg" onChange={set('rate_per_kg')} data-test-subj="cooperative-advance-rate" />
              </EuiFormRow>
            )}
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFormRow hasEmptyLabelSpace>
              <OnlineOnly>
                <EuiButton fill type="submit" isLoading={saving} isDisabled={!valid} data-test-subj="cooperative-advance-save">
                  {warnings ? t('cooperative.confirm.save') : t('cooperative.advances.save')}
                </EuiButton>
              </OnlineOnly>
            </EuiFormRow>
          </EuiFlexItem>
        </EuiFlexGroup>
        <ConfirmationFields warnings={warnings} reason={reason} onReason={setReason} testSubj="cooperative-advance-confirm" />
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-advance-error" /></>}
      </EuiForm>
    </EuiPanel>
  )
}

// The rate of the product an ordinary member (or one in the special regime of an ordinary cooperative)
// needs: shown for them, and whenever the payable says the rate is missing
const needsRate = (payable) => payable?.vat_regime === 'ordinary' || Boolean(payable?.warnings?.some((warning) => warning.code === 'member_vat_rate_pending'
  && warning.reason === 'vat_rate_required'))

// The payment of a settlement (`cooperative-pay-modal`), with its Idempotency-Key (code review B6: the same key
// while the same body is sent again after no answer). The amount defaults to the residual the server computes
// (the VAT on the member's behalf included, `member_vat_rate` for an ordinary member): left empty the server
// takes it, given it stays within the residual.
function PayModal({ settlement, invoiceMode, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const write = useWrite()
  const payable = settlement.payable
  const [form, setForm] = useState({ method: 'bank_transfer', amount: payable?.residual ?? '', paid_on: moment(millToday()), reference: '',
    member_vat_rate: '' })
  const [error, setError] = useState('')
  const set = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))
  const rate = form.member_vat_rate.trim() === '' ? '' : decimalValue(form.member_vat_rate, 2, { max: 100 })
  // a rate given for a settlement still without one changes the residual: the server computes it
  const rated = Boolean(rate) && Boolean(payable?.vat_pending)
  const amountGiven = String(form.amount ?? '').trim() !== '' && !rated
  const amount = amountGiven ? amountValue(form.amount) : ''
  const cents = amountGiven && amount ? centsOf(amount) : null
  const overResidual = cents !== null && cents > (centsOf(payable?.residual ?? '0') ?? 0)
  const valid = (!amountGiven || (Boolean(amount) && !overResidual)) && Boolean(form.paid_on) && rate !== null
  const save = async () => {
    if (!valid) return
    setError('')
    const body = { method: form.method, paid_on: form.paid_on.format('YYYY-MM-DD') }
    if (amountGiven) body.amount = amount
    if (form.reference.trim()) body.reference = form.reference.trim()
    if (rate) body.member_vat_rate = rate
    const result = await write.run(settlementPayPath(settlement.id), body, (idempotencyKey) => paySettlement(settlement.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(cooperativeErrorText(t, result.error, 'cooperative.settlements.pay_failed'))
      return
    }
    const warnings = result.data?.result_warnings ?? []
    const draft = warnings.find((warning) => warning.code === 'member_invoice_draft')
    addToast({ title: draft ? t('cooperative.settlements.paid_with_draft', { id: draft.einvoice_id }) : t('cooperative.settlements.paid_ok'), color: 'success' })
    for (const warning of warnings.filter((item) => PAYMENT_WARNINGS.includes(item.code))) {
      addToast({ title: cooperativeWarningText(t, warning), color: 'warning' })
    }
    onSaved()
  }
  return (
    <EuiModal onClose={onClose} data-test-subj="cooperative-pay-modal">
      <EuiModalHeader><EuiModalHeaderTitle>{t('cooperative.settlements.pay_title', { number: settlement.member.number })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s" color="subdued"><p>{t(`cooperative.settlements.pay_note_${invoiceMode === 'member_issues' ? 'member' : 'cooperative'}`)}</p></EuiText>
        <EuiText size="xs" color="subdued">
          <p data-test-subj="cooperative-pay-vat">
            {t(`cooperative.settlements.vat_mode_${payable?.vat_mode === 'gross' ? 'gross' : 'net'}`, {
              value: euro(payable?.settled_value), payable: euro(payable?.amount), rate: payable?.vat_rate ? formatPercent(payable.vat_rate, 2) : '—',
            })}
          </p>
        </EuiText>
        <EuiSpacer size="s" />
        <EuiFormRow label={t('cooperative.settlements.method')}>
          <EuiSelect options={PAYMENT_METHODS.map((value) => ({ value, text: t(`cooperative.payment_methods.${value}`) }))} value={form.method}
            onChange={set('method')} data-test-subj="cooperative-pay-method" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.settlements.amount')} isInvalid={amountGiven && (!amount || overResidual)}
          helpText={rated ? t('cooperative.settlements.amount_by_rate') : t('cooperative.settlements.amount_help', { residual: euro(payable?.residual) })}>
          <EuiFieldText value={rated ? '' : form.amount} disabled={rated} inputMode="decimal" append="€" onChange={set('amount')} data-test-subj="cooperative-pay-amount" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.settlements.paid_on')}>
          <EuiDatePicker selected={form.paid_on} onChange={(value) => setForm((previous) => ({ ...previous, paid_on: value }))} maxDate={moment(millToday())}
            dateFormat="DD/MM/YYYY" data-test-subj="cooperative-pay-date" />
        </EuiFormRow>
        <EuiFormRow label={t('cooperative.settlements.reference')}>
          <EuiFieldText value={form.reference} maxLength={64} onChange={set('reference')} data-test-subj="cooperative-pay-reference" />
        </EuiFormRow>
        {(needsRate(payable) || form.member_vat_rate !== '') && (
          <EuiFormRow label={t('cooperative.settlements.vat_rate')} helpText={t('cooperative.settlements.vat_rate_help')} isInvalid={rate === null}>
            <EuiFieldText value={form.member_vat_rate} inputMode="decimal" append="%" onChange={set('member_vat_rate')} data-test-subj="cooperative-pay-vat-rate" />
          </EuiFormRow>
        )}
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-pay-error" /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="cooperative-pay-cancel">{t('cooperative.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill onClick={save} isLoading={write.busy} isDisabled={!valid} data-test-subj="cooperative-pay-save">{t('cooperative.settlements.pay')}</EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}

// The invoice on the member's behalf of a payment recorded without it (domain review M-2,
// `cooperative-payment-invoice-modal`): the rate of an ordinary member's product when it needs one; the
// draft's refusals stay (409: the compensation rate, the member's VAT regime).
function PaymentInvoiceModal({ settlement, payment, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const write = useWrite()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const rate = value.trim() === '' ? '' : decimalValue(value, 2, { max: 100 })
  const save = async () => {
    if (rate === null) return
    setError('')
    const body = rate ? { member_vat_rate: rate } : {}
    const path = paymentInvoicePath(payment.supplier_payment_id)
    const result = await write.run(path, body, (idempotencyKey) => createPaymentInvoice(payment.supplier_payment_id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(cooperativeErrorText(t, result.error, 'cooperative.settlements.invoice_failed'))
      return
    }
    addToast({ title: t('cooperative.settlements.paid_with_draft', { id: result.data?.einvoice_id }), color: 'success' })
    onSaved()
  }
  return (
    <EuiModal onClose={onClose} data-test-subj="cooperative-payment-invoice-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle>{t('cooperative.settlements.invoice_title', { number: settlement.member.number, date: dayText(payment.paid_on) })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s" color="subdued"><p>{t('cooperative.settlements.invoice_note', { amount: euro(payment.amount) })}</p></EuiText>
        <EuiSpacer size="s" />
        {needsRate(settlement.payable) && (
          <EuiFormRow label={t('cooperative.settlements.vat_rate')} helpText={t('cooperative.settlements.vat_rate_help')} isInvalid={rate === null}>
            <EuiFieldText value={value} inputMode="decimal" append="%" onChange={(event) => setValue(event.target.value)} data-test-subj="cooperative-payment-invoice-rate" />
          </EuiFormRow>
        )}
        {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="cooperative-payment-invoice-error" /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} data-test-subj="cooperative-payment-invoice-cancel">{t('cooperative.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill onClick={save} isLoading={write.busy} isDisabled={rate === null} data-test-subj="cooperative-payment-invoice-save">
            {t('cooperative.settlements.invoice_save')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
