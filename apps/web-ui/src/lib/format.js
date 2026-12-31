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

// A decimal typed by a person ("12,5") as the API takes it ("12.5"); '' stays ''.
export const apiDecimal = (text) => String(text ?? '').trim().replace(',', '.')

// Weights with the three decimals of the scale: "210,000"; '—' without a value.
export const formatWeight = (value) => formatNumber(value, { minimumFractionDigits: 3, maximumFractionDigits: 3 })

export function formatNumber(value, { minimumFractionDigits = 0, maximumFractionDigits = 2 } = {}) {
  const number = toNumber(value)
  if (number === null) return '—'
  return new Intl.NumberFormat(locale(), { minimumFractionDigits, maximumFractionDigits }).format(number)
}

export const formatKg = (value, digits = 2) => `${formatNumber(value, { maximumFractionDigits: digits })} kg`
export const formatLiters = (value, digits = 2) => `${formatNumber(value, { maximumFractionDigits: digits })} L`
// Prices per kg have up to 4 decimals (a price per quintal divided by 100): 0.1350 is
// "0,135 €/kg", never rounded to the cents the amounts do not use.
export const formatPricePerKg = (value) => `${formatEuro(value, { maximumFractionDigits: 4 })}/kg`
export const formatMinutes = (value, digits = 1) => `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} min`
export const formatPercent = (value, digits = 1) => `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`

export function formatEuro(value, { maximumFractionDigits = 2 } = {}) {
  const number = toNumber(value)
  if (number === null) return '—'
  const minimumFractionDigits = Math.min(2, maximumFractionDigits) // min > max is a RangeError
  return new Intl.NumberFormat(locale(), { style: 'currency', currency: 'EUR', minimumFractionDigits, maximumFractionDigits }).format(number)
}

// A decimal text ("0.1235", "410", "0,5") as an integer of 10^-digits units, rounded half up
// (BigInt: exact for any column size). null when it is not a number.
function scaledInteger(value, digits) {
  const match = /^(-?)(\d*)(?:[.,](\d*))?$/.exec(String(value ?? '').trim())
  if (!match || (match[2] === '' && !match[3])) return null
  const [, sign, whole, fraction = ''] = match
  let units = BigInt((whole || '0') + fraction.padEnd(digits, '0').slice(0, digits))
  if (fraction.length > digits && Number(fraction[digits]) >= 5) units += 1n
  return sign ? -units : units
}

