import { describe, expect, it } from 'vitest'
import { autoPageSize, sortRows } from '../columns'
import { chipMatches, filterMatches, haystackOf, parseClause, parseWords, textMatches, toggleChip, toggleFilterValue } from '../query'
import { readUrlState, urlSignature, writeUrlState } from '../urlState'

const chips = [
  { id: 'all', parsed: parseClause(null) },
  { id: 'completed', parsed: parseClause('status:completed') },
  { id: 'collected', parsed: parseClause('status:collected') },
  { id: 'organic', parsed: parseClause('is:organic') },
]

describe('chip clauses', () => {
  it('match a field exactly (dotted paths too), a flag, and every row for "All"', () => {
    const row = { status: 'unvalidated', organic: 1, customer: { province: 'BA' }, tags: ['dop', 'bio'] }
    expect(chipMatches(parseClause('status:validated'), row)).toBe(false) // not "contains"
    expect(chipMatches(parseClause('status:unvalidated'), row)).toBe(true)
    expect(chipMatches(parseClause('customer.province:BA'), row)).toBe(true)
    expect(chipMatches(parseClause('customer.province:BAT'), row)).toBe(false)
    expect(chipMatches(parseClause('tags:bio'), row)).toBe(true)
    expect(chipMatches(parseClause('is:organic'), row)).toBe(true)
    expect(chipMatches(parseClause('is:missing'), row)).toBe(false)
    expect(chipMatches(parseClause(null), row)).toBe(true)
    expect(chipMatches(parseClause('occurred_at:10:30'), { occurred_at: '10:30' })).toBe(true)
    expect(chipMatches(parseClause('nonsense'), row)).toBe(false)
  })

  it('are one at a time unless multi, and a chip replaces another on the same field', () => {
    const empty = { text: '', chips: [], filters: {} }
    const one = toggleChip(empty, chips, 'completed')
    expect(toggleChip(one, chips, 'organic').chips).toEqual(['organic'])
    const multi = toggleChip(one, chips, 'organic', true)
    expect(multi.chips).toEqual(['completed', 'organic'])
    expect(toggleChip(multi, chips, 'collected', true).chips).toEqual(['organic', 'collected'])
    expect(toggleChip(multi, chips, 'all', true).chips).toEqual([])
    expect(toggleChip(one, chips, 'completed').chips).toEqual([])
  })

  it('and filters on the same field turn each other off', () => {
    const filter = { field: 'status', multiSelect: false }
    const withChip = toggleChip({ text: '', chips: [], filters: {} }, chips, 'completed')
    const withFilter = toggleFilterValue(withChip, chips, filter, 'open')
    expect(withFilter).toMatchObject({ chips: [], filters: { status: ['open'] } })
    expect(toggleChip(withFilter, chips, 'collected')).toMatchObject({ chips: ['collected'], filters: {} })
  })
})

describe('filters', () => {
  it("take one value, any of them with 'or', all of them with multiSelect true", () => {
    expect(filterMatches({ p: 'BA' }, 'p', ['BA', 'BAT'], 'or')).toBe(true)
    expect(filterMatches({ p: 'BA' }, 'p', ['BA', 'BAT'], true)).toBe(false)
    expect(filterMatches({ tags: ['dop', 'bio'] }, 'tags', ['dop', 'bio'], true)).toBe(true)
    expect(filterMatches({ member: true }, 'member', ['true'], false)).toBe(true) // option values as text
  })
})

describe('free text', () => {
  const columnFields = ['name', 'customer.city']
  const matches = (row, text, fields = null) => textMatches(haystackOf(row, fields, columnFields), parseWords(text))

  it('ignores case and accents and wants every word', () => {
    const row = { id: 1, name: 'Zoë Ünal', code: 'C0001' }
    expect(matches(row, 'zoe')).toBe(true)
    expect(matches(row, 'ZOË unal')).toBe(true)
    expect(matches(row, 'zoe rossi')).toBe(false)
    expect(matches(row, 'c0001')).toBe(true)
  })

  it('excludes the rows with a "-word" and keeps a "quoted phrase" together', () => {
    const row = { name: 'Rossi Mario', note: 'via Roma, 1' }
    expect(matches(row, 'rossi -mario')).toBe(false)
    expect(matches(row, 'rossi -bianchi')).toBe(true)
    expect(matches(row, '"rossi mario"')).toBe(true)
    expect(matches(row, '"mario rossi"')).toBe(false)
  })

  it("searches the columns' dotted fields, and only `searchFields` when given", () => {
    const row = { name: 'Rossi', customer: { city: 'Andria', phone: '333' }, active: false }
    expect(matches(row, 'andria')).toBe(true)
    expect(matches(row, '333')).toBe(false) // nested, not a column
    expect(matches(row, 'false')).toBe(false) // flags are not text
    expect(matches(row, 'rossi', ['customer.city'])).toBe(false)
    expect(matches(row, 'andria', ['customer.city'])).toBe(true)
  })
})

