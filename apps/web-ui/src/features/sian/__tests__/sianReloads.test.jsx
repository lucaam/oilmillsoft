import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import { DATA_CHANGED_EVENT } from '../../../lib/api'
import { renderUi } from '../../../test/renderUi'
import { clearToasts } from '../../../test/toasts'
import SianCertificationsTab from '../SianCertificationsTab'
import SianClassificationsTab from '../SianClassificationsTab'
import SianCodesTab from '../SianCodesTab'
import SianConfirmModal from '../SianConfirmModal'
import SianDeadlinesPanel from '../SianDeadlinesPanel'
import SianOperationFlyout from '../SianOperationFlyout'
import SianOperationsTab from '../SianOperationsTab'
import SianOutcomeModal from '../SianOutcomeModal'
import SianPolicyPanel from '../SianPolicyPanel'
import SianSubmissionsTab from '../SianSubmissionsTab'

// The reloads of the SIAN registry: "Riprova" inside the error of a failed read, and the reload
// of a tab after a change made elsewhere on the page (`refreshKey`), with the filters it has now.
const admin = { role: 'admin', username: 'e2e.admin', policy_roles: { sian_confirm_roles: 'admins' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })
const page = (results, count = results.length) => ({ count, next: null, previous: null, results })
const FAILURE = [{ detail: 'Errore interno' }, 500]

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
  suggested_code: null, revisions: [], history: [], ...fields,
})
const POLICY = { sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2 }
const CERTIFICATION = {
  id: 2, tank: { id: 5, code: 'D1', name: 'Botte DOP', sian_code: 'IT-D1' }, certified_at: '2026-11-25T10:00:00+01:00', kg: '500.00',
  certification: 'dop', certification_name: 'Terra di Bari', certificate_number: 'CERT-118', certificate_date: '2026-11-24',
  certifying_body: 'OdC Prova', in_force: true, voided: false, operation: { id: 40, code: 'C9', status: 'draft', revision: 0, action: 'insert' },
}
const CLASSIFICATION = {
  id: 31, tank: { id: 4, code: 'S1', name: 'Botte Nord', sian_code: 'S1' }, owner: { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A' },
  is_mill: false, classified_on: '2026-11-25', category_from: 'pending', category_to: 'evo', kind: 'classification', kg: '100.00',
  analysis_ref: 'RdP 2026/118', reason: 'Analisi chimico-fisica e panel test', created_by: 'e2e.office', created_at: '2026-11-25T10:00:00+01:00',
  reversed: false, reversed_at: null, reversed_by: null, reverse_reason: '', source_key: 'classification:31',
  operation: { id: 51, code: 'T10', status: 'draft', revision: 0, action: 'insert' },
}
// the tanks and the customers of the classifications' filters
const CLASSIFICATION_READS = [[/^GET \/storage-tanks\//, page([])], [/^GET \/customers\/\?/, page([])]]
const SUBMISSION = {
  id: 3, adapter: 'provisional_csv_v0', adapter_version: '0', official: false, status: 'generated', filename: 'sian-stabilimento-20261125-0900-3.zip',
  sha256: 'ab'.repeat(32), line_count: 2, created_at: '2026-11-25T09:00:00+01:00', created_by: 'e2e.admin', uploaded_at: null, uploaded_by: null,
  outcome_imported_at: null, outcome_imported_by: null, outcome_status: '', outcome_sha256: '', counts: { exported: 2, accepted: 0, accepted_with_errors: 0, rejected: 0 },
}

// A fetch that answers by "METHOD path" (regex); a request nobody expects fails the test.
let unexpected = []
function server(routes) {
  const requests = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    requests.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer() : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    unexpected.push(`${method} ${full}`)
    return response({ detail: 'not mocked' }, 404)
  }))
  const matching = (pattern) => requests.filter((request) => pattern.test(`${request.method} ${request.path}`))
  const queryOf = (request) => Object.fromEntries(new URLSearchParams(request.path.split('?')[1] ?? ''))
  return { requests, matching, queryOf }
}

// lets every pending answer and effect run, so a count read after it is final
const settle = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 20))
})

afterEach(() => {
  clearToasts()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  const seen = unexpected
  unexpected = []
  expect(seen).toEqual([])
})

