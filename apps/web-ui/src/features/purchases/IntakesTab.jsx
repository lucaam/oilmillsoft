import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Checkbox, Divider, Group, List, Loader, NativeSelect, Stack, Text, TextInput, Textarea, ThemeIcon, Title, Tooltip } from '@mantine/core'
import { IconCalculator, IconCheck, IconEye, IconFileAlert, IconPlus } from '@tabler/icons-react'
import { can } from '../../capabilities'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DateField, DecimalInput, DetailList, ErrorAlert, FormDrawer, Notice, ReasonModal, StatusBadge, notify } from '../../ui'
import { WarningsCallout, reasonOk } from './Warnings'
import {
  INTAKE_KINDS, INTAKE_YIELD_BASES, PRICE_STATUSES, REASON_MAX, REASON_MIN, errorText,
  intakeAction, loadContracts, loadIntakes, paths, recordIntake, updateIntake, warningText,
} from './purchasesApi'
import { centsOf, decimalInput, euroText, intakeKgText, kgText, momentInput, momentText, partyText, percentText, priceText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'
import { formatDate } from '../../lib/format'

const PRICE_STATUS_TONES = Object.freeze({ open: 'neutral', priced: 'info', approved: 'success' })
const PAYABLE_TONES = Object.freeze({ open: 'neutral', due_soon: 'warning', overdue: 'danger', settled: 'success' })

export function PriceStatusBadge({ status }) {
  const { t } = useTranslation()
  if (!status) return null
  return (
    <StatusBadge tone={PRICE_STATUS_TONES[status]} data-test-subj="intake-price-status" data-status={status}>
      {t(`purchases.price_statuses.${status}`)}
    </StatusBadge>
  )
}

export function PayableBadge({ payable }) {
  const { t } = useTranslation()
  if (!payable) return null
  return (
    <StatusBadge tone={PAYABLE_TONES[payable.state]} data-test-subj="payable-state" data-state={payable.state}>
      {t(`purchases.payable_states.${payable.state}`, { date: formatDate(payable.due_date) })}
    </StatusBadge>
  )
}

// One intake: its delivery, supplier, contract and warnings; the confirmation of the warnings that ask
// it (with a reason), the contract and the trader's time before the approval; the valuation
// (purchases.write), its lines and amount; the approval and its revocation (purchases.prices); the
// void with a reason; the payable.
// what a revocation leaves, by kind: a purchase's valuation editable again, a member's contribution
// back to be valued for the settlement, the own olives (never valued here) only without the approval
const REVOKE_HELP = Object.freeze({
  contribution: 'purchases.intakes.revoke_help_contribution',
  own_harvest: 'purchases.intakes.revoke_help_own_harvest',
})
// the partita column sorts as it reads: by campaign, then by the number in it
const partitaSortKey = (item) => (item.queue_number == null ? '' : `${item.campaign ?? ''}#${String(item.queue_number).padStart(6, '0')}`)

// «n. 8»; «—» for a partita whose number the payload lacks; free when there is none
const partitaText = (t, intake) => {
  if (intake.queue_number != null) return t('purchases.intakes.partita_number', { number: intake.queue_number })
  return intake.queue_ticket_id ? '—' : t('purchases.intakes.free')
}

function IntakeFlyout({ intake, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const write = useWrite()
  const canWrite = can(user, 'purchases.write') && !intake.voided_at
  const canApprove = can(user, 'purchases.prices') && !intake.voided_at
  const approved = intake.price_status === 'approved'
  // the server revokes an approval until the intake is paid or invoiced (in a live self-invoice or
  // document: `invoiced`); a member's contribution so revoked goes back to open, for the settlement
  const revocable = approved && !intake.invoiced && !(centsOf(intake.payable?.paid) > 0)
  // only the olives bought are valued and paid here: a member's contribution is the cooperative's
  // settlement (valued here too it would be paid twice), the own harvest has no supplier
  const purchase = intake.kind === 'purchase'
  const [error, setError] = useState(null)
  const [resultWarnings, setResultWarnings] = useState([])
  const [confirmReason, setConfirmReason] = useState('')
  const [contracts, setContracts] = useState(null)
  const [contractId, setContractId] = useState(intake.contract_id ? String(intake.contract_id) : '')
  const [traderTime, setTraderTime] = useState(momentInput(intake.trader_acquired_at))
  const [valuation, setValuation] = useState({ yield_basis: intake.yield_basis || '', yield_percent: '', unit_price: '', analysis_id: '' })
  const [modal, setModal] = useState(null) // 'void' | 'revoke'
  const pending = intake.pending_confirmations ?? []

  useEffect(() => {
    if (!intake.supplier?.id || !canWrite) return undefined
    const request = new AbortController()
    loadContracts({ counterparty_id: intake.supplier.id, subject: 'olives' }, { signal: request.signal })
      .then((rows) => setContracts(rows))
      .catch((failure) => {
        if (failure?.name !== 'AbortError') setContracts([])
      })
    return () => request.abort()
  }, [intake.supplier?.id, canWrite])

  const act = async (action, body, successKey) => {
    setError(null)
    const result = await write.run(paths.intakeAction(intake.id, action), body, (idempotencyKey) => intakeAction(intake.id, action, body, { idempotencyKey }))
    if (result.skipped) return null
    if (!result.ok) {
      setError(errorText(result.error, `purchases.intakes.${action.replace('-', '_')}_failed`))
      if (result.error?.code === 'confirmation_required') setResultWarnings(result.error.data?.warnings ?? [])
      return null
    }
    setResultWarnings(result.data?.result_warnings ?? [])
    notify.success(t(successKey, { id: intake.id }))
    onChanged(result.data)
    return result.data
  }

  // a void or a revocation: its refusal shows in the modal, which stays open
  const actWithReason = (action, successKey, failedKey) => async (reason) => {
    const result = await write.run(paths.intakeAction(intake.id, action), { reason }, (idempotencyKey) => intakeAction(intake.id, action, { reason }, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) throw errorText(result.error, failedKey, { user })
    setModal(null)
    notify.success(t(successKey, { id: intake.id }))
    onChanged(result.data)
  }

  const saveFields = async (body) => {
    setError(null)
    const result = await write.run(paths.intake(intake.id), body, (idempotencyKey) => updateIntake(intake.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.intakes.update_failed'))
      return
    }
    notify.success(t('purchases.intakes.updated', { id: intake.id }))
    onChanged(result.data)
  }

  const price = () => {
    const body = {}
    if (valuation.yield_basis) body.yield_basis = valuation.yield_basis
    if (valuation.yield_basis === 'lab') {
      const value = decimalInput(valuation.yield_percent, 2)
      if (value === null) {
        setError(t('purchases.intakes.yield_invalid'))
        return
      }
      body.yield_percent = value
    }
    if (valuation.unit_price.trim()) {
      const value = decimalInput(valuation.unit_price, 4, { zero: true })
      if (value === null) {
        setError(t('purchases.common.invalid_price'))
        return
      }
      body.unit_price = value
    }
    if (valuation.analysis_id.trim()) {
      if (!/^\d+$/.test(valuation.analysis_id.trim())) {
        setError(t('purchases.common.invalid_value'))
        return
      }
      body.analysis_id = Number(valuation.analysis_id.trim())
    }
    act('price', body, 'purchases.intakes.priced')
  }
  const setValue = (key) => (value) => setValuation((previous) => ({ ...previous, [key]: value }))

  const details = [
    { title: t('purchases.common.supplier'), description: intake.supplier ? partyText(intake.supplier) : t('purchases.intake_kinds.own_harvest') },
    { title: t('purchases.intakes.kind'), description: t(`purchases.intake_kinds.${intake.kind}`) },
    { title: t('purchases.intakes.received_at'), description: momentText(intake.received_at) },
    { title: t('purchases.intakes.kg'), description: <span data-test-subj="intake-kg">{intakeKgText(intake.kg)}</span> },
    { title: t('purchases.intakes.weighing'), description: `#${intake.weighing_id}${intake.receipt_number ? ` · ${t('purchases.intakes.receipt', { number: intake.receipt_number })}` : ''}` },
    // the partita by its number in the campaign, never its internal id
    { title: t('purchases.intakes.partita'), description: partitaText(t, intake) },
    { title: t('purchases.intakes.contract'), description: intake.contract_number ?? t('purchases.intakes.no_contract') },
  ]
  if (intake.supplier?.is_olive_trader) details.push({ title: t('purchases.intakes.trader_time'), description: momentText(intake.trader_acquired_at) })
  const valuationList = [
    { title: t('purchases.intakes.price_mode'), description: intake.price_mode ? t(`purchases.price_modes.${intake.price_mode}`) : '—' },
    { title: t('purchases.intakes.yield'), description: intake.yield_percent ? `${percentText(intake.yield_percent)}${intake.yield_basis ? ` · ${t(`purchases.yield_bases.${intake.yield_basis}`)}` : ''}` : '—' },
    { title: t('purchases.intakes.oil_kg'), description: kgText(intake.oil_kg) },
    { title: t('purchases.intakes.category'), description: intake.category ? t(`purchases.categories.${intake.category}`) : '—' },
    { title: t('purchases.intakes.unit_price'), description: priceText(intake.unit_price) },
    { title: t('purchases.intakes.amount'), description: <strong data-test-subj="intake-amount">{euroText(intake.amount)}</strong> },
    { title: t('purchases.intakes.amount_fixed_on'), description: formatDate(intake.amount_fixed_on) },
  ]
  const lineColumns = [
    { field: 'kind', name: t('purchases.intakes.line_kind'), render: (kind, line) => (kind === 'premium' ? t(`purchases.premiums.${line.premium}`) : t('purchases.price_kinds.base')) },
    { field: 'basis_kg', name: t('purchases.intakes.line_basis'), align: 'right', render: (value) => kgText(value, 3) },
    { field: 'unit_price', name: t('purchases.intakes.unit_price'), align: 'right', render: priceText },
    { field: 'amount', name: t('purchases.intakes.amount'), align: 'right', render: euroText },
  ]

  const footer = (
    <Group justify="space-between" gap="sm">
      <Button variant="default" onClick={onClose} disabled={write.busy} data-test-subj="intake-close">{t('purchases.common.close')}</Button>
      <Group gap="sm">
        {canWrite && !approved && (
          <OnlineOnly>
            <Button variant="light" color="red" disabled={write.busy} onClick={() => setModal('void')} data-test-subj="intake-void">{t('purchases.common.void')}</Button>
          </OnlineOnly>
        )}
        {canApprove && revocable && (
          <OnlineOnly>
            <Button variant="light" color="yellow" disabled={write.busy} onClick={() => setModal('revoke')} data-test-subj="intake-revoke">{t('purchases.intakes.revoke')}</Button>
          </OnlineOnly>
        )}
        {canApprove && purchase && intake.price_status === 'priced' && (
          <OnlineOnly>
            <Button variant="filled" leftSection={<IconCheck size={16} />} loading={write.busy} onClick={() => act('approve', {}, 'purchases.intakes.approved')}
              data-test-subj="intake-approve">{t('purchases.intakes.approve')}</Button>
          </OnlineOnly>
        )}
      </Group>
    </Group>
  )

  return (
    <FormDrawer opened title={t('purchases.intakes.title', { id: intake.id })} onClose={onClose} busy={write.busy} footer={footer} data-test-subj="intake-flyout">
      <Group gap="xs">
        <PriceStatusBadge status={intake.price_status} />
        <PayableBadge payable={intake.payable} />
        {intake.voided_at && <StatusBadge tone="danger" data-test-subj="intake-voided">{t('purchases.common.voided')}</StatusBadge>}
      </Group>
      <DetailList items={details} data-test-subj="intake-details" />
      <WarningsCallout warnings={intake.warnings} title={t('purchases.intakes.warnings')} testSubj="intake-warnings" />
      {intake.document_missing && <WarningsCallout warnings={[intake.document_missing]} title={t('purchases.intakes.document')} testSubj="intake-document-missing" />}
      {intake.confirmation_reason && (
        <Text size="xs" c="dimmed" data-test-subj="intake-confirmed">{t('purchases.intakes.confirmed_with', { reason: intake.confirmation_reason })}</Text>
      )}
      {canWrite && pending.length > 0 && (
        <Notice tone="warning" title={t('purchases.intakes.to_confirm', { count: pending.length })} data-test-subj="intake-pending">
          <Stack gap="xs">
            <List size="sm">{pending.map((warning) => <List.Item key={warning.code} data-test-subj={`intake-pending-${warning.code}`}>{warningText(warning)}</List.Item>)}</List>
            <Textarea label={t('purchases.common.confirm_reason')} description={t('purchases.common.reason_help', { min: REASON_MIN, max: REASON_MAX })}
              autosize minRows={2} maxLength={REASON_MAX} value={confirmReason} onChange={(event) => setConfirmReason(event.currentTarget.value)}
              data-test-subj="intake-confirm-reason" />
            <Group>
              <OnlineOnly>
                <Button color="yellow" loading={write.busy} disabled={!reasonOk(confirmReason)} data-test-subj="intake-confirm"
                  onClick={async () => {
                    const done = await act('confirm', { acknowledge: pending.map((warning) => warning.code), reason: confirmReason.trim() }, 'purchases.intakes.confirmed')
                    if (done) setConfirmReason('')
                  }}>
                  {t('purchases.intakes.confirm')}
                </Button>
              </OnlineOnly>
            </Group>
          </Stack>
        </Notice>
      )}
      {canWrite && !approved && intake.kind === 'purchase' && (
        <>
          <Divider />
          <Group gap="sm" align="flex-end" wrap="wrap">
            <NativeSelect miw={220} flex={1} label={t('purchases.intakes.contract')} value={contractId}
              description={contracts?.length === 0 ? t('purchases.intakes.no_contracts') : undefined}
              rightSection={contracts === null ? <Loader size="xs" /> : undefined}
              onChange={(event) => setContractId(event.currentTarget.value)} data-test-subj="intake-contract"
              data={[{ value: '', label: t('purchases.intakes.no_contract') },
                ...(contracts ?? []).map((item) => ({ value: String(item.id), label: `${item.number_text} · ${formatDate(item.start_date)} – ${formatDate(item.end_date)}` }))]} />
            <OnlineOnly>
              <Button variant="default" loading={write.busy} disabled={contractId === String(intake.contract_id ?? '')} data-test-subj="intake-contract-save"
                onClick={() => saveFields({ contract_id: contractId ? Number(contractId) : null })}>{t('purchases.intakes.contract_save')}</Button>
            </OnlineOnly>
          </Group>
          {intake.supplier?.is_olive_trader && (
            <Group gap="sm" align="flex-end" wrap="wrap">
              <DateField withTime flex={1} label={t('purchases.intakes.trader_time')} description={t('purchases.weighing.trader_help')}
                value={traderTime} onChange={setTraderTime} data-test-subj="intake-trader-time" />
              <OnlineOnly>
                <Button variant="default" loading={write.busy} data-test-subj="intake-trader-save"
                  onClick={() => saveFields({ trader_acquired_at: traderTime || null })}>{t('purchases.intakes.trader_save')}</Button>
              </OnlineOnly>
            </Group>
          )}
        </>
      )}
      <Divider />
      <Title order={3} size="h5">{t('purchases.intakes.valuation')}</Title>
      <DetailList items={valuationList} data-test-subj="intake-valuation" />
      {(intake.price_lines ?? []).length > 0 && (
        <DataTable items={intake.price_lines} itemId={(line) => `${line.kind}-${line.premium ?? ''}-${line.cultivar_id ?? ''}`} columns={lineColumns} searchable={false} caption={t('purchases.intakes.lines')} data-test-subj="intake-lines" />
      )}
      <WarningsCallout warnings={resultWarnings} testSubj="intake-result-warnings" />
      {!purchase && <Text size="sm" c="dimmed" data-test-subj="intake-not-valued">{t(`purchases.intakes.not_valued_${intake.kind}`)}</Text>}
      {canWrite && !approved && purchase && (
        <Group gap="sm" align="flex-end" wrap="wrap">
          <NativeSelect miw={160} label={t('purchases.intakes.yield_basis')} value={valuation.yield_basis}
            onChange={(event) => setValue('yield_basis')(event.currentTarget.value)} data-test-subj="intake-yield-basis"
            data={[{ value: '', label: t('purchases.intakes.yield_contract') }, ...INTAKE_YIELD_BASES.map((value) => ({ value, label: t(`purchases.yield_bases.${value}`) }))]} />
          {valuation.yield_basis === 'lab' && (
            <DecimalInput w={120} label={t('purchases.intakes.yield_percent')} unit="%" value={valuation.yield_percent} onChange={setValue('yield_percent')}
              data-test-subj="intake-yield-percent" />
          )}
          <DecimalInput w={160} label={t('purchases.intakes.unit_price')} description={t('purchases.intakes.unit_price_help')} unit="€/kg"
            value={valuation.unit_price} onChange={setValue('unit_price')} data-test-subj="intake-unit-price" />
          {intake.price_mode === 'per_quality' && (
            <TextInput w={120} label={t('purchases.intakes.analysis')} inputMode="numeric" value={valuation.analysis_id}
              onChange={(event) => setValue('analysis_id')(event.currentTarget.value)} data-test-subj="intake-analysis" />
          )}
          <OnlineOnly>
            <Button variant="light" leftSection={<IconCalculator size={16} />} loading={write.busy} onClick={price} data-test-subj="intake-price">{t('purchases.intakes.price')}</Button>
          </OnlineOnly>
        </Group>
      )}
      {intake.payable && (
        <>
          <Divider />
          <DetailList data-test-subj="intake-payable" items={[
            { title: t('purchases.payables.due_date'), description: formatDate(intake.payable.due_date) },
            { title: t('purchases.payables.paid'), description: euroText(intake.payable.paid) },
            { title: t('purchases.payables.residual'), description: euroText(intake.payable.residual) },
          ]} />
        </>
      )}
      <ErrorAlert error={error} data-test-subj="intake-error" />
      {intake.voided_at && <DetailList items={[{ title: t('purchases.common.void_reason'), description: intake.void_reason || '—' }]} />}
      {modal === 'void' && (
        <ReasonModal testSubj="intake-void" title={t('purchases.intakes.void_title', { id: intake.id })} description={t('purchases.intakes.void_help')}
          label={t('purchases.common.reason')} confirmLabel={t('purchases.common.void')} minLength={REASON_MIN} maxLength={REASON_MAX}
          onClose={() => setModal(null)} onConfirm={actWithReason('void', 'purchases.intakes.voided', 'purchases.intakes.void_failed')} />
      )}
      {modal === 'revoke' && (
        <ReasonModal testSubj="intake-revoke" title={t('purchases.intakes.revoke_title', { id: intake.id })}
          description={t(REVOKE_HELP[intake.kind] ?? 'purchases.intakes.revoke_help')}
          label={t('purchases.common.reason')} confirmLabel={t('purchases.intakes.revoke')} minLength={REASON_MIN} maxLength={REASON_MAX}
          onClose={() => setModal(null)} onConfirm={actWithReason('revoke-approval', 'purchases.intakes.revoked', 'purchases.intakes.revoke_approval_failed')} />
      )}
    </FormDrawer>
  )
}

// "Assunzioni": the olive intakes of the own weighings with their supplier, kg, contract, partita,
// valuation, amount, due state and the confirmations they wait for; filtered by valuation, the voided
// ones on request; the intake of an own weighing validated earlier.
export default function IntakesTab({ user, focusId = null }) {
  const { t } = useTranslation()
  const [status, setStatus] = useState('')
  const [includeVoided, setIncludeVoided] = useState(false)
  const [openId, setOpenId] = useState(focusId)
  const [weighingId, setWeighingId] = useState('')
  const [kind, setKind] = useState('')
  const [recordError, setRecordError] = useState(null)
  const write = useWrite()
  const load = useCallback((signal) => loadIntakes({ price_status: status, include_voided: includeVoided }, { signal }), [status, includeVoided])
  const list = useList(load)
  const intakes = list.items
  // the flags the chips filter on
  const rows = useMemo(() => intakes.map((item) => ({ ...item, to_confirm: (item.pending_confirmations ?? []).length > 0 })), [intakes])
  const [extra, setExtra] = useState(null) // an intake answered by an action, until the list has it
  const open = useMemo(() => {
    if (openId === null) return null
    const listed = intakes.find((item) => item.id === openId)
    if (extra?.id === openId && (!listed || extra.fetched > (list.fetchedAt ?? 0))) return extra.data
    return listed ?? (extra?.id === openId ? extra.data : null)
  }, [openId, intakes, extra, list.fetchedAt])

  const record = async () => {
    if (!/^\d+$/.test(weighingId.trim())) {
      setRecordError(t('purchases.intakes.weighing_required'))
      return
    }
    const body = { weighing_id: Number(weighingId.trim()), ...(kind ? { kind } : {}) }
    const result = await write.run(paths.intakes, body, (idempotencyKey) => recordIntake(body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setRecordError(errorText(result.error, 'purchases.intakes.record_failed'))
      return
    }
    setRecordError(null)
    setWeighingId('')
    notify.success(t('purchases.intakes.recorded', { id: result.data.id }))
    setExtra({ id: result.data.id, data: result.data, fetched: Date.now() })
    setOpenId(result.data.id)
    list.reload()
  }

  const columns = [
    { field: 'id', name: t('purchases.intakes.number'), render: (id) => `#${id}` },
    { field: 'received_at', name: t('purchases.intakes.received_at'), render: momentText },
    { field: 'supplier', name: t('purchases.common.supplier'), render: (supplier, item) => (supplier ? partyText(supplier) : t(`purchases.intake_kinds.${item.kind}`)), sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'kg', name: t('purchases.intakes.kg'), align: 'right', render: intakeKgText, sortable: (item) => Number(item.kg) },
    { field: 'contract_number', name: t('purchases.intakes.contract'), render: (value) => value ?? '—', defaultHidden: true },
    { field: 'queue_ticket_id', name: t('purchases.intakes.partita'), render: (_value, item) => partitaText(t, item), sortable: partitaSortKey, defaultHidden: true },
    {
      field: 'price_status', name: t('purchases.intakes.status'), sortable: false,
      render: (value, item) => (
        <Group gap={4} wrap="wrap">
          <PriceStatusBadge status={value} />
          {(item.pending_confirmations ?? []).length > 0 && (
            <StatusBadge tone="warning" data-test-subj={`intake-to-confirm-${item.id}`}>{t('purchases.intakes.to_confirm_short')}</StatusBadge>
          )}
          {item.document_missing && (
            <Tooltip label={t('purchases.intakes.document_missing')}>
              <ThemeIcon variant="light" color="yellow" size="sm" aria-label={t('purchases.intakes.document_missing')}><IconFileAlert size={14} /></ThemeIcon>
            </Tooltip>
          )}
          {item.voided_at && <StatusBadge tone="danger">{t('purchases.common.voided')}</StatusBadge>}
        </Group>
      ),
    },
    { field: 'amount', name: t('purchases.intakes.amount'), align: 'right', render: euroText, sortable: (item) => Number(item.amount ?? 0) },
    { field: 'payable', name: t('purchases.payables.state'), render: (payable) => <PayableBadge payable={payable} />, sortable: false },
  ]

  return (
    <Stack gap="md">
      <Group gap="md" align="flex-end" wrap="wrap">
        <NativeSelect miw={180} label={t('purchases.intakes.status')} value={status} onChange={(event) => setStatus(event.currentTarget.value)}
          data-test-subj="intake-filter-status"
          data={[{ value: '', label: t('purchases.common.all') }, ...PRICE_STATUSES.map((value) => ({ value, label: t(`purchases.price_statuses.${value}`) }))]} />
        <Checkbox label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.currentTarget.checked)}
          mb={8} data-test-subj="intake-include-voided" />
        <Box flex={1} />
        {can(user, 'purchases.write') && (
          <>
            <TextInput w={160} label={t('purchases.intakes.weighing_id')} inputMode="numeric" value={weighingId} error={recordError}
              onChange={(event) => setWeighingId(event.currentTarget.value)} data-test-subj="intake-record-weighing" />
            <NativeSelect w={180} label={t('purchases.intakes.kind')} value={kind} onChange={(event) => setKind(event.currentTarget.value)}
              data-test-subj="intake-record-kind"
              data={[{ value: '', label: t('purchases.intakes.kind_default') }, ...INTAKE_KINDS.filter((value) => value !== 'contribution')
                .map((value) => ({ value, label: t(`purchases.intake_kinds.${value}`) }))]} />
            <OnlineOnly>
              <Button variant="filled" leftSection={<IconPlus size={16} />} loading={write.busy} onClick={record} data-test-subj="intake-record">{t('purchases.intakes.record')}</Button>
            </OnlineOnly>
          </>
        )}
      </Group>
      {list.error && intakes.length > 0 && <ErrorAlert error={errorText(list.error, 'purchases.intakes.load_failed')} data-test-subj="intake-stale" />}
      <Box data-test-subj="intake-table">
        <DataTable
          tableId="purchases-intakes"
          loading={list.loading && !list.loaded}
          error={list.error && intakes.length === 0 ? errorText(list.error, 'purchases.intakes.load_failed') : undefined}
          onRetry={list.reload}
          items={rows}
          columns={columns}
          rowHeader="id"
          quickFilters={[
            { id: 'to_confirm', label: t('purchases.intakes.to_confirm_short'), clause: 'is:to_confirm' },
            { id: 'document_missing', label: t('purchases.intakes.document_missing'), clause: 'is:document_missing' },
          ]}
          caption={t('purchases.intakes.caption')}
          searchProps={{ placeholder: t('purchases.intakes.search') }}
          noItemsMessage={t('purchases.intakes.empty')}
          primaryAction={(item) => ({ name: t('purchases.common.open'), icon: <IconEye size={16} />, onClick: () => setOpenId(item.id), 'data-test-subj': `intake-open-${item.id}` })}
          rowProps={(item) => ({ 'data-test-subj': `intake-row-${item.id}` })}
        />
      </Box>
      {open && (
        <IntakeFlyout key={open.id} intake={open} user={user} onClose={() => setOpenId(null)}
          onChanged={(data) => {
            if (data?.id) setExtra({ id: data.id, data, fetched: Date.now() })
            list.reload()
          }} />
      )}
    </Stack>
  )
}
