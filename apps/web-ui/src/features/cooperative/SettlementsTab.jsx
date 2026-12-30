import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Button, Checkbox, Group, List, Modal, NativeSelect, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconCash, IconFileText, IconLink, IconPlus, IconRefresh, IconTrash, IconX } from '@tabler/icons-react'
import { onDataChanged } from '../../lib/api'
import { downloadApiFile } from '../../lib/download'
import { FOUR_DIGIT_YEAR, apiDecimal, formatDate, formatPercent, formatPricePerKg, millToday } from '../../lib/format'
import OnlineOnly, { useOnlineOnly } from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, ErrorAlert, ReasonModal, StatusBadge, notify } from '../../ui'
import { MemberSeriesLink } from '../einvoicing/MemberSeries'
import useWrite from '../purchases/useWrite'
import { loadDocuments } from '../purchases/purchasesApi'
import { centsOf } from '../purchases/purchasesModel'
import ConfirmationFields from './ConfirmationFields'
import {
  approvePlan,
  computePlan,
  createAdvance,
  createAdjustment,
  createPaymentInvoice,
  createPlan,
  linkMemberInvoice,
  loadMembers,
  loadPlans,
  loadSettlements,
  memberInvoicePath,
  paySettlement,
  paymentInvoicePath,
  settlementPayPath,
  statementPdfPath,
  updatePlan,
  voidSettlement,
} from './cooperativeApi'
import { CERTIFICATIONS, METHODS, OIL_CATEGORIES, PAYMENT_METHODS, REASON_MAX, amountValue, confirmationWarnings, cooperativeErrorText, cooperativeWarningText, decimalValue, euro, fieldRefusal, kg, planErrorText, poolsBody, priceValue, reasonValid } from './cooperativeModel'

const NEW_POOL = Object.freeze({ category: '', is_organic: false, certification: '', method: 'per_kg_olives', unit_price: '', grid: '' })
// the warnings a settlement's row names
const NOTE_CODES = Object.freeze(['negative_balance', 'MEMBER_INVOICE_MISSING', 'member_payment_terms_198', 'member_vat_rate_pending'])
// the payment's warnings worth a toast of their own (the draft not made, a ristorno of the services)
const PAYMENT_WARNINGS = Object.freeze(['member_invoice_not_created', 'ristorno_service_credit_note', 'cooperative_vat_regime_unknown'])
// the members' series is off: the invoice on a member's behalf waits for it (409, or a payment's warning)
const SERIES_MISSING = 'member_series_missing'
const STATE_TONES = Object.freeze({ open: 'info', due_soon: 'warning', overdue: 'danger', settled: 'success', debit: 'warning' })
const VOID_REASON_MIN = 3

// the decimal separator of the language, as DecimalInput shows it
const separatorOf = (language) => (language?.startsWith('en') ? '.' : ',')
// "0,50=1,00; 0,80=0,95" (the language's separator; a dot or a comma typed) ↔ [{acidity_max, coefficient}] with dots:
// bands split on «;» and pairs on «=», so a comma inside a number is never ambiguous
export const gridText = (grid, separator = '.') => (grid || [])
  .map((band) => [band.acidity_max, band.coefficient].map((value) => String(value ?? '').replace('.', separator)).join('='))
  .join('; ')
export function gridBands(text) {
  const value = String(text ?? '').trim()
  if (!value) return []
  return value.split(';').map((part) => {
    const [acidity, coefficient] = part.split('=').map((item) => apiDecimal(item))
    return { acidity_max: acidity, coefficient }
  })
}
const poolRows = (pools, separator) => pools.map((pool) => ({ category: pool.category || '', is_organic: pool.is_organic, certification: pool.certification || '',
  method: pool.method, unit_price: pool.unit_price, grid: gridText(pool.quality_grid, separator) }))
const bodyOf = (rows) => poolsBody(rows.map((row) => ({ ...row, quality_grid: gridBands(row.grid) })))
// the members' documents linked to a live payment of these settlements (409 member_invoice_in_use)
const linkedDocumentsOf = (settlements) => settlements.flatMap((row) => (row.payments ?? [])
  .filter((payment) => !payment.voided && payment.member_document_id != null).map((payment) => payment.member_document_id))