const noop = () => {}
const operationsTab = (props = {}) => (
  <SianOperationsTab tab="drafts" user={admin} policy={POLICY} codes={[T0A]} campaigns={[]} params={new URLSearchParams()} setParam={noop} onOpen={noop} {...props} />
)

// Each failed read of the registry: its error, the "Riprova" inside it with its own subject, the
// one read it sends again and what shows once that read answers.
const RETRIES = [
  {
    name: 'the lines of a tab', error: 'sian-load-error', retry: 'sian-retry', read: /^GET \/sian\/operations\/\?/, answer: page([line()]),
    shown: 'sian-op-row-11', render: () => operationsTab(),
  },
  {
    name: 'the line of the flyout', error: 'sian-op-load-error', retry: 'sian-op-retry', read: /^GET \/sian\/operations\/11\/$/, answer: detail(),
    also: [[/^GET \/admin-policy\/quality\/$/, { classification_analysis_required: 'block', classification_analysis_required_lampante: 'confirm' }]],
    shown: 'sian-op-derived', render: () => <SianOperationFlyout operationId={11} user={admin} policy={POLICY} codes={[T0A]} onClose={noop} />,
  },
  {
    name: 'the certifications', error: 'sian-certifications-error', retry: 'sian-certifications-retry', read: /^GET \/sian\/certifications\/\?/,
    answer: page([CERTIFICATION]), shown: 'sian-certification-row-2', render: () => <SianCertificationsTab user={admin} />,
  },
  {
    name: 'the classifications', error: 'sian-classifications-error', retry: 'sian-classifications-retry', read: /^GET \/sian\/classifications\/\?/,
    answer: page([CLASSIFICATION]), also: CLASSIFICATION_READS, shown: 'sian-classification-row-31',
    render: () => <SianClassificationsTab user={admin} policy={POLICY} params={new URLSearchParams()} setParams={noop} />,
  },
  {
    name: 'the submissions', error: 'sian-submissions-error', retry: 'sian-submissions-retry', read: /^GET \/sian\/submissions\/\?/,
    answer: page([SUBMISSION]), shown: 'sian-submission-row-3', render: () => <SianSubmissionsTab user={admin} onShowLines={noop} />,
  },
  {
    name: 'the checks of a confirmation', error: 'sian-confirm-check-error', retry: 'sian-confirm-retry', read: /^POST \/sian\/operations\/check\/$/,
    answer: { results: [{ id: 11, status: 'draft', checks: [], summary: { state: 'ok' } }] }, shown: 'sian-confirm-summary',
    render: () => <SianConfirmModal lines={[line()]} user={admin} policy={POLICY} onClose={noop} onDone={noop} />,
  },
  {
    name: 'the deadlines of the dashboard', error: 'sian-deadlines-error', retry: 'sian-deadlines-retry', read: /^GET \/sian\/deadlines\/$/,
    answer: { due_soon: 2, overdue: 1, due_warning_days: 2, day: '2026-11-25' }, shown: 'sian-deadlines-due-soon', render: () => <SianDeadlinesPanel />,
  },
  {
    name: 'the lines of an outcome', error: 'sian-outcome-load-error', retry: 'sian-outcome-retry', read: /^GET \/sian\/operations\/\?submission_id=3&/,
    answer: page([line({ id: 21, status: 'exported' })]), shown: 'sian-outcome-row-21',
    render: () => <SianOutcomeModal submission={SUBMISSION} onDone={noop} onCancel={noop} />,
  },
  {
    name: 'the SIAN policy', error: 'policy-sian-error', retry: 'policy-sian-retry', read: /^GET \/admin-policy\/sian\/$/, answer: POLICY,
    shown: 'policy-sian-roles', render: () => <SianPolicyPanel user={admin} />,
  },
]

