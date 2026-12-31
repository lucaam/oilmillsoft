import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'
import { checkDetail } from '../SianChecks'
import { codeChanges } from '../SianCodesTab'
import { reviewOf } from '../SianConfirmModal'
import { patchBody } from '../SianOperationFlyout'
import { allFilters } from '../SianOperationsTab'
import { outcomeBody, outcomeRows } from '../SianOutcomeModal'
import { policyChanges } from '../SianPolicyPanel'
import { parseCapacityKg } from '../TankCapacityKg'
import { registryLink, sianKg } from '../reconciliationSian'
import {
  analysisBlockedCategories, documentLabel, failedChecks, operationsQuery, placeLabel, reasonState, sianErrorText, subjectLabel,
} from '../sianApi'

// The pure parts of the SIAN registry: the review of a confirmation, the bodies of the writes.
const t = i18n.t.bind(i18n)
const line = (fields = {}) => ({
  id: 11, status: 'draft', confirmed_by: null, customer: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' }, code: { code: 'T0A' },
  operation_date: '2026-11-24', document_type: '', document_number: '', document_date: null, notes: '', category: 'pending',
  cold_extraction: false, first_cold_pressing: false, editable_fields: ['document_type', 'document_number', 'document_date', 'notes'], ...fields,
})

afterEach(async () => {
  await i18n.changeLanguage('it')
})

describe('the registry helpers', () => {
  it('build the query of a list with only the filters that have a value', () => {
    const query = operationsQuery({ status: 'draft,awaiting_second', code: '', ticket_id: 40, ordering: 'due_date,operation_date' }, { page: 2, pageSize: 50 })
    expect(query.toString()).toBe('status=draft%2Cawaiting_second&ticket_id=40&ordering=due_date%2Coperation_date&page=3&page_size=50')
  })

  it('name the subject, the place and the document of a line', () => {
    expect(subjectLabel(line(), t)).toBe('F2ADM401 · Fase Collaudo A')
    expect(subjectLabel(line({ customer: null }), t)).toBe('Frantoio (conto proprio)')
    expect(placeLabel({ tank: { code: 'S1', sian_code: 'SIL1' }, tank_to: { code: 'S2', sian_code: '' }, lot: { lot_code: 'L2611-03' } })).toBe('S1 (SIL1) → S2 · L2611-03')
    expect(placeLabel({})).toBe('—')
    expect(documentLabel(line({ document_type: 'customer_ddt', document_number: 'DDT-7', document_date: '2026-11-24' }), t)).toBe('DDT del cliente · DDT-7 · 24/11/26')
    expect(documentLabel(line(), t)).toBe('—')
  })

  it('check a reason of 10 to 300 characters after the trim', () => {
    expect(reasonState('   breve   ')).toBe('short')
    expect(reasonState('Documento del cliente arrivato')).toBe('ok')
    expect(reasonState('x'.repeat(301))).toBe('long')
  })

  it('list the failed checks, the blocks first in the backend order', () => {
    const results = [
      { code: 'code_unverified', severity: 'warn', passed: false },
      { code: 'quantity_positive', severity: 'block', passed: true },
      { code: 'tank_code', severity: 'block', passed: false },
      { code: 'document_required', severity: 'warn', passed: false },
      { code: 'code_valid', severity: 'block', passed: false },
    ]
    expect(failedChecks(results).map((result) => result.code)).toEqual(['code_valid', 'tank_code', 'document_required', 'code_unverified'])
  })

  it('say the DOP/IGP rule of a code in plain words, without citing the guide', async () => {
    const forbidden = { code: 'code_valid', operation_code: 'T16', dop_forbidden: true }
    expect(checkDetail(t, forbidden)).toBe('Il codice T16 non si usa per l\'olio DOP/IGP: un travaso che lo mescola con altro olio è prima un cambio di origine.')
    await i18n.changeLanguage('en')
    expect(checkDetail(t, forbidden)).toBe('The code T16 is not used for PDO/PGI oil: a transfer that mixes it with other oil is a change of origin first.')
  })

  it('show the Italian detail of a refusal to an Italian user, the translated code to anyone else', async () => {
    const refusal = new ApiError('x', 409, { detail: 'La riga è già stata inviata: si corregge con una rettifica.', code: 'line_immutable' })
    expect(sianErrorText(refusal, 'sian.flyout.save_failed')).toBe('La riga è già stata inviata: si corregge con una rettifica.')
    await i18n.changeLanguage('en')
    expect(sianErrorText(refusal, 'sian.flyout.save_failed')).toBe('The line was already sent: it is corrected with a revision.')
    const derived = new ApiError('x', 400, { detail: 'oil_kg: campo derivato.', code: 'field_derived', field: 'oil_kg', hint: 'quantity' })
    expect(sianErrorText(derived, 'sian.flyout.save_failed')).toBe('The field oil_kg comes from the source. Correct the measured oil (oil correction).')
    const end = new ApiError('x', 400, { detail: 'La categoria finale cambia solo con un travaso.', code: 'field_derived', field: 'category_end', hint: 'category_end' })
    expect(sianErrorText(end, 'sian.flyout.save_failed'))
      .toBe('The field category_end comes from the source. The final category changes only with a transfer (T12, M1, M2) or a change of category.')
    expect(sianErrorText(new ApiError('x', 500, null), 'sian.flyout.save_failed')).toBe('Saving failed. (HTTP 500)')
    const unanalysed = new ApiError('x', 409, { detail: 'Senza analisi l\'olio molito resta in attesa: registra la classificazione con l\'analisi.',
      code: 'category_requires_classification', field: 'category', category: 'evo' })
    expect(sianErrorText(unanalysed, 'sian.flyout.save_failed')).toBe('Without an analysis the milled oil stays awaiting classification: record the classification with its analysis.')
    // a future day has its own code; a malformed one keeps invalid_date
    const future = new ApiError('x', 400, { detail: 'La certificazione non può essere futura.', code: 'date_in_future', field: 'certified_at' })
    expect(sianErrorText(future, 'sian.flyout.save_failed')).toBe('The date cannot be in the future (certified_at).')
    const malformed = new ApiError('x', 400, { detail: 'Data nel formato AAAA-MM-GG.', code: 'invalid_date', field: 'classified_on' })
    expect(sianErrorText(malformed, 'sian.flyout.save_failed')).toBe('Invalid date (classified_on).')
  })

  it('leave to a milling\'s draft the categories the quality policy does not block without the analysis', () => {
    expect(analysisBlockedCategories(null)).toEqual([])
    expect(analysisBlockedCategories({ classification_analysis_required: 'block', classification_analysis_required_lampante: 'confirm' })).toEqual(['evo', 'virgin'])
    expect(analysisBlockedCategories({ classification_analysis_required: 'confirm', classification_analysis_required_lampante: 'block' })).toEqual(['lampante'])
  })

  it('turn the address of "all" into the server filters, the deadline as the dashboard\'s ?due_state=', () => {
    const filters = allFilters(new URLSearchParams('ticket_id=40&due=overdue&heads=true&name=x'))
    // the server's rule (the open lines and those exported but not uploaded), never a client approximation
    expect(filters).toEqual({ ticket_id: '40', heads: 'true', due_state: 'overdue' })
    expect(allFilters(new URLSearchParams('due=soon&status=draft'))).toEqual({ status: 'draft', due_state: 'soon' })
    expect(allFilters(new URLSearchParams('due=late'))).toEqual({})
    expect(Object.fromEntries(operationsQuery({ due_state: 'soon' }))).toEqual({ due_state: 'soon', page: '1', page_size: '25' })
  })
})

