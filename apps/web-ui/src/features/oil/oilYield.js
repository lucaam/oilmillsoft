import { formatNumber, toNumber } from '../../lib/format'

// Oil quantities for people: kilos and litres with two decimals ("52,40 L", "48,00 kg"), the
// yield % on the partita's olives ("14,39 %") and the litres per kg ("0,157 L/kg"). Display
// only: the backend converts and stores its own values; the page sends what was typed.

const two = (value) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const litersText = (value) => `${two(value)} L`
export const kilosText = (value) => `${two(value)} kg`
// a non-breaking space: the % never goes to a line of its own («resa 16,45 %»)
export const percentText = (value) => `${two(value)}\u00a0%`
export const densityText = (value) => formatNumber(value, { minimumFractionDigits: 4, maximumFractionDigits: 4 })
const hundredths = (value) => Math.round(value * 100) / 100

// The typed quantity in the other unit: { kg, liters } (numbers, to the hundredth), or null.
export function bothUnits(value, unit, density) {
  const typed = toNumber(value)
  const rate = toNumber(density)
  if (typed === null || typed < 0 || !rate) return null
  return unit === 'kg'
    ? { kg: hundredths(typed), liters: hundredths(typed / rate) }
    : { kg: hundredths(typed * rate), liters: hundredths(typed) }
}

// Oil kg on olives kg, in % (null without olives or oil).
export function yieldPercent(oilKg, olivesKg) {
  const oil = toNumber(oilKg)
  const olives = toNumber(olivesKg)
  return oil && olives && oil > 0 && olives > 0 ? hundredths((oil / olives) * 100) : null
}

// The yield of a recorded batch: the server's yield_percent, else from its kilos.
export function batchYieldPercent(ticket, batch) {
  return toNumber(batch?.yield_percent) ?? yieldPercent(batch?.oil_kg, ticket?.olives_kg)
}

// "Resa: 0,157 L/kg" (the yield in litres per kg of olives), or undefined.
export function oilYieldText(t, liters, ticket, batch) {
  const typed = toNumber(liters) ?? 0
  const olives = toNumber(ticket?.olives_kg) ?? 0
  const value = typed > 0 && olives > 0 ? typed / olives : toNumber(batch?.oil_yield_l_per_kg)
  return value ? t('queue.yield', { value: formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 }) }) : undefined
}

export const hasOil = (batch) => (toNumber(batch?.oil_liters) ?? 0) > 0 || (toNumber(batch?.oil_kg) ?? 0) > 0

// The text of the server's `yield_out_of_range` warning of a recorded oil (a typo to check,
// never a refusal): the yield and the bound it passed. Null for any other warning.
export function yieldWarningText(t, warning) {
  if (warning?.code !== 'yield_out_of_range') return null
  const below = warning.min_percent != null && toNumber(warning.yield_percent) < toNumber(warning.min_percent)
  return t(below ? 'oil.warnings.yield_below' : 'oil.warnings.yield_above', {
    yield: percentText(warning.yield_percent),
    bound: percentText(below ? warning.min_percent : warning.max_percent),
  })
}
