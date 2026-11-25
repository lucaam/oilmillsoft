import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import SianRegistryPage from '../../../pages/SianRegistryPage'
import { DATA_CHANGED_EVENT } from '../../../lib/api'

// ADM-4 (amministrazione-sian-pacchetti.md §9.5, §9.6): the registry's lines by tab, the
// confirmation with the checks, the warnings to acknowledge, the deadline's reason and the four
// eyes; the row's flyout with the derived fields, the edit with a reason, the actions of the
// policy; the export of the confirmed lines; a failed read that never looks like "no lines".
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
  origin_code: '1', origin_specific: '', cold_extraction: false, first_cold_pressing: false, document_type: '', document_number: '',
  document_date: null, notes: '', corrects_id: null, correction_reason: '', needs_review: false, check_results: [],
  checks_summary: { state: 'unchecked', blocks: 0, warnings: 0 }, registration_seq: null, confirmed_by: null, confirmed_at: null,
  second_confirmed_by: null, second_confirmed_at: null, submission: null, sian_operation_number: '', outcome_message: '', outcome_at: null,
  manual_entry: false, discarded: null, cancel_kind: null,
  editable_fields: ['document_type', 'document_number', 'document_date', 'notes', 'category', 'operation_date', 'cold_extraction', 'first_cold_pressing'],
  actions: ['edit', 'check', 'confirm', 'discard', 'manual'], created_by: null, created_at: '2026-11-24T18:00:00+01:00',
  updated_at: '2026-11-24T18:00:00+01:00', ...fields,
})
const detail = (fields = {}) => ({
  ...line(fields), source: { kind: 'batch', batch_id: 5, mode: 'T0A', ticket_id: 40 }, date_bounds: ['2026-11-23', '2026-11-24'],
  suggested_code: null, revisions: [{ id: 11, revision: 0, action: 'insert', status: 'draft', oil_kg: '48.00', oil_liters: null, olives_kg: '333.50',
    sian_operation_number: '', correction_reason: '', submission_id: null, created_at: '2026-11-24T18:00:00+01:00' }],
  history: [{ event_type: 'sian.draft_created', created_at: '2026-11-24T18:00:00+01:00', actor: null, reason: null, status: 'draft' }],
  ...fields,
})
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const POLICY = { sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2 }

