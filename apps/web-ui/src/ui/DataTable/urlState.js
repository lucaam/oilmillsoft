import { formatSort, parseSort } from '../../lib/listState'

// A list's state in the address, so a reload, "back" or a link keeps it. Every parameter is
// prefixed with the tableId, so two lists on a page never collide and the page's own
// parameters are left alone:
//   <tableId>.chips=a,b       active quick filters
//   <tableId>.f.<field>=x,y   values of a filter, as they are: a filter on people takes ids
//   <tableId>.sort=field:asc  or "none" for the unsorted order
//   <tableId>.page=2          from 1
//   <tableId>.q=…             the free text, only for lists that opt in: the address ends up
//                             in the browser history and in the server's access log
// A value equal to the list's default is left out.

export const urlKeys = (tableId) => ({
  text: `${tableId}.q`,
  chips: `${tableId}.chips`,
  sort: `${tableId}.sort`,
  page: `${tableId}.page`,
  filter: `${tableId}.f.`,
})

const toParams = (search) => new URLSearchParams(search instanceof URLSearchParams ? search : (typeof search === 'string' ? search : ''))

// Values are joined with commas: a comma (and so the escape itself) inside a value is escaped.
const encodeValue = (value) => value.replace(/%/g, '%25').replace(/,/g, '%2C')
const decodeValue = (value) => value.replace(/%2C/gi, ',').replace(/%25/g, '%')
const encodeList = (values) => values.map(encodeValue).join(',')
const decodeList = (text) => (text ? text.split(',').map(decodeValue).filter((value) => value !== '') : [])

const isOwnKey = (key, keys) => (
  key === keys.text || key === keys.chips || key === keys.sort || key === keys.page || (key.startsWith(keys.filter) && key.length > keys.filter.length)
)

// What the address says about this list: only the parameters present and valid.
// { text?, chips?, filters?, sort?: {field, direction} | null, page?: from 0 }
export function readUrlState(search, tableId, { withText = false } = {}) {
  const params = toParams(search)
  const keys = urlKeys(tableId)
  const state = {}
  if (withText && params.has(keys.text)) state.text = params.get(keys.text)
  if (params.has(keys.chips)) state.chips = decodeList(params.get(keys.chips))
  // fromEntries: a field named by the address is an own entry, never a write through a setter (__proto__)
  const filters = Object.fromEntries([...params]
    .filter(([key]) => key.startsWith(keys.filter) && key.length > keys.filter.length)
    .map(([key, value]) => [key.slice(keys.filter.length), decodeList(value)])
    .filter(([, values]) => values.length))
  if (Object.keys(filters).length) state.filters = filters
  const sort = parseSort(params.get(keys.sort))
  if (sort !== undefined) state.sort = sort
  const page = Number(params.get(keys.page))
  if (Number.isInteger(page) && page >= 1) state.page = page - 1
  return state
}

export const sameSort = (a, b) => (a ?? null) === (b ?? null) || (Boolean(a) && Boolean(b) && a.field === b.field && a.direction === b.direction)

// The search string ('' or '?…') with this list's state written in and every other parameter
// kept. Without `withText` the free text is never written, and one found there is removed.
export function writeUrlState(search, tableId, state, { defaults = {}, withText = false } = {}) {
  const params = toParams(search)
  const keys = urlKeys(tableId)
  for (const key of [...params.keys()]) {
    if (key.startsWith(keys.filter)) params.delete(key)
  }
  const text = state.text ?? ''
  if (withText && text !== (defaults.text ?? '')) params.set(keys.text, text)
  else params.delete(keys.text)
  if (state.chips?.length) params.set(keys.chips, encodeList(state.chips))
  else params.delete(keys.chips)
  for (const field of Object.keys(state.filters ?? {}).sort()) {
    if (state.filters[field]?.length) params.set(`${keys.filter}${field}`, encodeList(state.filters[field]))
  }
  const sortText = state.sort === undefined || sameSort(state.sort, defaults.sort) ? undefined : formatSort(state.sort)
  if (sortText !== undefined) params.set(keys.sort, sortText)
  else params.delete(keys.sort)
  if (Number.isInteger(state.page) && state.page > 0) params.set(keys.page, String(state.page + 1))
  else params.delete(keys.page)
  const result = params.toString()
  return result ? `?${result}` : ''
}

// This list's parameters only, in a fixed order: tells whether the address changed for this
// list (back/forward, a link) or only for something else on the page.
export function urlSignature(search, tableId) {
  const keys = urlKeys(tableId)
  return [...toParams(search)]
    .filter(([key]) => isOwnKey(key, keys))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&')
}
