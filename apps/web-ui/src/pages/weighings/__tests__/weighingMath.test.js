import { describe, expect, it } from 'vitest'
import {
  crateCount,
  decimalInput,
  defaultTare,
  isDecimal,
  pricePerKgFromTotal,
  sameKg,
  toUnits,
  unitsText,
  weighingPreview,
} from '../weighingMath'

describe('decimal units', () => {
  it.each([
    ['16.5', 3, 16500n],
    ['0,135', 4, 1350n],
    ['410', 3, 410000n],
    ['0.12345', 4, 1235n], // half up beyond the places
    ['-2.5', 1, -25n],
    [5.5, 3, 5500n],
  ])('%s with %d decimals is %s units', (value, digits, units) => {
    expect(toUnits(value, digits)).toBe(units)
  })

  it.each(['', 'abc', '1.2.3', null, undefined, Number.NaN])('%s is not a number', (value) => {
    expect(toUnits(value, 3)).toBeNull()
  })

  it('writes units back as a decimal string, with every place', () => {
    expect(unitsText(16500n, 3)).toBe('16.500')
    expect(unitsText(5n, 3)).toBe('0.005')
    expect(unitsText(-1350n, 4)).toBe('-0.1350')
    expect(unitsText(null, 3)).toBe('')
  })

  it('accepts the comma and refuses too many decimals or negatives', () => {
    expect(decimalInput(' 16,5 ')).toBe('16.5')
    expect(isDecimal('0.1235', 4)).toBe(true)
    expect(isDecimal('0.12355', 4)).toBe(false)
    expect(isDecimal('-1', 3)).toBe(false)
    expect(isDecimal('0', 3, { positive: true })).toBe(false)
    expect(isDecimal('', 3)).toBe(false)
  })
})

describe('crates and tare, as the backend computes them', () => {
  it('counts ceil(gross / limit) crates, at least one', () => {
    expect(crateCount('400', '150.000')).toBe(3)
    expect(crateCount('150', '150.000')).toBe(1)
    expect(crateCount('150.001', '150.000')).toBe(2)
    expect(crateCount('0', '150.000')).toBeNull()
    expect(crateCount('', '150.000')).toBeNull()
  })

  it('B1: 400 kg gross with 5.5 kg per crate is a 16.500 tare and a 383.500 net (no float drift)', () => {
    expect(weighingPreview({ grossKg: '400', boxTareKg: '5.500', limitKg: '150.000' })).toEqual({ autoBoxes: 3, boxes: 3, tare: '16.500', net: '383.500' })
  })

  it('B3: 100 kg with 3 crates forced is a 16.500 tare and a 83.500 net', () => {
    expect(weighingPreview({ grossKg: '100', boxCount: 3, boxTareKg: '5.500', limitKg: '150.000' })).toMatchObject({ autoBoxes: 1, boxes: 3, tare: '16.500', net: '83.500' })
  })

  it('H3: a 6.000 kg crate tare gives 6.000 on 100 kg', () => {
    expect(weighingPreview({ grossKg: '100', boxTareKg: '6.000', limitKg: '150.000' }).tare).toBe('6.000')
  })

  it('B2: a manual tare of 20 on 400 kg is a 380.000 net, and needs the confirmation', () => {
    expect(weighingPreview({ grossKg: '400', mode: 'manual', manualTareKg: '20', boxTareKg: '5.500', limitKg: '150.000' })).toMatchObject({ boxes: null, tare: '20.000', net: '380.000' })
    expect(sameKg('20', defaultTare('400', '5.500', '150.000'))).toBe(false)
    expect(sameKg('16.5', defaultTare('400', '5.500', '150.000'))).toBe(true)
  })

  it('has no net without a gross, and never a negative one', () => {
    expect(weighingPreview({ grossKg: '', boxTareKg: '5.500', limitKg: '150.000' })).toEqual({ autoBoxes: null, boxes: null, tare: '', net: '' })
    expect(weighingPreview({ grossKg: '4', mode: 'manual', manualTareKg: '5', boxTareKg: '5.500', limitKg: '150.000' }).net).toBe('0.000')
  })
})

describe('price per kg from a typed total', () => {
  it.each([
    ['55.35', '410.000', '0.1350'], // 13.50 € per quintal, not 0.14 (57.40 €)
    ['102.50', '410.000', '0.2500'],
    ['50.64', '410.000', '0.1235'],
    ['10', '3.000', '3.3333'],
    ['20', '3.000', '6.6667'], // half up
  ])('%s € on %s kg is %s €/kg', (total, net, price) => {
    expect(pricePerKgFromTotal(total, net)).toBe(price)
  })

  it('has none without a net or a valid total', () => {
    expect(pricePerKgFromTotal('10', '0.000')).toBe('')
    expect(pricePerKgFromTotal('abc', '410.000')).toBe('')
    expect(pricePerKgFromTotal('10', null)).toBe('')
  })
})