// a fetch that answers by "METHOD path" (regex) or path prefix; `writes` collects the writes
function server(routes) {
  const writes = []
  const reads = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(full)
    else writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null, headers: init.headers ?? {} })
    for (const [pattern, answer] of routes) {
      if (typeof pattern === 'string' ? full.startsWith(pattern) : pattern.test(`${method} ${full}`)) {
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
  [/^GET \/sian\/codes\//, { results: [T0A, { ...T0A, id: 2, code: 'T0B', description: 'Carico in botte' }] }],
  [/^GET \/admin-policy\/sian\//, POLICY],
  [/^GET \/campaigns\//, { results: [{ id: 3, label: '2026/27' }] }],
]

function Where() {
  const location = useLocation()
  return <div data-test-subj="where">{`${location.pathname}${location.search}`}</div>
}
const renderPage = (user = admin, path = '/sian_registry') => render(
  <EuiProvider colorMode="light">
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/sian_registry" element={<><SianRegistryPage user={user} /><Where /></>} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  </EuiProvider>,
)
const selectRow = (id) => fireEvent.click(screen.getByTestId(`checkboxSelectRow-${id}`))

afterEach(() => {
  toasts.length = 0
  vi.unstubAllGlobals()
})

describe('SianRegistryPage: the lines to review', () => {
  it('lists the drafts by deadline with their badges, and asks the server only for the open ones', async () => {
    const { reads } = server([
      [/^GET \/sian\/operations\/\?/, page([
        line({ id: 11, due_state: 'overdue', due_date: '2026-11-20', checks_summary: { state: 'block', blocks: 1, warnings: 0 },
          check_results: [{ code: 'subject_code', severity: 'block', passed: false }] }),
        line({ id: 12, due_state: 'soon', status: 'awaiting_second', confirmed_by: 'admin', actions: ['confirm', 'unconfirm', 'manual'] }),
      ])],
      ...COMMON,
    ])
    renderPage()
    const row = await screen.findByTestId('sian-op-row-11')
    expect(within(row).getByTestId('sian-due-badge')).toHaveAttribute('data-due-state', 'overdue')
    expect(within(row).getByTestId('sian-checks-11')).toHaveAttribute('data-state', 'block')
    expect(within(row).getByTestId('sian-code-11')).toHaveTextContent('T0A')
    expect(row).toHaveTextContent('F2ADM401 · Fase Collaudo A')
    expect(within(row).getByTestId('sian-oil-11')).toHaveTextContent('48 kg')
    expect(within(screen.getByTestId('sian-op-row-12')).getByTestId('sian-due-badge')).toHaveAttribute('data-due-state', 'soon')
    expect(screen.getByTestId('sian-status-12')).toHaveTextContent('Attende la seconda conferma')
    const query = new URLSearchParams(reads.find((path) => path.startsWith('/sian/operations/?')).split('?')[1])
    expect(Object.fromEntries(query)).toEqual({ status: 'draft,awaiting_second', ordering: 'due_date,operation_date', page: '1', page_size: '25' })
    // the notice that the export layout is not the official one
    expect(screen.getByTestId('sian-provisional-notice')).toHaveTextContent('provisional_csv_v0')
  })

  it('shows a failed read as an error with "Riprova", never as an empty registry, and reloads on a sian event', async () => {
    let fail = true
    const { reads } = server([
      [/^GET \/sian\/operations\/\?/, () => (fail ? [{ detail: 'Errore interno' }, 500] : page([line()]))],
      ...COMMON,
    ])
    renderPage()
    expect(await screen.findByTestId('sian-load-error')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-empty')).toBeNull()
    fail = false
    const before = reads.filter((path) => path.startsWith('/sian/operations/?')).length
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'sian.updated', operation_ids: [11] } }))
    expect(await screen.findByTestId('sian-op-row-11')).toBeInTheDocument()
    expect(reads.filter((path) => path.startsWith('/sian/operations/?')).length).toBe(before + 1)
    expect(screen.queryByTestId('sian-load-error')).toBeNull()
  })

  it('confirms two drafts after the checks, with every warning acknowledged and an Idempotency-Key', async () => {
    const checks = (id) => [
      { code: 'code_valid', severity: 'block', passed: true },
      { code: 'code_unverified', severity: 'warn', passed: false, operation_code: 'T0A' },
      ...(id === 12 ? [{ code: 'document_required', severity: 'warn', passed: false }] : []),
    ]
    const { writes } = server([
      [/^GET \/sian\/operations\/\?/, page([line({ id: 11 }), line({ id: 12 })])],
      [/^POST \/sian\/operations\/check\//, ({ init }) => ({ results: JSON.parse(init.body).ids.map((id) => ({ id, status: 'draft', checks: checks(id), summary: { state: 'warn' } })) })],
      [/^POST \/sian\/operations\/confirm\//, ({ init }) => ({
        results: JSON.parse(init.body).ids.map((id) => ({ id, outcome: 'confirmed', status: 'confirmed', registration_seq: id })),
        counts: { confirmed: 2 },
      })],
      ...COMMON,
    ])
    renderPage()
    await screen.findByTestId('sian-op-row-11')
    expect(screen.getByTestId('sian-confirm')).toBeDisabled()
    selectRow(11)
    selectRow(12)
    fireEvent.click(screen.getByTestId('sian-confirm'))
    const modal = await screen.findByTestId('sian-confirm-modal')
    const warnings = await within(modal).findByTestId('sian-confirm-warnings')
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/sian/operations/check/', body: { ids: [11, 12] } })
    expect(within(warnings).getByTestId('sian-confirm-ack-code_unverified')).toBeInTheDocument()
    expect(within(warnings).getByText('Codice non verificato')).toBeInTheDocument()
    expect(within(modal).getByTestId('sian-confirm-submit')).toBeDisabled()
    fireEvent.click(within(warnings).getByLabelText(/Codice non verificato/))
    expect(within(modal).getByTestId('sian-confirm-submit')).toBeDisabled() // the document warning is still open
    fireEvent.click(within(warnings).getByLabelText(/Documento giustificativo/))
    fireEvent.click(within(modal).getByTestId('sian-confirm-submit'))
    await waitFor(() => expect(screen.queryByTestId('sian-confirm-modal')).toBeNull())
    const confirm = writes.find((write) => write.path === '/sian/operations/confirm/')
    expect(confirm.body).toEqual({ ids: [11, 12], acknowledge: ['code_unverified', 'document_required'] })
    expect(confirm.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(toasts.at(-1)).toMatchObject({ color: 'success', title: 'Confermate: 2; in attesa della seconda conferma: 0.' })
  })

  it('excludes a blocked line, asks the reason of a late one and keeps the four-eyes refusal in the modal', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/\?/, page([line({ id: 11 }), line({ id: 12 }), line({ id: 13, status: 'awaiting_second', confirmed_by: 'admin',
        actions: ['confirm', 'unconfirm', 'manual'] })])],
      [/^POST \/sian\/operations\/check\//, { results: [
        { id: 11, status: 'draft', checks: [{ code: 'tank_code', severity: 'block', passed: false, missing: ['tank_sian_code'] }] },
        { id: 12, status: 'draft', checks: [{ code: 'deadline', severity: 'warn', passed: false, days_late: 3, due_date: '2026-11-21' }] },
        { id: 13, status: 'awaiting_second', checks: [] },
      ] }],
      [/^POST \/sian\/operations\/confirm\//, [{
        detail: 'La seconda conferma la dà un altro utente.', code: 'four_eyes_same_user',
        results: [{ id: 12, outcome: 'awaiting_second', status: 'awaiting_second' }, { id: 13, outcome: 'four_eyes_same_user', status: 'awaiting_second' }],
        counts: {},
      }, 200]],
      ...COMMON,
    ])
    renderPage({ ...admin, username: 'e2e.admin' })
    await screen.findByTestId('sian-op-row-11')
    for (const id of [11, 12, 13]) selectRow(id)
    fireEvent.click(screen.getByTestId('sian-confirm'))
    const modal = await screen.findByTestId('sian-confirm-modal')
    expect(await within(modal).findByTestId('sian-confirm-blocked-11')).toHaveTextContent('Codice SIAN della botte')
    fireEvent.click(within(modal).getByLabelText(/Termine di registrazione/))
    expect(within(modal).getByTestId('sian-confirm-submit')).toBeDisabled() // the reason is still missing
    fireEvent.change(within(modal).getByTestId('sian-confirm-deadline-code'), { target: { value: 'sian_malfunction' } })
    fireEvent.change(within(modal).getByTestId('sian-confirm-deadline-text'), { target: { value: 'Portale SIAN non raggiungibile, attestato AGEA' } })
    fireEvent.click(within(modal).getByTestId('sian-confirm-submit'))
    await within(modal).findByTestId('sian-confirm-four-eyes')
    const confirm = writes.find((write) => write.path === '/sian/operations/confirm/')
    expect(confirm.body).toEqual({
      ids: [12, 13], acknowledge: ['deadline'], deadline_reason: { code: 'sian_malfunction', text: 'Portale SIAN non raggiungibile, attestato AGEA' },
    })
    expect(within(modal).getByTestId('sian-confirm-result')).toHaveTextContent('in attesa della seconda conferma: 1')
    // the line of the same first confirmer stays, and cannot be confirmed by this user
    expect(within(modal).getByTestId('sian-confirm-submit')).toBeDisabled()
  })

  it('shows the office the lines without the confirmation, which the policy keeps to the administrators', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(office)
    await screen.findByTestId('sian-op-row-11')
    expect(screen.getByTestId('sian-check')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-confirm')).toBeNull()
    expect(screen.getByTestId('sian-confirm-not-allowed')).toBeInTheDocument()
  })

  it('opens the confirmation to the office when the policy names the staff', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage({ ...office, policy_roles: { sian_confirm_roles: 'staff' } })
    await screen.findByTestId('sian-op-row-11')
    expect(screen.getByTestId('sian-confirm')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-confirm-not-allowed')).toBeNull()
    // the rebuild stays with the ADMINS
    expect(screen.queryByTestId('sian-rebuild')).toBeNull()
  })
})

