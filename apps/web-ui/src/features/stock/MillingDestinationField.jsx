import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EuiSpacer, EuiText } from '@elastic/eui'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OwnDestinationField from '../purchases/OwnDestinationField'
import DestinationControls from './DestinationControls'
import useStockTanks from './useStockTanks'

// Where the oil of a milling goes when it is completed (docs/specs/amministrazione-sian-
// pacchetti.md §4.3 "Destinazione della molitura", §4.5): T0A, returned at once, or T0B, kept in
// a tank (`stock-destination`, `stock-destination-tank` with code, name and free litres). Owner:
// F6+ADM-2.
// Contract: { ticket, value, onChange(value), user, isInvalid, error }
//   value      { destination: 't0a' | 't0b' | null, tank_id: number | null }; null fields are
//              not sent, and the server applies the batch's previous destination or
//              `default_milling_destination`
//   onChange   with the whole new value
//   isInvalid, error  a refusal of the server about the destination (400 `tank_required`;
//              409 `tank_retired`, `tank_capacity_exceeded`, `stock_negative`,
//              `tank_mixed_origin`), shown on the field instead of the dialog's callout
// Mounted in the board's "Completa" dialog and in "Avanza…" for the partita it completes. It
// shows what the server will apply when nothing is chosen, so it is never silent: the batch's
// previous destination (a reopened milling), else the policy's default (GET
// /admin-policy/stock/). That default is only shown, never reported: the request carries a
// destination only once the operator picks one (as before Phase 2 otherwise; the server applies
// the same default). A failed load (offline) says the default is unknown. It decides its own
// visibility (can(user, 'milling.destination')). No autoFocus: the oil field has the focus (and
// no keyboard opens on the tablet).
export function previousDestination(batch) {
  if (batch?.sian_mode === 't0b' && batch.storage_tank?.id) return { destination: 't0b', tank_id: batch.storage_tank.id }
  if (batch?.sian_mode === 't0a') return { destination: 't0a', tank_id: null }
  return null
}

// WH-P: an own partita (account `own`, no customer) has no T0A or T0B: its oil goes to a tank of
// the mill (features/purchases OwnDestinationField, destination `own`).
export default function MillingDestinationField(props) {
  if (props.ticket?.account === 'own') return <OwnDestinationField {...props} />
  return <ThirdPartyDestinationField {...props} />
}

function ThirdPartyDestinationField({ ticket, value, onChange, user, isInvalid = false, error = null }) {
  const { t } = useTranslation()
  const allowed = can(user, 'milling.destination')
  const { active, loading, error: tanksError } = useStockTanks({ enabled: allowed })
  const [policyFailed, setPolicyFailed] = useState(false)
  const [fallback, setFallback] = useState(null)
  const batch = ticket?.batch

  useEffect(() => {
    if (!allowed) return undefined
    const previous = previousDestination(batch)
    if (previous) {
      setFallback(previous)
      return undefined
    }
    const controller = new AbortController()
    apiFetch('/admin-policy/stock/', { signal: controller.signal })
      .then((policy) => setFallback({ destination: policy?.default_milling_destination === 't0b' ? 't0b' : 't0a', tank_id: null }))
      .catch((loadError) => {
        if (loadError?.name === 'AbortError' || controller.signal.aborted) return
        setPolicyFailed(true)
      })
    return () => controller.abort()
    // once per dialog: a poll that brings the same partita again changes nothing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed])

  // what the operator chose, else what the server will apply (shown, not sent)
  const shown = value?.destination ? value : (fallback ?? value)

  if (!allowed) return null
  return (
    <div data-test-subj="stock-destination-field">
      <EuiSpacer size="s" />
      <DestinationControls
        ticket={ticket}
        value={shown}
        onChange={onChange}
        tanks={active}
        tanksLoading={loading}
        tanksError={tanksError}
        currentTank={batch?.sian_mode === 't0b' ? batch.storage_tank : null}
        isInvalid={isInvalid}
        error={error}
      />
      {policyFailed && !value?.destination && (
        <EuiText size="xs" color="subdued" data-test-subj="stock-destination-default-unknown">
          <p>{t('stock.destination.default_unknown')}</p>
        </EuiText>
      )}
    </div>
  )
}
