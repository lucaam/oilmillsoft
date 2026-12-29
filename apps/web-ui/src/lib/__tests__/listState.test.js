import { describe, expect, it } from 'vitest'
import { formatSort, parseSort } from '../listState'

describe('the sort of a list in the address', () => {
  it('goes there and back unchanged, "none" for the unsorted order', () => {
    for (const sort of [{ field: 'occurred_at', direction: 'asc' }, { field: 'customer.name', direction: 'desc' }, null]) {
      expect(parseSort(formatSort(sort))).toEqual(sort)
    }
    expect(formatSort(null)).toBe('none')
    expect(parseSort('customer.name:desc')).toEqual({ field: 'customer.name', direction: 'desc' })
  })

  it('ignores what is not a valid sort', () => {
    for (const sort of ['name', 'name:up', ':asc', '', undefined]) {
      expect(parseSort(sort)).toBeUndefined()
    }
    expect(formatSort({ field: 'name' })).toBeUndefined()
    expect(formatSort(undefined)).toBeUndefined()
  })
})
