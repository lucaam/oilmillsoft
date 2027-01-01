import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import SianRegistryPage from '../../../pages/SianRegistryPage'
import SianPolicyPanel from '../SianPolicyPanel'
import { ApiError, DATA_CHANGED_EVENT } from '../../../lib/api'
import i18n from '../../../i18n'
import { sianErrorText } from '../sianApi'
import { renderUi } from '../../../test/renderUi'
import { writeTouchMode } from '../../../hooks/useLayoutMode'
import { clearToasts, findToast } from '../../../test/toasts'

// The SIAN registry: the lines by tab, the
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
// the quality section's defaults: extra vergine and vergine need the analysis, the lampante a reason
const QUALITY_POLICY = { classification_analysis_required: 'block', classification_analysis_required_lampante: 'confirm' }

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
  [/^GET \/admin-policy\/quality\//, QUALITY_POLICY],
  [/^GET \/campaigns\//, { results: [{ id: 3, label: '2026/27' }] }],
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
const selectRow = (id) => fireEvent.click(screen.getByTestId(`checkboxSelectRow-${id}`))

afterEach(() => {
  clearToasts()
  vi.unstubAllGlobals()
  window.localStorage.clear() // the columns chosen in one test never show in the next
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
    // the notice that the export layout is not the official one, in one line with its guide
    expect(screen.getByTestId('sian-provisional-notice')).toHaveTextContent('Il file d\'invio è in formato provvisorio: le righe si inseriscono a mano sul portale SIAN.')
    expect(screen.getByTestId('sian-provisional-notice')).not.toHaveTextContent('provisional_csv_v0')
    expect(screen.getByTestId('sian-provisional-help')).toHaveAttribute('href', expect.stringContaining('funzioni/sian/invio/'))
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
    await findToast('Confermate: 2; in attesa della seconda conferma: 0.', 'green')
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
  it('keeps a lot code on one line next to its tank', async () => {
    server([
      [/^GET \/sian\/operations\/\?/, page([line({ id: 11, tank: { id: 4, code: 'S1', sian_code: '' }, lot: { bottling_run_id: 9, lot_code: 'L26-0001' } })])],
      ...COMMON,
    ])
    renderPage()
    const row = await screen.findByTestId('sian-op-row-11')
    expect(row).toHaveTextContent('S1 · L26-0001')
    const lot = within(row).getByTestId('sian-op-lot-11')
    expect(lot).toHaveTextContent(/^L26-0001$/)
    expect(lot.className).toMatch(/code/)
  })

  it('names the one day an operation may take once, as people read it', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ date_bounds: ['2026-12-29', '2026-12-29'] })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByText('Solo il 29/12/26 (dalla prima pesata alla fine della molitura).')).toBeInTheDocument()
    expect(within(flyout).queryByText(/2026-12-29/)).toBeNull()
  })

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
    expect(within(flyout).getByText('Dal 23/11/26 al 24/11/26 (dalla prima pesata alla fine della molitura).')).toBeInTheDocument()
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

  it('discards a draft with a reason, the focus starting on the reason', async () => {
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
    await waitFor(() => expect(within(modal).getByTestId('sian-discard-reason')).toHaveFocus())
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
    // the fascicolo stays a warning with the server's message; what it verifies is in the tooltip of its "i"
    expect(within(checks).getByTestId('sian-op-check-fascicolo')).toHaveTextContent('Il produttore non ha il fascicolo aziendale per la campagna.')
    expect(within(checks).getByTestId('sian-op-check-fascicolo')).not.toHaveTextContent('art. 16')
    expect(within(within(checks).getByTestId('sian-op-check-fascicolo')).getByRole('button', { name: 'Cosa verifica il controllo' })).toBeInTheDocument()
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
    // the format by the name the rules give it, the version under it, never the code
    expect(screen.getByTestId('sian-submission-format-3')).toHaveTextContent(/^CSV per la revisione e l'inserimento a mano$/)
    expect(screen.getByTestId('sian-submission-row-3')).toHaveTextContent('Versione 0')
    expect(screen.getByTestId('sian-submission-row-3')).not.toHaveTextContent('provisional_csv_v0')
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
    const failure = within(await screen.findByTestId('sian-export-failures')).getByTestId('sian-export-failure-11')
    expect(failure).toHaveTextContent('T0A · F2ADM401 · Fase Collaudo A · 24/11/26 · partita 12')
    expect(within(failure).getByTestId('sian-export-check-source_unchanged')).toHaveTextContent('Sorgente invariata')
    expect(screen.getByTestId('where')).toHaveTextContent('tab=confirmed')
    fireEvent.click(within(failure).getByTestId('sian-export-open-line'))
    expect(await screen.findByTestId('sian-op-flyout')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('operation=11')
  })

  it('names the oil correction waiting for its second approval that keeps a line from the export, and points at the queue', async () => {
    const confirmed = line({ id: 11, status: 'confirmed', actions: ['export', 'unconfirm', 'manual'], editable_fields: [] })
    server([
      [/^GET \/sian\/operations\/\?status=confirmed/, page([confirmed])],
      [/^POST \/sian\/submissions\//, [{ detail: 'Alcune righe non superano i controlli dell\'esportazione.', code: 'export_check_failed',
        failures: [{ id: 11, checks: [{ code: 'pending_correction', severity: 'block', passed: false,
          message: 'Una correzione dell\'olio della partita è in attesa di approvazione.', ticket_id: 40 }] }] }, 409]],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=confirmed')
    await screen.findByTestId('sian-op-row-11')
    selectRow(11)
    fireEvent.click(screen.getByTestId('sian-export'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    const check = within(await screen.findByTestId('sian-export-failure-11')).getByTestId('sian-export-check-pending_correction')
    expect(check).toHaveTextContent('Correzioni dell\'olio della partita')
    expect(check).toHaveTextContent('Una correzione dell\'olio della partita è in attesa di approvazione.')
    expect(check).toHaveTextContent('Si conferma o si annulla dalla partita nella coda.')
    fireEvent.click(within(check).getByTestId('sian-open-queue'))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/queue$/)
  })
})

describe('SianRegistryPage: the category of a milling\'s oil', () => {
  const T0B = { ...T0A, id: 2, code: 'T0B', description: 'Carico in botte' }
  const t0b = (fields = {}) => detail({ source_key: 'batch:5:T0B', code: T0B, tank: { id: 4, code: 'S1', name: 'Botte 1', sian_code: 'B001' },
    source: { kind: 'batch', batch_id: 5, mode: 'T0B', ticket_id: 40 }, ...fields })
  const optionValues = (select) => [...select.querySelectorAll('option')].map((option) => option.value)

  it('offers only the categories the quality policy allows without the analysis, and the classifications of the tank', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, t0b()],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    const select = await within(flyout).findByTestId('sian-op-category')
    await waitFor(() => expect(optionValues(select)).toEqual(['lampante', 'pending']))
    expect(within(flyout).getByText('Senza analisi l\'olio molito resta in attesa di classificazione.')).toBeInTheDocument()
    // the drawer names the line and its source in words; the key, which only the manual entry
    // asks for, is not the office's
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { level: 2 })).not.toHaveTextContent('batch:5:T0B')
    expect(within(flyout).getByTestId('sian-op-source')).toHaveTextContent('Molitura #5')
    expect(within(flyout).getByTestId('sian-op-source')).not.toHaveTextContent('batch:5:T0B')
    expect(within(flyout).queryByTestId('sian-op-source-key')).toBeNull()
    fireEvent.click(within(flyout).getByTestId('sian-op-category-classify'))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=classifications&tank_id=4')
  })

  it('offers the categories the server takes for the draft, without reading the quality rules', async () => {
    // an analysis of the partita supports every category: the server says so, whatever the rules block
    const { reads } = server([
      [/^GET \/sian\/operations\/11\//, t0b({ category_choices: ['evo', 'virgin', 'lampante', 'pending'] })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const select = await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-category')
    expect(optionValues(select)).toEqual(['evo', 'virgin', 'lampante', 'pending'])
    expect(reads.some((path) => path.startsWith('/admin-policy/quality/'))).toBe(false)
  })

  it('offers only the server\'s categories of an oil without its analysis', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, t0b({ category_choices: ['pending'] })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON.filter(([pattern]) => !String(pattern).includes('quality')),
      [/^GET \/admin-policy\/quality\//, { classification_analysis_required: 'confirm', classification_analysis_required_lampante: 'confirm' }],
    ])
    renderPage(office, '/sian_registry?operation=11')
    const select = await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-category')
    expect(optionValues(select)).toEqual(['pending'])
  })

  it('keeps every category of a load that is not a milling\'s', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, t0b({ code: { ...T0A, id: 3, code: 'SS', description: 'Saldo iniziale' }, source_key: 'opening:4' })],
      [/^GET \/admin-policy\/quality\//, { classification_analysis_required: 'block', classification_analysis_required_lampante: 'block' }],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const select = await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-category')
    expect(optionValues(select)).toEqual(['evo', 'virgin', 'lampante', 'pending'])
    expect(screen.queryByTestId('sian-op-category-classify')).toBeNull()
  })

  it('says under the category why the server refuses it without the analysis', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, t0b()],
      [/^PATCH \/sian\/operations\/11\//, [{ code: 'category_requires_classification', field: 'category', category: 'evo' }, 409]],
      [/^GET \/admin-policy\/quality\//, [{ detail: 'Errore interno' }, 500]],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    // the quality policy unread: every category offered, the server decides
    fireEvent.change(await within(flyout).findByTestId('sian-op-category'), { target: { value: 'evo' } })
    fireEvent.change(within(flyout).getByTestId('sian-op-reason'), { target: { value: 'Olio limpido e profumato' } })
    fireEvent.click(within(flyout).getByTestId('sian-op-save'))
    expect(await within(flyout).findByText('Senza analisi l\'olio molito resta in attesa: registra la classificazione con l\'analisi.')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('sian-op-saved')).toBeNull()
  })
})

