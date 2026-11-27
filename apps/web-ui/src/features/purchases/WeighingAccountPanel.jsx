import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonGroup,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiHorizontalRule,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { useNotificationContext } from '../../notifications/NotificationProvider'
import OnlineOnly from '../../offline/OnlineOnly'
import { WarningsCallout } from './PurchaseModals'
import { errorText, loadWeighingChecks, paths, setWeighingAccount } from './purchasesApi'
import { momentInput, momentText } from './purchasesModel'
import useWrite from './useWrite'

const TRADER_CODES = new Set(['trader_time_missing', 'olive_trader_delivery_late'])

// The account of a delivery on the weighing's flyout (WH-P, H0-2/H0-3): third party (the
// customer's olives, milled for them) or own (`weighing-account`, `weighing-account-own`,
// `weighing-account-third_party`): the mill buys them, and the validation records their intake.
// The account is chosen before the validation and outside a partita (409 weighing_validated,
// weighing_in_partita); for an olive trader the time of its first acquisition from the growers
// (`weighing-trader-time`: the six hours of DM MASAF 18/9/2024), always shown for a supplier who
// is an olive trader (`customer.is_olive_trader`), and when the checks name a trader or a time is
// there (a backend that does not send the flag yet). `weighing-account-save` (purchases.write); the checks
// (`weighing-checks`: olive_trader_delivery_late, trader_time_missing) are read on opening, for
// either account. For a member's weighing of the cooperative the checks also say, read only, what the
// validation will make of it (`weighing-member-delivery`: a contribution with its A1 or a service, T0A/T0B; WH-C, the
// domain review's condition on the choice made only through the API). Contract: { weighing, user, onChanged }; null
// for who cannot write the account
// or a weighing still on this device.
export default function WeighingAccountPanel({ weighing, user, onChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const { addToast } = useNotificationContext()
  const target = touch ? TOUCH_TARGET : undefined
  const allowed = can(user, 'purchases.write') && Boolean(weighing?.id) && !weighing?.provisional
  const write = useWrite()
  const [account, setAccount] = useState(weighing?.account || 'third_party')
  const [traderTime, setTraderTime] = useState(momentInput(weighing?.trader_acquired_at))
  const [checks, setChecks] = useState(null)
  // WH-C: what the validation will make of a member's weighing (contribution A1 or service T0A/T0B), read only
  const [delivery, setDelivery] = useState(null)
  const [error, setError] = useState(null)
  const controller = useRef(null)
  const editable = allowed && !weighing.is_validated && !weighing.queue_ticket_id
  const current = weighing?.account || 'third_party'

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

  // the server's account and time, when the weighing comes back newer
  useEffect(() => {
    setAccount(weighing?.account || 'third_party')
    setTraderTime(momentInput(weighing?.trader_acquired_at))
  }, [weighing?.account, weighing?.trader_acquired_at])

  if (!allowed) return null
  const warnings = Array.isArray(checks) ? checks : []
  const oliveTrader = weighing.customer?.is_olive_trader === true
  const trader = oliveTrader || Boolean(weighing.trader_acquired_at) || warnings.some((warning) => TRADER_CODES.has(warning.code))
  const original = momentInput(weighing.trader_acquired_at)
  const changed = account !== current || (trader && traderTime !== original)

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
    addToast({ title: t(result.data?.account === 'own' ? 'purchases.weighing.saved_own' : 'purchases.weighing.saved_third_party', { id: weighing.id }), color: 'success' })
    onChanged?.(result.data)
  }

  return (
    <div data-test-subj="weighing-account-panel">
      <EuiHorizontalRule margin="m" />
      <EuiFlexGroup gutterSize="s" alignItems="center" responsive={false} wrap>
        <EuiFlexItem grow={false}><EuiTitle size="xs"><h3>{t('purchases.weighing.title')}</h3></EuiTitle></EuiFlexItem>
        <EuiFlexItem grow={false}>
          <EuiBadge color={current === 'own' ? 'accent' : 'hollow'} data-test-subj="weighing-account-badge" data-account={current}>
            {t(`purchases.account.${current}`)}
          </EuiBadge>
        </EuiFlexItem>
      </EuiFlexGroup>
      <EuiSpacer size="s" />
      {editable ? (
        <>
          <EuiFormRow fullWidth label={t('purchases.weighing.account')} helpText={t('purchases.weighing.account_help')}>
            <EuiButtonGroup legend={t('purchases.weighing.account')} isFullWidth buttonSize={touch ? 'm' : 's'} idSelected={account}
              onChange={(id) => { setAccount(id); setError(null) }} data-test-subj="weighing-account"
              css={touch ? { '.euiButtonGroupButton': TOUCH_TARGET } : undefined}
              options={['third_party', 'own'].map((id) => ({ id, label: t(`purchases.account.${id}`), 'data-test-subj': `weighing-account-${id}` }))} />
          </EuiFormRow>
          {trader && (
            <EuiFormRow label={t('purchases.weighing.trader_time')} helpText={t('purchases.weighing.trader_help')}>
              <EuiFieldText type="datetime-local" value={traderTime} onChange={(event) => setTraderTime(event.target.value)} data-test-subj="weighing-trader-time" />
            </EuiFormRow>
          )}
          <EuiSpacer size="s" />
          <OnlineOnly>
            <EuiButton size={touch ? 'm' : 's'} fill isLoading={write.busy} isDisabled={!changed} onClick={save} css={target} data-test-subj="weighing-account-save">
              {t('purchases.weighing.save')}
            </EuiButton>
          </OnlineOnly>
        </>
      ) : (
        <EuiText size="xs" color="subdued">
          <p data-test-subj="weighing-account-locked">
            {weighing.is_validated ? t('purchases.weighing.locked_validated') : t('purchases.weighing.locked_partita')}
            {weighing.trader_acquired_at ? ` · ${t('purchases.weighing.trader_at', { time: momentText(weighing.trader_acquired_at) })}`
              : oliveTrader ? ` · ${t('purchases.weighing.trader_at_missing')}` : ''}
          </p>
        </EuiText>
      )}
      {delivery && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut size="s" color={delivery.mode === 'service' ? 'primary' : 'accent'} iconType="iInCircle"
            title={t(`purchases.weighing.member_delivery_${delivery.mode}`, { number: delivery.member_number, sian: delivery.sian })}
            data-test-subj="weighing-member-delivery" data-mode={delivery.mode}>
            <p>{t(`purchases.weighing.member_delivery_source_${delivery.source}`)}{delivery.member_active === false ? ` ${t('purchases.weighing.member_delivery_inactive')}` : ''}</p>
          </EuiCallOut>
        </>
      )}
      {checks?.error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="warning" iconType="warning" title={checks.error} data-test-subj="weighing-checks-error" /></>}
      {warnings.length > 0 && <><EuiSpacer size="s" /><WarningsCallout warnings={warnings} title={t('purchases.weighing.checks')} testSubj="weighing-checks" /></>}
      {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="weighing-account-error" /></>}
    </div>
  )
}