describe('the review of a confirmation', () => {
  it('excludes the blocked lines and those of the same first confirmer, and groups the warnings by code', () => {
    const lines = [
      line({ id: 1 }),
      line({ id: 2 }),
      line({ id: 3 }),
      line({ id: 4, status: 'awaiting_second', confirmed_by: 'e2e.admin' }),
      line({ id: 5, status: 'awaiting_second', confirmed_by: 'admin' }),
    ]
    const results = new Map([
      [1, [{ code: 'code_unverified', severity: 'warn', passed: false }, { code: 'quantity_positive', severity: 'block', passed: true }]],
      [2, [{ code: 'tank_code', severity: 'block', passed: false }, { code: 'code_unverified', severity: 'warn', passed: false }]],
      [3, [{ code: 'code_unverified', severity: 'warn', passed: false }, { code: 'deadline', severity: 'warn', passed: false, days_late: 2 }]],
    ])
    const review = reviewOf(lines, results, 'e2e.admin')
    expect(review.blocked.map((entry) => entry.line.id)).toEqual([2])
    expect(review.blocked[0].checks.map((result) => result.code)).toEqual(['tank_code'])
    expect(review.fourEyes.map((item) => item.id)).toEqual([4])
    expect(review.candidates.map((item) => item.id)).toEqual([1, 3, 5])
    expect(review.warnings.map((warning) => [warning.code, warning.lines.map((item) => item.id)])).toEqual([
      ['code_unverified', [1, 3]], ['deadline', [3]],
    ])
  })
})

