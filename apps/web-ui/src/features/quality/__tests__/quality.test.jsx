import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { notifications } from '@mantine/notifications'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: () => {} }),
}))

import i18n from '../../../i18n'
import { renderUi } from '../../../test/renderUi'
import { ApiError } from '../../../lib/api'
import QualityPage from '../../../pages/QualityPage'
import { analysisBody } from '../AnalysisFlyout'
import ClassificationQualitySection, { EMPTY_QUALITY, analysesQuery, pendingConfirmations } from '../ClassificationQualitySection'
import { lineChanges } from '../LinesTab'
import { readingBody } from '../MillingsTab'
import QualityPolicyPanel, { policyChanges } from '../QualityPolicyPanel'
import { coldText } from '../QualityTanksTab'
import { registryChanges } from '../RegistriesTab'
import { sampleBody } from '../SampleFlyout'
import { subjectText } from '../SamplesTab'
import {
  analysisHint, celsiusText, classificationQuality, decimalText, isQualityRefusal, parameterBody, qualityErrorText,
} from '../qualityApi'

// The quality's forms and their bodies, the policy panel, the quality page with its tabs, the
// analysis and the confirmations of a classification.
const admin = { role: 'admin', username: 'e2e.admin' }
const office = { role: 'office', username: 'e2e.office' }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results) => ({ count: results.length, next: null, previous: null, results })

// the toasts on screen (notify), oldest first
const shownToasts = () => [...document.querySelectorAll('[data-toast-color]')].map((node) => ({ color: node.getAttribute('data-toast-color'), text: node.textContent }))
const expectToast = (text, color = 'green') => waitFor(() => expect(shownToasts()).toContainEqual({ color, text: expect.stringContaining(text) }))

function server(routes) {
  const writes = []
  const reads = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(full)
    else writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null, headers: init.headers ?? {} })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer({ method, path: full, init }) : answer
        if (value?.raw) return value.raw // a file (the sign's PDF), not JSON
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes, reads }
}

