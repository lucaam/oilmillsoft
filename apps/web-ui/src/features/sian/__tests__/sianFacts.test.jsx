import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../notifications/NotificationProvider', () => import('../../../test/toasts'))

import i18n from '../../../i18n'
import { DATA_CHANGED_EVENT } from '../../../lib/api'
import { addDays, formatDate, millToday } from '../../../lib/format'
import ConnectivityProvider from '../../../offline/ConnectivityProvider'
import SianRegistryPage from '../../../pages/SianRegistryPage'
import { setBrowserOnline } from '../../../test/network'
import { renderUi } from '../../../test/renderUi'
import { clearToasts, findToast } from '../../../test/toasts'
import { CONFIRM_ARM_MS } from '../../../ui'
import { factText, sourceText } from '../sianApi'

// «Fatti senza riga»: the facts of the system with no line to record from, in words, filtered,
// searched and paged on the server; «Registrata a mano» locked to a fact, with the four eyes and the
// warnings of the manual entry; «Crea la bozza» of that fact alone; the page's «Registra a mano»
// choosing the fact by a search, never by its key; who sees what.
const admin = { role: 'admin', username: 'e2e.admin', policy_roles: { sian_confirm_roles: 'admins' } }
const office = { role: 'office', username: 'e2e.office', policy_roles: { sian_confirm_roles: 'admins' } }
const officeConfirming = { ...office, policy_roles: { sian_confirm_roles: 'staff' } }
const response = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => body })

