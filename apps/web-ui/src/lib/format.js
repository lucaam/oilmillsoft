// Numbers coming from the API: decimals are strings ("499.750"), never floats. These helpers
// parse them and format them for people (it-IT by default: "499,75 kg", "€ 74,97").
import i18n from '../i18n'

const locale = () => (i18n?.language?.startsWith('en') ? 'en-GB' : 'it-IT')

// "499.750" | 499.75 | null -> 499.75 | null (never NaN)
export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = typeof value === 'number' ? value : Number(String(value).trim().replace(',', '.'))
  return Number.isFinite(number) ? number : null
}

export function formatNumber(value, { minimumFractionDigits = 0, maximumFractionDigits = 2 } = {}) {
  const number = toNumber(value)
  if (number === null) return '—'
  return new Intl.NumberFormat(locale(), { minimumFractionDigits, maximumFractionDigits }).format(number)
}

export const formatKg = (value, digits = 2) => `${formatNumber(value, { maximumFractionDigits: digits })} kg`
export const formatLiters = (value, digits = 2) => `${formatNumber(value, { maximumFractionDigits: digits })} L`
export const formatPricePerKg = (value) => `${formatEuro(value)}/kg`
export const formatMinutes = (value, digits = 1) => `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} min`
export const formatPercent = (value, digits = 1) => `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`

export function formatEuro(value) {
  const number = toNumber(value)
  if (number === null) return '—'
  return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR' }).format(number)
}

// Dates and times for people, always in the mill's time zone: a kiosk or phone set to UTC
// (common on TV sticks) showed every time one or two hours off.
export const MILL_TIME_ZONE = 'Europe/Rome'

export function formatDateTime(value, options = { dateStyle: 'short', timeStyle: 'short' }) {
  if (value === null || value === undefined || value === '') return '—'
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(locale(), { timeZone: MILL_TIME_ZONE, ...options }).format(date)
}

// Today in the mill's time zone as YYYY-MM-DD (date inputs, API date filters): the device's
// own date was a day off around midnight on a PC set to another zone.
export const millToday = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: MILL_TIME_ZONE }).format(now)

export const formatTime = (value, { seconds = false } = {}) => formatDateTime(value, {
  hour: '2-digit',
  minute: '2-digit',
  ...(seconds ? { second: '2-digit' } : {}),
})

// Sum of decimal strings, exact to the cent/gram (adds integers of thousandths).
export function sumDecimals(values, places = 3) {
  const factor = 10 ** places
  const total = values.reduce((sum, value) => sum + Math.round((toNumber(value) ?? 0) * factor), 0)
  return total / factor
}

// CSV for Italian spreadsheets: ";" separator, decimal comma, UTF-8 BOM (Excel opens it
// with the right accents and columns).
export function toCsv(rows) {
  const cell = (value) => {
    const text = typeof value === 'number' ? String(value).replace('.', ',') : String(value ?? '')
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return '﻿' + rows.map((row) => row.map(cell).join(';')).join('\r\n')
}