describe('SianRegistryPage: the analysis a milling\'s category rests on', () => {
  const T0B = { ...T0A, id: 2, code: 'T0B', description: 'Carico in botte' }
  const t0b = (fields = {}) => detail({ source_key: 'batch:5:T0B', code: T0B, tank: { id: 4, code: 'S1', name: 'Botte 1', sian_code: 'B001' },
    source: { kind: 'batch', batch_id: 5, mode: 'T0B', ticket_id: 40 }, category_choices: ['evo', 'virgin', 'lampante', 'pending'], ...fields })
  const save = async (flyout, category) => {
    fireEvent.change(await within(flyout).findByTestId('sian-op-category'), { target: { value: category } })
    fireEvent.change(within(flyout).getByTestId('sian-op-reason'), { target: { value: 'Olio limpido e profumato' } })
    fireEvent.click(within(flyout).getByTestId('sian-op-save'))
  }

  it('names under the category the parameters the latest analysis misses (409 analysis_does_not_support_category)', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, t0b({ category: 'virgin' })],
      [/^PATCH \/sian\/operations\/11\//, [{ detail: "Le analisi dell'olio non dimostrano questa categoria.", code: 'analysis_does_not_support_category',
        field: 'category', category: 'evo', analysis_ids: [7, 6], missing: ['k232', 'delta_k'] }, 409]],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    await save(flyout, 'evo')
    await waitFor(() => expect(writes.filter((write) => write.method === 'PATCH')).toHaveLength(1))
    expect(await within(flyout).findByText("Le analisi non dimostrano «Olio extra vergine di oliva»: all'ultima mancano K232, ΔK.")).toBeInTheDocument()
    expect(within(flyout).queryByTestId('sian-op-saved')).toBeNull()
  })

  it('keeps the server\'s text when the analyses miss no parameter, and its own in English', async () => {
    const refusal = new ApiError('x', 409, { detail: "Le analisi dell'olio non dimostrano questa categoria.", code: 'analysis_does_not_support_category',
      field: 'category', category: 'evo', analysis_ids: [7] })
    expect(sianErrorText(refusal, 'sian.flyout.save_failed')).toBe("Le analisi dell'olio non dimostrano questa categoria.")
    await i18n.changeLanguage('en')
    try {
      expect(sianErrorText(refusal, 'sian.flyout.save_failed')).toBe("The oil's analyses do not prove this category: choose another or record an analysis that proves it.")
      expect(sianErrorText(new ApiError('x', 409, { ...refusal.data, missing: ['free_acidity'] }), 'sian.flyout.save_failed'))
        .toBe('The analyses do not prove “Extra virgin olive oil”: the latest lacks Free acidity (%).')
    } finally {
      await i18n.changeLanguage('it')
    }
  })

  it('shows the analysis the category rests on, with the way to the analyses', async () => {
    const { reads } = server([
      [/^GET \/sian\/operations\/11\//, t0b({ category: 'evo', category_analysis_id: 7 })],
      [/^GET \/quality\/analyses\/7\/$/, { id: 7, report_number: 'LAB-2026-118', report_date: '2026-11-20', sample: { id: 3, code: 'C-0012' } }],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const analysis = await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-category-analysis')
    await waitFor(() => expect(analysis).toHaveTextContent(/Rapporto LAB-2026-118 del 20\/11\/26/))
    expect(reads).toContain('/quality/analyses/7/')
    fireEvent.click(within(analysis).getByTestId('sian-op-category-analysis-open'))
    expect(screen.getByTestId('where')).toHaveTextContent('/quality?tab=analyses')
  })

  it('names the analysis by its id, said as such, while its report cannot be read; nothing without one', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, t0b({ category: 'evo', category_analysis_id: 7 })],
      [/^GET \/quality\/analyses\/7\/$/, [{ detail: 'Errore interno' }, 500]],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    const { unmount } = renderPage(office, '/sian_registry?operation=11')
    const analysis = await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-category-analysis')
    expect(analysis).toHaveTextContent('Analisi (id 7)')
    unmount()
    server([[/^GET \/sian\/operations\/11\//, t0b({ category: 'pending', category_analysis_id: null })], [/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(office, '/sian_registry?operation=11')
    await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-category')
    expect(screen.queryByTestId('sian-op-category-analysis')).toBeNull()
  })
})

describe('SianRegistryPage: an oil correction waiting for its second approval', () => {
  it('points a line whose oil correction waits for the second approval at the queue', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ checks_summary: { state: 'block', blocks: 1, warnings: 0 }, check_results: [
        { code: 'pending_correction', severity: 'block', passed: false, message: 'Una correzione dell\'olio della partita è in attesa di approvazione.', ticket_id: 40 },
      ] })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const check = await screen.findByTestId('sian-op-check-pending_correction')
    expect(within(check).getByTestId('sian-op-check-pending_correction-detail')).toHaveTextContent('Si conferma o si annulla dalla partita nella coda.')
    fireEvent.click(within(check).getByTestId('sian-open-queue'))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/queue$/)
  })
})

