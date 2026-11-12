import { describe, expect, it } from 'vitest'
import { formatSort, listStateKeys, listStateSignature, parseSort, readListState, writeListState } from '../listState'

const defaults = { q: '', sort: { field: 'occurred_at', direction: 'desc' } }

describe('list state in the address', () => {
  it.each([
    ['plain text', { q: 'Rossi', sort: { field: 'occurred_at', direction: 'asc' }, page: 2 }],
    ['chips and filters as clauses', { q: 'status_key:unvalidated is:missing_email Rossi', page: 0 }],
    ['an apostrophe and a comma', { q: "D'Amico via roma, 1" }],
    ['characters the address must escape', { q: 'a&b=c #1 +39 100% "Botte 7"' }],
    ['accents and non-Latin letters', { q: 'Cà Foscari Ñandú 橄榄' }],
    ['no sort at all', { q: '', sort: null }],
  ])('goes there and back unchanged: %s', (_label, state) => {
    const search = writeListState('', 'weighings', state, defaults)
    const read = readListState(search, 'weighings')
    expect(read.q ?? '').toBe(state.q ?? '')
    expect(read.sort === undefined ? defaults.sort : read.sort).toEqual(state.sort === undefined ? defaults.sort : state.sort)
    expect(read.page ?? 0).toBe(state.page ?? 0)
    // and writing what was read gives the same address
    expect(writeListState('', 'weighings', read, defaults)).toBe(search)
  })

  it("keeps the page's own parameters and the other tables of the page", () => {
    const start = '?new=1&customer_id=5&tanks.q=Nord'
    const search = writeListState(start, 'weighings', { q: 'Rossi', page: 1 }, defaults)
    const params = new URLSearchParams(search)
    expect(params.get('new')).toBe('1')
    expect(params.get('customer_id')).toBe('5')
    expect(params.get('tanks.q')).toBe('Nord')
    expect(params.get('weighings.q')).toBe('Rossi')
    expect(params.get('weighings.page')).toBe('2') // from 1 in the address
    expect(readListState(search, 'tanks')).toEqual({ q: 'Nord' })
  })

  it('leaves the defaults out, so a list with nothing chosen has a clean address', () => {
    expect(writeListState('', 'weighings', { q: '', sort: defaults.sort, page: 0 }, defaults)).toBe('')
    // and removes what is back to the default
    expect(writeListState('?weighings.q=Rossi&weighings.page=3&x=1', 'weighings', { q: '', page: 0 }, defaults)).toBe('?x=1')
    // an emptied box is a choice when the page's default search is not empty
    const emptied = writeListState('', 'customers', { q: '' }, { q: 'C0002' })
    expect(emptied).toBe('?customers.q=')
    expect(readListState(emptied, 'customers')).toEqual({ q: '' })
    // "unsorted" is a choice when the table has a default sort
    expect(writeListState('', 'weighings', { sort: null }, defaults)).toBe('?weighings.sort=none')
    expect(writeListState('', 'users', { sort: null }, {})).toBe('')
  })

  it('ignores what is not a valid state', () => {
    for (const page of ['0', '-1', 'abc', '1.5', '']) {
      expect(readListState(`?t.page=${page}`, 't')).toEqual({})
    }
    for (const sort of ['name', 'name:up', ':asc', '']) {
      expect(readListState(`?t.sort=${sort}`, 't')).toEqual({})
    }
    expect(parseSort('customer.name:desc')).toEqual({ field: 'customer.name', direction: 'desc' })
    expect(formatSort({ field: 'name' })).toBeUndefined()
    expect(formatSort(null)).toBe('none')
  })

  it('has a signature that changes only with this table', () => {
    const before = listStateSignature('?t.q=a&x=1', 't')
    expect(listStateSignature('?x=2&t.q=a', 't')).toBe(before)
    expect(listStateSignature('?t.q=b&x=1', 't')).not.toBe(before)
    expect(listStateKeys('t')).toEqual({ q: 't.q', sort: 't.sort', page: 't.page' })
  })
})