// The settlement of the campaign (cooperative.settlement: ADMINS): the plan with its pools and prices,
// its computation and approval (the balances), the adjustments; the advances (above advance_max_ratio
// a confirmation with a reason); what the cooperative owes its members and their payment, with the
// draft e-invoice on the member's behalf when the cooperative issues it.
export default function SettlementsTab({ campaign, overview }) {
  const { t } = useTranslation()
  const offline = useOnlineOnly()
  const [plans, setPlans] = useState([])
  const [settlements, setSettlements] = useState([])
  const [members, setMembers] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [paying, setPaying] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [invoicing, setInvoicing] = useState(null)
  const [linking, setLinking] = useState(null)
  // a payment of the goods that needs an invoice: on the member's behalf (member_invoice_not_created), or
  // the member's own one, a document of the supplier linked to the payment (member_issues)
  const memberIssues = overview?.member_invoice_mode === 'member_issues'
  const invoiced = (row) => row.nature !== 'service' && row.payable?.vat_regime !== 'private'
  const invoiceDue = (row) => !memberIssues && invoiced(row)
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

  // the members' documents already linked in this campaign; the modal reads the other campaigns' of its member
  const linkedDocuments = useMemo(() => new Set(linkedDocumentsOf(settlements)), [settlements])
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

  const voidAdvance = async (reason) => {
    try {
      await voidSettlement(voiding.id, { reason })
    } catch (failure) {
      throw cooperativeErrorText(t, failure, 'cooperative.request_failed')
    }
    setVoiding(null)
    load()
  }

  const online = () => !offline.disabled
  const actions = [
    { name: t('cooperative.settlements.pay'), icon: IconCash, isPrimary: true, type: 'button', available: (row) => Boolean(row.payable) && Number(row.payable.residual) > 0,
      enabled: online, onClick: (row) => setPaying(row), 'data-test-subj': (row) => `cooperative-settlement-pay-${row.id}` },
    { name: t('cooperative.void'), icon: IconX, color: 'danger', isPrimary: true, type: 'button',
      available: (row) => row.kind === 'advance' && Number(row.payable?.paid ?? 0) === 0 && regular?.status !== 'approved',
      enabled: online, onClick: (row) => setVoiding(row), 'data-test-subj': (row) => `cooperative-settlement-void-${row.id}` },
    { name: t('cooperative.settlements.statement'), icon: IconFileText, isPrimary: true, onClick: (row) => download(row.member),
      'data-test-subj': (row) => `cooperative-settlement-statement-${row.id}` },
  ]

  const columns = [
    { field: 'kind', name: t('cooperative.settlements.kind'), render: (kind) => t(`cooperative.settlement_kinds.${kind}`) },
    { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}`, sortable: (row) => row.member.number },
    { field: 'amount', name: t('cooperative.settlements.amount'), align: 'right', render: euro, dataType: 'number' },
    {
      // what the cooperative owes: the VAT on the member's behalf included (member_price_vat_mode)
      id: 'payable', field: 'payable', name: t('cooperative.settlements.payable'), sortable: false, render: (payable, row) => (
        <span data-test-subj={`cooperative-settlement-payable-${row.id}`}>
          {euro(payable?.amount)}
          {payable?.vat_rate ? ` · ${t('cooperative.settlements.vat_at', { rate: formatPercent(payable.vat_rate, 2) })}` : ''}
          {payable?.vat_pending ? ` · ${t('cooperative.settlements.vat_pending')}` : ''}
        </span>
      ),
    },
    { field: 'due_on', name: t('cooperative.settlements.due_on'), render: (day) => formatDate(day, FOUR_DIGIT_YEAR), defaultHidden: true },
    { id: 'paid', field: 'payable', name: t('cooperative.settlements.paid'), align: 'right', sortable: false, render: (payable) => euro(payable?.paid), defaultHidden: true },
    { id: 'residual', field: 'payable', name: t('cooperative.settlements.residual'), align: 'right', sortable: false, render: (payable) => euro(payable?.residual) },
    {
      id: 'state', field: 'payable', name: t('cooperative.settlements.state'), sortable: false, render: (payable, row) => (payable ? (
        <StatusBadge tone={STATE_TONES[payable.state]} data-test-subj={`cooperative-settlement-state-${row.id}`}>
          {t(`cooperative.payable_states.${payable.state}`)}
        </StatusBadge>
      ) : '—'),
    },
    {
      field: 'payments', name: t('cooperative.settlements.invoices'), sortable: false, render: (payments, row) => (
        <Stack gap={4}>
          {payments.filter((payment) => !payment.voided).map((payment) => (
            <div key={payment.supplier_payment_id}>
              {payment.einvoice_id ? (
                <span>{payment.einvoice_number || t('cooperative.settlements.einvoice_draft', { id: payment.einvoice_id })}</span>
              ) : payment.member_document_id ? (
                <span data-test-subj={`cooperative-payment-linked-${payment.supplier_payment_id}`}>{t('cooperative.settlements.member_invoice_linked')}</span>
              ) : memberIssues && invoiced(row) ? (
                <OnlineOnly showReason={false}>
                  <Button variant="subtle" size="xs" leftSection={<IconLink size={14} />} onClick={() => setLinking({ settlement: row, payment })}
                    data-test-subj={`cooperative-payment-link-${payment.supplier_payment_id}`}>
                    {t('cooperative.settlements.link_invoice', { date: formatDate(payment.paid_on, FOUR_DIGIT_YEAR) })}
                  </Button>
                </OnlineOnly>
              ) : invoiceDue(row) ? (
                <OnlineOnly showReason={false}>
                  <Button variant="subtle" size="xs" leftSection={<IconFileText size={14} />} onClick={() => setInvoicing({ settlement: row, payment })}
                    data-test-subj={`cooperative-payment-invoice-${payment.supplier_payment_id}`}>
                    {t('cooperative.settlements.create_invoice', { date: formatDate(payment.paid_on, FOUR_DIGIT_YEAR) })}
                  </Button>
                </OnlineOnly>
              ) : <span>—</span>}
            </div>
          ))}
        </Stack>
      ),
    },
    {
      id: 'notes', field: 'payable', name: t('cooperative.settlements.notes'), sortable: false, render: (payable) => (payable?.warnings ?? [])
        .filter((warning) => NOTE_CODES.includes(warning.code))
        .map((warning) => cooperativeWarningText(t, warning)).join(' ') || '—',
    },
  ]

  return (
    <Stack gap="md">
      <ErrorAlert error={error} data-test-subj="cooperative-settlements-error" />
      {loaded && !regular && <PlanForm campaignId={campaignId} onSaved={load} />}
      {regular && <PlanView plan={regular} onChanged={load} />}
      {adjustments.map((plan) => <PlanView key={plan.id} plan={plan} onChanged={load} />)}
      {regular && regular.status === 'draft' && <AdvanceForm plan={regular} members={members} campaignId={campaignId} onSaved={load} />}
      <Title order={3} size="h5">{t('cooperative.settlements.payables')}</Title>
      <DataTable
        tableId="cooperative-settlements"
        items={settlements}
        columns={columns}
        loading={!loaded}
        searchable={false}
        caption={t('cooperative.settlements.payables')}
        noItemsMessage={t('cooperative.settlements.empty')}
        actions={actions}
        rowProps={(row) => ({ 'data-test-subj': `cooperative-settlement-row-${row.id}`, 'data-kind': row.kind })}
        data-test-subj="cooperative-settlements-table"
      />
      {paying && <PayModal settlement={paying} invoiceMode={overview?.member_invoice_mode} onClose={() => setPaying(null)}
        onSaved={() => { setPaying(null); load() }} />}
      {invoicing && <PaymentInvoiceModal {...invoicing} onClose={() => setInvoicing(null)} onSaved={() => { setInvoicing(null); load() }} />}
      {linking && (
        <LinkInvoiceModal {...linking} linkedIds={linkedDocuments} campaignId={campaignId} campaigns={overview?.campaigns ?? []}
          onClose={() => setLinking(null)} onSaved={() => { setLinking(null); load() }} />
      )}
      {voiding && (
        <ReasonModal title={t('cooperative.settlements.void_title')} testSubj="cooperative-settlement-void-modal" modalTestSubj="cooperative-settlement-void-modal"
          label={t('cooperative.confirm.reason')} confirmLabel={t('cooperative.void')} minLength={VOID_REASON_MIN} maxLength={REASON_MAX}
          onConfirm={voidAdvance} onClose={() => setVoiding(null)} />
      )}
    </Stack>
  )
}

// errors: { 'pools.<n>.<field>': text }, a refusal of the server under its field
function PoolsEditor({ rows, onChange, errors = {} }) {
  const { t } = useTranslation()
  const set = (index, key) => (value) => onChange(rows.map((row, position) => (position === index ? { ...row, [key]: value } : row)))
  return (
    <Stack gap="xs">
      {rows.map((row, index) => (
        <Paper key={index} withBorder p="sm" data-test-subj={`cooperative-pool-${index}`}>
          <Group gap="sm" align="flex-end" wrap="wrap">
            <NativeSelect size="xs" label={t('cooperative.plans.category')} data={OIL_CATEGORIES.map((value) => ({ value, label: t(`cooperative.oil_categories.${value || 'any'}`) }))}
              error={errors[`pools.${index}.category`] ?? null}
              value={row.category} onChange={(event) => set(index, 'category')(event.currentTarget.value)} data-test-subj={`cooperative-pool-${index}-category`} />
            <NativeSelect size="xs" label={t('cooperative.plans.certification')} data={CERTIFICATIONS.map((value) => ({ value, label: t(`cooperative.certifications.${value || 'none'}`) }))}
              error={errors[`pools.${index}.certification`] ?? null}
              value={row.certification} onChange={(event) => set(index, 'certification')(event.currentTarget.value)} data-test-subj={`cooperative-pool-${index}-certification`} />
            <NativeSelect size="xs" label={t('cooperative.plans.method')} data={METHODS.map((value) => ({ value, label: t(`cooperative.methods.${value}`) }))}
              error={errors[`pools.${index}.method`] ?? null}
              value={row.method} onChange={(event) => set(index, 'method')(event.currentTarget.value)} data-test-subj={`cooperative-pool-${index}-method`} />
            <DecimalInput size="xs" w={130} label={t(`cooperative.plans.price_${row.method}`)} unit="€" error={row.unit_price !== '' && !priceValue(row.unit_price)}
              value={row.unit_price} onChange={set(index, 'unit_price')} data-test-subj={`cooperative-pool-${index}-price`} />
            {['per_quality', 'points'].includes(row.method) && (
              <TextInput size="xs" flex={1} miw={200} label={t('cooperative.plans.grid')} description={t('cooperative.plans.grid_help')} value={row.grid}
                onChange={(event) => set(index, 'grid')(event.currentTarget.value)} data-test-subj={`cooperative-pool-${index}-grid`} />
            )}
            <Checkbox mb={6} label={t('cooperative.plans.organic')} checked={row.is_organic} onChange={(event) => set(index, 'is_organic')(event.currentTarget.checked)}
              data-test-subj={`cooperative-pool-${index}-organic`} />
            {rows.length > 1 && (
              <ActionIcon variant="subtle" color="red" aria-label={t('cooperative.plans.remove_pool')} onClick={() => onChange(rows.filter((_row, position) => position !== index))}
                data-test-subj={`cooperative-pool-${index}-remove`}>
                <IconTrash size={16} />
              </ActionIcon>
            )}
          </Group>
        </Paper>
      ))}
      <Group>
        <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} onClick={() => onChange([...rows, { ...NEW_POOL }])} data-test-subj="cooperative-pool-add">
          {t('cooperative.plans.add_pool')}
        </Button>
      </Group>
    </Stack>
  )
}

function PlanForm({ campaignId, onSaved }) {
  const { t } = useTranslation()
  const [rows, setRows] = useState([{ ...NEW_POOL }])
  const [error, setError] = useState('')
  const [poolErrors, setPoolErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const pools = bodyOf(rows)
  const save = async (event) => {
    event?.preventDefault?.()
    if (!pools || saving) return
    setSaving(true)
    setError('')
    setPoolErrors({})
    try {
      await createPlan({ campaign_id: campaignId, pools })
      onSaved()
    } catch (failure) {
      const refusal = fieldRefusal(t, failure, 'cooperative.plans.save_failed')
      if (refusal && Object.keys(refusal)[0].startsWith('pools.')) setPoolErrors(refusal)
      else setError(cooperativeErrorText(t, failure, 'cooperative.plans.save_failed'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Paper withBorder p="md" data-test-subj="cooperative-plan-form">
      <form onSubmit={save} noValidate>
        <Stack gap="sm">
          <Stack gap={4}>
            <Title order={3} size="h5">{t('cooperative.plans.new')}</Title>
            <Text size="xs" c="dimmed">{t('cooperative.plans.price_note')}</Text>
          </Stack>
          <PoolsEditor rows={rows} onChange={(next) => { setRows(next); setPoolErrors({}) }} errors={poolErrors} />
          <ErrorAlert error={error} data-test-subj="cooperative-plan-form-error" />
          <Group>
            <OnlineOnly>
              <Button variant="filled" type="submit" loading={saving} disabled={!pools} data-test-subj="cooperative-plan-create">{t('cooperative.plans.create')}</Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Paper>
  )
}

function PlanView({ plan, onChanged }) {
  const { t, i18n } = useTranslation()
  const [editing, setEditing] = useState(null)
  const [warnings, setWarnings] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  // the contributions an approval left out (409 with `errors`: priced as purchases, out of the pools...)
  const [excluded, setExcluded] = useState([])
  const [poolErrors, setPoolErrors] = useState({})
  const [busy, setBusy] = useState('')
  const draft = plan.status === 'draft'
  const run = async (name, call, successKey) => {
    if (busy) return null
    setBusy(name)
    setError('')
    setExcluded([])
    setPoolErrors({})
    try {
      const result = await call()
      if (successKey) notify.success(t(successKey))
      return result
    } catch (failure) {
      const pending = confirmationWarnings(failure)
      const errors = Array.isArray(failure?.data?.errors) ? failure.data.errors : []
      const refusal = fieldRefusal(t, failure, 'cooperative.request_failed')
      if (pending && name === 'approve') setWarnings(pending)
      else if (name === 'approve' && errors.length > 0) setExcluded(errors)
      else if (name === 'prices' && refusal && Object.keys(refusal)[0].startsWith('pools.')) setPoolErrors(refusal)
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
  const memberColumns = [
    { field: 'member', name: t('cooperative.contributions.member'), render: (member) => `${member.number} - ${member.full_name}` },
    { field: 'kg', name: t('cooperative.contributions.kg'), align: 'right', render: (value) => kg(value) },
    { field: 'value', name: t('cooperative.plans.value'), align: 'right', render: euro },
    ...(plan.kind === 'regular' ? [
      { field: 'advances', name: t('cooperative.plans.advances'), align: 'right', render: euro },
      { field: 'balance', name: t('cooperative.plans.balance'), align: 'right', render: euro },
    ] : []),
  ]

  return (
    <Paper withBorder p="md" data-test-subj={plan.kind === 'regular' ? 'cooperative-plan' : `cooperative-adjustment-${plan.id}`}>
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap">
          <Title order={3} size="h5">{title}</Title>
          <StatusBadge tone={draft ? 'warning' : 'success'} data-test-subj="cooperative-plan-status">{t(`cooperative.plan_statuses.${plan.status}`)}</StatusBadge>
        </Group>
        {editing ? (
          <>
            <PoolsEditor rows={editing} onChange={(next) => { setEditing(next); setPoolErrors({}) }} errors={poolErrors} />
            <Group gap="sm">
              <Button variant="default" size="xs" onClick={() => setEditing(null)} data-test-subj="cooperative-plan-prices-cancel">{t('cooperative.cancel')}</Button>
              <OnlineOnly>
                <Button variant="light" size="xs" onClick={savePrices} loading={busy === 'prices'} disabled={!bodyOf(editing)} data-test-subj="cooperative-plan-prices-save">{t('cooperative.save')}</Button>
              </OnlineOnly>
            </Group>
          </>
        ) : (
          <List size="sm" data-test-subj="cooperative-plan-pools">
            {plan.pools.map((pool) => (
              <List.Item key={pool.id}>
                {t('cooperative.plans.pool_text', {
                  category: t(`cooperative.oil_categories.${pool.category || 'any'}`), method: t(`cooperative.methods.${pool.method}`),
                  price: formatPricePerKg(pool.unit_price), organic: pool.is_organic ? t('cooperative.plans.organic') : t('cooperative.plans.conventional'),
                })}
              </List.Item>
            ))}
          </List>
        )}
        <DataTable
          items={plan.members}
          itemId={(row) => row.member.id}
          columns={memberColumns}
          searchable={false}
          caption={title}
          noItemsMessage={t('cooperative.plans.no_lines')}
          rowProps={(row) => ({ 'data-test-subj': `cooperative-plan-member-${row.member.number}` })}
          data-test-subj="cooperative-plan-members"
        />
        <Text size="xs" c="dimmed" data-test-subj="cooperative-plan-total">{t('cooperative.plans.total', { kg: kg(plan.total_kg), value: euro(plan.total_value) })}</Text>
        {errors.length > 0 && (
          <ErrorAlert error={t('cooperative.plans.errors', { count: errors.length })} data-test-subj="cooperative-plan-errors">
            <List size="sm">{errors.map((item) => <List.Item key={`${item.code}-${item.intake_id}`}>{planErrorText(t, item)}</List.Item>)}</List>
          </ErrorAlert>
        )}
        <ConfirmationFields warnings={warnings} reason={reason} onReason={setReason} testSubj="cooperative-plan-confirm" />
        <ErrorAlert error={error} data-test-subj="cooperative-plan-error" />
        <Group gap="sm" wrap="wrap">
          {draft && (
            <>
              <OnlineOnly><Button variant="default" size="xs" onClick={compute} loading={busy === 'compute'} data-test-subj="cooperative-plan-compute">{t('cooperative.plans.compute')}</Button></OnlineOnly>
              <OnlineOnly>
                <Button variant="default" size="xs" onClick={() => setEditing(poolRows(plan.pools, separatorOf(i18n.language)))} disabled={Boolean(editing)} data-test-subj="cooperative-plan-prices">
                  {t('cooperative.plans.edit_prices')}
                </Button>
              </OnlineOnly>
              <OnlineOnly>
                <Button variant="light" size="xs" onClick={approve} loading={busy === 'approve'} disabled={Boolean(warnings) && !reasonValid(reason)}
                  data-test-subj="cooperative-plan-approve">{warnings ? t('cooperative.confirm.save') : t('cooperative.plans.approve')}</Button>
              </OnlineOnly>
            </>
          )}
          {!draft && plan.kind === 'regular' && (
            <OnlineOnly>
              <Button variant="default" size="xs" leftSection={<IconRefresh size={14} />} onClick={adjust} loading={busy === 'adjust'} data-test-subj="cooperative-plan-adjust">
                {t('cooperative.plans.adjust')}
              </Button>
            </OnlineOnly>
          )}
        </Group>
        {excluded.length > 0 && (
          <ErrorAlert error={t('cooperative.plans.approve_excluded')} data-test-subj="cooperative-plan-approve-errors">
            <List size="sm">
              {excluded.map((item) => (
                <List.Item key={`${item.code}-${item.intake_id}`} data-test-subj={`cooperative-plan-approve-error-${item.intake_id}`}>{planErrorText(t, item)}</List.Item>
              ))}
            </List>
          </ErrorAlert>
        )}
      </Stack>
    </Paper>
  )
}

function AdvanceForm({ plan, members, campaignId, onSaved }) {
  const { t } = useTranslation()
  const candidates = plan.members.length ? plan.members.map((row) => row.member) : members.filter((member) => member.status === 'active')
    .map((member) => ({ id: member.id, number: member.number, full_name: member.customer.full_name }))
  const [form, setForm] = useState({ member_id: '', basis: 'flat', amount: '', rate_per_kg: '' })
  const [warnings, setWarnings] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const memberId = form.member_id || String(candidates[0]?.id ?? '')
  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value }))
    setWarnings(null)
    setError('')
  }
  const amount = form.basis === 'flat' ? amountValue(form.amount) : priceValue(form.rate_per_kg)
  const valid = memberId && amount && (!warnings || reasonValid(reason))
  const save = async (event) => {
    event?.preventDefault?.()
    if (!valid || saving) return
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
      notify.success(t('cooperative.advances.saved', { amount: euro(saved.amount) }))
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
    <Paper withBorder p="md" data-test-subj="cooperative-advance-form">
      <form onSubmit={save} noValidate>
        <Stack gap="sm">
          <Title order={3} size="h5">{t('cooperative.advances.title')}</Title>
          <Group gap="sm" align="flex-end" wrap="wrap">
            <NativeSelect miw={200} label={t('cooperative.contributions.member')} value={memberId} onChange={(event) => set('member_id')(event.currentTarget.value)}
              data={candidates.map((member) => ({ value: String(member.id), label: `${member.number} - ${member.full_name}` }))} data-test-subj="cooperative-advance-member" />
            <NativeSelect label={t('cooperative.advances.basis')} value={form.basis} onChange={(event) => set('basis')(event.currentTarget.value)}
              data={['flat', 'per_kg'].map((value) => ({ value, label: t(`cooperative.advances.basis_${value}`) }))} data-test-subj="cooperative-advance-basis" />
            {form.basis === 'flat' ? (
              <DecimalInput w={150} label={t('cooperative.advances.amount')} unit="€" error={form.amount !== '' && !amountValue(form.amount)}
                value={form.amount} onChange={set('amount')} data-test-subj="cooperative-advance-amount" />
            ) : (
              <DecimalInput w={150} label={t('cooperative.advances.rate')} unit="€/kg" error={form.rate_per_kg !== '' && !priceValue(form.rate_per_kg)}
                value={form.rate_per_kg} onChange={set('rate_per_kg')} data-test-subj="cooperative-advance-rate" />
            )}
            <OnlineOnly>
              <Button type="submit" loading={saving} disabled={!valid} data-test-subj="cooperative-advance-save">
                {warnings ? t('cooperative.confirm.save') : t('cooperative.advances.save')}
              </Button>
            </OnlineOnly>
          </Group>
          <ConfirmationFields warnings={warnings} reason={reason} onReason={setReason} testSubj="cooperative-advance-confirm" />
          <ErrorAlert error={error} data-test-subj="cooperative-advance-error" />
        </Stack>
      </form>
    </Paper>
  )
}

// The rate of the product an ordinary member (or one in the special regime of an ordinary cooperative)
// needs: shown for them, and whenever the payable says the rate is missing
const needsRate = (payable) => payable?.vat_regime === 'ordinary' || Boolean(payable?.warnings?.some((warning) => warning.code === 'member_vat_rate_pending'
  && warning.reason === 'vat_rate_required'))

// The payment of a settlement, with its Idempotency-Key (the same key while the same body is sent
// again after no answer). The amount defaults to the residual the server computes (the VAT on the
// member's behalf included, `member_vat_rate` for an ordinary member): left empty the server takes it.
function PayModal({ settlement, invoiceMode, onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const payable = settlement.payable
  const [form, setForm] = useState({ method: 'bank_transfer', amount: payable?.residual ?? '', paid_on: millToday(), reference: '', member_vat_rate: '' })
  const [error, setError] = useState('')
  const set = (key) => (value) => setForm((previous) => ({ ...previous, [key]: value }))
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
    const body = { method: form.method, paid_on: form.paid_on }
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
    notify.success(draft ? t('cooperative.settlements.paid_with_draft', { id: draft.einvoice_id }) : t('cooperative.settlements.paid_ok'))
    for (const warning of warnings.filter((item) => PAYMENT_WARNINGS.includes(item.code))) {
      notify.warning(cooperativeWarningText(t, warning), warning.reason === SERIES_MISSING ? <MemberSeriesLink data-test-subj="cooperative-pay-member-series" /> : null)
    }
    onSaved()
  }
  return (
    <Modal opened onClose={write.busy ? () => {} : onClose} title={t('cooperative.settlements.pay_title', { number: settlement.member.number })}
      attributes={{ content: { 'data-test-subj': 'cooperative-pay-modal' } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t(`cooperative.settlements.pay_note_${invoiceMode === 'member_issues' ? 'member' : 'cooperative'}`)}</Text>
        <Text size="xs" c="dimmed" data-test-subj="cooperative-pay-vat">
          {t(`cooperative.settlements.vat_mode_${payable?.vat_mode === 'gross' ? 'gross' : 'net'}`, {
            value: euro(payable?.settled_value), payable: euro(payable?.amount), rate: payable?.vat_rate ? formatPercent(payable.vat_rate, 2) : '—',
          })}
        </Text>
        <NativeSelect label={t('cooperative.settlements.method')} data={PAYMENT_METHODS.map((value) => ({ value, label: t(`cooperative.payment_methods.${value}`) }))}
          value={form.method} onChange={(event) => set('method')(event.currentTarget.value)} data-test-subj="cooperative-pay-method" />
        <DecimalInput label={t('cooperative.settlements.amount')} unit="€" error={amountGiven && (!amount || overResidual)}
          description={rated ? t('cooperative.settlements.amount_by_rate') : t('cooperative.settlements.amount_help', { residual: euro(payable?.residual) })}
          value={rated ? '' : form.amount} disabled={rated} onChange={set('amount')} data-test-subj="cooperative-pay-amount" />
        <DateField label={t('cooperative.settlements.paid_on')} max={millToday()} value={form.paid_on} onChange={set('paid_on')} data-test-subj="cooperative-pay-date" />
        <TextInput label={t('cooperative.settlements.reference')} maxLength={64} value={form.reference} onChange={(event) => set('reference')(event.currentTarget.value)}
          data-test-subj="cooperative-pay-reference" />
        {(needsRate(payable) || form.member_vat_rate !== '') && (
          <DecimalInput label={t('cooperative.settlements.vat_rate')} description={t('cooperative.settlements.vat_rate_help')} unit="%" error={rate === null}
            value={form.member_vat_rate} onChange={set('member_vat_rate')} data-test-subj="cooperative-pay-vat-rate" />
        )}
        <ErrorAlert error={error} data-test-subj="cooperative-pay-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="cooperative-pay-cancel">{t('cooperative.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" onClick={save} loading={write.busy} disabled={!valid} data-test-subj="cooperative-pay-save">{t('cooperative.settlements.pay')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// The invoice on the member's behalf of a payment recorded without it: the rate of an ordinary member's
// product when it needs one; the draft's refusals stay (409: the compensation rate, the VAT regime).
function PaymentInvoiceModal({ settlement, payment, onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const [seriesMissing, setSeriesMissing] = useState(false)
  const rate = value.trim() === '' ? '' : decimalValue(value, 2, { max: 100 })
  const save = async () => {
    if (rate === null) return
    setError('')
    setSeriesMissing(false)
    const body = rate ? { member_vat_rate: rate } : {}
    const path = paymentInvoicePath(payment.supplier_payment_id)
    const result = await write.run(path, body, (idempotencyKey) => createPaymentInvoice(payment.supplier_payment_id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(cooperativeErrorText(t, result.error, 'cooperative.settlements.invoice_failed'))
      setSeriesMissing(result.error?.code === SERIES_MISSING)
      return
    }
    notify.success(t('cooperative.settlements.paid_with_draft', { id: result.data?.einvoice_id }))
    onSaved()
  }
  return (
    <Modal opened onClose={write.busy ? () => {} : onClose} title={t('cooperative.settlements.invoice_title', { number: settlement.member.number, date: formatDate(payment.paid_on, FOUR_DIGIT_YEAR) })}
      attributes={{ content: { 'data-test-subj': 'cooperative-payment-invoice-modal' } }}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t('cooperative.settlements.invoice_note', { amount: euro(payment.amount) })}</Text>
        {needsRate(settlement.payable) && (
          <DecimalInput label={t('cooperative.settlements.vat_rate')} description={t('cooperative.settlements.vat_rate_help')} unit="%" error={rate === null}
            value={value} onChange={setValue} data-test-subj="cooperative-payment-invoice-rate" />
        )}
        <ErrorAlert error={error} data-test-subj="cooperative-payment-invoice-error">
          {seriesMissing && <MemberSeriesLink data-test-subj="cooperative-payment-invoice-member-series" />}
        </ErrorAlert>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="cooperative-payment-invoice-cancel">{t('cooperative.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" onClick={save} loading={write.busy} disabled={rate === null} data-test-subj="cooperative-payment-invoice-save">
              {t('cooperative.settlements.invoice_save')}
            </Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}

// The member's own invoice of a payment (member_invoice_mode member_issues): a document of the member as
// a supplier, recorded in Acquisti > Documenti, linked to the payment; MEMBER_INVOICE_MISSING then closes.
// A document linked to a payment of any campaign is left out: the documents do not say it, so the
// member's settlements of the other campaigns of the page are read with them.
function LinkInvoiceModal({ settlement, payment, linkedIds, campaignId, campaigns, onClose, onSaved }) {
  const { t } = useTranslation()
  const write = useWrite()
  const [documents, setDocuments] = useState(null)
  const [documentId, setDocumentId] = useState('')
  const [error, setError] = useState('')
  const customerId = settlement.member.customer_id
  const memberId = settlement.member.id

  useEffect(() => {
    const request = new AbortController()
    const others = campaigns.filter((item) => item.id !== campaignId)
    // the links of another campaign that cannot be read leave its documents offered: the server
    // refuses one already in use (409 member_invoice_in_use)
    const linksElsewhere = others.map((item) => loadSettlements(item.id, { member_id: memberId }, { signal: request.signal })
      .catch((failure) => (failure?.name === 'AbortError' ? Promise.reject(failure) : [])))
    Promise.all([loadDocuments({ supplier_id: customerId }, { signal: request.signal }), ...linksElsewhere])
      .then(([rows, ...elsewhere]) => {
        const linked = new Set([...linkedIds, ...linkedDocumentsOf(elsewhere.flat())])
        const live = rows.filter((item) => !item.voided_at && !linked.has(item.id))
        setDocuments(live)
        setDocumentId((previous) => previous || String(live[0]?.id ?? ''))
      })
      .catch((failure) => {
        if (failure?.name === 'AbortError') return
        setDocuments([])
        setError(cooperativeErrorText(t, failure, 'cooperative.settlements.documents_failed'))
      })
    return () => request.abort()
    // the documents linked meanwhile are read with the settlements, not here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, memberId, t])

  const save = async () => {
    if (!documentId) return
    setError('')
    const body = { document_id: Number(documentId), supplier_payment_id: payment.supplier_payment_id }
    const result = await write.run(memberInvoicePath(settlement.id), body, (idempotencyKey) => linkMemberInvoice(settlement.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(cooperativeErrorText(t, result.error, 'cooperative.settlements.link_failed'))
      return
    }
    notify.success(t('cooperative.settlements.linked'))
    onSaved()
  }

  return (
    <Modal opened onClose={write.busy ? () => {} : onClose} title={t('cooperative.settlements.link_title', { number: settlement.member.number, date: formatDate(payment.paid_on, FOUR_DIGIT_YEAR) })}
      attributes={{ content: { 'data-test-subj': 'cooperative-link-invoice-modal' } }}>
      <Stack gap="md">
        {documents && documents.length === 0 && !error && (
          <Text size="sm" c="dimmed" data-test-subj="cooperative-link-invoice-none">{t('cooperative.settlements.link_none')}</Text>
        )}
        {documents && documents.length > 0 && (
          <NativeSelect label={t('cooperative.settlements.link_document')} value={documentId} onChange={(event) => setDocumentId(event.currentTarget.value)}
            data={documents.map((item) => ({
              value: String(item.id), label: `${item.document_type} ${item.number} · ${formatDate(item.issued_on, FOUR_DIGIT_YEAR)} · ${euro(item.total_amount)}`,
            }))}
            data-test-subj="cooperative-link-invoice-document" />
        )}
        <ErrorAlert error={error} data-test-subj="cooperative-link-invoice-error" />
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="cooperative-link-invoice-cancel">{t('cooperative.cancel')}</Button>
          <OnlineOnly>
            <Button variant="filled" onClick={save} loading={write.busy} disabled={!documentId} data-test-subj="cooperative-link-invoice-save">{t('cooperative.settlements.link_save')}</Button>
          </OnlineOnly>
        </Group>
      </Stack>
    </Modal>
  )
}
