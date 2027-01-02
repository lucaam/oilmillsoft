import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import i18n from '../../../i18n'
import { ApiError } from '../../../lib/api'
import { formatDate } from '../../../lib/format'
import SianRegistryPage from '../../../pages/SianRegistryPage'
import { renderUi } from '../../../test/renderUi'
import { clearToasts, findToast } from '../../../test/toasts'
import { CONFIRM_ARM_MS } from '../../../ui'
import { checkDetail, checkLabel } from '../SianChecks'
import SianConfirmModal from '../SianConfirmModal'
import SianManualModal from '../SianManualModal'
import SianPolicyPanel from '../SianPolicyPanel'
import { sianErrorText } from '../sianApi'

// The four eyes on an entry by hand and the checks that refuse it: a confirmation that accepts the
// entry another user made, the entry waiting with its number and day, the warnings and the reason
// of the delay a late entry asks, its blocks, and the switch only a superuser turns off.
const admin = { role: 'admin', username: 'e2e.admin', policy_roles: { sian_confirm_roles: 'admins' } }
const superuser = { role: 'superuser', username: 'admin', policy_roles: { sian_confirm_roles: 'admins' } }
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
  manual_entry: false, manual_pending: null, discarded: null, cancel_kind: null,
  editable_fields: ['document_type', 'document_number', 'document_date', 'notes', 'category', 'operation_date', 'cold_extraction', 'first_cold_pressing'],
  actions: ['edit', 'check', 'confirm', 'discard', 'manual'], created_by: null, created_at: '2026-11-24T18:00:00+01:00',
  updated_at: '2026-11-24T18:00:00+01:00', ...fields,
})
// an entry by hand of e2e.office waiting for a second user, as the server gives it
const PENDING = { sian_operation_number: '2026/M77', operation_date: '2026-11-26' }
const pendingLine = (fields = {}) => line({
  id: 13, status: 'awaiting_second', manual_entry: false, sian_operation_number: '', confirmed_by: 'e2e.office',
  confirmed_at: '2026-11-26T09:00:00+01:00', registration_seq: 4, manual_pending: PENDING, actions: ['confirm', 'unconfirm', 'manual'],
  editable_fields: [], ...fields,
})
const detail = (fields = {}) => ({
  ...line(fields), source: { kind: 'batch', batch_id: 5, mode: 'T0A', ticket_id: 40 }, date_bounds: ['2026-11-23', '2026-11-24'],
  suggested_code: null, source_present: true, rettifica_actions: [],
  revisions: [{ id: fields.id ?? 11, revision: 0, action: 'insert', status: fields.status ?? 'draft', oil_kg: '48.00', oil_liters: null, olives_kg: '333.50',
    sian_operation_number: '', correction_reason: '', submission_id: null, created_at: '2026-11-24T18:00:00+01:00' }],
  history: [], ...fields,
})
const page = (results) => ({ count: results.length, next: null, previous: null, results })
const POLICY = {
  sian_confirm_roles: 'admins', sian_four_eyes: true, sian_rettifica_four_eyes: true, sian_due_warning_days: 2, sian_check_policies: {},
  sian_export_adapter: 'provisional_csv', sian_establishment_code: '', sian_operator_cuaa: '', sian_registry_start_date: null,
  sian_default_origin_code: '1', sian_measured_tolerance_percent: '2.00', checks: [], adapters: [], origin_codes: ['1'],
  manual_codes: ['O0', 'O1', 'T10', 'T11', 'Z'], categories: [], updated_at: null, updated_by: null, sian_reg_days: 6,
}

