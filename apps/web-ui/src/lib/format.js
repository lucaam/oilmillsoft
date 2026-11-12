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

function formatNumber(value, { minimumFractionDigits = 0, maximumFractionDigits = 2 } = {}) {
  const number = toNumber(value)
  if (number === null) return '—'
  return new Intl.NumberFormat(locale(), { minimumFractionDigits, maximumFractionDigits }).format(number)
}

export const formatKg = (value, digits = 2) => `${formatNumber(value, { maximumFractionDigits: digits })} kg`
export const formatLiters = (value, digits = 2) => `${formatNumber(value, { maximumFractionDigits: digits })} L`
export const formatPricePerKg = (value) => `${formatEuro(value)}/kg`

export function formatEuro(value) {
  const number = toNumber(value)
  if (number === null) return '—'
  return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR' }).format(number)
}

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
