import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import i18n from '../../../i18n'
import { ApiError, DATA_CHANGED_EVENT, describeError } from '../../../lib/api'
import SianRegistryPage from '../../../pages/SianRegistryPage'
import { renderUi } from '../../../test/renderUi'
import { checkDetail } from '../SianChecks'
import { classificationBody } from '../SianClassifyFlyout'
import { manualBody } from '../SianManualModal'
import { patchBody } from '../SianOperationFlyout'
import SianSubjectCodeField from '../SianSubjectCodeField'
import SianTankClassificationsLink from '../SianTankClassificationsLink'
import { categoryText, lotCodesText, parseDecimalInput, pendingLotsLeft, sianErrorText } from '../sianApi'
import { clearToasts, findToast } from '../../../test/toasts'

// The SIAN registry: a confirmation that must not re-run its checks on every reload of its line,
// the classification of the oil (T10/O0, T11/O1), the
// manual entry without a fact, the DOP/IGP fields and the values at the end of a line, the revision
// a line takes now (rettifica_actions), the new checks and refusals, the deadlines as the
// dashboard counts them, the subject code the customer's API gives.
const admin = { role: 'admin', username: 'e2e.admin', policy_roles: { sian_confirm_roles: 'admins' } }
const office = { role: 'office', username: 'e2e.office', policy_roles: { sian_confirm_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

const T0A = { id: 1, code: 'T0A', description: 'Carico di olive e produzione di olio conto terzi', unit: 'kg', requires_tank: false, requires_lot: false,
  requires_document: false, requires_category_end: false, third_party: true, valid_from: '2026-07-01', valid_to: null, verified: false, source: 'Guida v6' }
const line = (fields = {}) => ({
  id: 11, source_key: 'batch:5:T0A', revision: 0, action: 'insert', status: 'draft', is_head: true, code: T0A, needs_code: false,
  operation_date: '2026-11-24', due_date: '2026-11-30', due_state: 'ok', campaign: { id: 3, label: '2026/27' }, is_third_party: true,
  customer: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A', has_subject_code: false }, tank: null, tank_to: null, lot: null,
  delivery_note: null, ticket: { id: 40, queue_number: 12, campaign: '2026/27' }, milling_batch_id: 5, tank_movement_id: null, settlement_id: null,
  olives_kg: '333.50', oil_kg: '48.00', oil_liters: null, category: 'pending', category_end: '', certification: '', is_organic: false,
  origin_code: '1', origin_specific: '', is_organic_end: null, origin_code_end: '', origin_specific_end: '', cold_extraction: false,
  first_cold_pressing: false,
  dop: { harvest_date: null, harvest_time: null, milling_date: null, milling_time: null, vintage: null, collar_series_from: '', collar_series_to: '',
    package_capacity_liters: null, certificate_date: null, certificate_number: '' },
  document_type: '', document_number: '', document_date: null, notes: '', corrects_id: null, correction_reason: '', needs_review: false,
  check_results: [], checks_summary: { state: 'unchecked', blocks: 0, warnings: 0 }, registration_seq: null, confirmed_by: null, confirmed_at: null,
  second_confirmed_by: null, second_confirmed_at: null, submission: null, sian_operation_number: '', outcome_message: '', outcome_at: null,
  manual_entry: false, discarded: null, cancel_kind: null,
  editable_fields: ['document_type', 'document_number', 'document_date', 'notes', 'category', 'operation_date', 'cold_extraction', 'first_cold_pressing'],
  actions: ['edit', 'check', 'confirm', 'discard', 'manual'], created_by: null, created_at: '2026-11-24T18:00:00+01:00',
  updated_at: '2026-11-24T18:00:00+01:00', ...fields,
})
const detail = (fields = {}) => ({
  ...line(fields), source: { kind: 'batch', batch_id: 5, mode: 'T0A', ticket_id: 40 }, date_bounds: ['2026-11-23', '2026-11-24'],
  suggested_code: null, source_present: true, rettifica_actions: [],
  revisions: [{ id: 11, revision: 0, action: 'insert', status: 'draft', oil_kg: '48.00', oil_liters: null, olives_kg: '333.50',
    sian_operation_number: '', correction_reason: '', submission_id: null, created_at: '2026-11-24T18:00:00+01:00' }],
  history: [], ...fields,
})
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const CATEGORIES = [
  { code: 'evo', label: 'Olio extra vergine di oliva', with_origin: true },
  { code: 'virgin', label: 'Olio di oliva vergine', with_origin: true },
  { code: 'lampante', label: 'Olio di oliva lampante', with_origin: false },
  { code: 'pending', label: 'Olio in attesa di classificazione', with_origin: true },
]
const POLICY = {
  sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2, sian_default_origin_code: '1',
  categories: CATEGORIES, origin_codes: ['1', '2', '13'], manual_codes: ['O0', 'O1', 'T10', 'T11', 'Z'],
}
const TANK = { id: 4, code: 'S1', sian_code: 'S1', name: 'Botte Nord', retired_at: null,
  owners: [{ customer_id: 7, customer_number: 'F2ADM401', kg: '100.00', liters: '109.29' }, { customer_id: null, customer_number: null, kg: '20.00', liters: '21.86' }] }
const CLASSIFICATION = {
  id: 31, tank: { id: 4, code: 'S1', name: 'Botte Nord', sian_code: 'S1' }, owner: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' },
  is_mill: false, classified_on: '2026-11-25', category_from: 'pending', category_to: 'evo', kind: 'classification', kg: '100.00',
  analysis_ref: 'RdP 2026/118', reason: 'Analisi chimico-fisica e panel test', created_by: 'e2e.office', created_at: '2026-11-25T10:00:00+01:00',
  reversed: false, reversed_at: null, reversed_by: null, reverse_reason: '', source_key: 'classification:31',
  operation: { id: 51, code: 'T10', status: 'draft', revision: 0, action: 'insert' },
}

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
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, writes, reads }
}
const COMMON = [
  [/^GET \/sian\/codes\//, { results: [T0A] }],
  [/^GET \/admin-policy\/sian\//, POLICY],
  [/^GET \/campaigns\//, { results: [{ id: 3, label: '2026/27' }] }],
  [/^GET \/storage-tanks\//, page([TANK])],
]

function Where() {
  const location = useLocation()
  return <div data-test-subj="where">{`${location.pathname}${location.search}`}</div>
}
const renderPage = (user = admin, path = '/sian_registry') => renderUi(
  <Routes>
    <Route path="/sian_registry" element={<><SianRegistryPage user={user} /><Where /></>} />
    <Route path="*" element={<Where />} />
  </Routes>,
  { route: path },
)
const wrap = (node, path = '/') => renderUi(<Routes><Route path="*" element={<>{node}<Where /></>} /></Routes>, { route: path })
const sianUpdated = (ids = [11]) => act(() => {
  window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'sian.updated', operation_ids: ids } }))
})
const count = (list, pattern) => list.filter((item) => pattern.test(typeof item === 'string' ? item : `${item.method} ${item.path}`)).length

