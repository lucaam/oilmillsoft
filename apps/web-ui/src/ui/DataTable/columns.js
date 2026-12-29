import i18n from '../../i18n'
import { toNumber } from '../../lib/format'
import { fieldValue } from './query'

export const PAGE_SIZES = [25, 50, 100, 150]
const ROW_HEIGHT_PX = 45
const CHROME_PX = 320 // header, toolbar and pagination around the table

// Rows that fit the window without scrolling: the default page size ("auto").
export const autoPageSize = (height = typeof window === 'undefined' ? 900 : window.innerHeight) => (
  Math.max(10, Math.floor((height - CHROME_PX) / ROW_HEIGHT_PX))
)

// Stable id of a column for the chooser, the saved preferences and the sort.
export const columnKey = (column) => column.id || column.field || (typeof column.name === 'string' ? column.name : null)

const dateValue = (value) => {
  if (value === null || value === undefined || value === '') return null
  const time = value instanceof Date ? value.getTime() : Date.parse(value)
  return Number.isNaN(time) ? null : time
}

// The value a column sorts by, or null when it does not sort. Decimals come from the API as
// strings: "999.500" sorts before "1000.000" only as numbers.
export function sortAccessor(column) {
  if (typeof column.sortable === 'function') return column.sortable
  if (column.sortable === false || typeof column.field !== 'string' || !column.field) return null
  const { field } = column
  if (column.dataType === 'number') return (row) => toNumber(fieldValue(row, field))
  if (column.dataType === 'date') return (row) => dateValue(fieldValue(row, field))
  return (row) => fieldValue(row, field)
}

export const sortColumnFor = (columns, sort) => (
  sort?.field ? columns.find((column) => columnKey(column) === sort.field || column.field === sort.field) ?? null : null
)

const isEmpty = (value) => value === null || value === undefined || value === '' || Number.isNaN(value)

// Rows without a value go last in both directions.
export function sortRows(rows, column, direction) {
  const accessor = column ? sortAccessor(column) : null
  if (!accessor) return rows
  const collator = new Intl.Collator(i18n.language || 'it', { numeric: true, sensitivity: 'base' })
  const sign = direction === 'desc' ? -1 : 1
  return rows
    .map((row, index) => ({ row, index, value: accessor(row) }))
    .sort((a, b) => {
      const emptyA = isEmpty(a.value)
      const emptyB = isEmpty(b.value)
      if (emptyA || emptyB) return emptyA === emptyB ? a.index - b.index : (emptyA ? 1 : -1)
      let order
      if (typeof a.value === 'number' && typeof b.value === 'number') order = a.value - b.value
      else if (typeof a.value === 'boolean' && typeof b.value === 'boolean') order = Number(a.value) - Number(b.value)
      else order = collator.compare(String(a.value), String(b.value))
      return order === 0 ? a.index - b.index : order * sign
    })
    .map(({ row }) => row)
}

// Table preferences are a display choice (no personal data): kept per table on this device.
const storageKey = (tableId) => `oilmill-table:${tableId}`

export function readPreferences(tableId) {
  if (!tableId) return {}
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey(tableId)) || '{}')
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

export function writePreferences(tableId, preferences) {
  if (!tableId) return
  try {
    window.localStorage.setItem(storageKey(tableId), JSON.stringify(preferences))
  } catch {
    // not remembered, still applied
  }
}

// A saved size that is not one of the choices is "auto".
export const savedPageSize = (preferences) => (PAGE_SIZES.includes(preferences.pageSize) ? preferences.pageSize : null)

// Columns hidden by choice, plus those hidden by default that this device has not seen yet: a
// column added later starts hidden for everybody, saved choices or not.
export function hiddenColumnKeys(columns, preferences) {
  const seen = preferences.seenColumns ?? []
  return new Set([
    ...(preferences.hiddenColumns ?? []),
    ...columns.filter((column) => column.defaultHidden && !seen.includes(columnKey(column))).map(columnKey).filter(Boolean),
  ])
}
