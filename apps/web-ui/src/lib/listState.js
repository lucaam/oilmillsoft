// The sort of a list in the address (`<tableId>.sort`, ui/DataTable/urlState.js):
// field:asc | field:desc, or "none" for the unsorted order.

const DIRECTIONS = ['asc', 'desc']
const NO_SORT = 'none'

// 'occurred_at:desc' -> { field, direction }; 'none' -> null (unsorted); anything else -> undefined
export function parseSort(value) {
  if (typeof value !== 'string' || !value) return undefined
  if (value === NO_SORT) return null
  const separator = value.lastIndexOf(':')
  if (separator <= 0) return undefined
  const field = value.slice(0, separator)
  const direction = value.slice(separator + 1)
  return DIRECTIONS.includes(direction) ? { field, direction } : undefined
}

export function formatSort(sort) {
  if (sort === null) return NO_SORT
  if (!sort?.field || !DIRECTIONS.includes(sort.direction)) return undefined
  return `${sort.field}:${sort.direction}`
}