describe('sorting', () => {
  it('sorts decimal strings as numbers and dates as instants, empty values last', () => {
    const rows = [{ id: 1, kg: '1000.000', at: '2026-10-25T02:30:00+02:00' }, { id: 2, kg: '250.500', at: '2026-10-25T02:10:00+01:00' }, { id: 3, kg: '999.500', at: '2026-10-24T23:00:00Z' }, { id: 4, kg: null, at: null }]
    const ids = (sorted) => sorted.map((row) => row.id)
    expect(ids(sortRows(rows, { field: 'kg', dataType: 'number' }, 'asc'))).toEqual([2, 3, 1, 4])
    expect(ids(sortRows(rows, { field: 'kg', dataType: 'number' }, 'desc'))).toEqual([1, 3, 2, 4])
    expect(ids(sortRows(rows, { field: 'at', dataType: 'date' }, 'asc'))).toEqual([3, 1, 2, 4])
    expect(ids(sortRows(rows, { field: 'kg', sortable: false }, 'asc'))).toEqual([1, 2, 3, 4])
  })

  it('fits the page size to the window, never below 10 rows', () => {
    expect(autoPageSize(900)).toBe(12)
    expect(autoPageSize(300)).toBe(10)
  })
})

describe('list state in the address', () => {
  const state = { text: 'Rossi', chips: ['low', 'open'], filters: { province: ['BA', 'Bari, centro'] }, sort: { field: 'name', direction: 'desc' }, page: 2 }

  it('round-trips chips, filters (commas inside values too), sort and page', () => {
    const search = writeUrlState('?new=1', 'tanks', state)
    expect(new URLSearchParams(search).get('new')).toBe('1')
    expect(readUrlState(search, 'tanks')).toEqual({ chips: state.chips, filters: state.filters, sort: state.sort, page: 2 })
  })

  it('writes the free text only when asked, and removes one found there otherwise', () => {
    expect(writeUrlState('', 'tanks', state)).not.toMatch(/Rossi/)
    const withText = writeUrlState('', 'tanks', state, { withText: true })
    expect(readUrlState(withText, 'tanks', { withText: true }).text).toBe('Rossi')
    expect(readUrlState(withText, 'tanks').text).toBeUndefined()
    expect(writeUrlState('?tanks.q=Rossi&x=1', 'tanks', { chips: [] })).toBe('?x=1')
  })

  it('leaves the defaults out and tells its own parameters from the others', () => {
    expect(writeUrlState('', 'tanks', { text: '', chips: [], filters: {}, sort: { field: 'name', direction: 'asc' }, page: 0 }, { defaults: { sort: { field: 'name', direction: 'asc' } } })).toBe('')
    expect(writeUrlState('', 'tanks', { sort: null }, { defaults: { sort: { field: 'name', direction: 'asc' } } })).toBe('?tanks.sort=none')
    expect(urlSignature('?tanks.page=2&other=1', 'tanks')).toBe(urlSignature('?other=2&tanks.page=2', 'tanks'))
    expect(urlSignature('?tanksx.page=2', 'tanks')).toBe('')
  })

  it('reads a filter named like a property of every object as an ordinary filter', () => {
    const { filters } = readUrlState('?tanks.f.__proto__=a&tanks.f.toString=b&tanks.f.province=BA', 'tanks')
    expect(Object.getPrototypeOf(filters)).toBe(Object.prototype)
    expect(Object.keys(filters)).toEqual(['__proto__', 'toString', 'province'])
    expect(filters.province).toEqual(['BA'])
  })
})