// the days of the facts from the mill's today: the tests run in another time zone
const DAY = addDays(millToday(), -2)
const EARLIER = addDays(millToday(), -5)
const CUSTOMER = { id: 7, customer_number: 'F2ADM401', name: 'Fase Collaudo A', has_subject_code: true }
// a fact as GET /sian/facts-without-line/ gives it (services/sian/facts.bodies_of)
const fact = (fields = {}) => ({
  source_key: 'batch:12:T0A', kind: 'batch', source: { kind: 'batch', batch_id: 12, mode: 'T0A', ticket_id: 40 }, reason: 'none',
  occurred_at: DAY, code: 'T0A', needs_code: false, is_third_party: true, customer: CUSTOMER, tank: null, lot: null,
  ticket: { id: 40, queue_number: 8, campaign: '2026/27' }, olives_kg: '333.50', oil_kg: '48.00', oil_liters: null, pomace_kg: null,
  actions: ['manual', 'rebuild'], ...fields,
})
const LOT = fact({
  source_key: 'run:9', kind: 'run', source: { kind: 'run', bottling_run_id: 9, lot_code: 'L26-0009', order_id: null, labelling: false }, reason: 'discarded',
  occurred_at: EARLIER, code: 'L', is_third_party: false, customer: null, tank: { id: 4, code: 'S1', name: 'Botte Nord', sian_code: 'IT-S1' },
  lot: { bottling_run_id: 9, lot_code: 'L26-0009' }, ticket: null, olives_kg: null, oil_kg: null, oil_liters: '90.00', actions: ['manual'],
})
const POMACE = fact({
  source_key: 'pomace:31', kind: 'pomace', source: { kind: 'pomace', movement_id: 31 }, reason: 'cancelled_at_sian', code: 'G2', is_third_party: false,
  customer: null, ticket: null, olives_kg: null, oil_kg: null, pomace_kg: '1200.00', actions: ['manual', 'rebuild'],
})
const page = (results, count = results.length, next = null) => ({ count, next, previous: null, results })
const POLICY = { sian_confirm_roles: 'admins', sian_four_eyes: false, sian_rettifica_four_eyes: true, sian_due_warning_days: 2, manual_codes: ['O0', 'O1', 'T10', 'T11', 'Z'] }
const COMMON = [
  [/^GET \/sian\/codes\//, { results: [] }],
  [/^GET \/admin-policy\/sian\//, POLICY],
  [/^GET \/campaigns\//, { results: [{ id: 3, label: '2026/27' }] }],
  [/^GET \/storage-tanks\//, page([])],
  [/^GET \/sian\/operations\/\?/, page([])],
]

// a fetch that answers by "METHOD path" (regex); `reads` and `writes` collect the requests
function server(routes) {
  const writes = []
  const reads = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const full = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    if (method === 'GET') reads.push(full)
    else writes.push({ method, path: full, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? null, headers: init.headers ?? {} })
    for (const [pattern, answer] of [...routes, ...COMMON]) {
      if (pattern.test(`${method} ${full}`)) {
        // a function may hold its answer (a promise) until the test lets it go
        const value = await (typeof answer === 'function' ? answer({ method, path: full, init }) : answer)
        return Array.isArray(value) && typeof value[1] === 'number' ? response(value[0], value[1]) : response(value)
      }
    }
    return response({ detail: 'not mocked' }, 404)
  }))
  return { reads, writes }
}
const FACTS = /^GET \/sian\/facts-without-line\/\?/
const factReads = (reads) => reads.filter((path) => path.startsWith('/sian/facts-without-line/?'))
  .map((path) => Object.fromEntries(new URLSearchParams(path.split('?')[1])))
const manualWrites = (writes) => writes.filter((write) => write.path === '/sian/operations/manual/')
const rebuildWrites = (writes) => writes.filter((write) => write.path === '/sian/operations/rebuild/')

function Where() {
  const location = useLocation()
  return <div data-test-subj="where">{`${location.pathname}${location.search}`}</div>
}
const renderPage = (user = admin, path = '/sian_registry?tab=facts') => renderUi(
  <ConnectivityProvider user={user}>
    <Routes>
      <Route path="/sian_registry" element={<><SianRegistryPage user={user} /><Where /></>} />
      <Route path="*" element={<Where />} />
    </Routes>
  </ConnectivityProvider>,
  { route: path },
)
const REASON = 'Registrata sul portale durante il collaudo'
const fill = (modal, { number = '2026/M77', reason = REASON } = {}) => {
  fireEvent.change(within(modal).getByTestId('sian-manual-number'), { target: { value: number } })
  fireEvent.change(within(modal).getByTestId('sian-manual-reason'), { target: { value: reason } })
}
const pastArming = () => act(() => new Promise((resolve) => { setTimeout(resolve, CONFIRM_ARM_MS + 100) }))
// past the pause of a search and the answers it sends, with the real clock
const pastSearch = () => act(() => new Promise((resolve) => { setTimeout(resolve, 450) }))
// an answer the test lets go when it wants: [promise, release]
const holdAnswer = () => {
  let release
  const held = new Promise((resolve) => { release = resolve })
  return [held, release]
}
const MILLING = `Molitura #12 (T0A) della partita 8 · 2026/27`

afterEach(async () => {
  clearToasts()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.localStorage.clear()
  await i18n.changeLanguage('it')
})

describe('«Fatti senza riga»: the list', () => {
  it('lists each fact in words with its day, code, subject by number, place, quantity and reason, the current campaign by default', async () => {
    const { reads } = server([[FACTS, page([fact(), LOT, POMACE])]])
    renderPage()
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    expect(screen.getByTestId('sian-tab-facts')).toHaveAttribute('aria-selected', 'true')
    expect(within(row).getByTestId('sian-facts-text-batch:12:T0A')).toHaveTextContent(MILLING)
    expect(row).toHaveTextContent(formatDate(DAY))
    expect(within(row).getByTestId('sian-facts-code-batch:12:T0A')).toHaveTextContent('T0A')
    expect(row).toHaveTextContent('F2ADM401')
    expect(row).toHaveTextContent('48 kg')
    expect(within(row).getByTestId('sian-facts-reason-batch:12:T0A')).toHaveTextContent('Nessuna riga')
    // the subject by its number: not the name, not the key
    expect(row).not.toHaveTextContent('Fase Collaudo A')
    expect(row).not.toHaveTextContent('batch:12')
    const lot = screen.getByTestId('sian-facts-row-run:9')
    expect(lot).toHaveTextContent('Confezionamento #9 · lotto L26-0009')
    expect(lot).toHaveTextContent('Frantoio (conto proprio)')
    expect(lot).toHaveTextContent('S1 (IT-S1) · L26-0009')
    expect(lot).toHaveTextContent('90 L')
    expect(lot).toHaveTextContent('Riga scartata')
    // a kind with no words of its own reads its key in words, never «Sorgente sconosciuta»
    const pomace = screen.getByTestId('sian-facts-row-pomace:31')
    expect(within(pomace).getByTestId('sian-facts-text-pomace:31')).toHaveTextContent(/^Movimento della sansa #31$/)
    expect(pomace).toHaveTextContent('1200 kg sansa')
    expect(pomace).toHaveTextContent('Annullata al SIAN')
    // no period: the server's current campaign
    expect(factReads(reads)).toEqual([{ page: '1', page_size: '25' }])
  })

  it('reads a sale line, a supplier\'s day and a counter\'s period from their key in words', async () => {
    const t = i18n.t.bind(i18n)
    const unknown = { kind: 'unknown' }
    const supplier = { ...CUSTOMER, customer_number: 'F2ADM409' }
    const SALE = fact({ source_key: 'sale:44', kind: 'sale', source: unknown, code: 'V4', ticket: null })
    const DAY_OF_SUPPLIER = fact({ source_key: 'intake_day:7:20261124', kind: 'intake_day', source: unknown, code: 'A1', customer: supplier, ticket: null })
    server([[FACTS, page([SALE, DAY_OF_SUPPLIER])]])
    renderPage()
    // a sale line by its own number, never read as the sale's
    expect(await screen.findByTestId('sian-facts-text-sale:44')).toHaveTextContent(/^Riga di vendita #44$/)
    // the supplier by its number and the day as people read it, never its id and the raw day
    expect(screen.getByTestId('sian-facts-text-intake_day:7:20261124')).toHaveTextContent(`Assunzioni del ${formatDate('2026-11-24')} dal fornitore F2ADM409`)
    expect(factText(t, { ...DAY_OF_SUPPLIER, customer: null })).toBe(`Assunzioni del ${formatDate('2026-11-24')} da un fornitore`)
    const retail = (period) => factText(t, fact({ source_key: `retail:9:${period}`, kind: 'retail', source: unknown, customer: null, ticket: null }))
    expect(retail('2026-W48')).toBe('Banco · confezionamento #9 · settimana 48 del 2026')
    expect(retail('20261124')).toBe(`Banco · confezionamento #9 · ${formatDate('2026-11-24')}`)
    expect(retail('sale-15')).toBe('Banco · confezionamento #9 · vendita al banco n. 15')
    await i18n.changeLanguage('en')
    expect(retail('2026-W48')).toBe('Counter · bottling #9 · week 48 of 2026')
    expect(factText(t, SALE)).toBe('Sale line #44')
  })

  it('asks the server once for a text typed quickly, after the pause', async () => {
    const { reads } = server([[FACTS, page([fact()])]])
    renderPage()
    await screen.findByTestId('sian-facts-row-batch:12:T0A')
    const search = screen.getByTestId('sian-facts-search')
    // a key every 80 ms, as people type
    for (const text of ['L', 'L2', 'L26']) {
      fireEvent.change(search, { target: { value: text } })
      await act(() => new Promise((resolve) => { setTimeout(resolve, 80) }))
    }
    await waitFor(() => expect(factReads(reads).at(-1)).toEqual({ q: 'L26', page: '1', page_size: '25' }))
    await pastSearch()
    expect(factReads(reads).filter((query) => query.q !== undefined)).toEqual([{ q: 'L26', page: '1', page_size: '25' }])
  })

  it('never lets a reload of an event that answers late replace the facts of the filter chosen since', async () => {
    let held = null
    const { reads } = server([[FACTS, ({ path }) => {
      if (new URLSearchParams(path.split('?')[1]).get('kind') === 'run') return page([LOT])
      return held ? held.then(() => page([fact()])) : page([fact()])
    }]])
    renderPage()
    await screen.findByTestId('sian-facts-row-batch:12:T0A')
    const [answer, release] = holdAnswer()
    held = answer
    act(() => window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'sian.updated', operation_ids: [70] } })))
    await waitFor(() => expect(factReads(reads)).toHaveLength(2))
    fireEvent.change(screen.getByTestId('sian-facts-kind'), { target: { value: 'run' } })
    expect(await screen.findByTestId('sian-facts-row-run:9')).toBeInTheDocument()
    await act(async () => {
      release()
      await answer
    })
    await pastSearch()
    expect(screen.queryByTestId('sian-facts-row-batch:12:T0A')).toBeNull()
    expect(screen.getByTestId('sian-facts-row-run:9')).toBeInTheDocument()
  })

  it('opens the guide on the section of the facts without a line', async () => {
    server([[FACTS, page([fact()])]])
    renderPage()
    await screen.findByTestId('sian-facts-row-batch:12:T0A')
    expect(screen.getByTestId('page-help')).toHaveAttribute('href', expect.stringMatching(/funzioni\/sian\/invio\/#fatti-senza-riga$/))
  })

  it('reads a fact as the «Sorgente» its line would have', () => {
    const t = i18n.t.bind(i18n)
    for (const item of [fact(), LOT, POMACE]) {
      expect(factText(t, item)).toBe(sourceText(t, item.source, { ticket: item.ticket, sourceKey: item.source_key }))
    }
    expect(factText(t, fact())).toBe(MILLING)
  })

  it('asks the server for the period, the kind, the reason and the text, each from the first page', async () => {
    const many = Array.from({ length: 25 }, (_value, index) => fact({ source_key: `batch:${100 + index}:T0A`, source: { kind: 'batch', batch_id: 100 + index, mode: 'T0A' } }))
    const { reads } = server([[FACTS, ({ path }) => (new URLSearchParams(path.split('?')[1]).get('page') === '2' ? page([LOT], 26, null) : page(many, 26, 'next'))]])
    renderPage()
    await screen.findByTestId('sian-facts-row-batch:100:T0A')
    fireEvent.click(screen.getByTestId('sian-facts-page-2'))
    await screen.findByTestId('sian-facts-row-run:9')
    expect(factReads(reads).at(-1)).toEqual({ page: '2', page_size: '25' })
    fireEvent.change(screen.getByTestId('sian-facts-since'), { target: { value: '2026-11-01' } })
    await waitFor(() => expect(factReads(reads).at(-1)).toEqual({ since: '2026-11-01', page: '1', page_size: '25' }))
    fireEvent.change(screen.getByTestId('sian-facts-until'), { target: { value: '2026-11-30' } })
    fireEvent.change(screen.getByTestId('sian-facts-kind'), { target: { value: 'run' } })
    fireEvent.change(screen.getByTestId('sian-facts-reason'), { target: { value: 'discarded' } })
    await waitFor(() => expect(factReads(reads).at(-1)).toEqual({
      since: '2026-11-01', until: '2026-11-30', kind: 'run', reason: 'discarded', page: '1', page_size: '25' }))
    fireEvent.change(screen.getByTestId('sian-facts-search'), { target: { value: ' L26-0009 ' } })
    await waitFor(() => expect(factReads(reads).at(-1)).toEqual({
      q: 'L26-0009', since: '2026-11-01', until: '2026-11-30', kind: 'run', reason: 'discarded', page: '1', page_size: '25' }))
    expect(screen.getByTestId('sian-facts-kind').querySelectorAll('option')).toHaveLength(17)
    expect(screen.getByTestId('sian-facts-kind')).toHaveTextContent('Movimento della sansa')
  })

  it('says the list is empty, and a failed read is an error with «Riprova», never an empty list', async () => {
    let answers = [[{ detail: 'Errore interno.' }, 500], page([])]
    server([[FACTS, () => answers.shift()]])
    renderPage()
    const alert = await screen.findByTestId('sian-facts-error')
    expect(alert).toHaveTextContent('Errore interno.')
    expect(screen.queryByTestId('sian-facts-empty')).toBeNull()
    expect(screen.getByTestId('sian-facts-table')).toHaveTextContent('Lettura dei fatti senza riga non riuscita')
    fireEvent.click(screen.getByTestId('sian-facts-retry'))
    expect(await screen.findByTestId('sian-facts-empty')).toHaveTextContent('Nessun fatto senza riga in questo periodo')
    expect(screen.queryByTestId('sian-facts-error')).toBeNull()
    answers = []
  })

  it('says a refused period or search under its field, and lists nothing of the filters before', async () => {
    server([[FACTS, ({ path }) => {
      const query = new URLSearchParams(path.split('?')[1])
      if (query.get('until') === '2026-10-01') return [{ detail: 'La data finale precede quella iniziale.', code: 'invalid_filters', field: 'until' }, 400]
      // a date field never sends a malformed day: the server's refusal of one all the same
      if (query.get('since') === '2026-11-15') return [{ detail: 'Data non valida.', code: 'invalid_date', field: 'since' }, 400]
      return page([fact()])
    }]])
    renderPage()
    await screen.findByTestId('sian-facts-row-batch:12:T0A')
    fireEvent.change(screen.getByTestId('sian-facts-since'), { target: { value: '2026-11-01' } })
    fireEvent.change(screen.getByTestId('sian-facts-until'), { target: { value: '2026-10-01' } })
    await waitFor(() => expect(screen.getByTestId('sian-facts-until')).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByTestId('sian-facts-until')).toHaveAccessibleDescription('La data finale precede quella iniziale.')
    expect(screen.getByTestId('sian-facts-since')).not.toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByTestId('sian-facts-error')).toBeNull()
    expect(screen.queryByTestId('sian-facts-row-batch:12:T0A')).toBeNull()
    expect(screen.getByTestId('sian-facts-table')).toHaveTextContent('Correggi il filtro segnato per vedere i fatti.')
    fireEvent.change(screen.getByTestId('sian-facts-until'), { target: { value: '' } })
    fireEvent.change(screen.getByTestId('sian-facts-since'), { target: { value: '2026-11-15' } })
    await waitFor(() => expect(screen.getByTestId('sian-facts-since')).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getByTestId('sian-facts-since')).toHaveAccessibleDescription(/Data non valida\./)
    expect(screen.getByTestId('sian-facts-until')).not.toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(screen.getByTestId('sian-facts-since'), { target: { value: '' } })
    expect(await screen.findByTestId('sian-facts-row-batch:12:T0A')).toBeInTheDocument()
    expect(screen.getByTestId('sian-facts-since')).not.toHaveAttribute('aria-invalid', 'true')
  })
})

