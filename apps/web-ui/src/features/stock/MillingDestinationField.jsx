import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Stack, Text } from '@mantine/core'
import { can } from '../../capabilities'
import { apiFetch } from '../../lib/api'
import OwnDestinationField from '../purchases/OwnDestinationField'
import DestinationControls from './DestinationControls'
import useStockTanks from './useStockTanks'

// Where the oil of a milling goes when it is completed: T0A, returned at once, or T0B, kept in a
// tank. Mounted in the board's "Completa" dialog and in "Avanza…" for the partita it completes.
//   value      { destination: 't0a' | 't0b' | null, tank_id: number | null }; null fields are not
//              sent, and the server applies the batch's previous destination or the policy's
//   onChange   with the whole new value
//   isInvalid, error  a refusal of the server about the destination, shown on the field
// It shows what the server will apply when nothing is chosen, never silent: the batch's previous
// destination (a reopened milling), else the policy's default. That default is only shown, never
// sent: the request carries a destination only once the operator picks one. A failed load
// (offline) says the default is unknown. It decides its own visibility
// (can(user, 'milling.destination')). No autoFocus: the oil field has the focus.
export function previousDestination(batch) {
  if (batch?.sian_mode === 't0b' && batch.storage_tank?.id) return { destination: 't0b', tank_id: batch.storage_tank.id }
  if (batch?.sian_mode === 't0a') return { destination: 't0a', tank_id: null }
  return null
}

// An own partita (account `own`, no customer) has no T0A or T0B: its oil goes to a tank of the mill.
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
    <Stack gap="xs" mt="xs" data-test-subj="stock-destination-field">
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
        <Text size="xs" c="dimmed" data-test-subj="stock-destination-default-unknown">{t('stock.destination.default_unknown')}</Text>
      )}
    </Stack>
  )
}