const POLICY = {
  classification_analysis_required: 'block', classification_analysis_required_lampante: 'confirm', analysis_sample_after_last_load: 'block',
  analysis_max_age_days: 60, lab_accreditation_check: 'confirm', panel_recognition_check: 'confirm', cold_flag_mode: 'suggest',
  quality_document_retention_years: 5, cold_declaration_submitted_on: null, cold_declaration_ref: '', cold_declaration_withdrawn_on: null,
  analysis_parameters_required: 'confirm', analysis_representativeness: 'confirm', cold_temperature_points: [],
  updated_at: null, updated_by_username: null,
}
const ANALYSIS = {
  id: 9, report_number: '118/26', report_date: '2026-11-25', proposed_category: 'virgin', proposal_reasons: [],
  sample: { id: 4, code: 'C26-0001', tank: { id: 4, code: 'S1' }, owner: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' }, is_mill: false },
}
const TANK_VIEW = {
  tank: { id: 4, code: 'S1', name: 'Botte Nord', sian_code: 'S1', capacity_liters: '5000.00', capacity_kg: null, retired: false },
  kg: '480.00', cold: { cold_extraction: true, first_cold_pressing: false },
  owners: [{ customer: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' }, is_mill: false, kg: '480.00', category: 'pending',
    categories: { pending: '480.00' }, pending_kg: '480.00', oldest_pending_on: '2026-11-25', due_on: '2027-01-10', due_state: 'ok',
    classification_state: 'sample_sent', latest_sample: null, latest_analysis: null, provenance: {}, harvest_campaign: '2026/27',
    cold_extraction: false, first_cold_pressing: false, warnings: [] }],
  sign: { printed_at: null, outdated: true, content: {}, printed: null },
  warnings: [{ code: 'tank_sign_outdated', severity: 'warning', printed_at: null }],
}

beforeEach(async () => {
  await i18n.changeLanguage('it')
})
afterEach(() => {
  vi.unstubAllGlobals()
  notifications.clean()
})

describe('quality bodies', () => {
  it('parses the decimals of the parameters and refuses too many', () => {
    expect(decimalText('0,80', 2)).toBe('0.80')
    expect(decimalText('0.801', 2)).toBeNull()
    expect(decimalText('abc', 2)).toBeNull()
    expect(decimalText('', 2)).toBe('')
    const { body, invalid } = parameterBody({ free_acidity: '0,30', k_ext: '0.15', k_ext_wavelength: '268', median_defect: '0.05' })
    expect(body).toEqual({ free_acidity: '0.30', k_ext: '0.15', k_ext_wavelength: '268' })
    expect(invalid).toEqual(['median_defect'])
    expect(celsiusText('26,9')).toBe('26.9')
    expect(celsiusText('60.1')).toBeNull()
    expect(celsiusText('-5.0')).toBe('-5.0')
    expect(celsiusText('24.55')).toBeNull()
  })

  it('builds a sample for a tank and its owner, a partita or a lot', () => {
    const form = {
      subject: 'tank', tank_id: '4', owner: '7', ticket_id: '', bottling_run_id: '', purpose: 'classification', day: '2026-11-20', time: '08:30',
      laboratory_id: '2', sent_to_lab_on: '2026-11-21', method: 'EN ISO 5555', aliquot_count: '3', seal_numbers: 'S-1', sampling_point: '',
      sampled_by_text: '', operator_aliquot_location: '', represented_kg: '', notes: '',
    }
    expect(sampleBody(form)).toEqual({ purpose: 'classification', tank_id: 4, customer_id: 7, sampled_at: '2026-11-20T08:30:00',
      aliquot_count: 3, method: 'EN ISO 5555', seal_numbers: 'S-1', laboratory_id: 2, sent_to_lab_on: '2026-11-21' })
    expect(sampleBody({ ...form, owner: 'mill' }).customer_id).toBeNull()
    expect(sampleBody({ ...form, purpose: 'official_control' })).toBeNull() // the operator's aliquot is required
    expect(sampleBody({ ...form, laboratory_id: '' })).toBeNull() // sent without a laboratory
    expect(sampleBody({ ...form, subject: 'partita', ticket_id: '40' })).toMatchObject({ ticket_id: 40 })
    expect(sampleBody({ ...form, subject: 'partita', ticket_id: '40' }).tank_id).toBeUndefined()
    expect(sampleBody({ ...form, represented_kg: '0' })).toBeNull()
    expect(sampleBody({ ...form, time: '', day: '2026-11-20' }).sampled_at).toBe('2026-11-20')
  })

  it('builds an analysis, a reading, a line and a registry', () => {
    const form = { sample_id: '4', report_number: ' 118/26 ', report_date: '2026-11-25', received_on: '', laboratory_id: '', panel_id: '3',
      lab_category: '', notes: '', k_ext_wavelength: '270', free_acidity: '0.81', k232: '2.10' }
    expect(analysisBody(form)).toEqual({ sample_id: 4, report_number: '118/26', report_date: '2026-11-25', free_acidity: '0.81', k232: '2.10',
      panel_id: 3 })
    expect(analysisBody({ ...form, free_acidity: '0.811' })).toBeNull()
    expect(readingBody(5, { point: 'malaxer_paste', day: '2026-11-25', time: '09:15', celsius: '26,9' })).toEqual({
      milling_batch_id: 5, point: 'malaxer_paste', celsius: '26.9', measured_at: '2026-11-25T09:15:00' })
    expect(readingBody(5, { point: 'malaxer_paste', day: '2026-11-25', time: '09:15', celsius: '61' })).toBeNull()
    expect(readingBody(5, { point: 'press', day: '2026-11-25', time: '', celsius: '24' }).measured_at).toBe('2026-11-25') // now on the server
    const line = { id: 1, code: 'L1', name: 'Linea 1', extraction_system: '', is_active: true, capacity_t_per_8h: null,
      vegetation_water_m3_per_t: null, wet_pomace_kg_per_kg: null, notes: '' }
    expect(lineChanges(line, { ...line, extraction_system: 'centrifuge_2ph', capacity_t_per_8h: '12,5', vegetation_water_m3_per_t: '',
      wet_pomace_kg_per_kg: '' })).toEqual({ body: { extraction_system: 'centrifuge_2ph', capacity_t_per_8h: '12.5' }, invalid: [] })
    expect(lineChanges(null, { code: 'L 2', name: '', extraction_system: '', is_active: true, capacity_t_per_8h: '', vegetation_water_m3_per_t: '',
      wet_pomace_kg_per_kg: '', notes: '' }).invalid).toEqual(['code', 'name'])
    const lab = { id: 2, name: 'Lab', accreditation_body: 'ACCREDIA', accreditation_number: '1L', accreditation_expires_on: null,
      accredited_tests: '', notes: '', is_active: true }
    expect(registryChanges('laboratory', lab, { ...lab, accreditation_expires_on: '2027-06-30' })).toEqual({ accreditation_expires_on: '2027-06-30' })
    expect(registryChanges('panel', null, { name: ' Panel ', recognition_ref: '', review_due_on: '', notes: '', is_active: true })).toEqual({
      name: 'Panel', recognition_ref: '', review_due_on: null, notes: '' })
  })

  it('names the quality fields of a classification and the confirmations still missing', () => {
    expect(classificationQuality(EMPTY_QUALITY)).toEqual({})
    expect(classificationQuality({ analysisId: '9', acknowledge: ['lab_not_accredited'], overrideReason: ' Motivo della conferma ' })).toEqual({
      analysis_id: 9, acknowledge: ['lab_not_accredited'], override_reason: 'Motivo della conferma' })
    const warnings = [{ code: 'analysis_missing', reason_required: true }]
    expect(pendingConfirmations(warnings, { ...EMPTY_QUALITY, acknowledge: ['analysis_missing'] }).map((item) => item.code)).toEqual(['override_reason'])
    expect(pendingConfirmations(warnings, { analysisId: '', acknowledge: ['analysis_missing'], overrideReason: 'Declassata su decisione' })).toEqual([])
    expect(String(analysesQuery(4, 7))).toBe('tank_id=4&usable=true&customer_id=7')
    expect(String(analysesQuery(4, null))).toBe('tank_id=4&usable=true&owner=mill')
  })

  it('translates the refusals by code, the Italian detail as it is', async () => {
    const refusal = new ApiError('x', 409, { detail: 'L\'analisi non dimostra la categoria scelta.', code: 'analysis_does_not_support' })
    expect(isQualityRefusal(refusal)).toBe(true)
    expect(isQualityRefusal(new ApiError('x', 409, { code: 'no_stock' }))).toBe(false)
    expect(qualityErrorText(refusal, 'quality.analyses.failed')).toBe('L\'analisi non dimostra la categoria scelta.')
    await i18n.changeLanguage('en')
    expect(qualityErrorText(refusal, 'quality.analyses.failed')).toBe('The analysis does not prove the chosen category.')
    expect(coldText(i18n.t.bind(i18n), { cold_extraction: true, first_cold_pressing: false })).toBe('Cold extraction')
    expect(subjectText(i18n.t.bind(i18n), { subject: 'partita', ticket: { queue_number: 12 } })).toBe('Partita no. 12')
  })

  it('sends the two waxes and tells a refused category from a missing parameter (Q-2, Q-6)', () => {
    expect(parameterBody({ waxes: '140', waxes_c40_c46: '290' }).body).toEqual({ waxes: '140', waxes_c40_c46: '290' })
    expect(parameterBody({ waxes_c40_c46: '290.5' }).invalid).toEqual(['waxes_c40_c46'])
    const missing = { proposed_category: 'virgin', proposal: { status: { evo: 'unknown', virgin: 'met' },
      missing: [{ parameter: 'ethyl_esters', category: 'evo' }] } }
    expect(analysisHint(missing, 'evo')).toBe('parameters')
    expect(analysisHint(missing, 'virgin')).toBeNull()
    expect(analysisHint(missing, 'lampante')).toBe('below')
    const panel = { proposed_category: null, proposal: { status: { evo: 'unknown', virgin: 'unknown' },
      missing: [{ parameter: 'median_defect', category: 'evo' }, { parameter: 'median_defect', category: 'virgin' }] } }
    expect(analysisHint(panel, 'virgin')).toBe('refused')
    const out = { proposed_category: 'virgin', proposal: { status: { evo: 'failed', virgin: 'met' }, missing: [] } }
    expect(analysisHint(out, 'evo')).toBe('refused')
    expect(analysisHint({ proposed_category: 'virgin' }, 'evo')).toBe('refused') // a body without the status: by the ranks
    expect(analysisHint(null, 'evo')).toBeNull()
    expect(isQualityRefusal(new ApiError('x', 409, { code: 'parameter_missing' }))).toBe(true)
    expect(isQualityRefusal(new ApiError('x', 409, { code: 'analysis_not_representative' }))).toBe(true)
  })
})

describe('the quality policy panel', () => {
  it('sends only what changed, the numbers as numbers and the empty dates as null', () => {
    const form = { ...Object.fromEntries(Object.entries(POLICY).map(([key, value]) => [key, value === null ? '' : String(value)])) }
    expect(policyChanges(POLICY, { ...form, analysis_max_age_days: '', cold_flag_mode: 'off', cold_declaration_submitted_on: '2026-10-01' })).toEqual({
      analysis_max_age_days: null, cold_flag_mode: 'off', cold_declaration_submitted_on: '2026-10-01' })
  })

  it('lets an administrator save the declaration and shows a refused field', async () => {
    let refuse = true
    const { writes } = server([
      [/^GET \/admin-policy\/quality\/$/, POLICY],
      [/^PATCH \/admin-policy\/quality\/$/, () => (refuse
        ? [{ detail: 'Regole della qualità non valide.', code: 'invalid_policy', errors: { cold_declaration_submitted_on: 'La data non può essere futura.' } }, 400]
        : { ...POLICY, cold_declaration_submitted_on: '2026-10-01', cold_declaration_ref: 'DICH-1' })],
    ])
    const onSaved = vi.fn()
    renderUi(<QualityPolicyPanel user={admin} onSaved={onSaved} />)
    const day = await screen.findByTestId('policy-quality-cold-declaration-submitted-on')
    expect(screen.getByTestId('policy-quality-save')).toBeDisabled()
    fireEvent.change(day, { target: { value: '2026-10-01' } })
    fireEvent.change(screen.getByTestId('policy-quality-cold-declaration-ref'), { target: { value: 'DICH-1' } })
    fireEvent.click(screen.getByTestId('policy-quality-save'))
    expect(await screen.findByText('La data non può essere futura.')).toBeInTheDocument()
    expect(writes[0].body).toEqual({ cold_declaration_submitted_on: '2026-10-01', cold_declaration_ref: 'DICH-1' })
    expect(onSaved).not.toHaveBeenCalled()
    refuse = false
    fireEvent.click(screen.getByTestId('policy-quality-save'))
    expect(await screen.findByTestId('policy-quality-saved')).toBeInTheDocument()
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('sends the points of the "a freddo" as a list in their order, and the new rules (Q-2, Q-3, Q-7)', async () => {
    const form = { ...Object.fromEntries(Object.entries(POLICY).map(([key, value]) => [key, value === null ? '' : String(value)])) }
    expect(policyChanges(POLICY, { ...form, cold_temperature_points: ['process_water', 'malaxer_paste'] })).toEqual({
      cold_temperature_points: ['malaxer_paste', 'process_water'] })
    expect(policyChanges({ ...POLICY, cold_temperature_points: ['press'] }, { ...form, cold_temperature_points: ['press'] })).toEqual({})
    const { writes } = server([
      [/^GET \/admin-policy\/quality\/$/, POLICY],
      [/^PATCH \/admin-policy\/quality\/$/, ({ init }) => ({ ...POLICY, ...JSON.parse(init.body) })],
    ])
    renderUi(<QualityPolicyPanel user={admin} onSaved={vi.fn()} />)
    const points = await screen.findByTestId('policy-quality-cold-temperature-points')
    fireEvent.click(within(points).getByLabelText('Acqua di processo'))
    fireEvent.click(within(points).getByLabelText('Pasta in gramola'))
    fireEvent.change(screen.getByTestId('policy-quality-analysis-parameters-required'), { target: { value: 'block' } })
    fireEvent.change(screen.getByTestId('policy-quality-analysis-representativeness'), { target: { value: 'block' } })
    fireEvent.click(screen.getByTestId('policy-quality-save'))
    expect(await screen.findByTestId('policy-quality-saved')).toBeInTheDocument()
    expect(writes[0].body).toEqual({ analysis_parameters_required: 'block', analysis_representativeness: 'block',
      cold_temperature_points: ['malaxer_paste', 'process_water'] })
    expect(within(points).getByLabelText('Pasta in gramola')).toBeChecked()
    expect(within(points).getByLabelText('Pressa')).not.toBeChecked()
  })

  it('is read-only for the office', async () => {
    const { writes } = server([[/^GET \/admin-policy\/quality\/$/, POLICY]])
    renderUi(<QualityPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-quality-readonly')).toBeInTheDocument()
    expect(screen.getByTestId('policy-quality-cold-flag-mode')).toBeDisabled()
    expect(screen.queryByTestId('policy-quality-save')).toBeNull()
    expect(writes).toEqual([])
  })

  it('shows a failed read as an error with a retry, never as the defaults', async () => {
    server([[/^GET \/admin-policy\/quality\/$/, [{ detail: 'Errore' }, 500]]])
    renderUi(<QualityPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-quality-error')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-quality-save')).toBeNull()
  })

  it('reads the policy again from the retry of a failed read', async () => {
    let calls = 0
    const { reads } = server([[/^GET \/admin-policy\/quality\/$/, () => (calls++ === 0 ? [{ detail: 'Servizio non disponibile.' }, 503] : POLICY)]])
    renderUi(<QualityPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-quality-error')).toHaveTextContent('Servizio non disponibile.')
    const retry = screen.getByTestId('policy-quality-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-quality-readonly')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-quality-error')).toBeNull()
    expect(reads.filter((path) => path === '/admin-policy/quality/')).toHaveLength(2)
  })

  // GET /quality/retention/ (ADMINS): the samples of the campaigns ended before the cutoff, their analyses and test reports
  const REPORT = { retention_years: 5, cutoff: '2021-11-25', samples: 1, analyses: 2, certificates: 1, automatic_purge: false }
  const items = (node) => within(node).getAllByRole('listitem').map((item) => item.textContent)

  it('shows the administrators the quality documents past their retention, read again once the years are saved', async () => {
    const { reads, writes } = server([
      [/^GET \/admin-policy\/quality\/$/, POLICY],
      [/^PATCH \/admin-policy\/quality\/$/, ({ init }) => ({ ...POLICY, ...JSON.parse(init.body) })],
      [/^GET \/quality\/retention\/$/, () => (writes.length ? { ...REPORT, retention_years: 1, cutoff: '2025-11-25', samples: 4, analyses: 1 } : REPORT)],
    ])
    renderUi(<QualityPolicyPanel user={admin} onSaved={vi.fn()} />)
    const report = await screen.findByTestId('policy-quality-retention')
    expect(await within(report).findByTestId('policy-quality-retention-cutoff')).toHaveTextContent('Campagne finite da oltre 5 anni (prima del 25/11/21):')
    expect(items(within(report).getByTestId('policy-quality-retention-counts'))).toEqual(['1 campione', '2 analisi', '1 rapporto di prova allegato'])
    expect(report).toHaveTextContent('Il gestionale non cancella nulla in automatico.')
    fireEvent.change(screen.getByTestId('policy-quality-quality-document-retention-years'), { target: { value: '1' } })
    fireEvent.click(screen.getByTestId('policy-quality-save'))
    expect(await screen.findByTestId('policy-quality-saved')).toBeInTheDocument()
    expect(writes[0].body).toEqual({ quality_document_retention_years: 1 })
    await waitFor(() => expect(within(report).getByTestId('policy-quality-retention-cutoff')).toHaveTextContent('Campagne finite da oltre 1 anno (prima del 25/11/25):'))
    expect(items(within(report).getByTestId('policy-quality-retention-counts'))).toEqual(['4 campioni', '1 analisi', '1 rapporto di prova allegato'])
    expect(reads.filter((path) => path === '/quality/retention/')).toHaveLength(2)
  })

  it('says when nothing is past the retention, and never asks the office for the report', async () => {
    const { reads } = server([
      [/^GET \/admin-policy\/quality\/$/, POLICY],
      [/^GET \/quality\/retention\/$/, { ...REPORT, samples: 0, analyses: 0, certificates: 0 }],
    ])
    const { unmount } = renderUi(<QualityPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-quality-retention-none')).toHaveTextContent('Nessun campione né analisi oltre il periodo di conservazione.')
    expect(screen.queryByTestId('policy-quality-retention-counts')).toBeNull()
    unmount()
    reads.length = 0
    renderUi(<QualityPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-quality-readonly')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-quality-retention')).toBeNull()
    expect(reads).not.toContain('/quality/retention/')
  })

  it('shows a failed read of the report as an error with a retry, never as nothing past the retention', async () => {
    let attempts = 0
    server([
      [/^GET \/admin-policy\/quality\/$/, POLICY],
      [/^GET \/quality\/retention\/$/, () => {
        attempts += 1
        return attempts === 1 ? [{ detail: 'Errore interno.' }, 500] : REPORT
      }],
    ])
    renderUi(<QualityPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-quality-retention-error')).toHaveTextContent('Errore interno.')
    expect(screen.queryByTestId('policy-quality-retention-none')).toBeNull()
    expect(screen.queryByTestId('policy-quality-retention-counts')).toBeNull()
    fireEvent.click(screen.getByTestId('policy-quality-retention-error-retry'))
    expect(await screen.findByTestId('policy-quality-retention-counts')).toHaveTextContent('2 analisi')
    expect(screen.queryByTestId('policy-quality-retention-error')).toBeNull()
  })

  it('shows the server\'s refusal of the retention years on the field, and keeps the report as it was', async () => {
    const { reads } = server([
      [/^GET \/admin-policy\/quality\/$/, POLICY],
      [/^PATCH \/admin-policy\/quality\/$/, [{ detail: 'Regole della qualità non valide.', code: 'invalid_policy',
        errors: { quality_document_retention_years: 'Assicurati che questo valore sia minore o uguale a 30.' } }, 400]],
      [/^GET \/quality\/retention\/$/, REPORT],
    ])
    renderUi(<QualityPolicyPanel user={admin} onSaved={vi.fn()} />)
    await screen.findByTestId('policy-quality-retention-counts')
    const years = screen.getByTestId('policy-quality-quality-document-retention-years')
    fireEvent.change(years, { target: { value: '31' } })
    fireEvent.click(screen.getByTestId('policy-quality-save'))
    // Mantine names the error in the field's description
    await waitFor(() => expect(years).toHaveAccessibleDescription(expect.stringContaining('Assicurati che questo valore sia minore o uguale a 30.')))
    expect(screen.getByTestId('policy-quality-retention-counts')).toHaveTextContent('2 analisi')
    expect(reads.filter((path) => path === '/quality/retention/')).toHaveLength(1)
  })
})

describe('the quality page', () => {
  const renderPage = (user, path = '/quality') => renderUi(<QualityPage user={user} />, { route: path })

  it('opens on the tanks with their deadline and sign, and prints a sign', async () => {
    const opened = vi.fn(() => ({}))
    vi.stubGlobal('open', opened)
    URL.createObjectURL = vi.fn(() => 'blob:sign')
    URL.revokeObjectURL = vi.fn()
    const { writes } = server([
      [/^GET \/quality\/laboratories\//, []], [/^GET \/quality\/panels\//, []],
      [/^GET \/quality\/tanks\/\?/, page([TANK_VIEW])],
      [/^POST \/quality\/tanks\/4\/sign\/$/, () => ({ raw: { ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/pdf' }), blob: async () => new Blob(['%PDF'], { type: 'application/pdf' }) } })],
    ])
    renderPage(office)
    const row = await screen.findByTestId('quality-tank-row-S1')
    expect(within(row).getByTestId('quality-tank-category-4-0')).toHaveTextContent('In attesa di classificazione')
    expect(within(row).getByTestId('quality-tank-due-4-0')).toHaveTextContent('Entro il 10/01/27')
    expect(within(row).getByTestId('quality-tank-stage-4-0')).toHaveTextContent('Campione inviato')
    expect(within(row).getByTestId('quality-tank-cold-4')).toHaveTextContent('Estratto a freddo')
    expect(within(row).getByTestId('quality-tank-sign-state-4')).toHaveTextContent('Da aggiornare')
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('data-test-subj'))).toEqual([
      'quality-tab-tanks', 'quality-tab-samples', 'quality-tab-analyses', 'quality-tab-millings', 'quality-tab-registries', 'quality-tab-lines'])
    fireEvent.click(within(row).getByTestId('quality-tank-sign-4'))
    await waitFor(() => expect(opened).toHaveBeenCalled())
    expect(writes.map((write) => `${write.method} ${write.path}`)).toEqual(['POST /quality/tanks/4/sign/'])
    await expectToast('Cartello della botte S1 stampato.')
  })

  it('shows a failed read of the tanks as an error, never as no tank', async () => {
    server([[/^GET \/quality\/laboratories\//, []], [/^GET \/quality\/panels\//, []], [/^GET \/quality\/tanks\/\?/, [{ detail: 'Errore' }, 500]]])
    renderPage(office)
    expect(await screen.findByTestId('quality-tanks-error')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-tanks-empty')).toBeNull()
  })

  it('records a sample and lists it; the viewer-like roles never get the writes', async () => {
    const SAMPLE = { id: 1, code: 'C26-0001', campaign: { id: 3, label: '2026/27' }, sampled_at: '2026-11-25T10:00:00+01:00', subject: 'tank',
      tank: { id: 4, code: 'S1', name: 'Botte Nord' }, owner: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' }, is_mill: false,
      ticket: null, milling_batch: null, bottling_run: null, represented_kg: '480.00', purpose: 'classification', laboratory: null,
      sent_to_lab_on: null, voided: false, analyses: [] }
    let created = false
    const { writes } = server([
      [/^GET \/quality\/laboratories\//, [{ id: 2, name: 'Laboratorio Prova', is_active: true, state: 'accredited' }]], [/^GET \/quality\/panels\//, []],
      [/^GET \/quality\/samples\/\?/, () => page(created ? [SAMPLE] : [])],
      [/^GET \/storage-tanks\//, page([{ id: 4, code: 'S1', name: 'Botte Nord', retired_at: null, owners: [{ customer_id: 7, customer_number: 'F2ADM401', kg: '480.00' }] }])],
      [/^POST \/quality\/samples\/$/, () => {
        created = true
        return [SAMPLE, 201]
      }],
    ])
    renderPage(office, '/quality?tab=samples')
    expect(await screen.findByTestId('quality-samples-empty')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('quality-sample-new'))
    const flyout = await screen.findByTestId('quality-sample-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('quality-sample-tank').querySelectorAll('option').length).toBeGreaterThan(0))
    fireEvent.change(within(flyout).getByTestId('quality-sample-tank'), { target: { value: '4' } })
    fireEvent.change(within(flyout).getByTestId('quality-sample-owner'), { target: { value: '7' } })
    fireEvent.change(within(flyout).getByTestId('quality-sample-laboratory'), { target: { value: '2' } })
    fireEvent.click(within(flyout).getByTestId('quality-sample-save'))
    await waitFor(() => expect(screen.queryByTestId('quality-sample-flyout')).toBeNull())
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/quality/samples/', body: { tank_id: 4, customer_id: 7, purpose: 'classification', laboratory_id: 2 } })
    expect(writes[0].headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(await screen.findByTestId('quality-sample-row-C26-0001')).toBeInTheDocument()
    await expectToast('Campione C26-0001 registrato.')
  })

  // the certificate is a file of the protected archive: a blob: URL has the app's origin, so it is
  // saved to disk with the server's name, never opened in a tab (lib/download.js)
  it('downloads the certificate of an analysis with the server\'s name, never opening it in a tab', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({})
    const saved = []
    const made = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function recordClick() { saved.push(this.download) })
    const { createObjectURL, revokeObjectURL } = URL
    URL.createObjectURL = vi.fn((blob) => {
      made.push(blob)
      return 'blob:certificate'
    })
    URL.revokeObjectURL = vi.fn()
    try {
      const xhtml = '<html xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></html>'
      const { reads } = server([
        [/^GET \/quality\/analyses\/9\/certificate\/$/, () => ({ raw: { ok: true, status: 200, json: async () => null, blob: async () => new Blob([xhtml], { type: 'application/xml' }),
          headers: new Headers({ 'Content-Type': 'application/xml', 'Content-Disposition': "attachment; filename*=utf-8''rapporto%20118-26.xml" }) } })],
        [/^GET \/quality\/analyses\/\?/, page([{ ...ANALYSIS, certificate: { filename: 'rapporto 118-26.xml' }, classification_ids: [], voided: false, laboratory: null, panel: null, proposal: { out_of_range: [] },
          parameters: [], readings: [] }])],
        [/^GET \/quality\/laboratories\//, []], [/^GET \/quality\/panels\//, []],
      ])
      renderPage(office, '/quality?tab=analyses')
      fireEvent.click(await screen.findByTestId('quality-analysis-certificate-9'))
      await waitFor(() => expect(saved).toEqual(['rapporto 118-26.xml']))
      expect(reads).toContain('/quality/analyses/9/certificate/')
      expect(open).not.toHaveBeenCalled()
      expect(made[0].type).toBe('application/octet-stream')
      expect(shownToasts()).toEqual([])
    } finally {
      open.mockRestore()
      click.mockRestore()
      URL.createObjectURL = createObjectURL
      URL.revokeObjectURL = revokeObjectURL
    }
  })

  it('shows the lines read-only to the office and editable by an administrator', async () => {
    const LINE = { id: 1, code: 'L1', name: 'Linea 1', extraction_system: '', is_active: true, capacity_t_per_8h: null, vegetation_water_m3_per_t: null,
      wet_pomace_kg_per_kg: null, notes: '', warnings: [{ code: 'extraction_system_unset', severity: 'warning' }] }
    const { writes } = server([
      [/^GET \/quality\/laboratories\//, []], [/^GET \/quality\/panels\//, []], [/^GET \/processing-lines\/$/, [LINE]],
      [/^PATCH \/processing-lines\/1\/$/, { ...LINE, extraction_system: 'press', warnings: [] }],
    ])
    const view = renderPage(office, '/quality?tab=lines')
    expect(await screen.findByTestId('quality-lines-readonly')).toBeInTheDocument()
    expect(await screen.findByTestId('quality-line-warning-L1-extraction_system_unset')).toBeInTheDocument()
    expect(screen.queryByTestId('quality-line-edit-L1')).toBeNull()
    view.unmount()
    renderPage(admin, '/quality?tab=lines')
    fireEvent.click(await screen.findByTestId('quality-line-edit-L1'))
    const flyout = await screen.findByTestId('quality-line-flyout')
    fireEvent.change(within(flyout).getByTestId('quality-line-system'), { target: { value: 'press' } })
    fireEvent.click(within(flyout).getByTestId('quality-line-save'))
    await waitFor(() => expect(screen.queryByTestId('quality-line-flyout')).toBeNull())
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: '/processing-lines/1/', body: { extraction_system: 'press' } })
  })
})

describe('the analysis of a classification', () => {
  it('lists the analyses of the tank and owner, warns above the proposal and asks the confirmations', async () => {
    const { reads } = server([[/^GET \/quality\/analyses\/\?/, page([ANALYSIS])]])
    const onChange = vi.fn()
    const { rerender } = renderUi(
      <>
        <ClassificationQualitySection tankId="4" customerId={7} categoryTo="evo" value={{ ...EMPTY_QUALITY, analysisId: '9' }} onChange={onChange} />
      </>,
    )
    expect(await screen.findByTestId('sian-classify-analysis-above')).toHaveTextContent('Vergine')
    expect(reads[0]).toMatch(/^\/quality\/analyses\/\?tank_id=4&usable=true&customer_id=7/)
    fireEvent.change(screen.getByTestId('sian-classify-analysis-id'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith(EMPTY_QUALITY)
    rerender(
      <>
        <ClassificationQualitySection tankId="4" customerId={7} categoryTo="lampante" value={EMPTY_QUALITY} onChange={onChange}
          confirmation={[{ code: 'analysis_missing', severity: 'warning', reason_required: true, category: 'lampante' }]} />
      </>,
    )
    const confirmation = await screen.findByTestId('sian-classify-confirmation')
    fireEvent.click(within(confirmation).getByTestId('sian-classify-ack-analysis_missing'))
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_QUALITY, acknowledge: ['analysis_missing'] })
    fireEvent.change(within(confirmation).getByTestId('sian-classify-override-reason'), { target: { value: 'Declassata su decisione' } })
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_QUALITY, overrideReason: 'Declassata su decisione' })
  })
})
