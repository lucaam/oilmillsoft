import { describe, expect, it } from 'vitest'
import { formatEuro, formatKg, sumDecimals, toCsv, toNumber } from '../format'

describe('format', () => {
  it('parses the API decimal strings', () => {
    expect(toNumber('499.750')).toBe(499.75)
    expect(toNumber('0,15')).toBe(0.15)
    expect(toNumber(null)).toBeNull()
    expect(toNumber('abc')).toBeNull()
  })

  it('formats kilos and euros for Italian users', () => {
    expect(formatKg('499.750')).toBe('499,75 kg')
    expect(formatEuro('74.97').replace(/\s/g, ' ')).toBe('74,97 €')
    expect(formatKg(null)).toBe('— kg')
  })

  it('sums decimal strings without float drift', () => {
    expect(sumDecimals(['0.1', '0.2'])).toBe(0.3)
    expect(sumDecimals(['312.500', '187.250'])).toBe(499.75)
  })

  it('writes CSV for Italian spreadsheets', () => {
    const csv = toCsv([['cliente', 'kg'], ['De Luca; Anna', 499.75], ['Rossi "Mario"', 12]])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv.slice(1).split('\r\n')).toEqual(['cliente;kg', '"De Luca; Anna";499,75', '"Rossi ""Mario""";12'])
  })
})
