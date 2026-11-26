import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiDescriptionList,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiFormRow,
  EuiHorizontalRule,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import DataTable from '../../components/DataTable'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { ReasonModal, WarningsCallout, reasonOk } from './PurchaseModals'
import {
  INTAKE_KINDS, INTAKE_YIELD_BASES, PAYABLE_COLORS, PRICE_STATUSES, PRICE_STATUS_COLORS, REASON_MAX, REASON_MIN, errorText,
  intakeAction, loadContracts, loadIntakes, paths, recordIntake, updateIntake, warningText,
} from './purchasesApi'
import { dayText, decimalInput, euroText, intakeKgText, kgText, momentInput, momentText, partyText, percentText, priceText } from './purchasesModel'
import useList from './useList'
import useWrite from './useWrite'

export function PriceStatusBadge({ status }) {
  const { t } = useTranslation()
  if (!status) return null
  return <EuiBadge color={PRICE_STATUS_COLORS[status] ?? 'hollow'} data-test-subj="intake-price-status" data-status={status}>{t(`purchases.price_statuses.${status}`)}</EuiBadge>
}

export function PayableBadge({ payable }) {
  const { t } = useTranslation()
  if (!payable) return null
  return (
    <EuiBadge color={PAYABLE_COLORS[payable.state] ?? 'hollow'} data-test-subj="payable-state" data-state={payable.state}>
      {t(`purchases.payable_states.${payable.state}`, { date: dayText(payable.due_date) })}
    </EuiBadge>
  )
}

