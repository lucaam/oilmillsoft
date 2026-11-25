import { describe, expect, it } from 'vitest'
import i18n from '../../../i18n'
import {
  bottlingErrorText,
  bottlingWarningText,
  densityOutOfRange,
  impliedDensity,
  lineLiters,
  lotFormatProblem,
  parseUnits,
  renderLotCode,
  sumLiters,
} from '../bottlingModel'

// The previews of the TL and the policy (amministrazione-sian-pacchetti.md §8.3, §8.6 ADM3-P02,
// P03; domain opinion §1, decision 3): litres = units x capacity at the cent, never kg / density;
// the density with 4 decimals; the lot format with the year and the progressive.
describe('litres and density', () => {
  it('gives 150.00 L and 0.9160 for 29 cans of 5 L and 5 bottles of 1 L with 137.40 kg (ADM3-P02)', () => {
    const liters = sumLiters([lineLiters('5.000', 29), lineLiters('1.000', 5)])
    expect([lineLiters('5.000', 29), lineLiters('1.000', 5), liters]).toEqual(['145.00', '5.00', '150.00'])
    expect(impliedDensity('137.40', liters)).toBe('0.9160')
    expect(densityOutOfRange('0.9160', '0.9000', '0.9300')).toBe(false)
  })

  it('warns at 0.9400 (ADM3-P03) and rounds half up like the server', () => {
    expect(impliedDensity('141.00', '150.00')).toBe('0.9400')
    expect(densityOutOfRange('0.9400', '0.9000', '0.9300')).toBe(true)
    expect(densityOutOfRange('0.8999', '0.9000', '0.9300')).toBe(true)
    expect(lineLiters('0.375', 3)).toBe('1.13')
    expect(lineLiters('0.750', 3)).toBe('2.25')
    expect(impliedDensity('1.03', '1.13')).toBe('0.9115')
    expect(impliedDensity('10', '0')).toBeNull()
    expect(lineLiters('abc', 3)).toBeNull()
  })

  it('reads whole units only', () => {
    expect([parseUnits('29'), parseUnits(' 3 '), parseUnits('0'), parseUnits('2.5'), parseUnits('-1'), parseUnits('')]).toEqual([29, 3, null, null, null, null])
    expect(parseUnits('0', { zero: true })).toBe(0)
  })
})

describe('the lot format (ADM3-P13)', () => {
  it('needs the year and the progressive, the L and the allowed characters', () => {
    expect(lotFormatProblem('L{yy}-{nnnn}')).toBeNull()
    expect(lotFormatProblem('L{yyyy}/{n}')).toBeNull()
    expect(lotFormatProblem('L{nnnn}')).toBe('bottling.policy.lot_format_year')
    expect(lotFormatProblem('L{yy}')).toBe('bottling.policy.lot_format_number')
    expect(lotFormatProblem('X{yy}-{nnnn}')).toBe('bottling.policy.lot_format_l')
    expect(lotFormatProblem('L{yy}_{nnnn}')).toBe('bottling.policy.lot_format_chars')
    expect(lotFormatProblem('L{yy}-{xx}{n}')).toBe('bottling.policy.lot_format_placeholder')
    expect(lotFormatProblem('L{yyyy}-ABCDEFGHIJKL-{nnnn}')).toBe('bottling.policy.lot_format_length')
    expect(lotFormatProblem('')).toBe('bottling.policy.lot_format_required')
  })

  it('renders the next lot', () => {
    expect(renderLotCode('L{yy}-{nnnn}', 2026, 7)).toBe('L26-0007')
    expect(renderLotCode('L{yyyy}/{n}', 2027, 1)).toBe('L2027/1')
  })
})

describe('texts of the codes', () => {
  const t = i18n.t.bind(i18n)

  it('translates the bottling codes with their values, and falls back to the stock ones', async () => {
    await i18n.changeLanguage('en')
    expect(bottlingErrorText(t, { code: 'ddt_exceeds_lot', data: { code: 'ddt_exceeds_lot', available_units: 29 } }, 'bottling.ddt.failed'))
      .toBe('The lot has only 29 units to return.')
    expect(bottlingErrorText(t, { code: 'ddt_date_before_previous', data: { previous_number: 11, previous_issued_on: '2026-11-20' } }, 'bottling.ddt.failed'))
      .toBe('Delivery note no. 11 is dated 20/11/2026: the date cannot come before it.')
    expect(bottlingErrorText(t, { code: 'mill_data_missing', data: { fields: ['legal_name', 'vat_number'] } }, 'bottling.ddt.failed'))
      .toBe('The mill data is missing (Company name, VAT number): complete it in the Settings.')
    expect(bottlingErrorText(t, { code: 'tank_capacity_exceeded', data: { free_liters: '3.00' } }, 'bottling.ddt.failed')).toMatch(/3[.,]00 L/)
    expect(bottlingWarningText(t, { code: 'density_out_of_range', density: '0.9400', min: '0.9000', max: '0.9300' }))
      .toBe('Density 0.9400 outside the range 0.9000-0.9300.')
    expect(bottlingWarningText(t, { code: 'late_registration', days: 8, term_days: 6 })).toBe('Late registration: 8 days after the fact (term 6). The reason is noted.')
    expect(bottlingWarningText(t, { code: 'something_new' })).toBe('Warning: something_new')
    await i18n.changeLanguage('it')
  })
})