// price per kg x kilos at the cent, rounded half up like the backend's amounts (Decimal
// HALF_UP): float maths gave 50.63 for 0.1235 x 410 kg where the backend bills 50.64.
// Prices have up to 4 decimals, kilos 3: "50.64", or '' when either is not a number.
export function lineAmount(pricePerKg, kg) {
  const price = scaledInteger(pricePerKg, 4)
  const kilos = scaledInteger(kg, 3)
  if (price === null || kilos === null) return ''
  const product = price * kilos // 10^-7 EUR
  const negative = product < 0n
  const cents = ((negative ? -product : product) + 50000n) / 100000n
  const text = `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
  return negative && cents !== 0n ? `-${text}` : text
}

// The mean of decimal strings ("0.1500", "0.135") as a decimal string of `places` decimals,
// rounded half up, with scaled integers (float maths gave 0.14250000000000002). null for an
// empty list; the values that are not numbers are left out.
export function averageDecimal(values, places = 4) {
  const units = (values || []).map((value) => scaledInteger(value, places)).filter((value) => value !== null)
  if (units.length === 0) return null
  const total = units.reduce((sum, value) => sum + value, 0n)
  const count = BigInt(units.length)
  const negative = total < 0n
  const absolute = negative ? -total : total
  const mean = (absolute * 2n + count) / (count * 2n) // half up
  const factor = 10n ** BigInt(places)
  const whole = mean / factor
  const fraction = places > 0 ? `.${String(mean % factor).padStart(places, '0')}` : ''
  return `${negative && mean !== 0n ? '-' : ''}${whole}${fraction}`
}

// The text of a price per kg in an input: the API's "0.1500" is "0.15", "0.1350" is "0.135";
// never fewer than the cents. Numbers get the same (a computed price: toFixed(4) first).
export function priceText(value) {
  if (value === null || value === undefined) return ''
  const match = /^(-?\d+)\.(\d{2})(\d*)$/.exec(String(value))
  return match ? `${match[1]}.${match[2]}${match[3].replace(/0+$/, '')}` : String(value)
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

// A date for people ("29/12/26"): a day of the API (YYYY-MM-DD) as it is, never moved by a time
// zone; a moment (an ISO date and time) on its day in the mill. '—' without a value.
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
export function formatDate(value, options = { dateStyle: 'short' }) {
  const day = typeof value === 'string' ? DAY.exec(value) : null
  if (!day) return formatDateTime(value, options)
  const [, year, month, date] = day.map(Number)
  return new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', ...options }).format(new Date(Date.UTC(year, month - 1, date)))
}

// The year in full, "29/12/2026" (in Italian too), where a page shows it so: formatDate(day, FOUR_DIGIT_YEAR)
export const FOUR_DIGIT_YEAR = Object.freeze({ day: '2-digit', month: '2-digit', year: 'numeric' })

// The values a server's code text interpolates (a refusal's or a warning's data): the days and
// moments in them read as dates, the rest stays as it is.
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
export function readableDates(values) {
  if (!values || typeof values !== 'object') return {}
  return Object.fromEntries(Object.entries(values).map(([key, value]) => {
    if (typeof value !== 'string') return [key, value]
    if (DAY.test(value)) return [key, formatDate(value)]
    return [key, MOMENT.test(value) ? formatDateTime(value) : value]
  }))
}

// Today in the mill's time zone as YYYY-MM-DD (date inputs, API date filters): the device's
// own date was a day off around midnight on a PC set to another zone.
export const millToday = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: MILL_TIME_ZONE }).format(now)
// Calendar days, so a 23 or 25 hour DST day counts as one: addDays(millToday(), 1) is the mill's tomorrow.
export function addDays(day, days) {
  const match = typeof day === 'string' ? DAY.exec(day) : null
  if (!match || !Number.isInteger(days)) throw new RangeError(`addDays(${day}, ${days}): a YYYY-MM-DD day and whole days`)
  const [, year, month, date] = match.map(Number)
  // a day that does not exist (2026-02-30, 2026-13-01) would roll into another month
  if (new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10) !== day) throw new RangeError(`addDays(${day}, ${days}): no such day`)
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10)
}
// "HH:MM" of the mill (Europe/Rome), as an <input type="time"> value
export const millTimeNow = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: MILL_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)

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

// CSV formula injection (OWASP "CSV Injection"): a text cell starting with = + - @, a tab or a
// carriage return is run as a formula by Excel and LibreOffice ("=HYPERLINK(...)" in a
// customer's name). Such a cell gets a leading apostrophe, which the spreadsheet reads as
// "text". Never a number: the numbers of the exports are JS numbers (written with the decimal
// comma, a negative one is "-12,5"), and a text that is only a plain number ("-12,5", "-3")
// is no formula either, so it stays as it is and the spreadsheet still reads a number.
const FORMULA_START = /^[=+\-@\t\r]/
const PLAIN_NUMBER = /^[-+]?\d+(?:[.,]\d+)?$/
export function csvSafeText(text) {
  return FORMULA_START.test(text) && !PLAIN_NUMBER.test(text) ? `'${text}` : text
}

// CSV for Italian spreadsheets: ";" separator, decimal comma, UTF-8 BOM (Excel opens it
// with the right accents and columns). Every CSV export of the app goes through here.
export function toCsv(rows) {
  const cell = (value) => {
    const text = typeof value === 'number' ? String(value).replace('.', ',') : csvSafeText(String(value ?? ''))
    return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return '﻿' + rows.map((row) => row.map(cell).join(';')).join('\r\n')
}