describe('SianRegistryPage: the flyout of a line', () => {
  it('shows the derived fields read-only and saves the document with a reason (only what changed)', async () => {
    let current = detail()
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, () => current],
      [/^PATCH \/sian\/operations\/11\//, ({ init }) => {
        const body = JSON.parse(init.body)
        current = detail({ document_type: body.document_type, document_number: body.document_number, updated_at: '2026-11-25T09:00:00+01:00' })
        return current
      }],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-oil-kg')).toHaveTextContent('48 kg')
    expect(within(flyout).getByTestId('sian-op-source')).toHaveTextContent('Molitura #5 (T0A) della partita 12')
    // quantities are not inputs: only the editable fields of the draft
    expect(within(flyout).queryByTestId('sian-op-code')).toBeNull()
    expect(within(flyout).getByTestId('sian-op-date')).toHaveAttribute('min', '2026-11-23')
    // the office edits, never confirms
    expect(within(flyout).queryByTestId('sian-op-confirm')).toBeNull()
    expect(within(flyout).queryByTestId('sian-op-discard')).toBeNull()
    expect(within(flyout).getByTestId('sian-op-save')).toBeDisabled()
    fireEvent.change(within(flyout).getByTestId('sian-op-document-type'), { target: { value: 'customer_ddt' } })
    fireEvent.change(within(flyout).getByTestId('sian-op-document-number'), { target: { value: 'DDT-7' } })
    fireEvent.change(within(flyout).getByTestId('sian-op-reason'), { target: { value: 'corto' } })
    fireEvent.click(within(flyout).getByTestId('sian-op-save'))
    expect(await within(flyout).findByTestId('sian-op-save-error')).toHaveTextContent('Indica un motivo da 10 a 300 caratteri.')
    expect(writes.filter((write) => write.method === 'PATCH')).toEqual([])
    fireEvent.change(within(flyout).getByTestId('sian-op-reason'), { target: { value: 'Arrivato il DDT del cliente' } })
    fireEvent.click(within(flyout).getByTestId('sian-op-save'))
    expect(await within(flyout).findByTestId('sian-op-saved')).toBeInTheDocument()
    expect(writes.find((write) => write.method === 'PATCH').body).toEqual({
      document_type: 'customer_ddt', document_number: 'DDT-7', reason: 'Arrivato il DDT del cliente',
    })
    expect(within(flyout).getByTestId('sian-op-reason')).toHaveValue('')
  })

  it('puts the backend\'s refusal of a field under that field', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail()],
      [/^PATCH \/sian\/operations\/11\//, [{ detail: 'La data va dalla prima pesata alla fine della molitura.', code: 'invalid_date', field: 'operation_date',
        min: '2026-11-23', max: '2026-11-24' }, 400]],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    fireEvent.change(await within(flyout).findByTestId('sian-op-date'), { target: { value: '2026-11-23' } })
    fireEvent.change(within(flyout).getByTestId('sian-op-reason'), { target: { value: 'Molitura iniziata il giorno prima' } })
    fireEvent.click(within(flyout).getByTestId('sian-op-save'))
    expect(await within(flyout).findByText('La data va dalla prima pesata alla fine della molitura.')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('sian-op-saved')).toBeNull()
  })

  it('discards a draft with a reason, the focus starting on "Annulla"', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, detail()],
      [/^POST \/sian\/operations\/11\/discard\//, detail({ status: 'cancelled', cancel_kind: 'discarded', actions: [],
        discarded: { reason: 'Molitura di prova, da non registrare', username: 'e2e.admin', at: '2026-11-25T09:00:00+01:00' } })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    fireEvent.click(await within(flyout).findByTestId('sian-op-discard'))
    const modal = await screen.findByTestId('sian-discard-modal')
    await waitFor(() => expect(within(modal).getByTestId('sian-discard-cancel')).toHaveFocus())
    fireEvent.change(within(modal).getByTestId('sian-discard-reason'), { target: { value: 'Molitura di prova, da non registrare' } })
    fireEvent.click(within(modal).getByTestId('sian-discard-confirm'))
    await waitFor(() => expect(screen.queryByTestId('sian-discard-modal')).toBeNull())
    const write = writes.find((item) => item.path === '/sian/operations/11/discard/')
    expect(write.body).toEqual({ reason: 'Molitura di prova, da non registrare' })
    expect(write.headers['Idempotency-Key']).toBeTruthy()
    expect(await within(flyout).findByTestId('sian-op-notice')).toHaveTextContent('Bozza scartata.')
  })

  it('corrects a line sent with a revision and opens the new revision', async () => {
    const sent = detail({ status: 'accepted', sian_operation_number: '2026/000123', actions: ['rettifica'], editable_fields: [], registration_seq: 4,
      submission: { id: 3, status: 'outcome_imported', uploaded_at: '2026-11-24T19:00:00+01:00' } })
    const revision = detail({ id: 21, revision: 1, action: 'update', corrects_id: 11, correction_reason: 'Olio misurato da correggere', oil_kg: '48.50',
      needs_review: false, revisions: [...sent.revisions, { id: 21, revision: 1, action: 'update', status: 'draft', oil_kg: '48.50', oil_liters: null,
        olives_kg: '333.50', sian_operation_number: '', correction_reason: 'Olio misurato da correggere', submission_id: null, created_at: null }] })
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, sent],
      [/^GET \/sian\/operations\/21\//, revision],
      [/^POST \/sian\/operations\/11\/rettifica\//, [revision, 201]],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=all&operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-immutable')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('sian-op-edit')).toBeNull()
    expect(within(flyout).getByTestId('sian-op-sian-number')).toHaveTextContent('2026/000123')
    fireEvent.click(within(flyout).getByTestId('sian-op-rettifica'))
    const modal = await screen.findByTestId('sian-rettifica-modal')
    expect(within(modal)).toBeTruthy()
    fireEvent.change(within(modal).getByTestId('sian-rettifica-reason'), { target: { value: 'Olio misurato da correggere' } })
    fireEvent.click(within(modal).getByTestId('sian-rettifica-confirm'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('operation=21'))
    expect(writes.find((item) => item.path === '/sian/operations/11/rettifica/').body).toEqual({ reason: 'Olio misurato da correggere', action: 'update' })
    const opened = await screen.findByTestId('sian-op-corrects')
    expect(opened).toHaveTextContent('Rettifica della riga #11')
    expect(within(opened).getByTestId('sian-op-correction-reason')).toHaveTextContent('Olio misurato da correggere')
    expect(within(screen.getByTestId('sian-op-revisions')).getByTestId('sian-op-revision-21')).toBeInTheDocument()
  })

  it('explains a failed check and offers the fix: the subject code of the customer', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, detail({ checks_summary: { state: 'block', blocks: 1, warnings: 1 }, check_results: [
        { code: 'subject_code', severity: 'block', passed: false, message: 'Il soggetto conto terzi non ha un CUAA (codice fiscale o partita IVA).', has_cuaa: false, has_subject_code: false },
        { code: 'fascicolo', severity: 'warn', passed: false, message: 'Il produttore non ha il fascicolo aziendale per la campagna.' },
        { code: 'code_valid', severity: 'block', passed: true },
      ] })],
      [/^PUT \/customers\/7\/sian-subject\//, { customer_id: 7, customer_number: 'F2ADM401', sian_subject_code: 'SOG12345' }],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const checks = await screen.findByTestId('sian-op-checks')
    expect(within(checks).getByTestId('sian-op-check-subject_code')).toHaveAttribute('data-severity', 'block')
    expect(within(checks).getByTestId('sian-op-check-subject_code-detail')).toHaveTextContent('CUAA, codice fiscale o partita IVA')
    // the fascicolo stays a warning and says why (L. 9/2013 art. 16 c. 3)
    expect(within(checks).getByTestId('sian-op-check-fascicolo')).toHaveTextContent('art. 16 c. 3')
    expect(within(screen.getByTestId('sian-op-checks-passed')).getByText('Codice dell\'operazione valido')).toBeInTheDocument()
    fireEvent.click(within(checks).getByTestId('sian-set-subject-code'))
    const modal = await screen.findByTestId('sian-subject-modal')
    fireEvent.change(within(modal).getByTestId('sian-subject-code-input'), { target: { value: 'no spaces!' } })
    expect(within(modal).getByTestId('sian-subject-code-save')).toBeDisabled()
    fireEvent.change(within(modal).getByTestId('sian-subject-code-input'), { target: { value: 'SOG12345' } })
    fireEvent.click(within(modal).getByTestId('sian-subject-code-save'))
    expect(await within(modal).findByTestId('sian-subject-code-saved')).toBeInTheDocument()
    expect(writes.find((write) => write.method === 'PUT').body).toEqual({ sian_subject_code: 'SOG12345' })
  })
})