afterEach(async () => {
  clearToasts()
  vi.unstubAllGlobals()
  await i18n.changeLanguage('it')
})

describe('the confirmation of a line reloaded by sian.updated', () => {
  const checks = [
    { code: 'code_valid', severity: 'block', passed: true },
    { code: 'code_unverified', severity: 'warn', passed: false, operation_code: 'T0A' },
    { code: 'establishment_code', severity: 'warn', passed: false },
  ]

  it('checks once, whatever the reloads of its line, and keeps the warnings already ticked', async () => {
    let version = 0
    const { reads, writes } = server([
      // every reload gives a new object of the same line (its checks stored, a new updated_at)
      [/^GET \/sian\/operations\/11\//, () => { version += 1; return detail({ updated_at: `2026-11-25T09:00:0${version % 10}+01:00`, check_results: checks }) }],
      [/^POST \/sian\/operations\/check\//, { results: [{ id: 11, status: 'draft', checks, summary: { state: 'warn' } }] }],
      [/^POST \/sian\/operations\/confirm\//, { results: [{ id: 11, outcome: 'confirmed', status: 'confirmed' }], counts: { confirmed: 1 } }],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    fireEvent.click(await within(flyout).findByTestId('sian-op-confirm'))
    const modal = await screen.findByTestId('sian-confirm-modal')
    const warnings = await within(modal).findByTestId('sian-confirm-warnings')
    fireEvent.click(within(warnings).getByLabelText(/Codice non verificato/))
    expect(count(writes, /^POST \/sian\/operations\/check\//)).toBe(1)

    // the check published sian.updated, and so does anyone else's change: the flyout reloads its line
    const before = count(reads, /^\/sian\/operations\/11\//)
    for (let index = 0; index < 4; index += 1) sianUpdated()
    await waitFor(() => expect(count(reads, /^\/sian\/operations\/11\//)).toBe(before + 4))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })

    expect(count(writes, /^POST \/sian\/operations\/check\//)).toBe(1)
    expect(within(modal).queryByTestId('sian-confirm-checking')).toBeNull()
    expect(within(modal).getByTestId('sian-confirm-ack-code_unverified')).toBeChecked()
    fireEvent.click(within(modal).getByLabelText(/Codice dello stabilimento/))
    fireEvent.click(within(modal).getByTestId('sian-confirm-submit'))
    await waitFor(() => expect(screen.queryByTestId('sian-confirm-modal')).toBeNull())
    expect(writes.find((write) => write.path === '/sian/operations/confirm/').body).toEqual({ ids: [11], acknowledge: ['code_unverified', 'establishment_code'] })
    expect(count(writes, /^POST \/sian\/operations\/check\//)).toBe(1)
  })

  it('checks once from the tab too, while the registry reloads the selected lines', async () => {
    const { reads, writes } = server([
      [/^GET \/sian\/operations\/\?/, () => page([line({ id: 11, updated_at: new Date().toISOString() })])],
      [/^POST \/sian\/operations\/check\//, { results: [{ id: 11, status: 'draft', checks, summary: { state: 'warn' } }] }],
      ...COMMON,
    ])
    renderPage()
    fireEvent.click(await screen.findByTestId('checkboxSelectRow-11'))
    fireEvent.click(screen.getByTestId('sian-confirm'))
    const modal = await screen.findByTestId('sian-confirm-modal')
    fireEvent.click(within(await within(modal).findByTestId('sian-confirm-warnings')).getByLabelText(/Codice non verificato/))
    const before = count(reads, /^\/sian\/operations\/\?/)
    sianUpdated()
    sianUpdated()
    await waitFor(() => expect(count(reads, /^\/sian\/operations\/\?/)).toBe(before + 2))
    expect(count(writes, /^POST \/sian\/operations\/check\//)).toBe(1)
    expect(within(modal).getByTestId('sian-confirm-ack-code_unverified')).toBeChecked()
    // "Riprova" is the only other way to check again
  })
})

describe('the classifications of the oil', () => {
  it('lists the classifications of the tank of the address with their SIAN line, which opens', async () => {
    const { reads } = server([
      [/^GET \/sian\/classifications\/\?/, page([CLASSIFICATION, { ...CLASSIFICATION, id: 32, is_mill: true, owner: null, kind: 'declassification',
        category_from: 'evo', category_to: 'virgin', kg: '20.00', reversed: true, reversed_by: 'e2e.admin', reverse_reason: 'Campione sbagliato',
        operation: { id: 52, code: 'O1', status: 'cancelled', revision: 0, action: 'insert' } }])],
      [/^GET \/sian\/operations\/51\//, detail({ id: 51, source_key: 'classification:31', code: { ...T0A, code: 'T10' },
        source: { kind: 'classification', classification_id: 31, tank_id: 4 } })],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?tab=classifications&tank_id=4')
    const row = await screen.findByTestId('sian-classification-row-31')
    const query = new URLSearchParams(reads.find((path) => path.startsWith('/sian/classifications/?')).split('?')[1])
    expect(Object.fromEntries(query)).toEqual({ tank_id: '4', page: '1', page_size: '25' })
    expect(within(row).getByTestId('sian-classification-owner-31')).toHaveTextContent('F2ADM401 · Fase Collaudo A')
    // the guide's labels of the policy
    expect(within(row).getByTestId('sian-classification-categories-31')).toHaveTextContent('Olio in attesa di classificazione → Olio extra vergine di oliva')
    expect(within(row).getByTestId('sian-classification-kg-31')).toHaveTextContent('100 kg')
    expect(within(row).getByTestId('sian-classification-line-31')).toHaveTextContent('T10')
    const reversed = screen.getByTestId('sian-classification-row-32')
    expect(reversed).toHaveTextContent('Frantoio')
    expect(within(reversed).getByTestId('sian-classification-reversed-32')).toBeInTheDocument()
    // the office classifies, the reversal is the administrators'
    expect(screen.getByTestId('sian-classify-open')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-classification-reverse-31')).toBeNull()
    fireEvent.click(within(row).getByTestId('sian-classification-line-31'))
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(within(flyout).getByTestId('sian-op-source')).toHaveTextContent('Classificazione #31')
    // the key the register's manual entry asks for, small and copyable
    expect(within(flyout).getByTestId('sian-op-source-key')).toHaveTextContent('classification:31')
    expect(within(flyout).getByTestId('sian-op-source-key-copy')).toBeInTheDocument()
    fireEvent.click(within(flyout).getByTestId('sian-op-source-open'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=classifications&tank_id=4'))
  })

  it('says a failed read is a failure, never "no classification"', async () => {
    server([[/^GET \/sian\/classifications\/\?/, [{ detail: 'Errore interno' }, 500]], ...COMMON])
    renderPage(office, '/sian_registry?tab=classifications')
    expect(await screen.findByTestId('sian-classifications-error')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-classifications-empty')).toBeNull()
  })

  it('asks the server for the next page of the classifications, and for more rows per page from the first one', async () => {
    const many = (from) => Array.from({ length: 25 }, (_, index) => ({ ...CLASSIFICATION, id: from + index }))
    const { reads } = server([
      [/^GET \/sian\/classifications\/\?/, ({ path }) => ({ count: 60, next: null, previous: null,
        results: many(new URLSearchParams(path.split('?')[1]).get('page') === '2' ? 200 : 100) })],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?tab=classifications')
    await screen.findByTestId('sian-classification-row-100')
    fireEvent.click(screen.getByRole('button', { name: 'Pagina 2' }))
    expect(await screen.findByTestId('sian-classification-row-200')).toBeInTheDocument()
    const last = () => Object.fromEntries(new URLSearchParams(reads.filter((path) => path.startsWith('/sian/classifications/?')).at(-1).split('?')[1]))
    expect(last()).toMatchObject({ page: '2', page_size: '25' })
    fireEvent.change(screen.getByLabelText('Righe per pagina'), { target: { value: '50' } })
    await waitFor(() => expect(last()).toMatchObject({ page: '1', page_size: '50' }))
  })

  it('classifies the oil of a customer in a tank with an Idempotency-Key, and shows a refusal under the owner', async () => {
    let refuse = true
    const { writes } = server([
      [/^GET \/sian\/classifications\/\?/, () => page(refuse ? [] : [CLASSIFICATION])],
      [/^POST \/sian\/classifications\/$/, () => (refuse
        ? [{ detail: 'Il proprietario non ha olio in questa botte in quella data.', code: 'no_stock', tank_id: 4, customer_id: null }, 409]
        : [CLASSIFICATION, 201])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?tab=classifications&tank_id=4')
    expect(await screen.findByTestId('sian-classifications-empty')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sian-classify-open'))
    const flyout = await screen.findByTestId('sian-classify-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('sian-classify-tank')).toHaveValue('4'))
    const owner = within(flyout).getByTestId('sian-classify-owner')
    // the owners with oil in the tank, with their kg, the mill and another customer
    expect([...owner.querySelectorAll('option')].map((option) => option.textContent)).toEqual(
      ['—', 'F2ADM401 · 100 kg', 'Frantoio (conto proprio) · 20 kg', 'Un altro cliente…'])
    expect(within(flyout).getByTestId('sian-classify-save')).toBeDisabled()
    fireEvent.change(owner, { target: { value: 'mill' } })
    fireEvent.change(within(flyout).getByTestId('sian-classify-category-to'), { target: { value: 'evo' } })
    fireEvent.change(within(flyout).getByTestId('sian-classify-analysis'), { target: { value: 'RdP 2026/118' } })
    fireEvent.change(within(flyout).getByTestId('sian-classify-reason'), { target: { value: 'Analisi chimico-fisica e panel test' } })
    fireEvent.click(within(flyout).getByTestId('sian-classify-save'))
    expect(await within(flyout).findByText('Il proprietario non ha olio in questa botte in quella data.')).toBeInTheDocument()
    const first = writes.find((write) => write.path === '/sian/classifications/')
    expect(first.body).toEqual({ tank_id: 4, customer_id: null, category_to: 'evo', classified_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      analysis_ref: 'RdP 2026/118', reason: 'Analisi chimico-fisica e panel test' })
    expect(first.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    refuse = false
    fireEvent.change(owner, { target: { value: '7' } })
    fireEvent.click(within(flyout).getByTestId('sian-classify-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-classify-flyout')).toBeNull())
    expect(writes.filter((write) => write.path === '/sian/classifications/').at(-1).body.customer_id).toBe(7)
    await findToast('Classificazione registrata: 100 kg, bozza T10 nel registro.', 'green')
    expect(await screen.findByTestId('sian-classification-row-31')).toBeInTheDocument()
  })

  it('says which lots of the tank stay awaiting classification, after it and in a refusal without oil', async () => {
    let refuse = true
    server([
      [/^GET \/sian\/classifications\/\?/, () => page(refuse ? [] : [CLASSIFICATION])],
      [/^POST \/sian\/classifications\/$/, () => (refuse
        ? [{ detail: 'Il proprietario non ha olio in questa botte in quella data.', code: 'no_stock', tank_id: 4, customer_id: null,
          pending_lots_not_reclassified: [12] }, 409]
        : [{ ...CLASSIFICATION, warnings: [{ code: 'pending_lots_not_reclassified', severity: 'warning', run_ids: [12, 13] }] }, 201])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?tab=classifications&tank_id=4')
    fireEvent.click(await screen.findByTestId('sian-classify-open'))
    const flyout = await screen.findByTestId('sian-classify-flyout')
    await waitFor(() => expect(within(flyout).getByTestId('sian-classify-tank')).toHaveValue('4'))
    fireEvent.change(within(flyout).getByTestId('sian-classify-owner'), { target: { value: 'mill' } })
    fireEvent.change(within(flyout).getByTestId('sian-classify-category-to'), { target: { value: 'evo' } })
    fireEvent.change(within(flyout).getByTestId('sian-classify-reason'), { target: { value: 'Analisi chimico-fisica e panel test' } })
    fireEvent.click(within(flyout).getByTestId('sian-classify-save'))
    // all the owner's lots in attesa, bottled before or after the tank's last load: never "before" only
    const refusal = await within(flyout).findByText(/^Il proprietario non ha olio in questa botte in quella data\./)
    expect(refusal).toHaveTextContent(/^Il proprietario non ha olio in questa botte in quella data\. Il lotto imbottigliato con il suo olio resta in attesa di classificazione\.$/)
    expect(refusal).not.toHaveTextContent('ultimo carico')
    refuse = false
    fireEvent.click(within(flyout).getByTestId('sian-classify-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-classify-flyout')).toBeNull())
    const toast = await findToast('Classificazione registrata: 100 kg, bozza T10 nel registro.', 'yellow')
    expect(toast).toHaveTextContent("2 lotti imbottigliati prima dell'ultimo carico della botte restano in attesa di classificazione.")
  })

  it('counts the lots of a refusal without oil in both languages, whatever their load', () => {
    for (const [lng, one, other] of [
      ['it', 'Il lotto imbottigliato con il suo olio resta in attesa di classificazione.', 'I 3 lotti imbottigliati con il suo olio restano in attesa di classificazione.'],
      ['en', 'The lot bottled with their oil stays awaiting classification.', 'The 3 lots bottled with their oil stay awaiting classification.'],
    ]) {
      const fixed = i18n.getFixedT(lng)
      expect(pendingLotsLeft(fixed, [12], { noStock: true })).toBe(one)
      expect(pendingLotsLeft(fixed, [12, 13, 14], { noStock: true })).toBe(other)
    }
    expect(pendingLotsLeft(i18n.getFixedT('it'), [], { noStock: true })).toBeNull()
    // after a classification only the lots before the last load are left: that text stays
    expect(pendingLotsLeft(i18n.getFixedT('it'), [12])).toBe("Un lotto imbottigliato prima dell'ultimo carico della botte resta in attesa di classificazione.")
  })

  it('lists the codes of the lots as people do, the first two and how many more past three', async () => {
    const lots = (count) => Array.from({ length: count }, (_, index) => ({ id: index + 1, lot_code: `L26-000${index + 1}` }))
    const t = i18n.t.bind(i18n)
    expect(lotCodesText(t, lots(1))).toBe('L26-0001')
    expect(lotCodesText(t, lots(3))).toBe('L26-0001, L26-0002 e L26-0003')
    expect(lotCodesText(t, lots(4))).toBe('L26-0001, L26-0002 e altri 2')
    await i18n.changeLanguage('en')
    expect(lotCodesText(t, lots(3))).toBe('L26-0001, L26-0002 and L26-0003')
    expect(lotCodesText(t, lots(5))).toBe('L26-0001, L26-0002 and 3 more')
  })

  it('lets an administrator reverse a classification with a reason, the focus on the reason', async () => {
    const { writes } = server([
      [/^GET \/sian\/classifications\/\?/, page([CLASSIFICATION])],
      [/^POST \/sian\/classifications\/31\/reverse\//, [{ detail: 'La classificazione è già stornata.', code: 'already_reversed', classification_id: 31 }, 409]],
      ...COMMON,
    ])
    await i18n.changeLanguage('en')
    renderPage(admin, '/sian_registry?tab=classifications')
    fireEvent.click(await screen.findByTestId('sian-classification-reverse-31'))
    const modal = await screen.findByTestId('sian-classification-reverse-modal')
    await waitFor(() => expect(within(modal).getByTestId('sian-classification-reverse-reason')).toHaveFocus())
    fireEvent.change(within(modal).getByTestId('sian-classification-reverse-reason'), { target: { value: 'Analisi del campione sbagliato' } })
    fireEvent.click(within(modal).getByTestId('sian-classification-reverse-confirm'))
    expect(await within(modal).findByTestId('sian-classification-reverse-error')).toHaveTextContent('The classification is already reversed.')
    const write = writes.find((item) => item.path === '/sian/classifications/31/reverse/')
    expect(write.body).toEqual({ reason: 'Analisi del campione sbagliato' })
    expect(write.headers['Idempotency-Key']).toBeTruthy()
  })

  it('warns after a reversal of the lots it leaves in its category (lots_not_restored), naming them', async () => {
    const reverseWith = async (warnings) => {
      server([
        [/^GET \/sian\/classifications\/\?/, page([CLASSIFICATION])],
        [/^POST \/sian\/classifications\/31\/reverse\//, { ...CLASSIFICATION, reversed: true, reversed_by: 'e2e.admin', warnings }],
        ...COMMON,
      ])
      const { unmount } = renderPage(admin, '/sian_registry?tab=classifications')
      fireEvent.click(await screen.findByTestId('sian-classification-reverse-31'))
      const modal = await screen.findByTestId('sian-classification-reverse-modal')
      fireEvent.change(within(modal).getByTestId('sian-classification-reverse-reason'), { target: { value: 'Analisi del campione sbagliato' } })
      fireEvent.click(within(modal).getByTestId('sian-classification-reverse-confirm'))
      await waitFor(() => expect(screen.queryByTestId('sian-classification-reverse-modal')).toBeNull())
      const toast = await findToast('Classificazione #31 stornata.')
      const shown = { color: toast.getAttribute('data-toast-color'), text: toast.textContent }
      unmount()
      clearToasts()
      vi.unstubAllGlobals()
      return shown
    }
    const notRestored = (codes) => [{ code: 'lots_not_restored', severity: 'warning', run_ids: codes.map((_, index) => 21 + index),
      lots: codes.map((lot_code, index) => ({ id: 21 + index, lot_code })) }]
    expect(await reverseWith(notRestored(['L26-0001', 'L26-0002']))).toEqual({ color: 'yellow',
      text: 'Classificazione #31 stornata.I lotti L26-0001 e L26-0002 non tornano in attesa di classificazione: controllane la categoria.' })
    expect((await reverseWith(notRestored(['L26-0001']))).text)
      .toContain('Il lotto L26-0001 non torna in attesa di classificazione: controllane la categoria.')
    // a long list is capped: the first two, and how many more
    expect((await reverseWith(notRestored(['L26-0001', 'L26-0002', 'L26-0003', 'L26-0004', 'L26-0005']))).text)
      .toContain('I lotti L26-0001, L26-0002 e altri 3 non tornano in attesa di classificazione')
    expect(await reverseWith([])).toEqual({ color: 'green', text: 'Classificazione #31 stornata.' })
  })

  it('builds the body of a classification: the mill as null, the starting category only when chosen', () => {
    const form = { tank_id: '4', owner: 'mill', customer_id: '', classified_on: '2026-11-25', category_to: 'virgin', category_from: '',
      analysis_ref: '  ', reason: ' Perdita dei requisiti dell\'extra vergine ' }
    expect(classificationBody(form)).toEqual({ tank_id: 4, customer_id: null, classified_on: '2026-11-25', category_to: 'virgin',
      reason: 'Perdita dei requisiti dell\'extra vergine' })
    expect(classificationBody({ ...form, owner: 'other', customer_id: '9', category_from: 'evo' })).toMatchObject({ customer_id: 9, category_from: 'evo' })
    expect(classificationBody({ ...form, owner: 'other', customer_id: '' })).toBeNull()
    expect(classificationBody({ ...form, category_to: 'pending' })).toBeNull()
    expect(classificationBody({ ...form, reason: 'corto' })).toBeNull()
  })

  it('links a tank to its classifications in the registry, for the staff only', () => {
    wrap(<SianTankClassificationsLink tank={{ id: 4, code: 'S1' }} user={office} />, '/tanks')
    fireEvent.click(screen.getByTestId('sian-tank-classifications'))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=classifications&tank_id=4')
  })

  it('hides the link from a role without the registry', () => {
    wrap(<SianTankClassificationsLink tank={{ id: 4, code: 'S1' }} user={{ role: 'tablet' }} />)
    expect(screen.queryByTestId('sian-tank-classifications')).toBeNull()
  })
})

describe('the manual entry without a fact', () => {
  it('records an O0 of the mill\'s oil from the registry, then opens the line it recorded', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/\?/, page([])],
      [/^POST \/sian\/operations\/manual\//, [detail({ id: 61, source_key: `manual:${'a'.repeat(32)}`, status: 'accepted', manual_entry: true,
        code: { ...T0A, code: 'O0', third_party: false }, customer: null, source: { kind: 'manual' }, actions: ['rettifica'], editable_fields: [] }), 201]],
      [/^GET \/sian\/operations\/61\//, detail({ id: 61, source_key: `manual:${'a'.repeat(32)}`, status: 'accepted', manual_entry: true,
        code: { ...T0A, code: 'O0', third_party: false }, customer: null, source: { kind: 'manual' }, actions: ['rettifica'], editable_fields: [],
        source_present: false, rettifica_actions: ['cancel'] })],
      ...COMMON,
    ])
    renderPage()
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    expect(within(modal).queryByTestId('sian-manual-source-key')).toBeNull()
    fireEvent.change(within(modal).getByTestId('sian-manual-code'), { target: { value: 'O0' } })
    // the mill's oil: no customer
    expect(within(modal).queryByTestId('sian-manual-customer')).toBeNull()
    expect(within(modal).getByTestId('sian-manual-mill')).toBeInTheDocument()
    await waitFor(() => expect(within(modal).getByTestId('sian-manual-tank').querySelectorAll('option')).toHaveLength(2))
    fireEvent.change(within(modal).getByTestId('sian-manual-tank'), { target: { value: '4' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-kg'), { target: { value: '20,5' } })
    expect(within(modal).getByTestId('sian-manual-category')).toHaveValue('pending')
    fireEvent.change(within(modal).getByTestId('sian-manual-category-end'), { target: { value: 'evo' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-number'), { target: { value: '2026/O0-1' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-date'), { target: { value: '2026-11-24' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-reason'), { target: { value: 'Classificazione inserita sul portale' } })
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    const write = writes.find((item) => item.path === '/sian/operations/manual/')
    expect(write.body).toEqual({
      code: 'O0', operation_date: '2026-11-24', sian_operation_number: '2026/O0-1', reason: 'Classificazione inserita sul portale', tank_id: 4,
      customer_id: null, oil_kg: '20.50', category: 'pending', category_end: 'evo', notes: '', is_organic: false, origin_code: '1',
    })
    expect(write.headers['Idempotency-Key']).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('operation=61'))
    expect(await screen.findByTestId('sian-op-source')).toHaveTextContent('Inserimento manuale sul portale, senza un fatto del gestionale')
    // no fact, no key to copy: "Su un fatto del gestionale" would refuse it
    expect(screen.queryByTestId('sian-op-source-key')).toBeNull()
    expect(screen.queryByTestId('sian-op-source-key-copy')).toBeNull()
  })

  it('names the codes the server allows when it refuses one, and keeps the office out', async () => {
    server([
      [/^GET \/sian\/operations\/\?/, page([])],
      [/^POST \/sian\/operations\/manual\//, [{ detail: 'x', code: 'invalid_code', field: 'code', allowed: ['O0', 'O1', 'T10', 'T11', 'Z'] }, 400]],
      ...COMMON,
    ])
    await i18n.changeLanguage('en')
    renderPage()
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.change(within(modal).getByTestId('sian-manual-code'), { target: { value: 'Z' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-kg'), { target: { value: '5' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-number'), { target: { value: '2026/Z-1' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-reason'), { target: { value: 'Operazione generica sul portale' } })
    // Z needs its notes
    expect(within(modal).getByTestId('sian-manual-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('sian-manual-notes'), { target: { value: 'Rettifica di giacenza concordata con ICQRF' } })
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    expect(await within(modal).findByTestId('sian-manual-error')).toHaveTextContent('Code not allowed: only O0, O1, T10, T11, Z are recorded.')
  })

  it('is not offered to the office while the policy keeps it to the administrators', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([])], ...COMMON])
    renderPage(office)
    await screen.findByTestId('sian-empty')
    expect(screen.queryByTestId('sian-manual-open')).toBeNull()
  })

  it('builds the body: the customer for T10 and T11 only, the origin only for a category that has one', () => {
    const form = { code: 'T11', operation_date: '2026-11-24', sian_operation_number: ' 2026/1 ', reason: 'Cambio inserito sul portale', tank_id: '4',
      customer_id: '7', oil_kg: '10', category: 'evo', category_end: 'lampante', notes: '', origin_code: '2', origin_specific: ' Puglia ', is_organic: true }
    expect(manualBody(form, POLICY)).toEqual({ code: 'T11', operation_date: '2026-11-24', sian_operation_number: '2026/1', reason: 'Cambio inserito sul portale',
      tank_id: 4, customer_id: 7, oil_kg: '10.00', category: 'evo', category_end: 'lampante', notes: '', is_organic: true, origin_code: '2',
      origin_specific: 'Puglia' })
    expect(manualBody({ ...form, customer_id: '' }, POLICY)).toBeNull()
    expect(manualBody({ ...form, code: 'O1' }, POLICY).customer_id).toBeNull()
    expect(manualBody({ ...form, category: 'lampante', category_end: 'lampante' }, POLICY)).not.toHaveProperty('origin_code')
    expect(manualBody({ ...form, oil_kg: '1,234' }, POLICY)).toBeNull()
  })
})

describe('the new fields of a line', () => {
  const DOP = { harvest_date: '2026-11-20', harvest_time: '07:30', milling_date: '2026-11-21', milling_time: null, vintage: 2026,
    collar_series_from: '', collar_series_to: '', package_capacity_liters: null, certificate_date: null, certificate_number: '' }

  it('edits the DOP/IGP fields of a draft, checking the litres before the PATCH', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, detail({ certification: 'dop', origin_code: '13', origin_specific: 'Terra di Bari', dop: DOP,
        editable_fields: ['document_type', 'document_number', 'document_date', 'notes', 'harvest_date', 'harvest_time', 'milling_date', 'milling_time',
          'vintage', 'collar_series_from', 'collar_series_to', 'package_capacity_liters', 'certificate_date', 'certificate_number'] })],
      [/^PATCH \/sian\/operations\/11\//, ({ init }) => detail({ certification: 'dop', dop: { ...DOP, ...JSON.parse(init.body) } })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const section = await screen.findByTestId('sian-op-dop')
    expect(within(section).getByTestId('sian-op-dop-harvest_time')).toHaveValue('07:30')
    expect(within(section).getByTestId('sian-op-dop-vintage')).toHaveValue(2026)
    fireEvent.change(within(section).getByTestId('sian-op-dop-milling_time'), { target: { value: '08:15' } })
    fireEvent.change(within(section).getByTestId('sian-op-dop-package_capacity_liters'), { target: { value: '0,7505' } })
    fireEvent.change(within(section).getByTestId('sian-op-dop-collar_series_from'), { target: { value: 'A000100' } })
    fireEvent.change(screen.getByTestId('sian-op-reason'), { target: { value: 'Dati del piano di controllo DOP' } })
    fireEvent.click(screen.getByTestId('sian-op-save'))
    // litres with 3 decimals at most (the server answers 400 invalid_value too): nothing is sent
    expect(await within(section).findByText('Valore non valido: Capacità della confezione.')).toBeInTheDocument()
    expect(writes.filter((write) => write.method === 'PATCH')).toEqual([])
    fireEvent.change(within(section).getByTestId('sian-op-dop-package_capacity_liters'), { target: { value: '0,75' } })
    fireEvent.click(screen.getByTestId('sian-op-save'))
    expect(await screen.findByTestId('sian-op-saved')).toBeInTheDocument()
    expect(writes.find((write) => write.method === 'PATCH').body).toEqual({
      milling_time: '08:15', collar_series_from: 'A000100', package_capacity_liters: '0.750', reason: 'Dati del piano di controllo DOP',
    })
  })

  it('shows the DOP/IGP fields, the category at the end and the origin at the end of a line sent, read-only', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ status: 'accepted', certification: 'dop', dop: { ...DOP, package_capacity_liters: '0.750' }, editable_fields: [],
        actions: ['rettifica'], code: { ...T0A, code: 'T11' }, category: 'evo', category_end: 'virgin', origin_code_end: '1', origin_specific_end: '',
        is_organic_end: false, sian_operation_number: '2026/9', rettifica_actions: ['update'], source_present: true })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const values = await screen.findByTestId('sian-op-dop-values')
    expect(values).toHaveTextContent('07:30')
    expect(values).toHaveTextContent('0,750 L')
    expect(screen.getByTestId('sian-op-category-value')).toHaveTextContent('Olio extra vergine di oliva')
    expect(screen.getByTestId('sian-op-category-end-value')).toHaveTextContent('Olio di oliva vergine')
    expect(screen.getByTestId('sian-op-origin-end')).toHaveTextContent('Macro-area 1')
  })

  // the "committente" of a triangulation of the own account, by its customer number (never a name)
  it('names the principal customer of a line by its number, or by its id from a backend that sends only that', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ principal_customer_id: 9, principal_customer: { id: 9, customer_number: 'C0009' } })],
      [/^GET \/sian\/operations\/12\//, detail({ id: 12, principal_customer_id: 9 })],
      [/^GET \/sian\/operations\/\?/, page([line(), line({ id: 12 })])],
      ...COMMON,
    ])
    const { unmount } = renderPage(admin, '/sian_registry?operation=11')
    const named = await screen.findByTestId('sian-op-principal-customer')
    expect(named).toHaveTextContent('Cliente C0009 (triangolazione)')
    expect(named).not.toHaveTextContent('n. 9')
    unmount()
    renderPage(admin, '/sian_registry?operation=12')
    expect(await screen.findByTestId('sian-op-principal-customer')).toHaveTextContent('Cliente n. 9 (triangolazione)')
  })

  it('edits the category at the end where the line lists it', () => {
    const before = line({ code: { code: 'T12' }, category: 'evo', category_end: 'evo', editable_fields: ['notes', 'category_end'] })
    const form = { document_type: '', document_number: '', document_date: '', notes: '', category: 'evo', category_end: 'virgin', code: 'T12',
      operation_date: '2026-11-24', cold_extraction: false, first_cold_pressing: false }
    expect(patchBody(before, form, 'Travaso con declassamento')).toEqual({ category_end: 'virgin', reason: 'Travaso con declassamento' })
  })

  it('offers only the revision the line takes: the update while the fact is there, and says why not the cancellation', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, detail({ status: 'accepted', sian_operation_number: '2026/1', actions: ['rettifica'], editable_fields: [],
        source_present: true, rettifica_actions: ['update'] })],
      [/^POST \/sian\/operations\/11\/rettifica\//, [{ detail: "Il fatto c'è ancora nel gestionale: storna il fatto alla sorgente, l'annullamento nasce da solo.",
        code: 'source_present', operation_id: 11 }, 409]],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    fireEvent.click(await screen.findByTestId('sian-op-rettifica'))
    const modal = await screen.findByTestId('sian-rettifica-modal')
    expect(within(modal).getByTestId('sian-rettifica-action-update')).toBeInTheDocument()
    expect(within(modal).queryByTestId('sian-rettifica-action-cancel')).toBeNull()
    expect(within(modal).getByTestId('sian-rettifica-source-present')).toHaveTextContent('storna il fatto alla sorgente')
    fireEvent.change(within(modal).getByTestId('sian-rettifica-reason'), { target: { value: 'Olio misurato da correggere' } })
    fireEvent.click(within(modal).getByTestId('sian-rettifica-confirm'))
    expect(await within(modal).findByTestId('sian-rettifica-error')).toHaveTextContent('storna il fatto alla sorgente')
    expect(writes.find((write) => write.path === '/sian/operations/11/rettifica/').body).toEqual({ reason: 'Olio misurato da correggere', action: 'update' })
  })

  it('cancels a line whose fact is gone, the only revision it takes', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, detail({ status: 'accepted', sian_operation_number: '2026/1', actions: ['rettifica'], editable_fields: [],
        source_present: false, rettifica_actions: ['cancel'] })],
      [/^POST \/sian\/operations\/11\/rettifica\//, [detail({ id: 21, revision: 1, action: 'cancel', corrects_id: 11 }), 201]],
      [/^GET \/sian\/operations\/21\//, detail({ id: 21, revision: 1, action: 'cancel', corrects_id: 11 })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    fireEvent.click(await screen.findByTestId('sian-op-rettifica'))
    const modal = await screen.findByTestId('sian-rettifica-modal')
    expect(within(modal).queryByTestId('sian-rettifica-action-update')).toBeNull()
    expect(within(modal).getByTestId('sian-rettifica-source-gone')).toBeInTheDocument()
    fireEvent.change(within(modal).getByTestId('sian-rettifica-reason'), { target: { value: 'Molitura passata in botte' } })
    fireEvent.click(within(modal).getByTestId('sian-rettifica-confirm'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('operation=21'))
    expect(writes.find((write) => write.path === '/sian/operations/11/rettifica/').body).toEqual({ reason: 'Molitura passata in botte', action: 'cancel' })
  })
})

describe('the sources of a line', () => {
  it('names the labelling of a TL1 lot (TL2) and opens the bottling', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ source_key: 'run:9:TL2', code: { ...T0A, code: 'TL2', unit: 'l' }, oil_kg: null, oil_liters: '75.00',
        lot: { bottling_run_id: 9, lot_code: 'L2611-03' }, source: { kind: 'run', bottling_run_id: 9, lot_code: 'L2611-03', labelling: true } })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    expect(await screen.findByTestId('sian-op-source')).toHaveTextContent('Etichettatura del lotto L2611-03 (confezionamento #9)')
    fireEvent.click(screen.getByTestId('sian-op-source-open'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/bottling'))
  })

  it('opens the bottling order of a customer\'s lot', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ source_key: 'run:9:TL', code: { ...T0A, code: 'TL', unit: 'l' }, oil_kg: null, oil_liters: '75.00',
        lot: { bottling_run_id: 9, lot_code: 'L2611-03' }, source: { kind: 'run', bottling_run_id: 9, lot_code: 'L2611-03', order_id: 14, labelling: false } })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    fireEvent.click(await screen.findByTestId('sian-op-source-open'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/bottling\?order=14$/))
  })

  it('opens the finished goods\' stock for a lot of the mill (L2) and for the DDT of its sale (S1)', async () => {
    const run = { source_key: 'run:9:L2', code: { ...T0A, code: 'L2', unit: 'l' }, oil_kg: null, oil_liters: '75.00',
      lot: { bottling_run_id: 9, lot_code: 'L2611-03' }, source: { kind: 'run', bottling_run_id: 9, lot_code: 'L2611-03', labelling: true } }
    server([[/^GET \/sian\/operations\/11\//, detail(run)], [/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    const { unmount } = renderPage(office, '/sian_registry?operation=11')
    fireEvent.click(await screen.findByTestId('sian-op-source-open'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/products?tab=stock'))
    unmount()

    const sale = { source_key: 'ddt:4:9', code: { ...T0A, code: 'S1', unit: 'l' }, source: { kind: 'ddt', delivery_note_id: 4, bottling_run_id: 9 } }
    server([[/^GET \/sian\/operations\/11\//, detail(sale)], [/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(office, '/sian_registry?operation=11')
    fireEvent.click(await screen.findByTestId('sian-op-source-open'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/products?tab=stock'))
  })

  it('lets the office choose the code of organic oil that lost its qualification in a transfer', async () => {
    const { writes } = server([
      [/^GET \/sian\/codes\//, { results: [T0A, { ...T0A, id: 9, code: 'T11', description: 'Cambio di categoria o qualifica conto terzi' }] }],
      [/^GET \/sian\/operations\/11\//, detail({ source_key: 'declass:70:bio:7', code: null, needs_code: true, suggested_code: 'T11',
        source: { kind: 'declass', movement_id: 70, side: 'bio', tank_id: 4 }, editable_fields: ['document_type', 'document_number', 'document_date', 'notes', 'code'],
        check_results: [{ code: 'code_valid', severity: 'block', passed: false, needs_code: true, suggested_code: 'T11' }],
        checks_summary: { state: 'block', blocks: 1, warnings: 0 } })],
      [/^PATCH \/sian\/operations\/11\//, detail({ code: { ...T0A, code: 'T11' }, needs_code: false })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    expect(await screen.findByTestId('sian-op-source')).toHaveTextContent('Perdita della qualifica biologica dell\'olio della botte di destinazione (travaso #70)')
    fireEvent.click(await screen.findByTestId('sian-use-suggested-code'))
    expect(screen.getByTestId('sian-op-code')).toHaveValue('T11')
    fireEvent.change(screen.getByTestId('sian-op-reason'), { target: { value: 'Olio biologico miscelato con convenzionale' } })
    fireEvent.click(screen.getByTestId('sian-op-save'))
    expect(await screen.findByTestId('sian-op-saved')).toBeInTheDocument()
    expect(writes.find((write) => write.method === 'PATCH').body).toEqual({ code: 'T11', reason: 'Olio biologico miscelato con convenzionale' })
  })
})

describe('the new checks, refusals and labels', () => {
  const t = i18n.t.bind(i18n)

  it('explains the new checks and their details', () => {
    expect(checkDetail(t, { code: 'dop_fields_required', missing: ['harvest_time', 'vintage'] })).toBe('Da completare: Ora della raccolta, Annata (campagna).')
    expect(checkDetail(t, { code: 'original_registered', original_id: 11, original_status: 'exported' }))
      .toBe('Riga originale #11: Esportata. Serve il suo esito acquisito con il numero SIAN.')
    expect(checkDetail(t, { code: 'code_valid', operation_code: 'T16', dop_forbidden: true })).toContain('non si usa per l\'olio DOP/IGP')
    expect(checkDetail(t, { code: 'category_consistent', problems: ['classification_from_pending'], category: 'virgin', category_end: 'evo' }))
      .toBe('Una classificazione (T10, O0) parte dall\'olio in attesa di classificazione; un cambio di categoria (T11, O1) non torna «in attesa». · Da Olio di oliva vergine a Olio extra vergine di oliva.')
    expect(checkDetail(t, { code: 'origin_required', problem: 'specific_missing', origin_code: '1', origin_code_end: '2', at_end: true }))
      .toBe('A fine operazione: Questa macro-area richiede l\'origine specifica (per un DOP/IGP la denominazione). · Macro-area 2.')
    expect(checkDetail(t, { code: 'origin_required', problem: 'not_certified', origin_code: '13' })).toBe('Le origini 12, 13 e 14 sono solo per l\'olio DOP/IGP. · Macro-area 13.')
    expect(checkDetail(t, { code: 'document_required', document_type: 'see_notes', invoice_reference_missing: true }))
      .toBe('Nelle note manca il riferimento alla fattura d\'acquisto dell\'olio ceduto (molenda).')
    expect(t('sian.checks.dop_fields_required')).toBe('Campi DOP/IGP')
    expect(t('sian.check_help.original_registered')).toContain('importa prima l\'esito')
  })

  it('translates the new refusals, the queue\'s one too', async () => {
    await i18n.changeLanguage('en')
    for (const [code, text] of [['source_present', 'reverse the fact at its source'], ['concurrent_change', 'refresh and try again'],
      ['no_stock', 'no oil in this tank'], ['already_reversed', 'already reversed']]) {
      expect(sianErrorText(new ApiError('x', 409, { detail: 'Italiano', code }), 'sian.flyout.save_failed')).toContain(text)
    }
    expect(sianErrorText(new ApiError('x', 400, { detail: 'x', code: 'before_registry_start', registry_start: '2026-07-01' }), 'sian.load_failed'))
      .toBe('The date is before the start of the SIAN register (01/07/2026).')
    // the queue removal of a partita with a line sent (409 sian_line_sent): offline.codes
    expect(describeError(new ApiError('x', 409, { detail: 'La partita ha righe già inviate', code: 'sian_line_sent' }), 'Removal failed'))
      .toBe('The partita has lines already sent to the SIAN register: it cannot be removed from the queue.')
  })

  it('labels the categories with the guide\'s wording of the policy in Italian, the translation in English', async () => {
    expect(categoryText('evo', POLICY, t)).toBe('Olio extra vergine di oliva')
    expect(categoryText('pending', { categories: [{ code: 'pending', label: 'Olio in attesa', with_origin: true }] }, t)).toBe('Olio in attesa')
    await i18n.changeLanguage('en')
    expect(categoryText('lampante', POLICY, i18n.t.bind(i18n))).toBe('Lampante olive oil')
  })

  it('reads a decimal typed with a comma as the API\'s string, never a float', () => {
    expect(parseDecimalInput('100,5', 2)).toBe('100.50')
    expect(parseDecimalInput('0.75', 3)).toBe('0.750')
    expect(parseDecimalInput('', 2)).toBeNull()
    expect(parseDecimalInput('0', 2)).toBeUndefined()
    expect(parseDecimalInput('1.2345', 3)).toBeUndefined()
    expect(parseDecimalInput('1e3', 2)).toBeUndefined()
  })
})

describe('the subject code the customer\'s API gives', () => {
  it('shows the current code and follows a reload of the customer', () => {
    server([])
    const { rerender } = wrap(<SianSubjectCodeField customer={{ id: 7, sian_subject_code: 'SOG123' }} user={office} />)
    expect(screen.getByTestId('sian-subject-code-state')).toHaveTextContent('Codice attuale: SOG123')
    expect(screen.getByTestId('sian-subject-code-input')).toHaveValue('SOG123')
    expect(screen.getByTestId('sian-subject-code-save')).toBeDisabled()
    rerender(<SianSubjectCodeField customer={{ id: 7, sian_subject_code: 'SOG456' }} user={office} />)
    expect(screen.getByTestId('sian-subject-code-state')).toHaveTextContent('Codice attuale: SOG456')
    expect(screen.getByTestId('sian-subject-code-input')).toHaveValue('SOG456')
  })
})
