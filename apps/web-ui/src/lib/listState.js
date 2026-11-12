// State of a list (DataTable) in the address, so a reload or "back" keeps the search, the
// quick filters, the sort and the page (docs/specs/fase-2-ux-offline.md §2.3, `urlState`).
//
// Every table owns three parameters, prefixed with its tableId so two tables on one page
// never collide and the page's own parameters (?new=1&customer_id=5) are left alone:
//   <tableId>.q     the chip and filter clauses of the search bar (status_key:unvalidated
//                   is:missing_email); the free text only for tables that opt in
//                   (urlState={{ text: true }}), never for lists with personal data: the
//                   address ends up in the browser history and in the server's access log
//   <tableId>.sort  field:asc | field:desc, or "none" for the unsorted order
//   <tableId>.page  page number from 1 (the table counts from 0)
// A value equal to the table's default is left out: a list with nothing chosen has a clean URL.
// The query holds what the user chose, never data fetched from the server.

const DIRECTIONS = ['asc', 'desc']
const NO_SORT = 'none'

export const listStateKeys = (tableId) => ({ q: `${tableId}.q`, sort: `${tableId}.sort`, page: `${tableId}.page` })

const toParams = (search) => {
  if (search instanceof URLSearchParams) return new URLSearchParams(search)
  return new URLSearchParams(typeof search === 'string' ? search : '')
}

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

const sameSort = (a, b) => (a ?? null) === (b ?? null) || (Boolean(a) && Boolean(b) && a.field === b.field && a.direction === b.direction)

// What the address says about this table: only the parameters present and valid.
// { q?: string, sort?: {field, direction} | null, page?: number (from 0) }
export function readListState(search, tableId) {
  const params = toParams(search)
  const keys = listStateKeys(tableId)
  const state = {}
  if (params.has(keys.q)) state.q = params.get(keys.q)
  const sort = parseSort(params.get(keys.sort))
  if (sort !== undefined) state.sort = sort
  const page = Number(params.get(keys.page))
  if (Number.isInteger(page) && page >= 1) state.page = page - 1
  return state
}

// The search string ('' or '?…') with this table's state written in and every other
// parameter kept as it was. `defaults` ({ q, sort }) are the values that need no parameter.
export function writeListState(search, tableId, state, defaults = {}) {
  const params = toParams(search)
  const keys = listStateKeys(tableId)
  // an emptied box is written as `q=` when the default is not empty: it is a choice too
  const q = state.q ?? ''
  if (q !== (defaults.q ?? '')) params.set(keys.q, q)
  else params.delete(keys.q)
  const sortText = state.sort === undefined || sameSort(state.sort, defaults.sort) ? undefined : formatSort(state.sort)
  if (sortText !== undefined) params.set(keys.sort, sortText)
  else params.delete(keys.sort)
  if (Number.isInteger(state.page) && state.page > 0) params.set(keys.page, String(state.page + 1))
  else params.delete(keys.page)
  const text = params.toString()
  return text ? `?${text}` : ''
}

// Only this table's parameters, in a fixed order: tells whether the address changed for this
// table (back/forward, a link) or only for something else on the page.
export function listStateSignature(search, tableId) {
  const params = toParams(search)
  const keys = listStateKeys(tableId)
  return [keys.q, keys.sort, keys.page].map((key) => `${key}=${params.get(key) ?? ''}`).join('&')
}