describe('SianRegistryPage: the export', () => {
  it('generates the file of the confirmed lines after a confirmation and shows the submissions', async () => {
    const confirmed = line({ id: 11, status: 'confirmed', registration_seq: 1, actions: ['export', 'unconfirm', 'manual'], editable_fields: [] })
    const { writes } = server([
      [/^GET \/sian\/operations\/\?status=confirmed/, page([confirmed])],
      [/^POST \/sian\/submissions\//, [{ id: 3, status: 'generated', line_count: 1, filename: 'sian-stabilimento-20261125-0900-3.zip' }, 201]],
      [/^GET \/sian\/submissions\/\?/, page([{ id: 3, adapter: 'provisional_csv_v0', adapter_version: '0', official: false, status: 'generated',
        filename: 'sian-stabilimento-20261125-0900-3.zip', sha256: 'a'.repeat(64), line_count: 1, created_at: '2026-11-25T09:00:00+01:00', created_by: 'e2e.admin',
        uploaded_at: null, uploaded_by: null, outcome_imported_at: null, outcome_imported_by: null, outcome_status: '', outcome_sha256: '',
        counts: { exported: 1, accepted: 0, accepted_with_errors: 0, rejected: 0 } }])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=confirmed')
    await screen.findByTestId('sian-op-row-11')
    selectRow(11)
    fireEvent.click(screen.getByTestId('sian-export'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    expect(await screen.findByTestId('sian-submission-row-3')).toBeInTheDocument()
    const write = writes.find((item) => item.path === '/sian/submissions/')
    expect(write.body).toEqual({ ids: [11] })
    expect(write.headers['Idempotency-Key']).toBeTruthy()
    expect(screen.getByTestId('where')).toHaveTextContent('tab=submissions')
    expect(screen.getByTestId('sian-submission-provisional')).toBeInTheDocument()
  })

  it('lists the lines a check at the export refused, and exports nothing', async () => {
    const confirmed = line({ id: 11, status: 'confirmed', actions: ['export', 'unconfirm', 'manual'], editable_fields: [] })
    server([
      [/^GET \/sian\/operations\/\?status=confirmed/, page([confirmed])],
      [/^POST \/sian\/submissions\//, [{ detail: 'Alcune righe non superano i controlli dell\'esportazione.', code: 'export_check_failed',
        failures: [{ id: 11, checks: [{ code: 'source_unchanged', severity: 'block', passed: false }] }] }, 409]],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=confirmed')
    await screen.findByTestId('sian-op-row-11')
    selectRow(11)
    fireEvent.click(screen.getByTestId('sian-export'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    const failures = await screen.findByTestId('sian-export-failures')
    expect(failures).toHaveTextContent('#11: Sorgente invariata')
    expect(screen.getByTestId('where')).toHaveTextContent('tab=confirmed')
  })
})