function server(routes) {
  const writes = []
  const fetchMock = vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method !== 'GET') writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null })
    for (const [pattern, answer] of routes) {
      if (pattern.test(`${method} ${full}`)) {
        const value = typeof answer === 'function' ? answer({ method, path: full, init }) : answer
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { writes }
}
const COMMON = [
  [/^GET \/sian\/codes\//, { results: [T0A] }],
  [/^GET \/admin-policy\/sian\//, POLICY],
  [/^GET \/admin-policy\/quality\//, { classification_analysis_required: 'block', classification_analysis_required_lampante: 'confirm' }],
  [/^GET \/campaigns\//, { results: [{ id: 3, label: '2026/27' }] }],
  [/^GET \/storage-tanks\//, page([{ id: 4, code: 'S1', sian_code: 'S1', name: 'Botte Nord', retired_at: null, owners: [] }])],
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
const entry = `n. 2026/M77 del ${formatDate('2026-11-26')}`
const confirmWrites = (writes) => writes.filter((write) => write.path === '/sian/operations/confirm/')
const manualWrites = (writes) => writes.filter((write) => write.path === '/sian/operations/manual/')
// past the arming of a confirmation, with the real clock
const pastArming = () => act(() => new Promise((resolve) => { setTimeout(resolve, CONFIRM_ARM_MS + 100) }))
const REASON_AGAIN = 'Per una registrazione tardiva indica il motivo (10-300 caratteri).'
const NO_OTHER = { check_failed: 0, confirmation_required: 0, four_eyes_same_user: 0, not_confirmable: 0, not_found: 0 }

afterEach(async () => {
  clearToasts()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  await i18n.changeLanguage('it')
})

describe('the confirmation of an entry by hand another user made', () => {
  it('counts the accepted one as done with the confirmed and the waiting ones, and keeps only the refused line', async () => {
    const stock = { code: 'stock_non_negative', severity: 'block', passed: false, bottling_run_id: 9, available_liters: '10.00', required_liters: '25.50' }
    const { writes } = server([
      [/^POST \/sian\/operations\/check\//, ({ init }) => ({
        results: JSON.parse(init.body).ids.map((id) => ({ id, status: id === 13 ? 'awaiting_second' : 'draft', checks: [], summary: { state: 'ok' } })),
      })],
      [/^POST \/sian\/operations\/confirm\//, {
        results: [
          { id: 11, outcome: 'confirmed', status: 'confirmed', registration_seq: 5 },
          { id: 12, outcome: 'awaiting_second', status: 'awaiting_second', registration_seq: 6 },
          { id: 13, outcome: 'accepted', status: 'accepted', registration_seq: 4 },
          { id: 14, outcome: 'check_failed', status: 'draft', checks: [stock] },
        ],
        counts: { confirmed: 1, awaiting_second: 1, accepted: 1, ...NO_OTHER, check_failed: 1 },
      }],
    ])
    const onDone = vi.fn()
    const onClose = vi.fn()
    renderUi(<SianConfirmModal lines={[line({ id: 11 }), line({ id: 12 }), pendingLine(), line({ id: 14 })]} user={superuser} policy={POLICY}
      onDone={onDone} onClose={onClose} />)
    const modal = await screen.findByTestId('sian-confirm-modal')
    const submit = within(modal).getByTestId('sian-confirm-submit')
    await waitFor(() => expect(submit).toBeEnabled())
    expect(submit).toHaveTextContent('Conferma (4)')
    fireEvent.click(submit)
    expect(await within(modal).findByTestId('sian-confirm-result'))
      .toHaveTextContent('Confermate: 1; in attesa della seconda conferma: 1; registrazioni a mano accettate: 1.')
    expect(confirmWrites(writes)[0].body.ids).toEqual([11, 12, 13, 14])
    // only the refused line is left: nothing to send again
    expect(within(modal).getByTestId('sian-confirm-blocked-14')).toHaveTextContent('Giacenza del registro non negativa')
    expect(within(modal).queryByTestId('sian-confirm-blocked-13')).toBeNull()
    expect(within(modal).getByTestId('sian-confirm-nothing')).toBeInTheDocument()
    expect(submit).toBeDisabled()
    expect(onDone).not.toHaveBeenCalled()
    fireEvent.click(within(modal).getByTestId('sian-confirm-cancel'))
    expect(onClose).toHaveBeenCalledWith({ confirmed: 1, awaiting_second: 1, accepted: 1 })
  })

  it('closes when the entry by hand is accepted, and the toast says so', async () => {
    const { writes } = server([
      [/^GET \/sian\/operations\/\?/, page([pendingLine()])],
      [/^POST \/sian\/operations\/check\//, { results: [{ id: 13, status: 'awaiting_second', checks: [], summary: { state: 'ok' } }] }],
      [/^POST \/sian\/operations\/confirm\//, {
        results: [{ id: 13, outcome: 'accepted', status: 'accepted', registration_seq: 4 }],
        counts: { confirmed: 0, awaiting_second: 0, accepted: 1, ...NO_OTHER },
      }],
      ...COMMON,
    ])
    renderPage(superuser)
    fireEvent.click(await screen.findByTestId('checkboxSelectRow-13'))
    fireEvent.click(screen.getByTestId('sian-confirm'))
    const modal = await screen.findByTestId('sian-confirm-modal')
    const submit = within(modal).getByTestId('sian-confirm-submit')
    await waitFor(() => expect(submit).toBeEnabled())
    // another user's entry is no four-eyes refusal for this one
    expect(within(modal).queryByTestId('sian-confirm-four-eyes')).toBeNull()
    fireEvent.click(submit)
    await waitFor(() => expect(screen.queryByTestId('sian-confirm-modal')).toBeNull())
    expect(confirmWrites(writes)).toHaveLength(1)
    await findToast('Confermate: 0; in attesa della seconda conferma: 0; registrazioni a mano accettate: 1.', 'green')
  })

  it('keeps the entry from the one who made it, and the flyout of another user says it is accepted', async () => {
    const pending = detail(pendingLine())
    const accepted = detail({ ...pendingLine(), status: 'accepted', manual_entry: true, manual_pending: null, sian_operation_number: '2026/M77',
      second_confirmed_by: 'admin', actions: ['rettifica'] })
    let current = pending
    server([
      [/^GET \/sian\/operations\/13\//, () => current],
      [/^GET \/sian\/operations\/\?/, () => page([current])],
      [/^POST \/sian\/operations\/check\//, { results: [{ id: 13, status: 'awaiting_second', checks: [], summary: { state: 'ok' } }] }],
      [/^POST \/sian\/operations\/confirm\//, () => {
        current = accepted
        return { results: [{ id: 13, outcome: 'accepted', status: 'accepted', registration_seq: 4 }], counts: { confirmed: 0, awaiting_second: 0, accepted: 1, ...NO_OTHER } }
      }],
      ...COMMON,
    ])
    const { unmount } = renderPage({ ...admin, username: 'e2e.office' }, '/sian_registry?operation=13')
    const mine = await screen.findByTestId('sian-op-flyout')
    expect(await within(mine).findByTestId('sian-op-awaiting')).toHaveTextContent(`Hai registrato a mano ${entry}: la accetta la conferma di un altro utente.`)
    fireEvent.click(within(mine).getByTestId('sian-op-confirm'))
    const refused = await screen.findByTestId('sian-confirm-modal')
    expect(await within(refused).findByTestId('sian-confirm-four-eyes')).toBeInTheDocument()
    expect(within(refused).getByTestId('sian-confirm-submit')).toBeDisabled()
    unmount()

    renderPage(superuser, '/sian_registry?operation=13')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-awaiting')).toHaveTextContent(`Registrata a mano da e2e.office (${entry}): confermala per accettarla.`)
    fireEvent.click(within(flyout).getByTestId('sian-op-confirm'))
    const modal = await screen.findByTestId('sian-confirm-modal')
    const submit = within(modal).getByTestId('sian-confirm-submit')
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(await within(flyout).findByTestId('sian-op-notice')).toHaveTextContent('Registrazione a mano accettata.')
    await waitFor(() => expect(within(flyout).getByTestId('sian-op-sian-number')).toHaveTextContent('2026/M77'))
    expect(within(flyout).queryByTestId('sian-op-manual-pending')).toBeNull()
  })
})

describe('SianConfirmModal: the reason of the delay', () => {
  it('chooses no reason for the user, and arms the confirmation again after an answer that asks the reason again', async () => {
    const deadline = { code: 'deadline', severity: 'warn', passed: false, due_date: '2026-11-20', days_late: 3 }
    const answers = [
      { results: [{ id: 11, outcome: 'confirmed', status: 'confirmed', registration_seq: 5 },
        { id: 12, outcome: 'confirmation_required', status: 'draft', warnings: [{ ...deadline, reason_required: true }] }],
      counts: { confirmed: 1, awaiting_second: 0, accepted: 0, ...NO_OTHER, confirmation_required: 1 } },
      { results: [{ id: 12, outcome: 'confirmed', status: 'confirmed', registration_seq: 6 }], counts: { confirmed: 1, awaiting_second: 0, accepted: 0, ...NO_OTHER } },
    ]
    const { writes } = server([
      [/^POST \/sian\/operations\/check\//, { results: [11, 12].map((id) => ({ id, status: 'draft', checks: [deadline], summary: { state: 'warn' } })) }],
      [/^POST \/sian\/operations\/confirm\//, () => answers.shift()],
    ])
    const onDone = vi.fn()
    renderUi(<SianConfirmModal lines={[line({ id: 11 }), line({ id: 12 })]} user={admin} policy={POLICY} onDone={onDone} onClose={() => {}} />)
    const modal = await screen.findByTestId('sian-confirm-modal')
    const submit = within(modal).getByTestId('sian-confirm-submit')
    fireEvent.click(await within(modal).findByTestId('sian-confirm-ack-deadline'))
    const code = within(modal).getByTestId('sian-confirm-deadline-code')
    expect(code).toHaveValue('')
    fireEvent.change(within(modal).getByTestId('sian-confirm-deadline-text'), { target: { value: 'Portale SIAN non raggiungibile per tre giorni' } })
    expect(submit).toBeDisabled()
    fireEvent.change(code, { target: { value: 'sian_malfunction' } })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    expect(await within(modal).findByTestId('sian-confirm-result')).toHaveTextContent('Confermate: 1')
    expect(confirmWrites(writes)[0].body.deadline_reason).toEqual({ code: 'sian_malfunction', text: 'Portale SIAN non raggiungibile per tre giorni' })
    // the line asked again: nothing confirms it before the arming
    expect(submit).toBeDisabled()
    fireEvent.click(submit)
    expect(confirmWrites(writes)).toHaveLength(1)
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ confirmed: 2, awaiting_second: 0, accepted: 0 }))
    expect(confirmWrites(writes)[1].body.ids).toEqual([12])
  })
})

describe('SianConfirmModal: a late entry by hand another user made', () => {
  it('takes the deadline check/ gives as a warning to acknowledge with its reason, never as a block', async () => {
    const deadline = { code: 'deadline', severity: 'warn', passed: false, due_date: '2026-11-20', days_late: 30, reason_codes: ['sian_malfunction', 'other'] }
    const { writes } = server([
      [/^POST \/sian\/operations\/check\//, { results: [{ id: 13, status: 'awaiting_second', checks: [deadline], summary: { state: 'warn' } }] }],
      [/^POST \/sian\/operations\/confirm\//, {
        results: [{ id: 13, outcome: 'accepted', status: 'accepted', registration_seq: 4 }],
        counts: { confirmed: 0, awaiting_second: 0, accepted: 1, ...NO_OTHER },
      }],
    ])
    const onDone = vi.fn()
    renderUi(<SianConfirmModal lines={[pendingLine()]} user={superuser} policy={POLICY} onDone={onDone} onClose={() => {}} />)
    const modal = await screen.findByTestId('sian-confirm-modal')
    const submit = within(modal).getByTestId('sian-confirm-submit')
    fireEvent.click(await within(modal).findByTestId('sian-confirm-ack-deadline'))
    expect(within(modal).queryByTestId('sian-confirm-blocked')).toBeNull()
    expect(within(modal).getByTestId('sian-confirm-summary')).toHaveTextContent('Righe da confermare: 1')
    expect(within(modal).getByTestId('sian-confirm-warnings')).toHaveTextContent('In ritardo di 30 giorni')
    fireEvent.change(within(modal).getByTestId('sian-confirm-deadline-code'), { target: { value: 'other' } })
    fireEvent.change(within(modal).getByTestId('sian-confirm-deadline-text'), { target: { value: 'Portale SIAN non raggiungibile per tre giorni' } })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ confirmed: 0, awaiting_second: 0, accepted: 1 }))
    expect(confirmWrites(writes)[0].body).toEqual({
      ids: [13], acknowledge: ['deadline'], deadline_reason: { code: 'other', text: 'Portale SIAN non raggiungibile per tre giorni' },
    })
  })
})

describe('an entry by hand waiting for its second user', () => {
  it('shows its number and day in the table and in the flyout, and who accepts it', async () => {
    server([
      [/^GET \/sian\/operations\/13\//, detail(pendingLine())],
      [/^GET \/sian\/operations\/\?/, page([pendingLine(), line({ id: 11 })])],
      ...COMMON,
    ])
    renderPage(superuser, '/sian_registry?operation=13')
    const row = await screen.findByTestId('sian-op-row-13')
    expect(within(row).getByTestId('sian-status-13')).toHaveTextContent('Attende la seconda conferma')
    const badge = within(row).getByTestId('sian-manual-pending-13')
    expect(badge).toHaveTextContent(`A mano: ${entry}`)
    fireEvent.focus(badge)
    expect(await screen.findByText('Da accettare: la conferma di un utente diverso da e2e.office.')).toBeInTheDocument()
    expect(within(screen.getByTestId('sian-op-row-11')).queryByTestId('sian-manual-pending-11')).toBeNull()
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-manual-pending')).toHaveTextContent(entry)
    // not registered yet: no SIAN number of its own
    expect(within(flyout).getByTestId('sian-op-sian-number')).toHaveTextContent('—')
    expect(within(flyout).getByTestId('sian-op-awaiting')).toHaveTextContent(`Registrata a mano da e2e.office (${entry}): confermala per accettarla.`)
  })

  it('tells who may not confirm that another user accepts it', async () => {
    server([
      [/^GET \/sian\/operations\/13\//, detail(pendingLine())],
      [/^GET \/sian\/operations\/\?/, page([pendingLine()])],
      ...COMMON,
    ])
    renderPage({ role: 'office', username: 'e2e.other', policy_roles: { sian_confirm_roles: 'admins' } }, '/sian_registry?operation=13')
    const flyout = await screen.findByTestId('sian-op-flyout')
    expect(await within(flyout).findByTestId('sian-op-awaiting'))
      .toHaveTextContent(`Registrata a mano da e2e.office (${entry}): la accetta la conferma di un altro utente.`)
    expect(within(flyout).queryByTestId('sian-op-confirm')).toBeNull()
  })
})

describe('SianManualModal: the four eyes and the checks', () => {
  const fill = (modal, { number = '2026/M77', date = '2026-11-26', reason = 'Registrata sul portale durante il collaudo' } = {}) => {
    fireEvent.change(within(modal).getByTestId('sian-manual-number'), { target: { value: number } })
    fireEvent.change(within(modal).getByTestId('sian-manual-date'), { target: { value: date } })
    fireEvent.change(within(modal).getByTestId('sian-manual-reason'), { target: { value: reason } })
  }

  it('says from the flyout that an entry waiting for a second user waits, never that it is registered', async () => {
    let current = detail({ id: 11 })
    const { writes } = server([
      [/^POST \/sian\/operations\/manual\//, () => {
        current = detail(pendingLine({ id: 11, confirmed_by: 'e2e.admin' }))
        return [current, 201]
      }],
      [/^GET \/sian\/operations\/11\//, () => current],
      [/^GET \/sian\/operations\/\?/, () => page([current])],
      ...COMMON,
    ])
    renderPage(admin, '/sian_registry?operation=11')
    const flyout = await screen.findByTestId('sian-op-flyout')
    fireEvent.click(await within(flyout).findByTestId('sian-op-manual'))
    const modal = await screen.findByTestId('sian-manual-modal')
    expect(within(modal).getByTestId('sian-manual-four-eyes')).toHaveTextContent('attende la conferma di un altro utente')
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    expect(manualWrites(writes)[0].body).toEqual({
      source_key: 'batch:5:T0A', sian_operation_number: '2026/M77', operation_date: '2026-11-26', reason: 'Registrata sul portale durante il collaudo',
    })
    const notice = await within(flyout).findByTestId('sian-op-notice')
    expect(notice).toHaveTextContent('Registrazione a mano in attesa: la accetta la conferma di un altro utente (quattro occhi).')
    expect(notice).not.toHaveTextContent('salvata')
    expect(await within(flyout).findByTestId('sian-op-awaiting')).toHaveTextContent(`Hai registrato a mano ${entry}`)
  })

  it('says it with a toast from the registry page too, and "salvata" for one registered at once', async () => {
    const waiting = pendingLine({ id: 61, source_key: `manual:${'a'.repeat(32)}`, code: { ...T0A, code: 'O0', third_party: false }, customer: null,
      confirmed_by: 'e2e.admin' })
    let answer = waiting
    server([
      [/^POST \/sian\/operations\/manual\//, () => [answer, 201]],
      [/^GET \/sian\/operations\/61\//, () => detail({ ...answer, source: { kind: 'manual' } })],
      [/^GET \/sian\/operations\/\?/, page([])],
      ...COMMON,
    ])
    const record = async () => {
      fireEvent.click(await screen.findByTestId('sian-manual-open'))
      const modal = await screen.findByTestId('sian-manual-modal')
      fireEvent.change(within(modal).getByTestId('sian-manual-code'), { target: { value: 'O0' } })
      await waitFor(() => expect(within(modal).getByTestId('sian-manual-tank').querySelectorAll('option')).toHaveLength(2))
      fireEvent.change(within(modal).getByTestId('sian-manual-tank'), { target: { value: '4' } })
      fireEvent.change(within(modal).getByTestId('sian-manual-kg'), { target: { value: '20,5' } })
      fireEvent.change(within(modal).getByTestId('sian-manual-category-end'), { target: { value: 'evo' } })
      fill(modal)
      fireEvent.click(within(modal).getByTestId('sian-manual-save'))
      await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    }
    renderPage()
    await record()
    await findToast('Registrazione a mano in attesa: la accetta la conferma di un altro utente (quattro occhi).', 'green')
    clearToasts()
    answer = { ...waiting, status: 'accepted', manual_entry: true, manual_pending: null, sian_operation_number: '2026/M77' }
    fireEvent.click(await screen.findByTestId('sian-op-close'))
    await record()
    await findToast('Registrazione manuale salvata.', 'green')
  })

  it('shows the warning of a late entry, asks the reason of the delay and sends it only once the confirmation is armed', async () => {
    const deadline = { code: 'deadline', severity: 'warn', passed: false, message: 'Registrazione tardiva: il termine è scaduto.', due_date: '2026-11-20',
      days_late: 3, reason_codes: ['sian_malfunction', 'other'] }
    const refusal = 'Registrazione tardiva: conferma l\'avviso e indica il motivo del ritardo.'
    const answers = [
      [{ detail: refusal, code: 'confirmation_required', warnings: [deadline] }, 409],
      [{ detail: refusal, code: 'confirmation_required', warnings: [{ ...deadline, reason_required: true }] }, 409],
      [pendingLine({ id: 11 }), 201],
    ]
    const { writes } = server([[/^POST \/sian\/operations\/manual\//, () => answers.shift()]])
    const onDone = vi.fn()
    renderUi(<SianManualModal sourceKey="batch:5:T0A" sourceLabel="Molitura #5 · T0A" policy={POLICY} onDone={onDone} onCancel={() => {}} />)
    const modal = await screen.findByTestId('sian-manual-modal')
    fill(modal)
    const save = within(modal).getByTestId('sian-manual-save')
    fireEvent.click(save)
    const question = await within(modal).findByTestId('sian-manual-confirmation')
    await waitFor(() => expect(question).toHaveFocus())
    const warnings = within(question).getByTestId('sian-manual-warnings')
    expect(warnings).toHaveTextContent('Termine di registrazione')
    expect(warnings).toHaveTextContent(`In ritardo di 3 giorni (termine ${formatDate('2026-11-20')}).`)
    expect(within(question).getByTestId('sian-manual-deadline-text')).toHaveAccessibleDescription(/Non inserire dati personali/i)
    expect(save).toHaveTextContent('Accetta gli avvisi e registra')
    // everything given at once: the control that confirms waits for its arming all the same
    const code = within(question).getByTestId('sian-manual-deadline-code')
    const text = within(question).getByTestId('sian-manual-deadline-text')
    fireEvent.click(within(question).getByTestId('sian-manual-ack-deadline'))
    fireEvent.change(text, { target: { value: 'Portale SIAN lento, inserita il giorno dopo' } })
    expect(save).toBeDisabled()
    fireEvent.click(save)
    expect(manualWrites(writes)).toHaveLength(1)
    // armed, and still off: no reason of the delay is chosen for the user
    await pastArming()
    expect(code).toHaveValue('')
    expect(save).toBeDisabled()
    fireEvent.change(code, { target: { value: 'other' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    // the server asks the reason again: off until armed again, the acknowledgement stays, the reason is asked
    await waitFor(() => expect(text).toHaveAccessibleDescription(expect.stringContaining(REASON_AGAIN)))
    expect(save).toBeDisabled()
    expect(within(modal).getByTestId('sian-manual-ack-deadline')).toBeChecked()
    expect(manualWrites(writes)[1].body).toEqual({
      source_key: 'batch:5:T0A', sian_operation_number: '2026/M77', operation_date: '2026-11-26', reason: 'Registrata sul portale durante il collaudo',
      acknowledge: ['deadline'], deadline_reason: { code: 'other', text: 'Portale SIAN lento, inserita il giorno dopo' },
    })
    await waitFor(() => expect(save).toBeEnabled())
    // a text still too short keeps the request, a valid one clears it
    fireEvent.change(text, { target: { value: 'Portale' } })
    expect(text).toHaveAccessibleDescription(expect.stringContaining(REASON_AGAIN))
    fireEvent.change(text, { target: { value: 'Portale SIAN lento per due giorni, inserita dopo' } })
    expect(text).not.toHaveAccessibleDescription(expect.stringContaining(REASON_AGAIN))
    fireEvent.click(save)
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(onDone.mock.calls[0][0]).toMatchObject({ id: 11, status: 'awaiting_second' })
    expect(manualWrites(writes)).toHaveLength(3)
    expect(manualWrites(writes)[2].body.deadline_reason).toEqual({ code: 'other', text: 'Portale SIAN lento per due giorni, inserita dopo' })
  })

  it('clears the acknowledgements after a block: the warnings asked again start unticked', async () => {
    const deadline = { code: 'deadline', severity: 'warn', passed: false, due_date: '2026-11-20', days_late: 3, reason_codes: ['sian_malfunction', 'other'] }
    const asked = [{ detail: 'Tardiva', code: 'confirmation_required', warnings: [deadline] }, 409]
    const answers = [asked,
      [{ detail: 'La riga non supera i controlli bloccanti.', code: 'check_failed', checks: [{ code: 'tank_code', severity: 'block', passed: false, missing: ['tank'] }] }, 409],
      asked]
    const { writes } = server([[/^POST \/sian\/operations\/manual\//, () => answers.shift()]])
    renderUi(<SianManualModal sourceKey="batch:5:T0A" policy={POLICY} onDone={() => {}} onCancel={() => {}} />)
    const modal = await screen.findByTestId('sian-manual-modal')
    fill(modal)
    const save = within(modal).getByTestId('sian-manual-save')
    fireEvent.click(save)
    fireEvent.click(await within(modal).findByTestId('sian-manual-ack-deadline'))
    fireEvent.change(within(modal).getByTestId('sian-manual-deadline-code'), { target: { value: 'sian_malfunction' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-deadline-text'), { target: { value: 'Portale SIAN non raggiungibile' } })
    await waitFor(() => expect(save).toBeEnabled())
    fireEvent.click(save)
    expect(await within(modal).findByTestId('sian-manual-check-tank_code')).toBeInTheDocument()
    expect(within(modal).queryByTestId('sian-manual-confirmation')).toBeNull()
    fireEvent.click(save)
    expect(await within(modal).findByTestId('sian-manual-ack-deadline')).not.toBeChecked()
    expect(manualWrites(writes)).toHaveLength(3)
    expect(manualWrites(writes)[2].body).not.toHaveProperty('acknowledge')
  })

  it('says an entry waits for another user with the four eyes of the policy, of a line waiting already and of a revision', async () => {
    const off = { ...POLICY, sian_four_eyes: false, sian_rettifica_four_eyes: true }
    const hint = () => screen.queryByTestId('sian-manual-four-eyes')
    const open = (props) => renderUi(<SianManualModal sourceKey="batch:5:T0A" onDone={() => {}} onCancel={() => {}} {...props} />)
    server([[/^GET \/admin-policy\/sian\//, POLICY]])
    let view = open({ policy: off })
    expect(hint()).toBeNull()
    view.unmount()
    view = open({ policy: { ...off, sian_rettifica_four_eyes: false }, sentBefore: true })
    expect(hint()).toBeNull()
    view.unmount()
    view = open({ policy: off, sentBefore: true })
    expect(hint()).toHaveTextContent('Con i quattro occhi la registrazione a mano attende la conferma di un altro utente.')
    view.unmount()
    view = open({ policy: { ...off, sian_rettifica_four_eyes: false }, awaitingSecond: true })
    expect(hint()).toBeInTheDocument()
    view.unmount()
    // without a policy (the reconciliation) it reads the SIAN rules
    open({})
    expect(await screen.findByTestId('sian-manual-four-eyes')).toBeInTheDocument()
  })

  it('says when the SIAN rules cannot be read, and records all the same', async () => {
    const { writes } = server([
      [/^GET \/admin-policy\/sian\//, [{ detail: 'Errore interno' }, 500]],
      [/^POST \/sian\/operations\/manual\//, [pendingLine({ id: 11, status: 'accepted', manual_pending: null }), 201]],
    ])
    const onDone = vi.fn()
    renderUi(<SianManualModal sourceKey="batch:5:T0A" onDone={onDone} onCancel={() => {}} />)
    const modal = await screen.findByTestId('sian-manual-modal')
    expect(await within(modal).findByTestId('sian-manual-policy-error')).toBeInTheDocument()
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(manualWrites(writes)).toHaveLength(1)
  })

  it('offers the four-eyes hint from the flyout of a line waiting and of a revision of a line sent', async () => {
    const off = { ...POLICY, sian_four_eyes: false, sian_rettifica_four_eyes: true }
    const sent = { id: 10, revision: 0, action: 'insert', status: 'accepted', oil_kg: '48.00', oil_liters: null, olives_kg: '333.50',
      sian_operation_number: '2026/1', correction_reason: '', submission_id: 3, created_at: '2026-11-24T18:00:00+01:00' }
    const revision = detail({ id: 11, revision: 1, action: 'update', corrects_id: 10 })
    server([
      [/^GET \/sian\/operations\/11\//, { ...revision, revisions: [sent, { ...revision.revisions[0], revision: 1 }] }],
      [/^GET \/sian\/operations\/12\//, detail({ id: 12, status: 'awaiting_second', confirmed_by: 'e2e.office', actions: ['confirm', 'unconfirm', 'manual'] })],
      [/^GET \/sian\/operations\/13\//, detail({ id: 13 })],
      [/^GET \/sian\/operations\/\?/, page([])],
      // before COMMON's: the first route that matches answers
      [/^GET \/admin-policy\/sian\//, off],
      ...COMMON,
    ])
    const { unmount } = renderPage(admin, '/sian_registry?operation=11')
    fireEvent.click(await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-manual'))
    expect(within(await screen.findByTestId('sian-manual-modal')).getByTestId('sian-manual-four-eyes')).toBeInTheDocument()
    unmount()
    const waiting = renderPage(admin, '/sian_registry?operation=12')
    fireEvent.click(await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-manual'))
    expect(within(await screen.findByTestId('sian-manual-modal')).getByTestId('sian-manual-four-eyes')).toBeInTheDocument()
    waiting.unmount()
    // a first registration, with the four eyes only on revisions: recorded at once
    renderPage(admin, '/sian_registry?operation=13')
    fireEvent.click(await within(await screen.findByTestId('sian-op-flyout')).findByTestId('sian-op-manual'))
    expect(within(await screen.findByTestId('sian-manual-modal')).queryByTestId('sian-manual-four-eyes')).toBeNull()
  })

  it('asks again after a change of what is recorded: the warnings go, the acknowledgement with them', async () => {
    const deadline = { code: 'deadline', severity: 'warn', passed: false, due_date: '2026-11-20', days_late: 3, reason_codes: ['sian_malfunction', 'other'] }
    const { writes } = server([[/^POST \/sian\/operations\/manual\//, [{ detail: 'Tardiva', code: 'confirmation_required', warnings: [deadline] }, 409]]])
    renderUi(<SianManualModal sourceKey="batch:5:T0A" policy={POLICY} onDone={() => {}} onCancel={() => {}} />)
    const modal = await screen.findByTestId('sian-manual-modal')
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    fireEvent.click(await within(modal).findByTestId('sian-manual-ack-deadline'))
    fireEvent.change(within(modal).getByTestId('sian-manual-number'), { target: { value: '2026/M78' } })
    expect(within(modal).queryByTestId('sian-manual-confirmation')).toBeNull()
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(manualWrites(writes)).toHaveLength(2))
    expect(manualWrites(writes)[1].body).not.toHaveProperty('acknowledge')
    expect(await within(modal).findByTestId('sian-manual-ack-deadline')).not.toBeChecked()
  })

  it('lists the blocks that refuse the entry, the litres of a lot and oil awaiting classification sold among them', async () => {
    server([[/^POST \/sian\/operations\/manual\//, [{
      detail: 'La riga non supera i controlli bloccanti.', code: 'check_failed',
      checks: [
        { code: 'stock_non_negative', severity: 'block', passed: false, message: 'La giacenza del registro diventerebbe negativa.', tank_id: null,
          customer_id: null, bottling_run_id: 9, category: 'pending', available_kg: null, required_kg: null, available_liters: '10.00', required_liters: '25.50' },
        { code: 'category_consistent', severity: 'block', passed: false, message: 'L\'olio in attesa non si vende.', problems: ['pending_sold'] },
      ],
    }, 409]]])
    const onDone = vi.fn()
    renderUi(<SianManualModal sourceKey="ddt:3:9" policy={POLICY} onDone={onDone} onCancel={() => {}} />)
    const modal = await screen.findByTestId('sian-manual-modal')
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    const error = await within(modal).findByTestId('sian-manual-error')
    expect(error).toHaveTextContent('La riga non supera i controlli bloccanti.')
    expect(within(error).getByTestId('sian-manual-check-stock_non_negative'))
      .toHaveTextContent('Giacenza del registro non negativa: Nel lotto disponibili 10 L, richiesti 25,5 L.')
    expect(within(error).getByTestId('sian-manual-check-category_consistent'))
      .toHaveTextContent('Categoria coerente: L\'olio in attesa di classificazione non si vende, non si regala e non va al punto vendita.')
    expect(within(modal).queryByTestId('sian-manual-confirmation')).toBeNull()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('names in English the blocks and the refusals of a category without its analysis', async () => {
    await i18n.changeLanguage('en')
    const answers = [
      [{ detail: 'La riga non supera i controlli bloccanti.', code: 'check_failed',
        checks: [{ code: 'tank_code', severity: 'block', passed: false, message: 'Codice mancante', missing: ['tank_sian_code'] }] }, 409],
      [{ detail: 'Senza analisi', code: 'category_requires_classification', field: 'category', category: 'evo' }, 409],
      [{ detail: 'Le analisi', code: 'analysis_does_not_support_category', field: 'category', category: 'evo', analysis_ids: [4] }, 409],
    ]
    server([...COMMON, [/^POST \/sian\/operations\/manual\//, () => answers.shift()]])
    renderUi(<SianManualModal allowWithoutFact initialMode="without_fact" policy={POLICY} onDone={() => {}} onCancel={() => {}} />)
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.change(within(modal).getByTestId('sian-manual-code'), { target: { value: 'O0' } })
    await waitFor(() => expect(within(modal).getByTestId('sian-manual-tank').querySelectorAll('option')).toHaveLength(2))
    fireEvent.change(within(modal).getByTestId('sian-manual-tank'), { target: { value: '4' } })
    fireEvent.change(within(modal).getByTestId('sian-manual-kg'), { target: { value: '20' } })
    fill(modal)
    const save = within(modal).getByTestId('sian-manual-save')
    fireEvent.click(save)
    const error = await within(modal).findByTestId('sian-manual-error')
    expect(error).toHaveTextContent('The line does not pass the blocking checks: fix the ones listed and try again.')
    expect(within(error).getByTestId('sian-manual-check-tank_code')).toHaveTextContent('SIAN code of the tank: The tank has no SIAN code.')
    // the server's Italian message stays out of an English page
    expect(error).not.toHaveTextContent('Codice mancante')
    fireEvent.click(save)
    await waitFor(() => expect(within(modal).getByTestId('sian-manual-error'))
      .toHaveTextContent('Without an analysis the milled oil stays awaiting classification: record the classification with its analysis.'))
    expect(within(modal).queryByTestId('sian-manual-checks')).toBeNull()
    expect(within(modal).getByTestId('sian-manual-category')).toHaveAttribute('aria-invalid', 'true')
    fireEvent.click(save)
    await waitFor(() => expect(within(modal).getByTestId('sian-manual-error'))
      .toHaveTextContent('The oil\'s analyses do not prove this category: choose another or record an analysis that proves it.'))
  })
})

describe('SianPolicyPanel: the four eyes only a superuser turns off', () => {
  it('locks an administrator\'s switch while it is on, and says why', async () => {
    server([[/^GET \/admin-policy\/sian\//, { ...POLICY, sian_four_eyes: true, sian_rettifica_four_eyes: false }]])
    renderUi(<SianPolicyPanel user={admin} />)
    const fourEyes = await screen.findByTestId('policy-sian-four-eyes')
    expect(fourEyes).toBeChecked()
    expect(fourEyes).toBeDisabled()
    expect(fourEyes).toHaveAccessibleDescription('Acceso: lo spegne solo un superuser.')
    // off, it can be turned on
    const revisions = screen.getByTestId('policy-sian-rettifica-four-eyes')
    expect(revisions).toBeEnabled()
    expect(revisions).not.toHaveAccessibleDescription()
  })

  it('locks from the start the four eyes on revisions, on by default, for an administrator', async () => {
    server([[/^GET \/admin-policy\/sian\//, { ...POLICY, sian_four_eyes: false, sian_rettifica_four_eyes: true }]])
    renderUi(<SianPolicyPanel user={admin} />)
    const revisions = await screen.findByTestId('policy-sian-rettifica-four-eyes')
    expect(revisions).toBeChecked()
    expect(revisions).toBeDisabled()
    expect(revisions).toHaveAccessibleDescription('Acceso: lo spegne solo un superuser.')
    expect(screen.getByTestId('policy-sian-four-eyes')).toBeEnabled()
  })

  it('lets an administrator turn a switch on and back off before saving, and locks it once saved on', async () => {
    const off = { ...POLICY, sian_four_eyes: false, sian_rettifica_four_eyes: false }
    const { writes } = server([
      [/^GET \/admin-policy\/sian\//, off],
      [/^PATCH \/admin-policy\/sian\//, { ...off, sian_rettifica_four_eyes: true }],
    ])
    renderUi(<SianPolicyPanel user={admin} />)
    const revisions = await screen.findByTestId('policy-sian-rettifica-four-eyes')
    fireEvent.click(revisions)
    expect(revisions).toBeChecked()
    expect(revisions).toBeEnabled()
    fireEvent.click(revisions)
    expect(revisions).not.toBeChecked()
    fireEvent.click(revisions)
    fireEvent.click(screen.getByTestId('policy-sian-save'))
    await waitFor(() => expect(revisions).toBeDisabled())
    expect(writes[0].body).toEqual({ sian_rettifica_four_eyes: true })
    expect(revisions).toBeChecked()
    expect(revisions).toHaveAccessibleDescription('Acceso: lo spegne solo un superuser.')
    expect(screen.getByTestId('policy-sian-four-eyes')).toBeEnabled()
  })

  it('leaves it to a superuser, and shows a refusal under its switch', async () => {
    const { writes } = server([
      [/^GET \/admin-policy\/sian\//, POLICY],
      [/^PATCH \/admin-policy\/sian\//, [{ detail: 'Solo un superuser spegne i quattro occhi.', code: 'superuser_required', field: 'sian_rettifica_four_eyes' }, 403]],
    ])
    renderUi(<SianPolicyPanel user={superuser} />)
    const revisions = await screen.findByTestId('policy-sian-rettifica-four-eyes')
    expect(screen.getByTestId('policy-sian-four-eyes')).toBeEnabled()
    expect(revisions).toBeEnabled()
    fireEvent.click(revisions)
    fireEvent.click(screen.getByTestId('policy-sian-save'))
    expect(await screen.findByTestId('policy-sian-save-error')).toHaveTextContent('Salvataggio delle regole SIAN non riuscito.')
    expect(writes[0].body).toEqual({ sian_rettifica_four_eyes: false })
    expect(revisions).toHaveAccessibleDescription('Solo un superuser spegne i quattro occhi.')
    expect(screen.getByTestId('policy-sian-four-eyes')).not.toHaveAccessibleDescription()
  })
})

describe('the words of the new checks and refusals', () => {
  const t = i18n.t.bind(i18n)

  it('labels the lot classification to verify and the litres of a lot, in both languages', async () => {
    expect(checkLabel(t, 'lot_form_unverified')).toBe('Classificazione del lotto da verificare')
    expect(t('sian.check_help.lot_form_unverified')).toContain('ICQRF')
    expect(checkDetail(t, { code: 'stock_non_negative', available_liters: '0.00', required_liters: '12.00' })).toBe('Nel lotto disponibili 0 L, richiesti 12 L.')
    // a tank's stock stays in kg
    expect(checkDetail(t, { code: 'stock_non_negative', available_kg: '5.00', required_kg: '8.00', available_liters: null })).toBe('Disponibili 5 kg, richiesti 8 kg.')
    await i18n.changeLanguage('en')
    expect(checkLabel(t, 'lot_form_unverified')).toBe('Classification of the lot to verify')
    expect(checkDetail(t, { code: 'category_consistent', problems: ['pending_sold'] })).toBe('Oil awaiting classification is not sold, given away or moved to the shop.')
  })

  it('translates every code the registry can show now', async () => {
    await i18n.changeLanguage('en')
    const text = (code, data = {}) => sianErrorText(new ApiError('x', 409, { detail: 'Italiano', code, ...data }), 'sian.manual.failed')
    expect(text('check_failed')).toBe('The line does not pass the blocking checks: fix the ones listed and try again.')
    expect(text('four_eyes_same_user')).toBe('The second confirmation is given by another user.')
    expect(text('superuser_required', { field: 'sian_four_eyes' })).toBe('Only a superuser switches the four eyes off.')
    expect(text('invalid_source_key', { field: 'source_key' })).toBe('Invalid source key.')
    expect(text('invalid_filters', { field: 'since' })).toBe('Invalid filters.')
    expect(text('invalid_value', { field: 'source_key' })).toBe('Invalid value for source_key.')
    expect(text('category_requires_classification')).toContain('Without an analysis')
    expect(text('analysis_does_not_support_category')).toContain('do not prove this category')
    await i18n.changeLanguage('it')
    // an Italian user reads the server's own detail
    expect(text('superuser_required')).toBe('Italiano')
  })
})
