import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiButtonGroup,
  EuiCallOut,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { apiFetch, describeError } from '../../lib/api'
import { millTimeNow, millToday } from '../../lib/format'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import {
  REASON_MAX,
  REASON_MIN,
  acknowledgeCodes,
  attemptKeys,
  isLateDate,
  kgText,
  ownerLabel,
  parseKg,
  reasonValid,
  stockErrorText,
  tankLabel,
  warningText,
} from './stockFormat'
import useStockTanks from './useStockTanks'
import useSianTerm from './useSianTerm'

// The four stock operations of the deposit (docs/specs/amministrazione-sian-pacchetti.md §4.3
// "Ritiri e altri movimenti dal deposito", §4.4), one flyout each:
//   withdrawal  a customer takes oil from a tank (T6): POST /stock/withdrawals/ (STAFF); a date
//               more than 6 days back needs a reason (`late_reason_required`); the time is
//               optional (occurred_at "YYYY-MM-DDTHH:MM", the mill's time; without it a past
//               day is dated at its end)
//   transfer    oil of one owner from a tank to another: POST /stock/transfers/ (STAFF), with
//               the confirmation of its warnings (409 confirmation_required -> acknowledge)
//   loss        a real loss (TP1): POST /stock/losses/ (policy stock_adjustment_roles)
//   The withdrawal, the transfer and the loss take their real date (`stock-<kind>-date`, domain
//   review B4; sent as `occurred_on` when it is not today); late past the SIAN term of the stock
//   policy (`sian_reg_days`, B3; 6 days without it).
//   opening     the opening balance of a tank: POST /stock/opening-balances/ (same policy)
// Subjects `stock-<kind>-*`. Every write has its Idempotency-Key; none has an undo (a movement
// is reversed, §4.5). Props: { kind, tanks? (the staff's tanks; loaded here when absent),
// customer? ({ id, customer_number }: a withdrawal for this customer, fixed), balances?
// (statement tanks [{ tank_id, balance_kg }] of that customer), onClose, onSaved(answer) }.
const ENDPOINTS = Object.freeze({
  withdrawal: '/stock/withdrawals/',
  transfer: '/stock/transfers/',
  loss: '/stock/losses/',
  opening: '/stock/opening-balances/',
})
const MILL = 'mill'

// the owners a tank holds oil of, as select options ("C0007 · 500,00 kg", "Frantoio · 3,78 kg")
function ownerOptions(tank, t) {
  return (tank?.owners || []).map((owner) => ({
    value: owner.customer_id == null ? MILL : String(owner.customer_id),
    text: `${ownerLabel(owner, t)} · ${kgText(owner.kg)}`,
  }))
}

const ownerOf = (tank, owner) => (tank?.owners || []).find((line) => (line.customer_id == null ? MILL : String(line.customer_id)) === owner) ?? null