describe('«Fatti senza riga»: «Registrata a mano» on a fact', () => {
  it('opens the entry locked to the fact, on its day, and the fact leaves the list when it waits for the second user', async () => {
    let listed = [fact(), LOT]
    const { reads, writes } = server([
      [FACTS, () => page(listed)],
      [/^POST \/sian\/operations\/manual\//, () => {
        listed = [LOT]
        return [{ id: 70, source_key: 'batch:12:T0A', status: 'awaiting_second', manual_entry: false, confirmed_by: 'e2e.admin',
          manual_pending: { sian_operation_number: '2026/M77', operation_date: DAY } }, 201]
      }],
    ])
    renderPage()
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    fireEvent.click(within(row).getByTestId('sian-facts-manual'))
    const modal = await screen.findByTestId('sian-manual-modal')
    // the fact in words, read-only: no mode to switch, no key to type or to choose
    expect(within(modal).getByTestId('sian-manual-source')).toHaveValue(MILLING)
    expect(within(modal).getByTestId('sian-manual-source')).toHaveAttribute('readonly')
    expect(within(modal).queryByTestId('sian-manual-source-key')).toBeNull()
    expect(within(modal).queryByTestId('sian-manual-mode')).toBeNull()
    expect(within(modal).getByTestId('sian-manual-date')).toHaveValue(DAY)
    expect(within(modal).queryByTestId('sian-manual-four-eyes')).toBeNull()
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    expect(manualWrites(writes).map((write) => write.body)).toEqual([
      { source_key: 'batch:12:T0A', sian_operation_number: '2026/M77', operation_date: DAY, reason: REASON },
    ])
    expect(manualWrites(writes)[0].headers['Idempotency-Key']).toBeTruthy()
    await findToast('Registrazione a mano in attesa: la accetta la conferma di un altro utente (quattro occhi).', 'green')
    await waitFor(() => expect(screen.queryByTestId('sian-facts-row-batch:12:T0A')).toBeNull())
    expect(screen.getByTestId('sian-facts-row-run:9')).toBeInTheDocument()
    expect(factReads(reads).length).toBeGreaterThan(1)
  })

  it('asks the warnings of a late entry and the reason of its delay with no code chosen, then sends them with the fact\'s key', async () => {
    const deadline = { code: 'deadline', severity: 'warn', passed: false, due_date: EARLIER, days_late: 3, reason_codes: ['sian_malfunction', 'other'] }
    const answers = [
      [{ detail: 'Registrazione tardiva: conferma l\'avviso e indica il motivo del ritardo.', code: 'confirmation_required', warnings: [deadline] }, 409],
      [{ id: 71, source_key: 'pomace:31', status: 'accepted', manual_entry: true, sian_operation_number: '2026/M78' }, 201],
    ]
    const { writes } = server([[FACTS, page([POMACE])], [/^POST \/sian\/operations\/manual\//, () => answers.shift()]])
    renderPage()
    fireEvent.click(within(await screen.findByTestId('sian-facts-row-pomace:31')).getByTestId('sian-facts-manual'))
    const modal = await screen.findByTestId('sian-manual-modal')
    expect(within(modal).getByTestId('sian-manual-source')).toHaveValue('Movimento della sansa #31')
    // registered again after a cancellation the SIAN holds: a revision, with the four eyes on revisions
    expect(within(modal).getByTestId('sian-manual-four-eyes')).toBeInTheDocument()
    fill(modal, { number: '2026/M78' })
    const save = within(modal).getByTestId('sian-manual-save')
    fireEvent.click(save)
    const question = await within(modal).findByTestId('sian-manual-confirmation')
    expect(within(question).getByTestId('sian-manual-deadline-code')).toHaveValue('')
    fireEvent.click(within(question).getByTestId('sian-manual-ack-deadline'))
    fireEvent.change(within(question).getByTestId('sian-manual-deadline-text'), { target: { value: 'Portale SIAN non raggiungibile per due giorni' } })
    await pastArming()
    expect(save).toBeDisabled()
    fireEvent.change(within(question).getByTestId('sian-manual-deadline-code'), { target: { value: 'sian_malfunction' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    expect(manualWrites(writes).map((write) => write.body)).toEqual([
      { source_key: 'pomace:31', sian_operation_number: '2026/M78', operation_date: DAY, reason: REASON },
      { source_key: 'pomace:31', sian_operation_number: '2026/M78', operation_date: DAY, reason: REASON, acknowledge: ['deadline'],
        deadline_reason: { code: 'sian_malfunction', text: 'Portale SIAN non raggiungibile per due giorni' } },
    ])
    await findToast('Registrazione manuale salvata.', 'green')
  })

  it('goes back a page when the last fact of the last page gets its line, never saying the page failed', async () => {
    const many = Array.from({ length: 25 }, (_value, index) => fact({ source_key: `batch:${100 + index}:T0A`, source: { kind: 'batch', batch_id: 100 + index, mode: 'T0A' } }))
    let recorded = false
    const { reads } = server([
      [FACTS, ({ path }) => {
        if (new URLSearchParams(path.split('?')[1]).get('page') !== '2') return page(many, recorded ? 25 : 26, recorded ? null : 'next')
        return recorded ? [{ detail: 'Pagina non valida.' }, 404] : page([LOT], 26)
      }],
      [/^POST \/sian\/operations\/manual\//, () => {
        recorded = true
        return [{ id: 74, source_key: 'run:9', status: 'accepted', manual_entry: true }, 201]
      }],
    ])
    renderPage()
    await screen.findByTestId('sian-facts-row-batch:100:T0A')
    fireEvent.click(screen.getByTestId('sian-facts-page-2'))
    fireEvent.click(within(await screen.findByTestId('sian-facts-row-run:9')).getByTestId('sian-facts-manual'))
    const modal = await screen.findByTestId('sian-manual-modal')
    // discarded: a revision of a registration sent, perhaps
    expect(within(modal).getByTestId('sian-manual-four-eyes')).toBeInTheDocument()
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(factReads(reads).at(-1)).toEqual({ page: '1', page_size: '25' }))
    expect(await screen.findByTestId('sian-facts-row-batch:100:T0A')).toBeInTheDocument()
    expect(screen.queryByTestId('sian-facts-row-run:9')).toBeNull()
    expect(screen.queryByTestId('sian-facts-error')).toBeNull()
  })

  it('lists the blocks that refuse the entry, and keeps the fact', async () => {
    const { writes } = server([
      [FACTS, page([fact()])],
      [/^POST \/sian\/operations\/manual\//, [{ detail: 'La riga non supera i controlli bloccanti.', code: 'check_failed',
        checks: [{ code: 'subject_code', severity: 'block', passed: false }] }, 409]],
    ])
    renderPage()
    fireEvent.click(within(await screen.findByTestId('sian-facts-row-batch:12:T0A')).getByTestId('sian-facts-manual'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    expect(await within(modal).findByTestId('sian-manual-check-subject_code')).toBeInTheDocument()
    expect(within(modal).getByTestId('sian-manual-error')).toHaveTextContent('La riga non supera i controlli bloccanti.')
    expect(manualWrites(writes)).toHaveLength(1)
    fireEvent.click(within(modal).getByTestId('sian-manual-cancel'))
    expect(screen.getByTestId('sian-facts-row-batch:12:T0A')).toBeInTheDocument()
  })
})

describe('«Fatti senza riga»: «Crea la bozza»', () => {
  it('creates the draft of that fact alone, and the fact leaves the list', async () => {
    let listed = [fact(), LOT]
    const { writes, reads } = server([
      [FACTS, () => page(listed)],
      [/^POST \/sian\/operations\/rebuild\//, () => {
        listed = [LOT]
        return [{ created: 1, existing: 0, skipped: 0, operation_ids: [72] }, 202]
      }],
    ])
    renderPage()
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    // a discarded fact is recorded by hand, never drafted again
    expect(within(screen.getByTestId('sian-facts-row-run:9')).queryByTestId('sian-facts-rebuild')).toBeNull()
    fireEvent.click(within(row).getByTestId('sian-facts-rebuild'))
    await findToast(`Bozza creata per ${MILLING}: la trovi in «Da rivedere».`, 'green')
    expect(rebuildWrites(writes).map((write) => write.body)).toEqual([{ source_key: 'batch:12:T0A' }])
    await waitFor(() => expect(screen.queryByTestId('sian-facts-row-batch:12:T0A')).toBeNull())
    expect(factReads(reads).length).toBeGreaterThan(1)
  })

  it('says when the fact has a line already or registers nothing, and reads the list again', async () => {
    const answers = [[{ created: 0, existing: 1, skipped: 0, operation_ids: [] }, 202], [{ created: 0, existing: 0, skipped: 1, operation_ids: [] }, 202]]
    const { reads, writes } = server([[FACTS, page([fact()])], [/^POST \/sian\/operations\/rebuild\//, () => answers.shift()]])
    renderPage()
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    const before = factReads(reads).length
    fireEvent.click(within(row).getByTestId('sian-facts-rebuild'))
    await findToast(`${MILLING} ha già una riga: nessuna bozza creata.`, 'blue')
    await waitFor(() => expect(factReads(reads).length).toBeGreaterThan(before))
    clearToasts()
    const again = factReads(reads).length
    fireEvent.click(within(await screen.findByTestId('sian-facts-row-batch:12:T0A')).getByTestId('sian-facts-rebuild'))
    await findToast(`${MILLING} non c'è più o non registra nulla: nessuna bozza creata.`, 'yellow')
    await waitFor(() => expect(factReads(reads).length).toBeGreaterThan(again))
    expect(rebuildWrites(writes).map((write) => write.body)).toEqual([{ source_key: 'batch:12:T0A' }, { source_key: 'batch:12:T0A' }])
    expect(screen.queryByTestId('sian-facts-rebuild-error')).toBeNull()
  })

  it('says a fact the server does not know under the list, named in words', async () => {
    const { writes } = server([
      [FACTS, page([fact()])],
      [/^POST \/sian\/operations\/rebuild\//, [{ detail: 'Chiave della sorgente non valida.', code: 'invalid_source_key', field: 'source_key' }, 400]],
    ])
    renderPage()
    fireEvent.click(within(await screen.findByTestId('sian-facts-row-batch:12:T0A')).getByTestId('sian-facts-rebuild'))
    const alert = await screen.findByTestId('sian-facts-rebuild-error')
    expect(alert).toHaveTextContent(`Bozza non creata per ${MILLING}`)
    expect(alert).toHaveTextContent('Chiave della sorgente non valida.')
    expect(rebuildWrites(writes)).toHaveLength(1)
    expect(screen.getByTestId('sian-facts-row-batch:12:T0A')).toBeInTheDocument()
    // another filter starts again without it
    fireEvent.change(screen.getByTestId('sian-facts-kind'), { target: { value: 'batch' } })
    expect(screen.queryByTestId('sian-facts-rebuild-error')).toBeNull()
  })

  it('says in English a refusal of the period and the fact together (invalid_value)', async () => {
    await i18n.changeLanguage('en')
    server([
      [FACTS, page([fact()])],
      [/^POST \/sian\/operations\/rebuild\//, [{ detail: 'Indica il fatto oppure il periodo e la partita.', code: 'invalid_value', field: 'source_key' }, 400]],
    ])
    renderPage()
    fireEvent.click(within(await screen.findByTestId('sian-facts-row-batch:12:T0A')).getByTestId('sian-facts-rebuild'))
    const alert = await screen.findByTestId('sian-facts-rebuild-error')
    expect(alert).toHaveTextContent('No draft created for Milling #12')
    expect(alert).toHaveTextContent('Invalid value for source_key.')
  })
})

describe('the page\'s «Registra a mano» on a fact of the system', () => {
  it('chooses the fact by a search over the facts without a line, page after page, and sends its key', async () => {
    const first = Array.from({ length: 10 }, (_value, index) => fact({ source_key: `batch:${200 + index}:T0A`,
      source: { kind: 'batch', batch_id: 200 + index, mode: 'T0A', ticket_id: 40 } }))
    const { reads, writes } = server([
      [FACTS, ({ path }) => {
        const query = new URLSearchParams(path.split('?')[1])
        if (query.get('q') !== 'F2ADM401') return page([fact({ source_key: 'batch:1:T0A', source: { kind: 'batch', batch_id: 1, mode: 'T0A' } })], 1)
        return query.get('page') === '2' ? page([LOT], 11) : page(first, 11, 'next')
      }],
      [/^POST \/sian\/operations\/manual\//, [{ id: 73, source_key: 'run:9', status: 'accepted', manual_entry: true }, 201]],
      [/^GET \/sian\/operations\/73\//, [{ detail: 'not read here' }, 404]],
    ])
    renderPage(admin, '/sian_registry?tab=drafts')
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.click(within(modal).getByTestId('sian-manual-mode-fact'))
    const field = within(modal).getByTestId('sian-manual-source-key')
    expect(field).toHaveRole('combobox')
    // a key typed is only a search: nothing to record until a fact is chosen
    fireEvent.change(field, { target: { value: 'F2ADM401' } })
    await waitFor(() => expect(factReads(reads).at(-1)).toEqual({ q: 'F2ADM401', page: '1', page_size: '10' }))
    const option = await within(modal).findByTestId('sian-manual-fact-batch:205:T0A')
    expect(option).toHaveRole('option')
    expect(option).toHaveTextContent('Molitura #205 (T0A) della partita 8 · 2026/27')
    expect(option).toHaveTextContent(`${formatDate(DAY)} · T0A · F2ADM401 · 48 kg · Nessuna riga`)
    expect(within(modal).getByTestId('sian-manual-save')).toBeDisabled()
    fireEvent.click(within(modal).getByTestId('sian-manual-facts-more'))
    const lot = await within(modal).findByTestId('sian-manual-fact-run:9')
    expect(factReads(reads).at(-1)).toEqual({ q: 'F2ADM401', page: '2', page_size: '10' })
    expect(within(modal).getByTestId('sian-manual-fact-batch:200:T0A')).toBeInTheDocument()
    expect(within(modal).queryByTestId('sian-manual-facts-more')).toBeNull()
    expect(within(modal).queryByTestId('sian-manual-four-eyes')).toBeNull()
    fireEvent.click(lot)
    expect(field).toHaveValue('Confezionamento #9 · lotto L26-0009')
    // a fact that had a line may have had one sent: with the four eyes on revisions its entry may wait
    expect(within(modal).getByTestId('sian-manual-four-eyes')).toBeInTheDocument()
    expect(field).toHaveAccessibleDescription(`${formatDate(EARLIER)} · L · Frantoio (conto proprio) · S1 (IT-S1) · L26-0009 · 90 L · Riga scartata`)
    // the day of the fact, until the user changes it
    expect(within(modal).getByTestId('sian-manual-date')).toHaveValue(EARLIER)
    fill(modal, { number: '2026/M79' })
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(screen.queryByTestId('sian-manual-modal')).toBeNull())
    expect(manualWrites(writes).map((write) => write.body)).toEqual([
      { source_key: 'run:9', sian_operation_number: '2026/M79', operation_date: EARLIER, reason: REASON },
    ])
  })

  it('shows only the facts of the last search whatever answers last, and gives up the earlier read', async () => {
    const [earlier, release] = holdAnswer()
    const signals = {}
    server([[FACTS, ({ path, init }) => {
      const q = new URLSearchParams(path.split('?')[1]).get('q') ?? ''
      signals[q] = init.signal
      if (q === 'F2ADM4') return earlier.then(() => page([fact({ source_key: 'batch:1:T0A', source: { kind: 'batch', batch_id: 1, mode: 'T0A' } })]))
      return page([LOT])
    }]])
    renderPage(admin, '/sian_registry?tab=drafts')
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.click(within(modal).getByTestId('sian-manual-mode-fact'))
    const field = within(modal).getByTestId('sian-manual-source-key')
    fireEvent.change(field, { target: { value: 'F2ADM4' } })
    await waitFor(() => expect(signals.F2ADM4).toBeDefined())
    fireEvent.change(field, { target: { value: 'F2ADM40' } })
    expect(await within(modal).findByTestId('sian-manual-fact-run:9')).toBeInTheDocument()
    expect(signals.F2ADM4.aborted).toBe(true)
    // the earlier answer lands after the later one: it changes nothing
    await act(async () => {
      release()
      await earlier
    })
    await pastSearch()
    expect(within(modal).getByTestId('sian-manual-fact-run:9')).toBeInTheDocument()
    expect(within(modal).queryByTestId('sian-manual-fact-batch:1:T0A')).toBeNull()
  })

  it('opens the facts again with the arrow keys after a choice, never a false «no fact»', async () => {
    const { reads } = server([[FACTS, ({ path }) => (new URLSearchParams(path.split('?')[1]).get('q') === 'F2ADM401' ? page([fact()]) : page([fact(), LOT]))]])
    renderPage(admin, '/sian_registry?tab=drafts')
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.click(within(modal).getByTestId('sian-manual-mode-fact'))
    const field = within(modal).getByTestId('sian-manual-source-key')
    fireEvent.change(field, { target: { value: 'F2ADM401' } })
    fireEvent.click(await within(modal).findByTestId('sian-manual-fact-batch:12:T0A'))
    expect(field).toHaveValue(MILLING)
    expect(within(modal).queryByTestId('sian-manual-fact-run:9')).toBeNull()
    fireEvent.keyDown(field, { key: 'ArrowDown', code: 'ArrowDown' })
    expect(await within(modal).findByTestId('sian-manual-fact-run:9')).toBeInTheDocument()
    expect(within(modal).getByTestId('sian-manual-fact-batch:12:T0A')).toBeInTheDocument()
    expect(within(modal).queryByTestId('sian-manual-facts-none')).toBeNull()
    expect(factReads(reads).at(-1)).toEqual({ page: '1', page_size: '10' })
  })

  it('keeps the day the user typed when the fact is chosen after it, and says a refused fact under the field', async () => {
    server([
      [FACTS, page([fact()])],
      [/^POST \/sian\/operations\/manual\//, [{ detail: 'Nessun fatto del gestionale corrisponde alla chiave.', code: 'source_unknown', field: 'source_key' }, 400]],
    ])
    renderPage(admin, '/sian_registry?tab=drafts')
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.click(within(modal).getByTestId('sian-manual-mode-fact'))
    fireEvent.change(within(modal).getByTestId('sian-manual-date'), { target: { value: EARLIER } })
    const field = within(modal).getByTestId('sian-manual-source-key')
    fireEvent.click(field)
    fireEvent.click(await within(modal).findByTestId('sian-manual-fact-batch:12:T0A'))
    expect(within(modal).getByTestId('sian-manual-date')).toHaveValue(EARLIER)
    // a fact that never had a line is never a revision
    expect(within(modal).queryByTestId('sian-manual-four-eyes')).toBeNull()
    fill(modal)
    fireEvent.click(within(modal).getByTestId('sian-manual-save'))
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'))
    expect(within(modal).getByTestId('sian-manual-error')).toHaveTextContent('Nessun fatto del gestionale corrisponde alla chiave.')
  })

  it('says a failed search under the field, never «no fact»', async () => {
    server([[FACTS, [{ detail: 'Al massimo 60 caratteri.', code: 'invalid_filters', field: 'q' }, 400]]])
    renderPage(admin, '/sian_registry?tab=drafts')
    fireEvent.click(await screen.findByTestId('sian-manual-open'))
    const modal = await screen.findByTestId('sian-manual-modal')
    fireEvent.click(within(modal).getByTestId('sian-manual-mode-fact'))
    const field = within(modal).getByTestId('sian-manual-source-key')
    fireEvent.click(field)
    await waitFor(() => expect(field).toHaveAccessibleDescription(/Al massimo 60 caratteri\./))
    expect(within(modal).getByTestId('sian-manual-facts-none')).toHaveTextContent('Al massimo 60 caratteri.')
    expect(within(modal).getByTestId('sian-manual-facts-none')).not.toHaveTextContent('Nessun fatto senza riga trovato')
  })
})

describe('«Fatti senza riga»: who sees what', () => {
  it('shows the office the facts without the actions the policy keeps to the administrators', async () => {
    server([[FACTS, page([fact()])]])
    renderPage(office)
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    expect(within(row).queryByTestId('sian-facts-manual')).toBeNull()
    expect(within(row).queryByTestId('sian-facts-rebuild')).toBeNull()
  })

  it('lets the office record by hand when the policy names the staff, and never create the draft', async () => {
    server([[FACTS, page([fact()])]])
    renderPage(officeConfirming)
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    expect(within(row).getByTestId('sian-facts-manual')).toBeInTheDocument()
    expect(within(row).queryByTestId('sian-facts-rebuild')).toBeNull()
  })

  it('keeps the writes from a device offline, saying why', async () => {
    server([[FACTS, page([fact()])]])
    renderPage()
    const row = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    expect(within(row).getByTestId('sian-facts-manual')).toBeEnabled()
    expect(screen.queryByTestId('sian-facts-offline')).toBeNull()
    // offline once the list is read (an answer would say the network is back)
    act(() => setBrowserOnline(false))
    await waitFor(() => expect(within(row).getByTestId('sian-facts-manual')).toBeDisabled())
    expect(within(row).getByTestId('sian-facts-manual')).toBeDisabled()
    expect(within(row).getByTestId('sian-facts-rebuild')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByTestId('sian-facts-offline')).toBeInTheDocument()
    fireEvent.click(within(row).getByTestId('sian-facts-rebuild'))
    expect(screen.queryByTestId('sian-manual-modal')).toBeNull()
  })
})

describe('«Fatti senza riga» on a phone', () => {
  it('titles a card with the fact in words and puts «Registrata a mano» across its bottom', async () => {
    vi.stubGlobal('innerWidth', 412)
    server([[FACTS, page([fact()])]])
    renderPage()
    const card = await screen.findByTestId('sian-facts-row-batch:12:T0A')
    expect(within(screen.getByTestId('data-table-cards')).getByTestId('sian-facts-row-batch:12:T0A')).toBe(card)
    expect(card.querySelector('div').textContent.startsWith(MILLING)).toBe(true)
    const record = within(card).getByTestId('sian-facts-manual')
    expect(record).toHaveAttribute('data-block', 'true')
    fireEvent.click(record)
    expect(await screen.findByTestId('sian-manual-modal')).toBeInTheDocument()
  })
})