// One intake (`intake-flyout`): its delivery, supplier, contract and warnings; the confirmation of
// the warnings that ask it (`intake-confirm`, with a reason), the contract (`intake-contract`,
// `intake-contract-save`) and the trader's time (`intake-trader-time`, `intake-trader-save`)
// before the approval; the valuation (`intake-yield-basis`, `intake-yield-percent`,
// `intake-unit-price`, `intake-analysis`, `intake-price`: purchases.write), its lines and amount;
// the approval and its revocation (`intake-approve`, `intake-revoke`: purchases.prices); the void
// with a reason (`intake-void`); the payable and the missing supplier document.
function IntakeFlyout({ intake, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const write = useWrite()
  const canWrite = can(user, 'purchases.write') && !intake.voided_at
  const canApprove = can(user, 'purchases.prices') && !intake.voided_at
  const approved = intake.price_status === 'approved'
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
    addToast({ title: t(successKey, { id: intake.id }), color: 'success' })
    onChanged(result.data)
    return result.data
  }

  const saveFields = async (body) => {
    setError(null)
    const result = await write.run(paths.intake(intake.id), body, (idempotencyKey) => updateIntake(intake.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.intakes.update_failed'))
      return
    }
    addToast({ title: t('purchases.intakes.updated', { id: intake.id }), color: 'success' })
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

  const details = [
    { title: t('purchases.common.supplier'), description: intake.supplier ? partyText(intake.supplier) : t('purchases.intake_kinds.own_harvest') },
    { title: t('purchases.intakes.kind'), description: t(`purchases.intake_kinds.${intake.kind}`) },
    { title: t('purchases.intakes.received_at'), description: momentText(intake.received_at) },
    { title: t('purchases.intakes.kg'), description: <span data-test-subj="intake-kg">{intakeKgText(intake.kg)}</span> },
    { title: t('purchases.intakes.weighing'), description: `#${intake.weighing_id}${intake.receipt_number ? ` · ${t('purchases.intakes.receipt', { number: intake.receipt_number })}` : ''}` },
    { title: t('purchases.intakes.partita'), description: intake.queue_ticket_id ? `#${intake.queue_ticket_id}` : t('purchases.intakes.free') },
    { title: t('purchases.intakes.contract'), description: intake.contract_number ?? t('purchases.intakes.no_contract') },
    { title: t('purchases.intakes.sian_key'), description: intake.sian_key || '—' },
  ]
  if (intake.supplier?.is_olive_trader) details.push({ title: t('purchases.intakes.trader_time'), description: momentText(intake.trader_acquired_at) })
  const valuationList = [
    { title: t('purchases.intakes.price_mode'), description: intake.price_mode ? t(`purchases.price_modes.${intake.price_mode}`) : '—' },
    { title: t('purchases.intakes.yield'), description: intake.yield_percent ? `${percentText(intake.yield_percent)}${intake.yield_basis ? ` · ${t(`purchases.yield_bases.${intake.yield_basis}`)}` : ''}` : '—' },
    { title: t('purchases.intakes.oil_kg'), description: kgText(intake.oil_kg) },
    { title: t('purchases.intakes.category'), description: intake.category ? t(`purchases.categories.${intake.category}`) : '—' },
    { title: t('purchases.intakes.unit_price'), description: priceText(intake.unit_price) },
    { title: t('purchases.intakes.amount'), description: <strong data-test-subj="intake-amount">{euroText(intake.amount)}</strong> },
    { title: t('purchases.intakes.amount_fixed_on'), description: dayText(intake.amount_fixed_on) },
  ]
  const lineColumns = [
    { field: 'kind', name: t('purchases.intakes.line_kind'), render: (kind, line) => (kind === 'premium' ? t(`purchases.premiums.${line.premium}`) : t('purchases.price_kinds.base')) },
    { field: 'basis_kg', name: t('purchases.intakes.line_basis'), render: (value) => kgText(value, 3) },
    { field: 'unit_price', name: t('purchases.intakes.unit_price'), render: priceText },
    { field: 'amount', name: t('purchases.intakes.amount'), render: euroText },
  ]

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="intake-flyout-title" data-test-subj="intake-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="intake-flyout-title">{t('purchases.intakes.title', { id: intake.id })}</h2></EuiTitle>
        <EuiSpacer size="xs" />
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          <EuiFlexItem grow={false}><PriceStatusBadge status={intake.price_status} /></EuiFlexItem>
          {intake.payable && <EuiFlexItem grow={false}><PayableBadge payable={intake.payable} /></EuiFlexItem>}
          {intake.voided_at && <EuiFlexItem grow={false}><EuiBadge color="danger" data-test-subj="intake-voided">{t('purchases.common.voided')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiDescriptionList type="column" compressed listItems={details} data-test-subj="intake-details" />
        <EuiSpacer size="m" />
        <WarningsCallout warnings={intake.warnings} title={t('purchases.intakes.warnings')} testSubj="intake-warnings" />
        {intake.document_missing && (
          <><EuiSpacer size="s" /><WarningsCallout warnings={[intake.document_missing]} title={t('purchases.intakes.document')} testSubj="intake-document-missing" /></>
        )}
        {intake.confirmation_reason && (
          <EuiText size="xs" color="subdued"><p data-test-subj="intake-confirmed">{t('purchases.intakes.confirmed_with', { reason: intake.confirmation_reason })}</p></EuiText>
        )}
        {canWrite && pending.length > 0 && (
          <>
            <EuiSpacer size="m" />
            <EuiCallOut size="s" color="warning" iconType="warning" title={t('purchases.intakes.to_confirm', { count: pending.length })} data-test-subj="intake-pending">
              <ul>{pending.map((warning) => <li key={warning.code} data-test-subj={`intake-pending-${warning.code}`}>{warningText(warning)}</li>)}</ul>
              <EuiFormRow fullWidth label={t('purchases.common.confirm_reason')} helpText={t('purchases.common.reason_help', { min: REASON_MIN, max: REASON_MAX })}>
                <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={confirmReason} onChange={(event) => setConfirmReason(event.target.value)}
                  data-test-subj="intake-confirm-reason" />
              </EuiFormRow>
              <OnlineOnly>
                <EuiButton size="s" fill color="warning" isLoading={write.busy} isDisabled={!reasonOk(confirmReason)} css={target} data-test-subj="intake-confirm"
                  onClick={async () => {
                    const done = await act('confirm', { acknowledge: pending.map((warning) => warning.code), reason: confirmReason.trim() }, 'purchases.intakes.confirmed')
                    if (done) setConfirmReason('')
                  }}>
                  {t('purchases.intakes.confirm')}
                </EuiButton>
              </OnlineOnly>
            </EuiCallOut>
          </>
        )}
        {canWrite && !approved && intake.kind === 'purchase' && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiFlexGroup gutterSize="s" alignItems="flexEnd" wrap>
              <EuiFlexItem style={{ minWidth: 220 }}>
                <EuiFormRow label={t('purchases.intakes.contract')} helpText={contracts?.length === 0 ? t('purchases.intakes.no_contracts') : undefined}>
                  <EuiSelect value={contractId} isLoading={contracts === null} onChange={(event) => setContractId(event.target.value)} data-test-subj="intake-contract"
                    options={[{ value: '', text: t('purchases.intakes.no_contract') },
                      ...(contracts ?? []).map((item) => ({ value: String(item.id), text: `${item.number_text} · ${dayText(item.start_date)} – ${dayText(item.end_date)}` }))]} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton size="s" isLoading={write.busy} isDisabled={contractId === String(intake.contract_id ?? '')} css={target} data-test-subj="intake-contract-save"
                    onClick={() => saveFields({ contract_id: contractId ? Number(contractId) : null })}>{t('purchases.intakes.contract_save')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </EuiFlexGroup>
            {intake.supplier?.is_olive_trader && (
              <EuiFlexGroup gutterSize="s" alignItems="flexEnd" wrap>
                <EuiFlexItem style={{ minWidth: 220 }}>
                  <EuiFormRow label={t('purchases.intakes.trader_time')} helpText={t('purchases.weighing.trader_help')}>
                    <EuiFieldText type="datetime-local" value={traderTime} onChange={(event) => setTraderTime(event.target.value)} data-test-subj="intake-trader-time" />
                  </EuiFormRow>
                </EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton size="s" isLoading={write.busy} css={target} data-test-subj="intake-trader-save"
                      onClick={() => saveFields({ trader_acquired_at: traderTime || null })}>{t('purchases.intakes.trader_save')}</EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              </EuiFlexGroup>
            )}
          </>
        )}
        <EuiHorizontalRule margin="m" />
        <EuiTitle size="xs"><h3>{t('purchases.intakes.valuation')}</h3></EuiTitle>
        <EuiSpacer size="s" />
        <EuiDescriptionList type="column" compressed listItems={valuationList} data-test-subj="intake-valuation" />
        {(intake.price_lines ?? []).length > 0 && (
          <EuiBasicTable items={intake.price_lines} columns={lineColumns} tableCaption={t('purchases.intakes.lines')} data-test-subj="intake-lines" />
        )}
        <WarningsCallout warnings={resultWarnings} testSubj="intake-result-warnings" />
        {canWrite && !approved && (
          <>
            <EuiSpacer size="s" />
            <EuiFlexGroup gutterSize="s" wrap alignItems="flexEnd">
              <EuiFlexItem style={{ minWidth: 160 }}>
                <EuiFormRow label={t('purchases.intakes.yield_basis')}>
                  <EuiSelect value={valuation.yield_basis} onChange={(event) => setValuation({ ...valuation, yield_basis: event.target.value })} data-test-subj="intake-yield-basis"
                    options={[{ value: '', text: t('purchases.intakes.yield_contract') }, ...INTAKE_YIELD_BASES.map((value) => ({ value, text: t(`purchases.yield_bases.${value}`) }))]} />
                </EuiFormRow>
              </EuiFlexItem>
              {valuation.yield_basis === 'lab' && (
                <EuiFlexItem style={{ minWidth: 120 }}>
                  <EuiFormRow label={t('purchases.intakes.yield_percent')}>
                    <EuiFieldText inputMode="decimal" append="%" value={valuation.yield_percent} onChange={(event) => setValuation({ ...valuation, yield_percent: event.target.value })}
                      data-test-subj="intake-yield-percent" />
                  </EuiFormRow>
                </EuiFlexItem>
              )}
              <EuiFlexItem style={{ minWidth: 140 }}>
                <EuiFormRow label={t('purchases.intakes.unit_price')} helpText={t('purchases.intakes.unit_price_help')}>
                  <EuiFieldText inputMode="decimal" append="€/kg" value={valuation.unit_price} onChange={(event) => setValuation({ ...valuation, unit_price: event.target.value })}
                    data-test-subj="intake-unit-price" />
                </EuiFormRow>
              </EuiFlexItem>
              {intake.price_mode === 'per_quality' && (
                <EuiFlexItem style={{ minWidth: 120 }}>
                  <EuiFormRow label={t('purchases.intakes.analysis')}>
                    <EuiFieldText inputMode="numeric" value={valuation.analysis_id} onChange={(event) => setValuation({ ...valuation, analysis_id: event.target.value })}
                      data-test-subj="intake-analysis" />
                  </EuiFormRow>
                </EuiFlexItem>
              )}
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton fill size="s" iconType="calculator" isLoading={write.busy} onClick={price} css={target} data-test-subj="intake-price">{t('purchases.intakes.price')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            </EuiFlexGroup>
          </>
        )}
        {intake.payable && (
          <>
            <EuiHorizontalRule margin="m" />
            <EuiDescriptionList type="column" compressed data-test-subj="intake-payable" listItems={[
              { title: t('purchases.payables.due_date'), description: dayText(intake.payable.due_date) },
              { title: t('purchases.payables.paid'), description: euroText(intake.payable.paid) },
              { title: t('purchases.payables.residual'), description: euroText(intake.payable.residual) },
            ]} />
          </>
        )}
        {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="intake-error" /></>}
        {intake.voided_at && (
          <><EuiSpacer size="m" /><EuiDescriptionList compressed listItems={[{ title: t('purchases.common.void_reason'), description: intake.void_reason || '—' }]} /></>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false} wrap>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={write.busy} css={target} data-test-subj="intake-close">{t('purchases.common.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiFlexGroup gutterSize="s" responsive={false} wrap>
              {canWrite && !approved && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton color="danger" isDisabled={write.busy} onClick={() => setModal('void')} css={target} data-test-subj="intake-void">{t('purchases.common.void')}</EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
              {canApprove && approved && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton color="warning" isDisabled={write.busy} onClick={() => setModal('revoke')} css={target} data-test-subj="intake-revoke">{t('purchases.intakes.revoke')}</EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
              {canApprove && intake.price_status === 'priced' && (
                <EuiFlexItem grow={false}>
                  <OnlineOnly>
                    <EuiButton fill color="success" iconType="check" isLoading={write.busy} css={target} data-test-subj="intake-approve"
                      onClick={() => act('approve', {}, 'purchases.intakes.approved')}>{t('purchases.intakes.approve')}</EuiButton>
                  </OnlineOnly>
                </EuiFlexItem>
              )}
            </EuiFlexGroup>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
      {modal === 'void' && (
        <ReasonModal danger testSubj="intake-void" title={t('purchases.intakes.void_title', { id: intake.id })} description={t('purchases.intakes.void_help')}
          confirmText={t('purchases.common.void')} onCancel={() => setModal(null)}
          onConfirm={async (reason) => {
            const result = await write.run(paths.intakeAction(intake.id, 'void'), { reason }, (idempotencyKey) => intakeAction(intake.id, 'void', { reason }, { idempotencyKey }))
            if (result.skipped) return
            if (!result.ok) throw new Error(errorText(result.error, 'purchases.intakes.void_failed'))
            setModal(null)
            addToast({ title: t('purchases.intakes.voided', { id: intake.id }), color: 'success' })
            onChanged(result.data)
          }} />
      )}
      {modal === 'revoke' && (
        <ReasonModal danger testSubj="intake-revoke" title={t('purchases.intakes.revoke_title', { id: intake.id })} description={t('purchases.intakes.revoke_help')}
          confirmText={t('purchases.intakes.revoke')} onCancel={() => setModal(null)}
          onConfirm={async (reason) => {
            const result = await write.run(paths.intakeAction(intake.id, 'revoke-approval'), { reason },
              (idempotencyKey) => intakeAction(intake.id, 'revoke-approval', { reason }, { idempotencyKey }))
            if (result.skipped) return
            if (!result.ok) throw new Error(errorText(result.error, 'purchases.intakes.revoke_failed'))
            setModal(null)
            addToast({ title: t('purchases.intakes.revoked', { id: intake.id }), color: 'success' })
            onChanged(result.data)
          }} />
      )}
    </EuiFlyout>
  )
}

// "Assunzioni" (`purchases-tab-intakes`): the olive intakes of the own weighings (`intake-table`,
// rows `intake-row-<id>`) with their supplier, kg, contract, partita, valuation state, amount, due
// state and the confirmations they wait for; filtered by valuation (`intake-filter-status`), the
// voided ones on request; an intake of an own weighing validated earlier (`intake-record`,
// `intake-record-weighing`).
export default function IntakesTab({ user, focusId = null }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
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
    addToast({ title: t('purchases.intakes.recorded', { id: result.data.id }), color: 'success' })
    setExtra({ id: result.data.id, data: result.data, fetched: Date.now() })
    setOpenId(result.data.id)
    list.reload()
  }

  const columns = [
    { field: 'id', name: t('purchases.intakes.number'), render: (id) => `#${id}` },
    { field: 'received_at', name: t('purchases.intakes.received_at'), render: momentText },
    { field: 'supplier', name: t('purchases.common.supplier'), render: (supplier, item) => (supplier ? partyText(supplier) : t(`purchases.intake_kinds.${item.kind}`)), sortable: (item) => item.supplier?.customer_number ?? '' },
    { field: 'kg', name: t('purchases.intakes.kg'), render: intakeKgText, sortable: (item) => Number(item.kg) },
    { field: 'contract_number', name: t('purchases.intakes.contract'), render: (value) => value ?? '—' },
    { field: 'queue_ticket_id', name: t('purchases.intakes.partita'), render: (value) => (value ? `#${value}` : t('purchases.intakes.free')) },
    {
      field: 'price_status', name: t('purchases.intakes.status'), sortable: false,
      render: (value, item) => (
        <EuiFlexGroup gutterSize="xs" wrap responsive={false}>
          <EuiFlexItem grow={false}><PriceStatusBadge status={value} /></EuiFlexItem>
          {(item.pending_confirmations ?? []).length > 0 && (
            <EuiFlexItem grow={false}><EuiBadge color="warning" data-test-subj={`intake-to-confirm-${item.id}`}>{t('purchases.intakes.to_confirm_short')}</EuiBadge></EuiFlexItem>
          )}
          {item.document_missing && <EuiFlexItem grow={false}><EuiBadge color="warning">{t('purchases.intakes.document_missing')}</EuiBadge></EuiFlexItem>}
          {item.voided_at && <EuiFlexItem grow={false}><EuiBadge color="danger">{t('purchases.common.voided')}</EuiBadge></EuiFlexItem>}
        </EuiFlexGroup>
      ),
    },
    { field: 'amount', name: t('purchases.intakes.amount'), render: euroText, sortable: (item) => Number(item.amount ?? 0) },
    { field: 'payable', name: t('purchases.payables.state'), render: (payable) => <PayableBadge payable={payable} />, sortable: false },
    {
      field: 'actions', name: t('purchases.common.actions'), sortable: false,
      render: (_value, item) => (
        <EuiButtonEmpty size="s" iconType="eye" onClick={() => setOpenId(item.id)} css={target} data-test-subj={`intake-open-${item.id}`}>{t('purchases.common.open')}</EuiButtonEmpty>
      ),
    },
  ]

  return (
    <>
      <EuiText size="s" color="subdued"><p>{t('purchases.intakes.description')}</p></EuiText>
      <EuiSpacer size="s" />
      <EuiFlexGroup gutterSize="m" alignItems="flexEnd" wrap responsive={false}>
        <EuiFlexItem grow={false} style={{ minWidth: 180 }}>
          <EuiFormRow label={t('purchases.intakes.status')}>
            <EuiSelect value={status} onChange={(event) => setStatus(event.target.value)} data-test-subj="intake-filter-status"
              options={[{ value: '', text: t('purchases.common.all') }, ...PRICE_STATUSES.map((value) => ({ value, text: t(`purchases.price_statuses.${value}`) }))]} />
          </EuiFormRow>
        </EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiSwitch label={t('purchases.common.include_voided')} checked={includeVoided} onChange={(event) => setIncludeVoided(event.target.checked)}
            data-test-subj="intake-include-voided" />
        </EuiFlexItem>
        <EuiFlexItem />
        {can(user, 'purchases.write') && (
          <>
            <EuiFlexItem grow={false} style={{ minWidth: 140 }}>
              <EuiFormRow label={t('purchases.intakes.weighing_id')} isInvalid={Boolean(recordError)} error={recordError}>
                <EuiFieldText inputMode="numeric" value={weighingId} onChange={(event) => setWeighingId(event.target.value)} data-test-subj="intake-record-weighing" />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false} style={{ minWidth: 140 }}>
              <EuiFormRow label={t('purchases.intakes.kind')}>
                <EuiSelect value={kind} onChange={(event) => setKind(event.target.value)} data-test-subj="intake-record-kind"
                  options={[{ value: '', text: t('purchases.intakes.kind_default') }, ...INTAKE_KINDS.filter((value) => value !== 'contribution')
                    .map((value) => ({ value, text: t(`purchases.intake_kinds.${value}`) }))]} />
              </EuiFormRow>
            </EuiFlexItem>
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton iconType="plus" isLoading={write.busy} onClick={record} css={target} data-test-subj="intake-record">{t('purchases.intakes.record')}</EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          </>
        )}
      </EuiFlexGroup>
      <EuiSpacer size="m" />
      {list.error && intakes.length > 0 && (
        <><EuiCallOut size="s" color="warning" iconType="warning" title={errorText(list.error, 'purchases.intakes.load_failed')} data-test-subj="intake-stale" /><EuiSpacer size="s" /></>
      )}
      <div data-test-subj="intake-table">
        <DataTable
          tableId="purchases-intakes"
          loading={list.loading && !list.loaded}
          error={list.error && intakes.length === 0 ? errorText(list.error, 'purchases.intakes.load_failed') : undefined}
          onRetry={list.reload}
          items={intakes}
          columns={columns}
          rowHeader="id"
          caption={t('purchases.intakes.caption')}
          searchProps={{ placeholder: t('purchases.intakes.search') }}
          noItemsMessage={t('purchases.intakes.empty')}
          rowProps={(item) => ({ 'data-test-subj': `intake-row-${item.id}` })}
        />
      </div>
      {open && (
        <IntakeFlyout key={open.id} intake={open} user={user} onClose={() => setOpenId(null)}
          onChanged={(data) => {
            if (data?.id) setExtra({ id: data.id, data, fetched: Date.now() })
            list.reload()
          }} />
      )}
    </>
  )
}