describe('"Riprova" after a failed read', () => {
  it.each(RETRIES)('$name: the error has "Riprova", which reads once more and shows the answer', async ({ error, retry, read, answer, also = [], shown, render }) => {
    let fail = true
    const { matching } = server([[read, () => (fail ? FAILURE : answer)], ...also])
    renderUi(render())
    const alert = await screen.findByTestId(error)
    expect(alert).toHaveAttribute('role', 'alert')
    const button = within(alert).getByTestId(retry)
    expect(button).toBe(within(alert).getByRole('button', { name: 'Riprova' }))
    expect(screen.queryByTestId(shown)).toBeNull()
    await settle()
    const before = matching(read).length
    fail = false
    fireEvent.click(button)
    expect(await screen.findByTestId(shown)).toBeInTheDocument()
    expect(screen.queryByTestId(error)).toBeNull()
    await settle()
    expect(matching(read).length).toBe(before + 1)
  })

  it('the codes: "Riprova" inside their error calls onRetry once', async () => {
    server([])
    const onRetry = vi.fn()
    renderUi(<SianCodesTab user={admin} codes={null} loading={false} error="Caricamento dei codici non riuscito." onRetry={onRetry} onChanged={noop} />)
    const alert = screen.getByTestId('sian-codes-error')
    const button = within(alert).getByTestId('sian-codes-retry')
    expect(button).toBe(within(alert).getByRole('button', { name: 'Riprova' }))
    fireEvent.click(button)
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('the reload of a tab after a change made on the page (refreshKey)', () => {
  it('the lines: one more read, with the filters of the address as they are now', async () => {
    const read = /^GET \/sian\/operations\/\?/
    const { matching, queryOf } = server([[read, page([line()])]])
    const { rerender } = renderUi(operationsTab({ refreshKey: 0 }))
    await screen.findByTestId('sian-op-row-11')
    await settle()
    expect(matching(read)).toHaveLength(1)
    const scoped = new URLSearchParams('customer_id=7')
    rerender(operationsTab({ params: scoped, refreshKey: 0 }))
    await waitFor(() => expect(matching(read)).toHaveLength(2))
    rerender(operationsTab({ params: scoped, refreshKey: 1 }))
    await waitFor(() => expect(matching(read)).toHaveLength(3))
    await settle()
    expect(matching(read)).toHaveLength(3)
    expect(queryOf(matching(read)[2])).toEqual({
      status: 'draft,awaiting_second', customer_id: '7', ordering: 'due_date,operation_date', page: '1', page_size: '25',
    })
  })

  it('the lines: a tab opened after a change reads twice, once for the opening and once for the change', async () => {
    const read = /^GET \/sian\/operations\/\?/
    const { matching } = server([[read, page([line()])]])
    renderUi(operationsTab({ refreshKey: 2 }))
    await screen.findByTestId('sian-op-row-11')
    await settle()
    expect(matching(read)).toHaveLength(2)
  })

  it('the certifications: one more read, of the page shown now', async () => {
    const read = /^GET \/sian\/certifications\/\?/
    const { matching, queryOf } = server([[read, page([CERTIFICATION], 30)]])
    const { rerender } = renderUi(<SianCertificationsTab user={admin} refreshKey={0} />)
    await screen.findByTestId('sian-certification-row-2')
    await settle()
    expect(matching(read)).toHaveLength(1)
    fireEvent.click(screen.getByTestId('data-table-page-2'))
    await waitFor(() => expect(matching(read)).toHaveLength(2))
    rerender(<SianCertificationsTab user={admin} refreshKey={1} />)
    await waitFor(() => expect(matching(read)).toHaveLength(3))
    await settle()
    expect(matching(read)).toHaveLength(3)
    expect(queryOf(matching(read)[2])).toEqual({ page: '2', page_size: '25' })
  })

  it('the classifications: one more read, with the filters of the address as they are now', async () => {
    const read = /^GET \/sian\/classifications\/\?/
    const { matching, queryOf } = server([[read, page([CLASSIFICATION])], ...CLASSIFICATION_READS])
    const tab = (params, refreshKey) => <SianClassificationsTab user={admin} policy={POLICY} params={params} setParams={noop} refreshKey={refreshKey} />
    const { rerender } = renderUi(tab(new URLSearchParams(), 0))
    await screen.findByTestId('sian-classification-row-31')
    await settle()
    expect(matching(read)).toHaveLength(1)
    const mill = new URLSearchParams('owner=mill')
    rerender(tab(mill, 0))
    await waitFor(() => expect(matching(read)).toHaveLength(2))
    rerender(tab(mill, 1))
    await waitFor(() => expect(matching(read)).toHaveLength(3))
    await settle()
    expect(matching(read)).toHaveLength(3)
    expect(queryOf(matching(read)[2])).toEqual({ owner: 'mill', page: '1', page_size: '25' })
  })

  it('the submissions: one more read, with the state chosen now', async () => {
    const read = /^GET \/sian\/submissions\/\?/
    const { matching, queryOf } = server([[read, page([SUBMISSION])]])
    const { rerender } = renderUi(<SianSubmissionsTab user={admin} onShowLines={noop} refreshKey={0} />)
    await screen.findByTestId('sian-submission-row-3')
    await settle()
    expect(matching(read)).toHaveLength(1)
    fireEvent.change(screen.getByTestId('sian-submissions-filter-status'), { target: { value: 'uploaded' } })
    await waitFor(() => expect(matching(read)).toHaveLength(2))
    rerender(<SianSubmissionsTab user={admin} onShowLines={noop} refreshKey={1} />)
    await waitFor(() => expect(matching(read)).toHaveLength(3))
    await settle()
    expect(matching(read)).toHaveLength(3)
    expect(queryOf(matching(read)[2])).toEqual({ page: '1', page_size: '25', status: 'uploaded' })
  })
})

describe('a tab of lines whose last page empties', () => {
  it('steps back to the page before when the server has no such page any more, never saying it failed', async () => {
    const first = Array.from({ length: 25 }, (_value, index) => line({ id: 100 + index }))
    let moved = false
    const { matching, queryOf } = server([
      [/^GET \/sian\/operations\/\?.*[?&]page=2&/, () => (moved ? [{ detail: 'Pagina non valida.' }, 404] : page([line({ id: 99 })], 26))],
      [/^GET \/sian\/operations\/\?/, () => page(first, moved ? 25 : 26)],
    ])
    renderUi(operationsTab())
    await screen.findByTestId('sian-op-row-100')
    fireEvent.click(screen.getByTestId('data-table-page-2'))
    expect(await screen.findByTestId('sian-op-row-99')).toBeInTheDocument()
    // its last line confirmed elsewhere: the event reloads the page, which is gone
    moved = true
    act(() => window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'sian.updated', operation_ids: [99] } })))
    await waitFor(() => expect(screen.queryByTestId('sian-op-row-99')).toBeNull())
    expect(await screen.findByTestId('sian-op-row-100')).toBeInTheDocument()
    await settle()
    expect(screen.queryByTestId('sian-load-error')).toBeNull()
    expect(screen.queryByTestId('data-table-pagination')).toBeNull()
    expect(queryOf(matching(/^GET \/sian\/operations\/\?/).at(-1))).toMatchObject({ page: '1', page_size: '25' })
  })
})

