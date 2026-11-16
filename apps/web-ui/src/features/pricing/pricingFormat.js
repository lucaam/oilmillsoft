import { formatEuro, formatNumber } from '../../lib/format'

// Display helpers of the price list and of the charges (F3). Values are the API's decimal
// strings: quantities with 3 decimals, unit prices with 4, amounts at the cent.

export const KINDS = Object.freeze(['milling', 'washing', 'defoliation', 'storage', 'container', 'other'])
export const UNITS = Object.freeze(['kg', 'quintal', 'hour', 'piece', 'flat', 'kg_month'])
// the units a milling item is priced in, and those an automatic item is computed on
export const MILLING_UNITS = Object.freeze(['kg', 'quintal'])
export const AUTO_UNITS = Object.freeze(['kg', 'quintal', 'flat'])
// a partita takes charge lines from the milling on
export const CHARGEABLE_STATUSES = Object.freeze(['milling', 'completed', 'collected'])

// "4,00 €/pezzo", "0,135 €/kg", "13,50 €/q.le": up to 4 decimals, never fewer than the cents
export function unitPriceText(price, unit, t) {
  if (price === null || price === undefined || price === '') return '—'
  const number = formatNumber(price, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  return `${number} ${t(`price_list.per_unit.${unit}`, { defaultValue: '€' })}`
}

// "3 pz", "50 kg", "1,5 q.li": the quantity with the unit's short label; a flat line is just
// its quantity (1)
export function quantityText(quantity, unit, t) {
  if (quantity === null || quantity === undefined || quantity === '') return '—'
  const number = formatNumber(quantity, { maximumFractionDigits: 3 })
  return unit === 'flat' ? number : `${number} ${t(`price_list.units.${unit}`, { defaultValue: unit })}`
}

// The text of a line: the minimum top-up in the reader's language, the stored description
// otherwise (a snapshot of the item's name, with the note)
export function lineDescription(line, t) {
  if (line?.minimum_applied) return t('price_list.charges.minimum_line')
  return line?.description || line?.code || ''
}

export const amountText = (value) => formatEuro(value)

// A positive quantity typed with a dot or a comma, as the API wants it ("2.5"), or null.
export function parseQuantity(text) {
  const value = String(text ?? '').trim().replace(',', '.')
  if (!/^\d+(\.\d{1,3})?$/.test(value)) return null
  return Number(value) > 0 ? value : null
}

// A price typed by an administrator: up to 4 decimals, not negative ("13.5"), or null.
export function parsePrice(text, places = 4) {
  const value = String(text ?? '').trim().replace(',', '.')
  if (!new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(value)) return null
  return value
}
