import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Input, Loader, NativeSelect, Textarea, TextInput } from '@mantine/core'
import { apiFetch, describeError } from '../../lib/api'
import { millTimeNow, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { ConfirmationNotice, CustomerPicker, DateField, DecimalInput, ErrorAlert, FormDrawer, WarningList, notify, useConfirmation } from '../../ui'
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

// The four stock operations of the deposit, one drawer each:
//   withdrawal  a customer takes oil from a tank; a date past the SIAN term needs a reason; the
//               time is optional (without it a past day is dated at its end)
//   transfer    oil of one owner from a tank to another, with the confirmation of its warnings
//               (409 confirmation_required -> acknowledge; only the armed button confirms)
//   loss        a real loss (policy stock_adjustment_roles)
//   opening     the opening balance of a tank (same policy), with the category the register had
//               for it (none said: "in attesa di classificazione")
// The withdrawal, the transfer and the loss take their real date (sent as `occurred_on` when it
// is not today). Every write has its Idempotency-Key; none has an undo (a movement is reversed).
// Props: { kind, tanks? (loaded here when absent), customer? ({ id, customer_number }: a
// withdrawal for this customer, fixed), balances? ([{ tank_id, balance_kg }] of that customer),
// onClose, onSaved(answer) }.
const ENDPOINTS = Object.freeze({
  withdrawal: '/stock/withdrawals/',
  transfer: '/stock/transfers/',
  loss: '/stock/losses/',
  opening: '/stock/opening-balances/',
})
const MILL = 'mill'
// the categories of an opening balance ('' : not said, the server keeps it "in attesa")
const OPENING_CATEGORIES = Object.freeze(['', 'evo', 'virgin', 'lampante'])

// the owners a tank holds oil of, as select options ("C0007 · 500,00 kg", "Frantoio · 3,78 kg")
function ownerOptions(tank, t) {
  return (tank?.owners || []).map((owner) => ({
    value: owner.customer_id == null ? MILL : String(owner.customer_id),
    label: `${ownerLabel(owner, t)} · ${kgText(owner.kg)}`,
  }))
}

const ownerOf = (tank, owner) => (tank?.owners || []).find((line) => (line.customer_id == null ? MILL : String(line.customer_id)) === owner) ?? null
// a choice not made yet: an option the user cannot pick back
const unchosen = (value, label) => (value ? [] : [{ value: '', label, disabled: true }])

export default function StockOperationFlyout({ kind, tanks: givenTanks, customer = null, balances = null, onClose, onSaved }) {
  const { t } = useTranslation()
  const loaded = useStockTanks({ enabled: !givenTanks })
  const allTanks = givenTanks ?? loaded.tanks
  const activeTanks = useMemo(() => allTanks.filter((tank) => !tank.retired_at), [allTanks])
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
    category: '',
    date: today,
    time: '',
    doc: '',
    notes: '',
    reason: '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [confirmWarnings, setConfirmWarnings] = useState(null)
  const confirmation = useConfirmation(confirmWarnings)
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
  // the server's rule for every stock reason: 10 to 200 characters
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
      ...(form.category ? { category: form.category } : {}),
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
      notify.success(t(`stock.${kind}.saved`, { kg: kgText(payload.kg), balance: kgText(answer?.balance_kg) }), info || undefined)
      onSaved?.(answer)
      onClose()
    } catch (failure) {
      keys.current.settle(failure)
      if (failure?.code === 'confirmation_required') confirmation.ask(() => setConfirmWarnings(failure.data?.warnings || []))
      else setError({ code: failure?.code || 'request', message: stockErrorText(t, failure, `stock.${kind}.failed`) })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const tankSelect = (field, list, value, onChange, label, extraError) => (
    <NativeSelect
      label={label}
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
      data={[...unchosen(value, t('stock.form.choose')), ...list.map((item) => {
        const balance = kind === 'withdrawal' ? balanceIn(item.id) ?? (form.customerId ? ownerOf(item, form.customerId) : null) : null
        const parts = [tankLabel(item), item.name]
        if (balance) parts.push(t('stock.form.customer_balance', { kg: kgText(balance.balance_kg ?? balance.kg) }))
        if (item.retired_at) parts.push(t('stock.form.retired'))
        return { value: String(item.id), label: parts.filter(Boolean).join(' · ') }
      })]}
      rightSection={!givenTanks && loaded.loading ? <Loader size="xs" /> : undefined}
      error={extraError ?? (submitted && !value ? t('stock.form.tank_required') : null)}
      disabled={busy}
      data-test-subj={subj(field)}
    />
  )

  const available = kind === 'withdrawal'
    ? (balanceIn(form.tankId)?.balance_kg ?? ownerOf(tank, form.customerId)?.kg ?? null)
    : kind === 'transfer' || kind === 'loss' ? ownerOf(tank, form.owner)?.kg ?? null : null
  const customerError = submitted && !form.customerId ? t('stock.form.customer_required') : null

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={subj('cancel')}>{t('stock.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" onClick={submit} loading={busy} disabled={Boolean(confirmWarnings) && !confirmation.armed} data-test-subj={subj('save')}>
          {confirmWarnings ? t('stock.form.save_confirm') : t(`stock.${kind}.save`)}
        </Button>
      </OnlineOnly>
    </Group>
  )

  return (
    // with a confirmation asked, Enter shows it: only the footer's button confirms
    <FormDrawer title={t(`stock.${kind}.title`)} size="sm" onClose={onClose} onSubmit={(event) => (confirmWarnings ? confirmation.reveal() : submit(event))}
      busy={busy} footer={footer} data-test-subj={subj('flyout')}>
      {kind === 'withdrawal' && (customer ? (
        <TextInput label={t('stock.form.customer')} readOnly value={customer.customer_number || String(customer.id)} data-test-subj={subj('customer')} />
      ) : (
        <CustomerPicker label={t('stock.form.customer')} value={form.customerId} onChange={(value) => set('customerId')(String(value || ''))}
          disabled={busy} error={customerError} data-test-subj={subj('customer')} />
      ))}
      {kind === 'opening' && (
        <>
          <Input.Wrapper label={t('stock.form.owner')}>
            <Button.Group role="group" aria-label={t('stock.form.owner')} data-test-subj={subj('owner')}>
              {[[MILL, t('stock.mill'), 'owner-mill'], ['customer', t('stock.form.owner_customer'), 'owner-customer']].map(([value, text, field]) => (
                <Button
                  key={value}
                  flex={1}
                  variant={form.ownerKind === value ? 'light' : 'default'}
                  aria-pressed={form.ownerKind === value}
                  onClick={() => set('ownerKind')(value)}
                  disabled={busy}
                  data-test-subj={subj(field)}
                >
                  {text}
                </Button>
              ))}
            </Button.Group>
          </Input.Wrapper>
          {form.ownerKind === 'customer' && (
            <CustomerPicker label={t('stock.form.customer')} value={form.customerId} onChange={(value) => set('customerId')(String(value || ''))}
              disabled={busy} error={customerError} data-test-subj={subj('customer')} />
          )}
        </>
      )}
      {kind === 'transfer'
        ? tankSelect('from', allTanks, form.tankId, set('tankId'), t('stock.transfer.from'))
        : tankSelect('tank', sourceTanks, form.tankId, set('tankId'), t('stock.form.tank'))}
      {(kind === 'transfer' || kind === 'loss') && (
        <NativeSelect
          label={t('stock.form.owner')}
          value={form.owner}
          onChange={(event) => set('owner')(event.currentTarget.value)}
          data={[...unchosen(form.owner, t('stock.form.choose')), ...ownerOptions(tank, t)]}
          description={tank && ownerOptions(tank, t).length === 0 ? t('stock.form.tank_empty') : undefined}
          error={submitted && !form.owner ? t('stock.form.owner_required') : null}
          disabled={busy || !tank}
          data-test-subj={subj('owner')}
        />
      )}
      {kind === 'transfer' && tankSelect('to', activeTanks.filter((item) => String(item.id) !== form.tankId), form.toTankId, set('toTankId'), t('stock.transfer.to'),
        sameTank ? t('stock.errors.same_tank') : undefined)}
      <DecimalInput
        label={t('stock.form.kg')}
        unit="kg"
        value={form.kg}
        onChange={set('kg')}
        description={available != null ? t('stock.form.available', { kg: kgText(available) }) : undefined}
        error={submitted && !kg ? t('stock.form.kg_invalid') : null}
        disabled={busy}
        data-test-subj={subj('kg')}
      />
      {kind === 'opening' && (
        <DecimalInput
          label={t('stock.opening.liters')}
          unit="L"
          value={form.liters}
          onChange={set('liters')}
          description={t('stock.opening.liters_help')}
          error={form.liters.trim() !== '' && !liters ? t('stock.form.liters_invalid') : null}
          disabled={busy}
          data-test-subj={subj('liters')}
        />
      )}
      {kind === 'opening' && (
        <NativeSelect
          label={t('stock.opening.category')}
          description={t('stock.opening.category_help')}
          value={form.category}
          onChange={(event) => set('category')(event.currentTarget.value)}
          data={OPENING_CATEGORIES.map((value) => ({ value, label: t(`quality.categories.${value || 'pending'}`) }))}
          disabled={busy}
          data-test-subj={subj('category')}
        />
      )}
      {dated && (
        <DateField
          label={kind === 'withdrawal' ? t('stock.withdrawal.date') : t('stock.form.date')}
          max={today}
          value={form.date}
          onChange={set('date')}
          description={kind === 'withdrawal'
            ? (late ? t('stock.withdrawal.late_help', { days: term }) : undefined)
            : (late ? t('stock.form.late_help', { days: term }) : t('stock.form.date_help'))}
          error={futureDate ? t('stock.errors.invalid_date') : !form.date ? t('stock.withdrawal.date_required') : null}
          disabled={busy}
          data-test-subj={subj('date')}
        />
      )}
      {kind === 'withdrawal' && (
        <>
          <TextInput
            type="time"
            label={t('stock.withdrawal.time')}
            value={form.time}
            onChange={(event) => set('time')(event.currentTarget.value)}
            description={t('stock.withdrawal.time_help')}
            error={timeInvalid ? t('stock.withdrawal.time_invalid') : futureTime ? t('stock.withdrawal.time_future') : null}
            disabled={busy}
            data-test-subj={subj('time')}
          />
          <TextInput label={t('stock.withdrawal.doc')} description={t('stock.withdrawal.doc_help')} maxLength={60} value={form.doc}
            onChange={(event) => set('doc')(event.currentTarget.value)} disabled={busy} data-test-subj={subj('doc')} />
          <TextInput label={t('stock.form.notes')} description={t('stock.no_personal_data')} maxLength={200} value={form.notes}
            onChange={(event) => set('notes')(event.currentTarget.value)} disabled={busy} data-test-subj={subj('notes')} />
        </>
      )}
      {needsReason && (
        <Textarea
          label={late ? t('stock.withdrawal.late_reason') : t('stock.form.reason')}
          description={t('stock.no_personal_data')}
          autosize
          minRows={2}
          maxLength={REASON_MAX}
          value={form.reason}
          onChange={(event) => set('reason')(event.currentTarget.value)}
          error={submitted && !reasonOk ? t('stock.form.reason_length', { min: REASON_MIN, max: REASON_MAX }) : null}
          disabled={busy}
          data-test-subj={subj('reason')}
        />
      )}
      {!givenTanks && loaded.error && (
        <ErrorAlert error={describeError(loaded.error, t('stock.form.tanks_failed'))} data-test-subj={subj('tanks-error')} />
      )}
      {confirmWarnings && (
        <ConfirmationNotice confirmation={confirmation} data-test-subj={subj('confirmation')}>
          <WarningList warnings={confirmWarnings} textOf={(warning) => warningText(t, warning)} title={t('stock.form.confirm_title')}
            testSubj={subj('warnings')} itemTestSubj={subj('warning')} />
        </ConfirmationNotice>
      )}
      {error && <ErrorAlert error={error.message} data-test-subj={subj('error')} data-code={error.code} />}
    </FormDrawer>
  )
}