describe('SianConfirmModal: the lines it reviews', () => {
  const warned = (id) => ({ id, status: 'draft', checks: [{ code: 'document_required', severity: 'warn', passed: false }], summary: { state: 'warn' } })
  const modal = (lines) => <SianConfirmModal lines={lines} user={admin} policy={POLICY} onClose={noop} onDone={noop} />

  it('reviews another selection from scratch, and keeps the lines it opened with when the same ones come back', async () => {
    const check = /^POST \/sian\/operations\/check\/$/
    const { matching } = server([[check, () => ({ results: (matching(check).at(-1)?.body?.ids ?? []).map(warned) })]])
    const { rerender } = renderUi(modal([line({ id: 11 })]))
    const summary = await screen.findByTestId('sian-confirm-summary')
    expect(summary).toHaveTextContent('Righe da confermare: 1.')
    fireEvent.click(screen.getByTestId('sian-confirm-ack-document_required'))
    expect(screen.getByTestId('sian-confirm-ack-document_required')).toBeChecked()

    rerender(modal([line({ id: 12 }), line({ id: 13 })]))
    await waitFor(() => expect(screen.getByTestId('sian-confirm-summary')).toHaveTextContent('Righe da confermare: 2.'))
    expect(matching(check).map((request) => request.body.ids)).toEqual([[11], [12, 13]])
    expect(screen.getByTestId('sian-confirm-ack-document_required')).not.toBeChecked()

    // the same ids again, as a reload gives them: already confirmed once by this user
    const reloaded = [12, 13].map((id) => line({ id, status: 'awaiting_second', confirmed_by: 'e2e.admin', actions: ['confirm', 'unconfirm'] }))
    rerender(modal(reloaded))
    await settle()
    expect(matching(check)).toHaveLength(2)
    expect(screen.getByTestId('sian-confirm-summary')).toHaveTextContent('Righe da confermare: 2.')
    expect(screen.queryByTestId('sian-confirm-four-eyes')).toBeNull()
  })
})