export default function StockOperationFlyout({ kind, tanks: givenTanks, customer = null, balances = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const { addToast } = useNotificationContext()
  const { touch } = useLayoutMode()
  const loaded = useStockTanks({ enabled: !givenTanks })
  const allTanks = givenTanks ?? loaded.tanks
  const activeTanks = useMemo(() => allTanks.filter((tank) => !tank.retired_at), [allTanks])
  const target = touch ? TOUCH_TARGET : undefined
  const subj = (field) => `stock-${kind}-${field}`
  const today = millToday()
  const term = useSianTerm()
  const dated = kind === 'withdrawal' || kind === 'transfer' || kind === 'loss'

  const balanceIn = (tankId) => balances?.find((line) => String(line.tank_id) === String(tankId)) ?? null
  const singleBalance = balances?.filter((line) => Number(line.balance_kg) > 0) ?? []
  const [form, setForm] = useState(() => ({
    customerId: customer?.id ? String(customer.id) : '',
    tankId: kind === 'withdrawal' && singleBalance.length === 1 ? String(singleBalance[0].tank_id) : '',
    toTankId: '',
    owner: '',
    ownerKind: MILL,
    kg: '',
    liters: '',
    date: today,
    time: '',
    doc: '',
    notes: '',
    reason: '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirmWarnings, setConfirmWarnings] = useState(null)
  const [submitted, setSubmitted] = useState(false)
  const busyRef = useRef(false)
  const keys = useRef(attemptKeys())

  const set = (key) => (value) => {
    setForm((previous) => ({ ...previous, [key]: value, ...(key === 'tankId' ? { owner: '' } : {}) }))
    setError(null)
    setConfirmWarnings(null)
  }

  // --- the fields of each kind ---
  const sourceTanks = kind === 'opening' ? activeTanks : allTanks // a retired tank is still emptied
  const tank = allTanks.find((item) => String(item.id) === form.tankId) ?? null
  const kg = parseKg(form.kg)
  const liters = form.liters.trim() === '' ? null : parseKg(form.liters)
  const late = dated && isLateDate(form.date, today, term)
  const futureDate = dated && form.date > today
  const timeInvalid = kind === 'withdrawal' && form.time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(form.time)
  // today's time is never later than now (the server refuses a future moment)
  const futureTime = kind === 'withdrawal' && !timeInvalid && form.time !== '' && form.date === today && form.time > millTimeNow()
  const needsReason = kind === 'transfer' || kind === 'loss' || kind === 'opening' || late
  // the server's rule for every stock reason (services.stock.clean_reason): 10 to 200 characters
  const reasonOk = reasonValid(form.reason)
  const ownerChosen = kind === 'opening' ? (form.ownerKind === MILL || Boolean(form.customerId)) : kind === 'withdrawal' ? Boolean(form.customerId) : Boolean(form.owner)
  const sameTank = kind === 'transfer' && form.tankId && form.tankId === form.toTankId
  const valid = Boolean(tank) && Boolean(kg) && ownerChosen && (!needsReason || reasonOk)
    && (kind !== 'transfer' || (form.toTankId && !sameTank)) && (kind !== 'opening' || form.liters.trim() === '' || liters)
    && (kind !== 'withdrawal' || (Boolean(form.date) && !futureDate && !timeInvalid && !futureTime))
    && (!dated || kind === 'withdrawal' || (Boolean(form.date) && !futureDate))

  const body = () => {
    const customerId = (value) => (value === MILL || value === '' ? null : Number(value))
    if (kind === 'withdrawal') {
      return {
        customer_id: Number(form.customerId),
        tank_id: Number(form.tankId),
        kg,
        occurred_at: form.time ? `${form.date}T${form.time}` : form.date,
        ...(form.doc.trim() ? { document_ref: form.doc.trim() } : {}),
        ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
        ...(late ? { reason: form.reason.trim() } : {}),
      }
    }
    if (kind === 'transfer') {
      return {
        from_tank_id: Number(form.tankId),
        to_tank_id: Number(form.toTankId),
        customer_id: customerId(form.owner),
        kg,
        reason: form.reason.trim(),
        ...(form.date && form.date !== today ? { occurred_on: form.date } : {}),
        ...(confirmWarnings ? { acknowledge: acknowledgeCodes(confirmWarnings) } : {}),
      }
    }
    if (kind === 'loss') {
      return {
        tank_id: Number(form.tankId), customer_id: customerId(form.owner), kg, reason: form.reason.trim(),
        ...(form.date && form.date !== today ? { occurred_on: form.date } : {}),
      }
    }
    return {
      tank_id: Number(form.tankId),
      customer_id: form.ownerKind === MILL ? null : Number(form.customerId),
      kg,
      ...(liters ? { liters } : {}),
      reason: form.reason.trim(),
    }
  }

  const submit = async (event) => {
    event?.preventDefault?.()
    setSubmitted(true)
    if (busyRef.current || !valid) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const payload = body()
    try {
      const answer = await apiFetch(ENDPOINTS[kind], { method: 'POST', body: payload, idempotencyKey: keys.current.keyFor(payload) })
      keys.current.settle()
      const info = (answer?.warnings || []).map((warning) => warningText(t, warning)).join(' · ')
      addToast({
        title: t(`stock.${kind}.saved`, { kg: kgText(payload.kg), balance: kgText(answer?.balance_kg) }),
        text: info || undefined,
        color: 'success',
      })
      onSaved?.(answer)
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      if (failure?.code === 'confirmation_required') setConfirmWarnings(failure.data?.warnings || [])
      else setError({ code: failure?.code || 'request', message: stockErrorText(t, failure, `stock.${kind}.failed`) })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const tankSelect = (field, list, value, onChange, label, extra = {}) => (
    <EuiFormRow label={label} fullWidth isInvalid={submitted && !value} error={submitted && !value ? t('stock.form.tank_required') : undefined} {...extra}>
      <EuiSelect
        fullWidth
        hasNoInitialSelection={!value}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        options={list.map((item) => {
          const balance = kind === 'withdrawal' ? balanceIn(item.id) ?? (form.customerId ? ownerOf(item, form.customerId) : null) : null
          const parts = [tankLabel(item), item.name]
          if (balance) parts.push(t('stock.form.customer_balance', { kg: kgText(balance.balance_kg ?? balance.kg) }))
          if (item.retired_at) parts.push(t('stock.form.retired'))
          return { value: String(item.id), text: parts.filter(Boolean).join(' · ') }
        })}
        isLoading={!givenTanks && loaded.loading}
        disabled={busy}
        data-test-subj={subj(field)}
      />
    </EuiFormRow>
  )

  const ownerSelect = (
    <EuiFormRow
      label={t('stock.form.owner')}
      fullWidth
      isInvalid={submitted && !form.owner}
      error={submitted && !form.owner ? t('stock.form.owner_required') : undefined}
      helpText={tank && ownerOptions(tank, t).length === 0 ? t('stock.form.tank_empty') : undefined}
    >
      <EuiSelect
        fullWidth
        hasNoInitialSelection={!form.owner}
        value={form.owner}
        onChange={(event) => set('owner')(event.target.value)}
        options={ownerOptions(tank, t)}
        disabled={busy || !tank}
        data-test-subj={subj('owner')}
      />
    </EuiFormRow>
  )

  const available = kind === 'withdrawal'
    ? (balanceIn(form.tankId)?.balance_kg ?? ownerOf(tank, form.customerId)?.kg ?? null)
    : kind === 'transfer' || kind === 'loss' ? ownerOf(tank, form.owner)?.kg ?? null : null

  return (
    <EuiFlyout onClose={onClose} size="s" ownFocus aria-labelledby={`${subj('title')}`} data-test-subj={subj('flyout')}>
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id={subj('title')}>{t(`stock.${kind}.title`)}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        <EuiForm component="form" id={subj('form')} onSubmit={submit} noValidate>
          {kind === 'withdrawal' && (
            <EuiFormRow
              label={t('stock.form.customer')}
              fullWidth
              isInvalid={submitted && !form.customerId}
              error={submitted && !form.customerId ? t('stock.form.customer_required') : undefined}
            >
              {customer ? (
                <EuiFieldText fullWidth readOnly value={customer.customer_number || String(customer.id)} data-test-subj={subj('customer')} />
              ) : (
                <CustomerComboBox value={form.customerId} onChange={(value) => set('customerId')(String(value || ''))} isDisabled={busy} data-test-subj={subj('customer')} />
              )}
            </EuiFormRow>
          )}
          {kind === 'opening' && (
            <>
              <EuiFormRow label={t('stock.form.owner')} fullWidth>
                <EuiButtonGroup
                  legend={t('stock.form.owner')}
                  isFullWidth
                  buttonSize={touch ? 'm' : 'compressed'}
                  idSelected={form.ownerKind}
                  onChange={(id) => set('ownerKind')(id)}
                  isDisabled={busy}
                  css={touch ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
                  data-test-subj={subj('owner')}
                  options={[
                    { id: MILL, label: t('stock.mill'), 'data-test-subj': subj('owner-mill') },
                    { id: 'customer', label: t('stock.form.owner_customer'), 'data-test-subj': subj('owner-customer') },
                  ]}
                />
              </EuiFormRow>
              {form.ownerKind === 'customer' && (
                <EuiFormRow
                  label={t('stock.form.customer')}
                  fullWidth
                  isInvalid={submitted && !form.customerId}
                  error={submitted && !form.customerId ? t('stock.form.customer_required') : undefined}
                >
                  <CustomerComboBox value={form.customerId} onChange={(value) => set('customerId')(String(value || ''))} isDisabled={busy} data-test-subj={subj('customer')} />
                </EuiFormRow>
              )}
            </>
          )}
          {kind === 'transfer'
            ? tankSelect('from', allTanks, form.tankId, set('tankId'), t('stock.transfer.from'))
            : tankSelect('tank', sourceTanks, form.tankId, set('tankId'), t('stock.form.tank'))}
          {(kind === 'transfer' || kind === 'loss') && ownerSelect}
          {kind === 'transfer' && tankSelect('to', activeTanks.filter((item) => String(item.id) !== form.tankId), form.toTankId, set('toTankId'), t('stock.transfer.to'), {
            isInvalid: (submitted && !form.toTankId) || Boolean(sameTank),
            error: sameTank ? t('stock.errors.same_tank') : submitted && !form.toTankId ? t('stock.form.tank_required') : undefined,
          })}
          <EuiFormRow
            label={t('stock.form.kg')}
            fullWidth
            isInvalid={submitted && !kg}
            error={submitted && !kg ? t('stock.form.kg_invalid') : undefined}
            helpText={available != null ? t('stock.form.available', { kg: kgText(available) }) : undefined}
          >
            <EuiFieldNumber
              fullWidth
              min={0.01}
              step={0.01}
              inputMode="decimal"
              append="kg"
              value={form.kg}
              isInvalid={submitted && !kg}
              onChange={(event) => set('kg')(event.target.value)}
              disabled={busy}
              data-test-subj={subj('kg')}
            />
          </EuiFormRow>
          {kind === 'opening' && (
            <EuiFormRow
              label={t('stock.opening.liters')}
              fullWidth
              isInvalid={form.liters.trim() !== '' && !liters}
              error={form.liters.trim() !== '' && !liters ? t('stock.form.liters_invalid') : undefined}
              helpText={t('stock.opening.liters_help')}
            >
              <EuiFieldNumber fullWidth min={0.01} step={0.01} inputMode="decimal" append="L" value={form.liters}
                onChange={(event) => set('liters')(event.target.value)} disabled={busy} data-test-subj={subj('liters')} />
            </EuiFormRow>
          )}
          {kind === 'withdrawal' && (
            <>
              <EuiFormRow
                label={t('stock.withdrawal.date')}
                fullWidth
                isInvalid={!form.date || futureDate}
                error={futureDate ? t('stock.errors.invalid_date') : !form.date ? t('stock.withdrawal.date_required') : undefined}
                helpText={late ? t('stock.withdrawal.late_help', { days: term }) : undefined}
              >
                <EuiFieldText fullWidth type="date" max={today} value={form.date} onChange={(event) => set('date')(event.target.value)} disabled={busy} data-test-subj={subj('date')} />
              </EuiFormRow>
              <EuiFormRow
                label={t('stock.withdrawal.time')}
                fullWidth
                isInvalid={timeInvalid || futureTime}
                error={timeInvalid ? t('stock.withdrawal.time_invalid') : futureTime ? t('stock.withdrawal.time_future') : undefined}
                helpText={t('stock.withdrawal.time_help')}
              >
                <EuiFieldText fullWidth type="time" value={form.time} onChange={(event) => set('time')(event.target.value)} disabled={busy} data-test-subj={subj('time')} />
              </EuiFormRow>
              <EuiFormRow label={t('stock.withdrawal.doc')} fullWidth helpText={t('stock.withdrawal.doc_help')}>
                <EuiFieldText fullWidth maxLength={60} value={form.doc} onChange={(event) => set('doc')(event.target.value)} disabled={busy} data-test-subj={subj('doc')} />
              </EuiFormRow>
              <EuiFormRow label={t('stock.form.notes')} fullWidth helpText={t('stock.no_personal_data')}>
                <EuiFieldText fullWidth maxLength={200} value={form.notes} onChange={(event) => set('notes')(event.target.value)} disabled={busy} data-test-subj={subj('notes')} />
              </EuiFormRow>
            </>
          )}
          {(kind === 'transfer' || kind === 'loss') && (
            <EuiFormRow
              label={t('stock.form.date')}
              fullWidth
              isInvalid={!form.date || futureDate}
              error={futureDate ? t('stock.errors.invalid_date') : !form.date ? t('stock.withdrawal.date_required') : undefined}
              helpText={late ? t('stock.form.late_help', { days: term }) : t('stock.form.date_help')}
            >
              <EuiFieldText fullWidth type="date" max={today} value={form.date} onChange={(event) => set('date')(event.target.value)} disabled={busy} data-test-subj={subj('date')} />
            </EuiFormRow>
          )}
          {needsReason && (
            <EuiFormRow
              label={late ? t('stock.withdrawal.late_reason') : t('stock.form.reason')}
              fullWidth
              isInvalid={submitted && !reasonOk}
              error={submitted && !reasonOk ? t('stock.form.reason_length', { min: REASON_MIN, max: REASON_MAX }) : undefined}
              helpText={t('stock.no_personal_data')}
            >
              <EuiTextArea fullWidth rows={2} maxLength={REASON_MAX} value={form.reason} isInvalid={submitted && !reasonOk}
                onChange={(event) => set('reason')(event.target.value)} disabled={busy} data-test-subj={subj('reason')} />
            </EuiFormRow>
          )}
          {!givenTanks && loaded.error && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="danger" iconType="error" title={describeError(loaded.error, t('stock.form.tanks_failed'))} data-test-subj={subj('tanks-error')} />
            </>
          )}
          {confirmWarnings && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="warning" iconType="warning" title={t('stock.form.confirm_title')} data-test-subj={subj('warnings')}>
                <ul>
                  {confirmWarnings.map((warning, index) => (
                    <li key={`${warning.code}-${index}`} data-test-subj={subj(`warning-${warning.code}`)}>{warningText(t, warning)}</li>
                  ))}
                </ul>
              </EuiCallOut>
            </>
          )}
          {error && (
            <>
              <EuiSpacer size="s" />
              <EuiCallOut size="s" color="danger" iconType="error" title={error.message} data-test-subj={subj('error')} data-code={error.code} />
            </>
          )}
        </EuiForm>
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj={subj('cancel')}>{t('stock.cancel')}</EuiButtonEmpty>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <OnlineOnly>
              <EuiButton type="submit" form={subj('form')} fill isLoading={busy} isDisabled={busy} css={target} data-test-subj={subj('save')}>
                {confirmWarnings ? t('stock.form.save_confirm') : t(`stock.${kind}.save`)}
              </EuiButton>
            </OnlineOnly>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
