import { formatNumber, toNumber } from '../../lib/format'

// Yield as people read it ("Resa: 0,157 L/kg"): from the liters typed or recorded and the
// partita's olives, else the batch's stored yield. Display only: the backend stores its own.
export function oilYieldText(t, liters, ticket, batch) {
  const typed = toNumber(liters) ?? 0
  const olives = toNumber(ticket?.olives_kg) ?? 0
  const value = typed > 0 && olives > 0 ? typed / olives : toNumber(batch?.oil_yield_l_per_kg)
  return value ? t('queue.yield', { value: formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 }) }) : undefined
}
