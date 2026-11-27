// Display and form helpers of the own account (WH-P): the API's decimal strings formatted with
// lib/format.js (kg with 2 decimals, an intake's kg with 3, prices with 4, amounts with 2), the
// parsing of typed decimals (a dot or a comma, never more decimals than the column: the text the
// API takes, never a float), the own partita of the queue (account `own`, customer null) and the
// counterparty of a row.
import { formatDateTime, formatEuro, formatNumber, formatPricePerKg, toNumber } from '../../lib/format'

// kilos with their decimals fixed ("1250,00 kg"): a register reads like an account
export const kgText = (value, digits = 2) => (toNumber(value) === null ? '—' : `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} kg`)
export const intakeKgText = (value) => (toNumber(value) === null ? '—' : `${formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`)
export const euroText = (value) => (toNumber(value) === null ? '—' : formatEuro(value))
export const priceText = (value) => (toNumber(value) === null ? '—' : formatPricePerKg(value))
export const percentText = (value) => (toNumber(value) === null ? '—' : `${formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`)
// "2026-11-20" (a day of the API) for people, at noon in the mill's zone: never a day off
export const dayText = (value) => (value ? formatDateTime(`${String(value).slice(0, 10)}T12:00:00`, { dateStyle: 'short' }) : '—')
export const momentText = (value) => (value ? formatDateTime(value) : '—')

// A typed decimal ("12,5") as the API's text ("12.5"), or null when it is not one: at most
// `places` decimals, positive (or zero with `zero`).
export function decimalInput(text, places = 2, { zero = false } = {}) {
  const value = String(text ?? '').trim().replace(',', '.')
  const pattern = places > 0 ? new RegExp(`^\\d{1,9}(\\.\\d{1,${places}})?$`) : /^\d{1,9}$/
  if (!pattern.test(value)) return null
  return Number(value) > 0 || (zero && Number(value) === 0) ? value : null
}

// "C0004 · Rossi Mario" of a counterparty of the staff payloads ({id, customer_number, full_name})
export const partyText = (party) => (party ? [party.customer_number, party.full_name].filter(Boolean).join(' · ') || `#${party.id}` : '—')

// "C0004 · Rossi Mario" of a row that names its supplier ({supplier: {id, customer_number,
// full_name}}), else "#<supplier_id>" (a backend that sends the id only), else "—"
export const supplierText = (row) => (row?.supplier ? partyText(row.supplier) : row?.supplier_id != null ? `#${row.supplier_id}` : '—')
export const supplierSortValue = (row) => row?.supplier?.customer_number ?? (row?.supplier_id != null ? String(row.supplier_id) : '')

// A tank reserved to the customers' oil (StorageTank.reserved_for `third_party`): the own account's
// oil may still go in, with the warning tank_reserved_mismatch (never a block). False without the
// field (a backend before it).
export const reservedForCustomers = (tank) => tank?.reserved_for === 'third_party'

// The own partita of the queue (H0-1): the mill's, without a customer.
export const isOwnPartita = (ticket) => ticket?.account === 'own'

// Who a partita is for, as the queue shows it: the customer's number, else "Conto proprio".
export function partitaOwnerText(t, ticket, fallback = '—') {
  if (isOwnPartita(ticket)) return t('purchases.account.own')
  return ticket?.customer?.customer_number || fallback
}

// The cents of an amount text ("12.5" -> 1250), exact (no float maths), or null.
export function centsOf(text) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(text ?? '').trim().replace(',', '.'))
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
}
// "12.50" of cents
export const amountOfCents = (cents) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`

// An ISO instant of a datetime-local input ("2026-11-26T08:10") in the mill's zone: sent as typed
// (a naive time is local for the server, services.purchases.parse_moment).
export const localMoment = (value) => (value ? String(value).trim() : '')
// "2026-11-26T08:10" of an ISO instant, in the mill's zone, for a datetime-local input
export function momentInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date)
  return parts.replace(' ', 'T')
}