describe('SianRegistryPage: the oil measured next to the registered one', () => {
  const MEASURED = { oil_kg: '37.79', deviation_kg: '-1.33', deviation_percent: '-3.52', tolerance_percent: '0.00', beyond_tolerance: true }

  it('marks the lines whose oil differs from the measured one beyond the tolerance, with the values', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ oil_kg: '36.46', measured: MEASURED })],
      [/^GET \/sian\/operations\/\?/, page([
        line({ id: 11, oil_kg: '36.46', measured: MEASURED }),
        line({ id: 12, measured: { ...MEASURED, oil_kg: '48.00', deviation_kg: '0.00', deviation_percent: '0.00', beyond_tolerance: false } }),
        line({ id: 13, measured: null }),
      ])],
      ...COMMON,
    ])
    renderPage(office)
    const badge = await within(await screen.findByTestId('sian-op-row-11')).findByTestId('sian-measured-11')
    expect(badge).toHaveTextContent('misurato ≠ registrato')
    expect(within(screen.getByTestId('sian-op-row-12')).queryByTestId('sian-measured-12')).toBeNull()
    expect(within(screen.getByTestId('sian-op-row-13')).queryByTestId('sian-measured-13')).toBeNull()
    fireEvent.mouseEnter(badge)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Misurato 37,79 kg, registrato 36,46 kg: scostamento -1,33 kg (-3,52%). Tolleranza: 0,00%.')
    fireEvent.click(within(screen.getByTestId('sian-op-row-11')).getByTestId('sian-op-open'))
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-measured')).toHaveTextContent('37,79 kg · scostamento -1,33 kg (-3,52%)')
    expect(within(flyout).getByTestId('sian-measured-11')).toBeInTheDocument()
  })

  it('shows the oil measured without the badge within the tolerance', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ oil_kg: '36.46', measured: { ...MEASURED, tolerance_percent: '5.00', beyond_tolerance: false } })],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-measured')).toHaveTextContent('37,79 kg')
    expect(within(flyout).queryByTestId('sian-measured-11')).toBeNull()
  })
})

