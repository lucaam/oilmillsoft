import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../i18n'
import { formatDateTime, formatEuro, formatKg, formatTime, millToday, sumDecimals, toCsv, toNumber } from '../format'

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

describe('dates', () => {
  afterEach(async () => {
    await i18n.changeLanguage('it')
  })

  it('shows times in the mill time zone, whatever the device', () => {
    // 08:05 UTC in November is 09:05 in Rome (CET), 10:05 in July (CEST)
    expect(formatTime('2026-11-12T08:05:00Z')).toBe('09:05')
    expect(formatTime('2026-07-01T08:05:00Z')).toBe('10:05')
    expect(formatTime('2026-11-12T08:05:09Z', { seconds: true })).toBe('09:05:09')
  })

  it('formats date and time for the current language and tolerates missing values', async () => {
    expect(formatDateTime('2026-11-12T08:05:00Z')).toBe('12/11/26, 09:05')
    await i18n.changeLanguage('en')
    expect(formatDateTime('2026-11-12T08:05:00Z')).toBe('12/11/2026, 09:05')
    expect(formatDateTime(null)).toBe('—')
    expect(formatDateTime('not a date')).toBe('—')
  })
})

describe('millToday', () => {
  it('is the date in Rome, also around midnight and the summer time change', () => {
    expect(millToday(new Date('2026-11-12T22:59:00Z'))).toBe('2026-11-12') // 23:59 in Rome
    expect(millToday(new Date('2026-11-12T23:30:00Z'))).toBe('2026-11-13') // 00:30 in Rome
    expect(millToday(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01') // new campaign (CEST)
    expect(millToday(new Date('2026-03-28T23:30:00Z'))).toBe('2026-03-29') // the DST night
  })
})