describe('the bodies of the writes', () => {
  it('a PATCH carries only the editable fields that changed, with the reason', () => {
    const before = line({ editable_fields: ['document_type', 'document_number', 'document_date', 'notes', 'category'] })
    const form = { document_type: 'customer_ddt', document_number: 'DDT-7', document_date: '', notes: '', category: 'pending', code: 'T0A',
      operation_date: '2026-11-20', cold_extraction: true, first_cold_pressing: false }
    expect(patchBody(before, form, '  Documento del cliente arrivato  ')).toEqual({
      document_type: 'customer_ddt', document_number: 'DDT-7', reason: 'Documento del cliente arrivato',
    })
    expect(patchBody(before, { ...form, document_type: '', document_number: '' }, 'motivo')).toBeNull()
    expect(patchBody(line({ document_date: '2026-11-20' }), { ...form, document_type: '', document_number: '', document_date: '' }, 'Data errata del documento'))
      .toEqual({ document_date: null, reason: 'Data errata del documento' })
  })

  it('an outcome line by line: only the lines with an outcome, the SIAN number of an accepted one required', () => {
    const rows = outcomeRows([{ id: 1, status: 'exported' }, { id: 2, status: 'accepted' }, { id: 3, status: 'exported' }])
    expect(rows.map((row) => row.id)).toEqual([1, 3])
    expect(outcomeBody(rows, '')).toEqual({ error: 'nothing' })
    const filled = [{ ...rows[0], outcome: 'accepted', number: '' }, { ...rows[1], outcome: 'rejected', message: ' Botte sconosciuta ' }]
    expect(outcomeBody(filled, '')).toEqual({ error: 'number_required' })
    filled[0].number = ' 2026/000123 '
    expect(outcomeBody(filled, 'acquired_with_errors')).toEqual({ body: {
      lines: [{ operation_id: 1, outcome: 'accepted', sian_operation_number: '2026/000123' }, { operation_id: 3, outcome: 'rejected', message: 'Botte sconosciuta' }],
      file_status: 'acquired_with_errors',
    } })
  })

  it('the policy sends only what changed: the checks as a whole object, a cleared date as null', () => {
    const policy = {
      sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2,
      sian_check_policies: { chronological_order: 'block' }, sian_export_adapter: 'provisional_csv_v0', sian_establishment_code: '',
      sian_operator_cuaa: '', sian_registry_start_date: '2026-11-01', sian_default_origin_code: '1', sian_measured_tolerance_percent: '0.00',
    }
    const form = {
      sian_confirm_roles: 'staff', sian_four_eyes: true, sian_rettifica_four_eyes: true, sian_due_warning_days: '4',
      sian_check_policies: { chronological_order: 'block', deadline: 'block' }, sian_export_adapter: 'provisional_csv_v0',
      sian_establishment_code: '', sian_operator_cuaa: '', sian_registry_start_date: '', sian_default_origin_code: '1',
      sian_measured_tolerance_percent: '0.00',
    }
    expect(policyChanges(policy, form)).toEqual({
      sian_confirm_roles: 'staff', sian_four_eyes: true, sian_due_warning_days: 4,
      sian_check_policies: { chronological_order: 'block', deadline: 'block' }, sian_registry_start_date: null,
    })
  })

  it('a code sends only what changed', () => {
    const code = { verified: false, valid_to: null, source: 'Guida v6 §8.13', description: 'T0A' }
    expect(codeChanges(code, { verified: true, valid_to: '', source: 'Guida v6 §8.13', description: 'T0A' })).toEqual({ verified: true })
    expect(codeChanges(code, { verified: false, valid_to: '2027-06-30', source: ' Specifica 2026 ', description: 'T0A' }))
      .toEqual({ valid_to: '2027-06-30', source: 'Specifica 2026' })
    expect(codeChanges(code, { verified: false, valid_to: '', source: 'Guida v6 §8.13', description: 'T0A' })).toBeNull()
  })

  it('the capacity in kg of a tank: two decimals, above zero, empty clears it', () => {
    expect(parseCapacityKg('916')).toBe('916.00')
    expect(parseCapacityKg('916,5')).toBe('916.50')
    expect(parseCapacityKg(' 0916.05 ')).toBe('916.05')
    expect(parseCapacityKg('')).toBeNull()
    expect(parseCapacityKg('0')).toBeUndefined()
    expect(parseCapacityKg('1.234')).toBeUndefined()
    expect(parseCapacityKg('-1')).toBeUndefined()
    expect(parseCapacityKg('1.234,5')).toBeUndefined()
  })

  it('the reconciliation shows what the registry has, the accepted kg first, and links the line', () => {
    expect(sianKg({ draft_kg: '48.00', confirmed_kg: null, exported_kg: null, accepted_kg: null })).toEqual({ key: 'draft_kg', kg: '48.00' })
    expect(sianKg({ draft_kg: '48.50', exported_kg: null, accepted_kg: '48.00' })).toEqual({ key: 'accepted_kg', kg: '48.00' })
    expect(sianKg({ available: true })).toBeNull()
    expect(registryLink({ ticketId: 40, operationId: 11 })).toBe('/sian_registry?tab=all&ticket_id=40&operation=11')
    expect(registryLink({ ticketId: 40 })).toBe('/sian_registry?tab=all&ticket_id=40')
  })
})