describe('SianRegistryPage: the deadline of a line exported and not uploaded', () => {
  it('says on the deadline of a line exported and not uploaded that its file waits for the upload', async () => {
    server([
      [/^GET \/sian\/operations\/\?/, page([line({ status: 'exported', due_state: 'soon', submission: { id: 3, status: 'generated', uploaded_at: null }, actions: [] })])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=sent')
    const badge = await within(await screen.findByTestId('sian-op-row-11')).findByTestId('sian-due-badge')
    expect(badge).toHaveAttribute('data-due-state', 'soon')
    // the tooltip's target is the focusable span around the badge
    fireEvent.mouseEnter(badge.parentElement)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('In scadenza: il file è esportato ma non ancora caricato sul portale.')
  })
})

describe('SianRegistryPage: tabs, filters and the header actions', () => {
  const readsOf = (reads, prefix) => reads.filter((path) => path.startsWith(prefix)).map((path) => Object.fromEntries(new URLSearchParams(path.split('?')[1])))

  it('keeps the partita of the address on another tab, dropping the filters of "Tutte"', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=all&status=draft&code=T0A&due=overdue&ticket_id=40')
    await screen.findByTestId('sian-op-row-11')
    fireEvent.click(screen.getByTestId('sian-tab-confirmed'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=confirmed&ticket_id=40'))
  })

  it('sends the filters of "Tutte" to the server and clears the scope of a partita', async () => {
    const { reads } = server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=all&ticket_id=40')
    await screen.findByTestId('sian-op-row-11')
    // an answer without the partita (the server knows none): its id, said as such
    expect(screen.getByTestId('sian-filter-ticket')).toHaveTextContent('Partita (id 40)')
    expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ ticket_id: '40', ordering: 'due_date,operation_date' })
    fireEvent.change(screen.getByTestId('sian-filter-status'), { target: { value: 'confirmed' } })
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ status: 'confirmed', ticket_id: '40' }))
    fireEvent.change(screen.getByTestId('sian-filter-due'), { target: { value: 'overdue' } })
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ status: 'confirmed', due_state: 'overdue' }))
    fireEvent.click(screen.getByTestId('sian-filter-heads'))
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ heads: 'true' }))
    expect(screen.getByTestId('where')).toHaveTextContent('status=confirmed')
    expect(screen.getByTestId('where')).toHaveTextContent('due=overdue')
    fireEvent.click(within(screen.getByTestId('sian-filter-ticket')).getByRole('button'))
    await waitFor(() => expect(screen.queryByTestId('sian-filter-ticket')).toBeNull())
    expect(screen.getByTestId('where')).not.toHaveTextContent('ticket_id')
    expect(readsOf(reads, '/sian/operations/?').at(-1)).not.toHaveProperty('ticket_id')
  })

  it('names the partita of the address by its number and campaign, never by its id', async () => {
    const scoped = (ticket) => ({ ...page([line()]), ticket })
    server([[/^GET \/sian\/operations\/\?/, scoped({ id: 40, queue_number: 12, campaign: '2026/2027' })], ...COMMON])
    const { unmount } = renderPage(admin, '/sian_registry?tab=drafts&ticket_id=40')
    await screen.findByTestId('sian-op-row-11')
    await waitFor(() => expect(screen.getByTestId('sian-filter-ticket')).toHaveTextContent('Partita n. 12 (2026/2027)'))
    expect(screen.getByTestId('sian-filter-ticket')).not.toHaveTextContent('40')
    unmount()
    // an id the server does not know (ticket null): the id, never a number made up
    server([[/^GET \/sian\/operations\/\?/, scoped(null)], ...COMMON])
    renderPage(admin, '/sian_registry?tab=drafts&ticket_id=41')
    await screen.findByTestId('sian-op-row-11')
    expect(screen.getByTestId('sian-filter-ticket')).toHaveTextContent('Partita (id 41)')
  })

  it('shows the customer of the address on a tab of lines, and asks for its lines only', async () => {
    const { reads } = server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=drafts&customer_id=7')
    await screen.findByTestId('sian-op-row-11')
    expect(screen.getByTestId('sian-filter-customer-badge')).toHaveTextContent('Cliente #7')
    expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ status: 'draft,awaiting_second', customer_id: '7' })
  })

  it('recreates the missing drafts since a day, for the administrators only', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/\?/, page([line()])],
      [/^POST \/sian\/operations\/rebuild\//, ({ init }) => (JSON.parse(init.body).since === '2026-11-01'
        ? [{ created: 1, existing: 2, skipped: 0, operation_ids: [11] }, 202]
        : [{ detail: 'Data non valida.', code: 'invalid_date' }, 400])],
      ...COMMON,
    ])
    renderPage(admin)
    await screen.findByTestId('sian-op-row-11')
    fireEvent.click(screen.getByTestId('sian-rebuild'))
    const modal = await screen.findByTestId('sian-rebuild-modal')
    fireEvent.change(within(modal).getByTestId('sian-rebuild-since'), { target: { value: '2026-10-01' } })
    fireEvent.click(within(modal).getByTestId('sian-rebuild-confirm'))
    expect(await within(modal).findByTestId('sian-rebuild-error')).toHaveTextContent('Data non valida.')
    fireEvent.change(within(modal).getByTestId('sian-rebuild-since'), { target: { value: '2026-11-01' } })
    fireEvent.click(within(modal).getByTestId('sian-rebuild-confirm'))
    await waitFor(() => expect(screen.queryByTestId('sian-rebuild-modal')).toBeNull())
    expect(writes.filter((write) => write.path === '/sian/operations/rebuild/').map((write) => write.body)).toEqual([{ since: '2026-10-01' }, { since: '2026-11-01' }])
    await findToast('Bozze create: 1; già presenti: 2; saltate: 0.', 'green')
  })

  it('shows the office neither the rebuild nor the manual entry', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(office)
    await screen.findByTestId('sian-op-row-11')
    expect(screen.queryByTestId('sian-rebuild')).toBeNull()
    expect(screen.queryByTestId('sian-manual-open')).toBeNull()
    expect(screen.getByTestId('sian-page')).toHaveTextContent('Registro SIAN')
  })

  it('filters the submissions on the server and opens the lines of one in "Tutte"', async () => {
    const SUBMISSION = { id: 3, adapter: 'provisional_csv_v0', adapter_version: '0', official: false, status: 'uploaded', filename: 'sian-3.zip',
      sha256: 'a'.repeat(64), line_count: 1, created_at: '2026-11-25T09:00:00+01:00', created_by: 'e2e.admin', uploaded_at: '2026-11-25T09:30:00+01:00',
      uploaded_by: 'e2e.admin', outcome_status: '', counts: { exported: 1, accepted: 0, accepted_with_errors: 0, rejected: 0 } }
    const { reads } = server([[/^GET \/sian\/submissions\/\?/, page([SUBMISSION])], [/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=submissions')
    const row = await screen.findByTestId('sian-submission-row-3')
    expect(within(row).getByTestId('sian-submission-counts-3')).toHaveTextContent('1')
    fireEvent.change(screen.getByTestId('sian-submissions-filter-status'), { target: { value: 'uploaded' } })
    await waitFor(() => expect(readsOf(reads, '/sian/submissions/?').at(-1)).toEqual({ page: '1', page_size: '25', status: 'uploaded' }))
    fireEvent.click(within(screen.getByTestId('sian-submission-row-3')).getByTestId('sian-submission-lines'))
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('tab=all&submission_id=3'))
    expect(await screen.findByTestId('sian-filter-submission')).toHaveTextContent('Invio #3')
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ submission_id: '3' }))
  })

  it('shows a failed read of the codes as an error with "Riprova"', async () => {
    let fail = true
    server([
      [/^GET \/sian\/codes\//, () => (fail ? [{ detail: 'Errore interno' }, 500] : { results: [T0A] })],
      [/^GET \/admin-policy\/sian\//, POLICY],
      [/^GET \/campaigns\//, { results: [] }],
    ])
    renderPage(admin, '/sian_registry?tab=codes')
    expect(await screen.findByTestId('sian-codes-error')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-code-row-1')).toBeNull()
    fail = false
    fireEvent.click(screen.getByTestId('sian-codes-retry'))
    expect(await screen.findByTestId('sian-code-row-1')).toHaveTextContent('T0A')
    expect(screen.queryByTestId('sian-codes-error')).toBeNull()
  })
})

describe('SianRegistryPage: the flyout\'s withdrawal and a line changed meanwhile', () => {
  it('withdraws a confirmation with a reason', async () => {
    const confirmed = detail({ status: 'confirmed', registration_seq: 3, actions: ['unconfirm', 'manual'], editable_fields: [], confirmed_by: 'e2e.admin' })
    const { writes } = server([
      [/^GET \/sian\/operations\/11\//, confirmed],
      [/^POST \/sian\/operations\/11\/unconfirm\//, detail()],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    fireEvent.click(await within(flyout).findByTestId('sian-op-unconfirm'))
    const modal = await screen.findByTestId('sian-unconfirm-modal')
    fireEvent.change(within(modal).getByTestId('sian-unconfirm-reason'), { target: { value: 'Documento del cliente da correggere' } })
    fireEvent.click(within(modal).getByTestId('sian-unconfirm-confirm'))
    await waitFor(() => expect(screen.queryByTestId('sian-unconfirm-modal')).toBeNull())
    const write = writes.find((item) => item.path === '/sian/operations/11/unconfirm/')
    expect(write.body).toEqual({ reason: 'Documento del cliente da correggere' })
    expect(write.headers['Idempotency-Key']).toBeTruthy()
    expect(await within(flyout).findByTestId('sian-op-notice')).toBeInTheDocument()
  })

  it('says when someone changed the line under the form, and reloads it only on request', async () => {
    let current = detail()
    server([[/^GET \/sian\/operations\/11\//, () => current], [/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    fireEvent.change(await within(flyout).findByTestId('sian-op-notes'), { target: { value: 'nota in corso' } })
    current = detail({ notes: 'cambiata da altri', updated_at: '2026-11-25T10:00:00+01:00' })
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'sian.updated', operation_ids: [11] } }))
    expect(await within(flyout).findByTestId('sian-op-stale')).toBeInTheDocument()
    expect(within(flyout).getByTestId('sian-op-notes')).toHaveValue('nota in corso')
    fireEvent.click(within(flyout).getByTestId('sian-op-stale-reload'))
    expect(within(flyout).getByTestId('sian-op-notes')).toHaveValue('cambiata da altri')
    expect(within(flyout).queryByTestId('sian-op-stale')).toBeNull()
  })
})

describe('SianRegistryPage: the server\'s order, the classifications\' filters', () => {
  const readsOf = (reads, prefix) => reads.filter((path) => path.startsWith(prefix)).map((path) => Object.fromEntries(new URLSearchParams(path.split('?')[1])))

  it('asks the server for another order, from the first page', async () => {
    const { reads } = server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=all')
    const table = await screen.findByTestId('sian-operations-table')
    await within(table).findByTestId('sian-op-row-11')
    expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ ordering: 'due_date,operation_date', page: '1' })
    // the date of the fact starts hidden outside «Inviate»: shown from the column chooser
    fireEvent.click(within(table).getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-operation_date'))
    fireEvent.click(within(table).getByRole('button', { name: /^Data/ }))
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ ordering: 'operation_date,due_date', page: '1' }))
    fireEvent.click(within(table).getByRole('button', { name: /^Data/ }))
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ ordering: '-operation_date,due_date' }))
  })

  it('filters the classifications by owner and state, in the address and on the server', async () => {
    const { reads } = server([
      [/^GET \/sian\/classifications\/\?/, page([])],
      [/^GET \/storage-tanks\//, page([])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=classifications')
    expect(await screen.findByTestId('sian-classifications-empty')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('sian-classifications-owner'), { target: { value: 'mill' } })
    await waitFor(() => expect(readsOf(reads, '/sian/classifications/?').at(-1)).toEqual({ owner: 'mill', page: '1', page_size: '25' }))
    fireEvent.change(screen.getByTestId('sian-classifications-active'), { target: { value: 'false' } })
    await waitFor(() => expect(readsOf(reads, '/sian/classifications/?').at(-1)).toEqual({ owner: 'mill', active: 'false', page: '1', page_size: '25' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/sian_registry?tab=classifications&owner=mill&active=false')
    fireEvent.click(screen.getByTestId('sian-tab-drafts'))
    await waitFor(() => expect(screen.getByTestId('where')).not.toHaveTextContent('owner=mill'))
  })
})

describe('SianPolicyPanel: a failed read', () => {
  it('says so with "Riprova", and shows the form once read', async () => {
    let fail = true
    server([[/^GET \/admin-policy\/sian\//, () => (fail ? [{ detail: 'Errore interno' }, 500] : POLICY)]])
    renderUi(<SianPolicyPanel user={admin} />)
    expect(await screen.findByTestId('policy-sian-error')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-sian-roles')).toBeNull()
    fail = false
    fireEvent.click(screen.getByTestId('policy-sian-retry'))
    expect(await screen.findByTestId('policy-sian-roles')).toHaveValue('admins')
    expect(screen.queryByTestId('policy-sian-error')).toBeNull()
  })
})

describe('SianRegistryPage: the documents a line can have', () => {
  it('names the test report, the waste form and the mill\'s receipt, and offers them on a draft', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ document_type: 'lab_report', document_number: 'RdP-118', document_date: '2026-11-24' })],
      [/^GET \/sian\/operations\/\?/, page([line({ document_type: 'fir', document_number: 'FIR-7' })])],
      ...COMMON,
    ])
    renderPage(office, '/sian_registry?operation=11')
    const row = await screen.findByTestId('sian-op-row-11')
    expect(row).not.toHaveTextContent('FIR-7') // the document column starts hidden
    fireEvent.click(within(screen.getByTestId('sian-operations-table')).getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-document_type'))
    expect(screen.getByTestId('sian-op-row-11')).toHaveTextContent('Formulario di identificazione dei rifiuti (FIR) · FIR-7')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-derived')).toHaveTextContent('Rapporto di prova · RdP-118 · 24/11/26')
    const options = [...within(flyout).getByTestId('sian-op-document-type').querySelectorAll('option')].map((option) => [option.value, option.textContent])
    expect(options).toEqual(expect.arrayContaining([
      ['lab_report', 'Rapporto di prova'], ['fir', 'Formulario di identificazione dei rifiuti (FIR)'], ['receipt', 'Ricevuta del frantoio (pesata o acquisto)'],
    ]))
    expect(within(flyout).getByTestId('sian-op-document-type')).toHaveValue('lab_report')
  })
})

describe('SianRegistryPage: the table of lines', () => {
  const readsOf = (reads, prefix) => reads.filter((path) => path.startsWith(prefix)).map((path) => Object.fromEntries(new URLSearchParams(path.split('?')[1])))

  it('chooses only the lines the tab can act on: the others cannot be chosen, not even with the whole page', async () => {
    server([
      [/^GET \/sian\/operations\/\?/, page([line({ id: 11 }), line({ id: 12, actions: ['manual'] }), line({ id: 13 })])],
      ...COMMON,
    ])
    renderPage()
    await screen.findByTestId('sian-op-row-11')
    expect(screen.getByTestId('checkboxSelectRow-12')).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Seleziona le righe della pagina'))
    expect(screen.getByTestId('sian-selected-count')).toHaveTextContent('Righe selezionate: 2')
    expect(screen.getByTestId('checkboxSelectRow-11')).toBeChecked()
    expect(screen.getByTestId('checkboxSelectRow-12')).not.toBeChecked()
    expect(screen.getByTestId('sian-confirm')).toHaveTextContent('2')
    fireEvent.click(screen.getByLabelText('Seleziona le righe della pagina'))
    expect(screen.getByTestId('sian-selected-count')).toHaveTextContent('Righe selezionate: 0')
  })

  it('asks the server for the next page, and for more rows per page from the first one', async () => {
    const lines = (from) => Array.from({ length: 25 }, (_, index) => line({ id: from + index }))
    const { reads } = server([
      [/^GET \/sian\/operations\/\?/, ({ path }) => {
        const query = new URLSearchParams(path.split('?')[1])
        return { count: 60, next: null, previous: null, results: lines(query.get('page') === '2' ? 200 : 100) }
      }],
      ...COMMON,
    ])
    renderPage()
    await screen.findByTestId('sian-op-row-100')
    fireEvent.click(screen.getByRole('button', { name: 'Pagina 2' }))
    expect(await screen.findByTestId('sian-op-row-200')).toBeInTheDocument()
    expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ page: '2', page_size: '25' })
    fireEvent.change(screen.getByLabelText('Righe per pagina'), { target: { value: '50' } })
    await waitFor(() => expect(readsOf(reads, '/sian/operations/?').at(-1)).toMatchObject({ page: '1', page_size: '50' }))
    expect(await screen.findByTestId('sian-op-row-100')).toBeInTheDocument()
  })

  it('starts without the columns read least, which the column chooser shows, and the date and SIAN number only where the outcome is', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([line({ oil_liters: '52.17', sian_operation_number: '2026/123', document_type: 'fir', document_number: 'FIR-7' })])],
      ...COMMON])
    renderPage(admin, '/sian_registry?tab=all')
    const table = await screen.findByTestId('sian-operations-table')
    await within(table).findByTestId('sian-op-row-11')
    const headers = () => within(table).getAllByRole('columnheader').map((cell) => cell.textContent).filter(Boolean)
    expect(headers()).toEqual(['Scadenza', 'Codice', 'Soggetto', 'Botte / lotto', 'Olio', 'Stato', 'Controlli', 'Azioni'])
    expect(within(table).queryByTestId('sian-number-11')).toBeNull()
    fireEvent.click(within(table).getByTestId('data-table-columns'))
    fireEvent.click(screen.getByTestId('data-table-column-oil_liters'))
    fireEvent.click(screen.getByTestId('data-table-column-sian_operation_number'))
    expect(headers()).toEqual(['Scadenza', 'Codice', 'Soggetto', 'Botte / lotto', 'Olio', 'Litri', 'Stato', 'Controlli', 'Numero SIAN', 'Azioni'])
    expect(within(table).getByTestId('sian-number-11')).toHaveTextContent('2026/123')
    cleanup()
    server([[/^GET \/sian\/operations\/\?/, page([line({ status: 'accepted', sian_operation_number: '2026/123' })])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=sent')
    expect(await screen.findByTestId('sian-number-11')).toHaveTextContent('2026/123')
    expect(within(screen.getByTestId('sian-operations-table')).getByRole('columnheader', { name: /^Data/ })).toBeInTheDocument()
  })

  it('says a tab without lines is empty, and opens a line with «Apri»', async () => {
    server([[/^GET \/sian\/operations\/\?/, page([])], ...COMMON])
    renderPage(admin, '/sian_registry?tab=confirmed')
    expect(await screen.findByTestId('sian-empty')).toHaveTextContent('Nessuna riga confermata')
    cleanup()
    server([[/^GET \/sian\/operations\/11\//, detail()], [/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage()
    fireEvent.click(within(await screen.findByTestId('sian-op-row-11')).getByTestId('sian-op-open'))
    expect(await screen.findByTestId('sian-op-flyout')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('operation=11')
  })
})

describe('SianRegistryPage: the deadline in words', () => {
  it('says overdue, due soon, in time and late in a word before the date, with an icon, not by colour alone', async () => {
    server([
      [/^GET \/sian\/operations\/\?/, page([
        line({ id: 11, due_state: 'overdue', due_date: '2026-11-20' }),
        line({ id: 12, due_state: 'soon', due_date: '2026-11-26' }),
        line({ id: 13, due_state: 'ok', due_date: '2026-11-30' }),
        line({ id: 14, due_state: 'late', due_date: '2026-11-18' }),
        line({ id: 15, due_state: 'none', due_date: null }),
      ])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=all')
    const badge = async (id) => within(await screen.findByTestId(`sian-op-row-${id}`)).getByTestId('sian-due-badge')
    expect(await badge(11)).toHaveTextContent(/^Scaduta 20\/11\/26$/)
    expect(await badge(12)).toHaveTextContent(/^In scadenza 26\/11\/26$/)
    expect(await badge(13)).toHaveTextContent(/^Nei termini 30\/11\/26$/)
    expect(await badge(14)).toHaveTextContent(/^In ritardo 18\/11\/26$/)
    for (const id of [11, 12, 13, 14]) expect((await badge(id)).querySelector('svg')).not.toBeNull()
    expect(await badge(15)).toHaveTextContent(/^—$/)
  })
})

describe('SianRegistryPage: the lines on a phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('titles a card with its subject, shows the code as a badge and makes the whole card «Apri»', async () => {
    vi.stubGlobal('innerWidth', 412)
    server([
      [/^GET \/sian\/operations\/11\//, detail()],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin)
    const card = await screen.findByTestId('sian-op-row-11')
    expect(within(screen.getByTestId('data-table-cards')).getByTestId('sian-op-row-11')).toBe(card)
    expect(card.querySelector('div')).toHaveTextContent(/^F2ADM401 · Fase Collaudo A/)
    expect(within(card).getByTestId('sian-code-11')).toHaveClass('mantine-Badge-root')
    expect(within(card).getByTestId('sian-code-11')).toHaveTextContent('T0A')
    // no button per card: «Apri» is the card itself, a button under its content named for the
    // screen readers and described by the subject
    const open = within(card).getByTestId('sian-op-open')
    expect(within(card).getAllByRole('button')).toEqual([open])
    expect(open).toHaveAccessibleName('Apri')
    expect(open).toHaveAccessibleDescription('F2ADM401 · Fase Collaudo A')
    expect(open).toHaveTextContent(/^$/)
    // choosing the line for a bulk action does not open it
    fireEvent.click(within(card).getByTestId('checkboxSelectRow-11'))
    expect(within(card).getByTestId('checkboxSelectRow-11')).toBeChecked()
    expect(screen.queryByTestId('sian-op-flyout')).toBeNull()
    fireEvent.click(open)
    expect(await screen.findByTestId('sian-op-flyout')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('operation=11'))
  })

  it('opens a line for the office from its card alone, with nothing selected on the way', async () => {
    vi.stubGlobal('innerWidth', 412)
    server([
      [/^GET \/sian\/operations\/11\//, detail()],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(office)
    const card = await screen.findByTestId('sian-op-row-11')
    const open = within(card).getByTestId('sian-op-open')
    expect(within(card).getAllByRole('button')).toEqual([open])
    expect(open).toHaveAccessibleName('Apri')
    expect(open).toHaveAccessibleDescription('F2ADM401 · Fase Collaudo A')
    fireEvent.click(open)
    expect(await screen.findByTestId('sian-op-flyout')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('operation=11'))
    expect(within(card).getByTestId('checkboxSelectRow-11')).not.toBeChecked()
  })
})

describe('SianRegistryPage: the flyout puts the fields to edit first', () => {
  const follows = (first, second) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)

  it('opens a draft on its form and save, with the read-only detail closed below and the source key last in it', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail()],
      [/^GET \/sian\/operations\/\?/, page([line()])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    const form = await within(flyout).findByTestId('sian-op-edit')
    const detailSection = within(flyout).getByTestId('sian-op-detail')
    expect(follows(form, detailSection)).toBe(true)
    expect(follows(within(flyout).getByTestId('sian-op-save'), within(flyout).getByTestId('sian-op-derived'))).toBe(true)
    // why the quantities are not in the form, said where the form is
    expect(within(flyout).getByTestId('sian-op-derived-help')).toBeVisible()
    const toggle = within(flyout).getByTestId('sian-op-detail-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(within(flyout).getByTestId('sian-op-derived')).not.toBeVisible()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(within(flyout).getByTestId('sian-op-derived')).toBeVisible())
    expect(within(flyout).getByTestId('sian-op-oil-kg')).toHaveTextContent('48 kg')
    const key = within(flyout).getByTestId('sian-op-source-key')
    expect(key).toHaveTextContent('batch:5:T0A')
    expect(follows(within(flyout).getByTestId('sian-op-source'), key)).toBe(true)
    expect(follows(within(flyout).getByTestId('sian-op-derived'), key)).toBe(true)
  })

  it('opens a line with nothing to edit on its detail', async () => {
    server([
      [/^GET \/sian\/operations\/11\//, detail({ status: 'confirmed', actions: ['unconfirm'], confirmed_by: 'e2e.admin', confirmed_at: '2026-11-25T09:00:00+01:00' })],
      [/^GET \/sian\/operations\/\?/, page([line({ status: 'confirmed' })])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?tab=confirmed&operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-derived')).toBeVisible()
    expect(within(flyout).queryByTestId('sian-op-edit')).toBeNull()
    expect(within(flyout).getByTestId('sian-op-detail-toggle')).toHaveAttribute('aria-expanded', 'true')
    expect(within(flyout).getByTestId('sian-op-derived-help')).toBeVisible()
  })
})

describe('SianRegistryPage: the guide of the provisional file', () => {
  afterEach(() => act(() => writeTouchMode('auto')))

  it('opens the guide from a button of the theme, 48 px to tap in touch mode', async () => {
    act(() => writeTouchMode('on'))
    server([[/^GET \/sian\/operations\/\?/, page([line()])], ...COMMON])
    renderPage()
    const help = await screen.findByTestId('sian-provisional-help')
    expect(help).toBe(screen.getByRole('link', { name: /Come si invia/ }))
    expect(help).toHaveAttribute('href', expect.stringContaining('funzioni/sian/invio/'))
    expect(help.style.getPropertyValue('--button-height')).toContain('3rem')
  })
})

