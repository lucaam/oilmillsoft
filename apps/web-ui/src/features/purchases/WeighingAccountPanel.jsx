import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Divider, Group, Input, Stack, Text, Title } from '@mantine/core'
import { can } from '../../capabilities'
import OnlineOnly from '../../offline/OnlineOnly'
import { DateField, ErrorAlert, Notice, StatusBadge, notify } from '../../ui'
import { setWeighingDelivery } from '../cooperative/cooperativeApi'
import { cooperativeErrorText } from '../cooperative/cooperativeModel'
import { WarningsCallout } from './Warnings'
import { errorText, loadWeighingChecks, paths, setWeighingAccount } from './purchasesApi'
import { momentInput, momentText } from './purchasesModel'
import useWrite from './useWrite'

const TRADER_CODES = new Set(['trader_time_missing', 'olive_trader_delivery_late'])
const ACCOUNTS = Object.freeze(['third_party', 'own'])
// a member's delivery chosen on the weighing: [mode, its subject]
const DELIVERIES = Object.freeze([['contribution', 'weighing-member-delivery-contribution'], ['service', 'weighing-member-delivery-service']])
const deliveryPath = (id) => `/cooperative/weighings/${id}/delivery/`

// The account of a delivery in the weighing's detail, before its validation and outside a partita:
// third party (the customer's olives) or own (the mill buys them, the validation records the intake).
// An olive trader's time of first acquisition is asked (the six hours of DM MASAF 18/9/2024). For a
// member of the cooperative the checks say, read only, what the validation will make of it; third party
// saved on a member's weighing records the service, even when the account does not change.
// { weighing, user, onChanged }; nothing for who cannot write the account or a weighing still on
// this device.
export default function WeighingAccountPanel({ weighing, user, onChanged }) {
  const { t } = useTranslation()
  const allowed = can(user, 'purchases.write') && Boolean(weighing?.id) && !weighing?.provisional
  const write = useWrite()
  const current = weighing?.account || 'third_party'
  const original = momentInput(weighing?.trader_acquired_at)
  const [account, setAccount] = useState(current)
  const [traderTime, setTraderTime] = useState(original)
  const [checks, setChecks] = useState(null)
  const [delivery, setDelivery] = useState(null)
  // the server's account and time, when the weighing comes back newer; after a change of customer
  // (the server clears the previous member's choice) nothing chosen here nor the old checks stay
  const customerId = weighing?.customer?.id ?? null
  const [synced, setSynced] = useState({ customerId, key: `${current}|${original}` })
  if (synced.customerId !== customerId || synced.key !== `${current}|${original}`) {
    if (synced.customerId !== customerId) {
      setChecks(null)
      setDelivery(null)
    }
    setSynced({ customerId, key: `${current}|${original}` })
    setAccount(current)
    setTraderTime(original)
  }
  const [error, setError] = useState(null)
  const controller = useRef(null)
  const editable = allowed && !weighing.is_validated && !weighing.queue_ticket_id

  const loadChecks = useCallback(async () => {
    if (!allowed) return
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    try {
      const data = await loadWeighingChecks(weighing.id, { signal: request.signal })
      if (!request.signal.aborted) {
        setChecks(data?.warnings ?? [])
        setDelivery(data?.member_delivery ?? null)
      }
    } catch (failure) {
      if (failure?.name === 'AbortError' || request.signal.aborted) return
      setChecks({ error: errorText(failure, 'purchases.weighing.checks_failed') })
    }
  }, [allowed, weighing?.id])

  useEffect(() => {
    loadChecks()
    return () => controller.current?.abort()
  }, [loadChecks, weighing?.version])

  if (!allowed) return null
  const warnings = Array.isArray(checks) ? checks : []
  const oliveTrader = weighing.customer?.is_olive_trader === true
  const trader = oliveTrader || Boolean(weighing.trader_acquired_at) || warnings.some((warning) => TRADER_CODES.has(warning.code))
  // a member's delivery that would become a contribution (or a purchase): third party makes it a service
  const asService = Boolean(delivery) && delivery.mode !== 'service' && account === 'third_party'
  const changed = account !== current || (trader && traderTime !== original) || asService

  const save = async () => {
    if (!changed) return
    const body = { account, ...(trader && traderTime !== original ? { trader_acquired_at: traderTime || null } : {}) }
    setError(null)
    const result = await write.run(paths.weighingAccount(weighing.id), body, (idempotencyKey) => setWeighingAccount(weighing.id, body, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(errorText(result.error, 'purchases.weighing.save_failed'))
      return
    }
    setChecks(result.data?.warnings ?? [])
    if (delivery) loadChecks()
    notify.success(t(result.data?.account === 'own' ? 'purchases.weighing.saved_own' : 'purchases.weighing.saved_third_party', { id: weighing.id }))
    onChanged?.(result.data)
  }

  // a member's delivery as a contribution or a service, chosen on this weighing (its account follows)
  const chooseDelivery = async (mode) => {
    setError(null)
    const result = await write.run(deliveryPath(weighing.id), { mode }, (idempotencyKey) => setWeighingDelivery(weighing.id, mode, { idempotencyKey }))
    if (result.skipped) return
    if (!result.ok) {
      setError(cooperativeErrorText(t, result.error, 'purchases.weighing.delivery_failed'))
      return
    }
    notify.success(t(`purchases.weighing.delivery_saved_${mode}`, { id: weighing.id }))
    loadChecks()
    onChanged?.(result.data)
  }

  let lockedText = weighing.is_validated ? t('purchases.weighing.locked_validated') : t('purchases.weighing.locked_partita')
  if (weighing.trader_acquired_at) lockedText += ` · ${t('purchases.weighing.trader_at', { time: momentText(weighing.trader_acquired_at) })}`
  else if (oliveTrader) lockedText += ` · ${t('purchases.weighing.trader_at_missing')}`

  return (
    <Stack gap="sm" data-test-subj="weighing-account-panel">
      <Divider />
      <Group gap="sm" align="center">
        <Title order={3} size="h5">{t('purchases.weighing.title')}</Title>
        <StatusBadge tone={current === 'own' ? 'brand' : 'neutral'} data-test-subj="weighing-account-badge" data-account={current}>
          {t(`purchases.account.${current}`)}
        </StatusBadge>
      </Group>
      {editable ? (
        <>
          <Input.Wrapper label={t('purchases.weighing.account')}
            description={delivery ? t('purchases.weighing.member_account_help') : t('purchases.weighing.account_help')}>
            <Group role="group" gap="xs" aria-label={t('purchases.weighing.account')} mt={4} data-test-subj="weighing-account">
              {ACCOUNTS.map((id) => (
                <Button key={id} variant={account === id ? 'light' : 'default'} aria-pressed={account === id}
                  onClick={() => { setAccount(id); setError(null) }} data-test-subj={`weighing-account-${id}`}>
                  {t(`purchases.account.${id}`)}
                </Button>
              ))}
            </Group>
          </Input.Wrapper>
          {trader && (
            <DateField withTime label={t('purchases.weighing.trader_time')} description={t('purchases.weighing.trader_help')}
              value={traderTime} onChange={setTraderTime} data-test-subj="weighing-trader-time" />
          )}
          <Group>
            <OnlineOnly>
              <Button variant="light" loading={write.busy} disabled={!changed} onClick={save} data-test-subj="weighing-account-save">{t('purchases.weighing.save')}</Button>
            </OnlineOnly>
          </Group>
        </>
      ) : (
        <Text size="xs" c="dimmed" data-test-subj="weighing-account-locked">{lockedText}</Text>
      )}
      {delivery && (
        <Notice tone="info" title={t(`purchases.weighing.member_delivery_${delivery.mode}`, { number: delivery.member_number, sian: delivery.sian })}
          data-test-subj="weighing-member-delivery" data-mode={delivery.mode}>
          {t(`purchases.weighing.member_delivery_source_${delivery.source}`)}{delivery.member_active === false ? ` ${t('purchases.weighing.member_delivery_inactive')}` : ''}
        </Notice>
      )}
      {delivery && editable && (
        <Input.Wrapper label={t('purchases.weighing.member_delivery')} description={t('purchases.weighing.member_delivery_help')}>
          <Group role="group" gap="xs" aria-label={t('purchases.weighing.member_delivery')} mt={4} data-test-subj="weighing-member-delivery-choice">
            {DELIVERIES.map(([mode, subject]) => (
              <OnlineOnly key={mode} showReason={false}>
                <Button variant={delivery.mode === mode ? 'light' : 'default'} aria-pressed={delivery.mode === mode}
                  disabled={write.busy || (delivery.mode === mode && delivery.source === 'chosen')} onClick={() => chooseDelivery(mode)} data-test-subj={subject}>
                  {t(`purchases.weighing.member_delivery_mode_${mode}`)}
                </Button>
              </OnlineOnly>
            ))}
          </Group>
        </Input.Wrapper>
      )}
      <ErrorAlert error={checks?.error} data-test-subj="weighing-checks-error" />
      <WarningsCallout warnings={warnings} title={t('purchases.weighing.checks')} testSubj="weighing-checks" />
      <ErrorAlert error={error} data-test-subj="weighing-account-error" />
    </Stack>
  )
}
