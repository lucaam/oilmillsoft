import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'

import AuditPage, { AUDIT_EVENT_TYPES, describeAuditEvent } from '../AuditPage'

const t = i18n.t.bind(i18n)
const EVENTS = [
  { id: 11, event_type: 'queue.enqueued', payload: { ticket_id: 5, queue_number: 7, customer_number: 'C0051' }, created_at: '2026-11-13T08:00:00Z', actor_username: 'e2e.office', undoable: true },
  { id: 10, event_type: 'weighing.created', payload: { customer_number: 'C0051', net_kg: 383.5 }, created_at: '2026-11-13T07:59:00Z', actor_username: 'e2e.forklift', undoable: false },
]

// GET /audit-events/types/: the types the role reads, sorted
let types
let fetchMock
beforeEach(() => {
  types = () => ({ ok: true, status: 200, json: async () => ['customer.created', 'queue.enqueued', 'weighing.created'] })
  fetchMock = vi.fn(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, status: 200, json: async () => ({ detail: 'Inserimento in coda annullato.' }) }
    if (String(url).includes('/audit-events/types/')) return types()
    const type = new URL(url, 'http://test').searchParams.get('event_type')
    return { ok: true, status: 200, json: async () => (type ? EVENTS.filter((event) => event.event_type === type) : EVENTS) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

const renderPage = (entry = '/audit') => renderUi(<AuditPage user={{ role: 'office', username: 'e2e.office' }} />, { route: entry })

const auditCalls = () => fetchMock.mock.calls.filter(([url, options]) => String(url).includes('/audit-events/?') && (options?.method ?? 'GET') === 'GET')

describe('describeAuditEvent', () => {
  it('formats the kilos of a weighing whether they come as a decimal string or as a number', () => {
    expect(describeAuditEvent({ event_type: 'weighing.validated', payload: { customer_number: 'C0001', net_kg: '312.500' } }, t)).toBe('Pesata validata C0001 312,5 kg')
    expect(describeAuditEvent({ event_type: 'weighing.created', payload: { customer_number: 'C0001', net_kg: 383.5 } }, t)).toBe('Pesata registrata C0001 383,5 kg')
    expect(describeAuditEvent({ event_type: 'weighing.created', payload: { customer_number: 'C0001' } }, t)).toBe('Pesata registrata C0001 ')
  })

  it('translates the queue statuses and falls back to the type label', () => {
    expect(describeAuditEvent({ event_type: 'queue.status_changed', payload: { queue_number: 3, previous_status: 'queued', current_status: 'milling' } }, t)).toBe('Partita n. 3: In coda → In molitura')
    expect(describeAuditEvent({ event_type: 'sso.login', payload: {} }, t)).toBe('Accesso SSO')
    // the status an undo restored is the event's current_status
    expect(describeAuditEvent({ event_type: 'queue.undo.status_changed', payload: { ticket_id: 5, queue_number: 12, current_status: 'queued' } }, t)).toBe('Partita n. 12 riportata a In coda')
    expect(describeAuditEvent({ event_type: 'future.thing', payload: {} }, t)).toBe('future.thing')
  })

  it('names the lots a classification\'s reversal left in its category, an older event by its label', () => {
    const reversed = (lots) => describeAuditEvent({ event_type: 'sian.classification_reversed', payload: { classification_id: 31, reason: 'Analisi sbagliata', lots_not_restored: lots } }, t)
    expect(reversed([{ id: 21, lot_code: 'L26-0001' }])).toBe("Classificazione dell'olio stornata: il lotto L26-0001 non torna in attesa di classificazione")
    expect(reversed(['L26-0001', 'L26-0002', 'L26-0003', 'L26-0004'].map((lot_code, id) => ({ id, lot_code }))))
      .toBe("Classificazione dell'olio stornata: i lotti L26-0001, L26-0002 e altri 2 non tornano in attesa di classificazione")
    expect(reversed([])).toBe("Classificazione dell'olio stornata")
    expect(describeAuditEvent({ event_type: 'sian.classification_reversed', payload: { classification_id: 31 } }, t)).toBe("Classificazione dell'olio stornata")
  })

  it('names the partita by its number, never its id', () => {
    const ref = { ticket_id: 345, queue_number: 12, campaign: '2026/2027' }
    const said = (event_type, payload) => describeAuditEvent({ event_type, payload }, t)
    expect(said('queue.undo.enqueued', ref)).toBe("Annullato l'inserimento in coda della partita n. 12")
    expect(said('queue.undo.removed', { ...ref, weighing_ids: [1] })).toBe('Partita n. 12 ripristinata')
    expect(said('queue.undo.weighings_attached', { ...ref, weighing_ids: [31] })).toBe('Tolta dalla partita n. 12 la pesata aggiunta')
    expect(said('queue.edited', { ...ref, fields: ['olives_kg'] })).toBe('Partita n. 12 modificata')
    expect(said('queue.advanced', { ...ref, previous_status: 'milling', current_status: 'completed' })).toBe('Partita n. 12: In molitura → Pronta')
    for (const type of ['queue.undo.enqueued', 'queue.undo.removed', 'queue.undo.weighings_attached', 'queue.edited', 'queue.advanced']) {
      expect(said(type, { ...ref, weighing_ids: [1] }), type).not.toContain('345')
    }
    // an advance names the partita it completed, with the ones it started
    expect(said('queue.advance', { completed_id: 345, completed_queue_number: 12, started_ids: [346, 347], started_queue_numbers: [13, 14] }))
      .toBe('Avanzamento coda: completata la partita n. 12, avviate 2 partite')
    expect(said('queue.advance', { completed_id: 345, completed_queue_number: 12, started_ids: [] })).toBe('Avanzamento coda: completata la partita n. 12')
    expect(said('queue.advance', { completed_id: null, completed_queue_number: null, started_ids: [346] })).toBe('Avanzamento coda: avviata 1 partita')
  })

  it('says «partita rimossa» for an older event without the number, never its id as a number', () => {
    const said = (event_type, payload, lng = 'it') => describeAuditEvent({ event_type, payload }, i18n.getFixedT(lng))
    const gone = { ticket_id: 345 }
    const cases = [
      ['queue.undo.enqueued', gone, "Annullato l'inserimento in coda di una partita rimossa"],
      ['queue.undo.removed', { ...gone, weighing_ids: [1] }, 'Partita rimossa: ripristinata'],
      ['queue.undo.status_changed', { ...gone, current_status: 'queued' }, 'Partita rimossa: riportata a In coda'],
      ['queue.undo.weighings_attached', { ...gone, weighing_ids: [31, 32] }, 'Tolte da una partita rimossa le 2 pesate aggiunte'],
      ['queue.edited', { ...gone, fields: ['olives_kg'] }, 'Partita rimossa: modificata'],
      ['queue.advanced', { ...gone, previous_status: 'queued', current_status: 'milling' }, 'Partita rimossa: In coda → In molitura'],
      ['queue.status_changed', { ...gone, previous_status: 'queued', current_status: 'milling' }, 'Partita rimossa: In coda → In molitura'],
      ['queue.enqueued', { ...gone, customer_number: 'C0051' }, 'Partita rimossa: inserita in coda (C0051)'],
      ['queue.weighings_attached', { ...gone, customer_number: 'C0051', weighing_ids: [31] }, '1 pesata aggiunta a una partita rimossa (C0051)'],
      ['queue.advance', { completed_id: 345, started_ids: [346, 347] }, 'Avanzamento coda: completata una partita rimossa, avviate 2 partite'],
      ['queue.advance', { completed_id: 345, started_ids: [] }, 'Avanzamento coda: completata una partita rimossa'],
    ]
    for (const [type, payload, text] of cases) {
      expect(said(type, payload), type).toBe(text)
      expect(said(type, payload, 'en'), type).not.toMatch(/345|#|undefined|null/)
    }
    expect(said('queue.undo.removed', gone, 'en')).toBe('Removed partita: restored')
    // the number, whenever the event has it
    expect(said('queue.undo.removed', { ...gone, queue_number: 12 })).toBe('Partita n. 12 ripristinata')
  })

  it('says what a purge of the regulatory events did: deleted by hand, past their term, never "expired"', () => {
    expect(describeAuditEvent({ event_type: 'audit.regulatory_purged', payload: { deleted: 42, older_than_years: 10, before: '2016-01-01' } }, t))
      .toMatch(/^Eliminati a mano 42 eventi normativi anteriori al 01\/01\/(2016|16) \(oltre 10 anni\)$/)
    expect(describeAuditEvent({ event_type: 'audit.regulatory_purged', payload: { deleted: 1, older_than_years: 12, before: '2014-01-01' } }, t))
      .toMatch(/^Eliminato a mano 1 evento normativo anteriore al 01\/01\/(2014|14) \(oltre 12 anni\)$/)
    expect(i18n.t('audit.types.audit_regulatory_purged', { lng: 'it' })).not.toMatch(/scadut/)
  })

  it('says whether the members\' series was switched on or off, its type among the filter\'s', () => {
    expect(describeAuditEvent({ event_type: 'cooperative.member_series_changed', payload: { series: 'AS', is_active: true, reason: 'Verificata col commercialista' } }, t))
      .toBe('Serie dei soci AS attivata')
    expect(describeAuditEvent({ event_type: 'cooperative.member_series_changed', payload: { series: 'AS', is_active: false } }, t)).toBe('Serie dei soci AS disattivata')
    expect(AUDIT_EVENT_TYPES).toContain('cooperative.member_series_changed')
    expect(i18n.t('audit.types.cooperative_member_series_changed', { lng: 'en' })).toBe("Members' invoice series switched on or off")
  })

  it('has a label for every event type of the fixed list, in both languages', () => {
    for (const language of ['it', 'en']) {
      for (const eventType of AUDIT_EVENT_TYPES) {
        expect(i18n.exists(`audit.types.${eventType.replace(/\./g, '_')}`, { lng: language }), `${language} ${eventType}`).toBe(true)
      }
    }
  })
})

describe('AuditPage', () => {
  it('undoes an undoable event as its primary action, and nothing else has one', async () => {
    renderPage()
    const row = await screen.findByTestId('audit-row-11')
    expect(within(await screen.findByTestId('audit-row-10')).queryByTestId('audit-undo')).toBeNull()
    fireEvent.click(within(row).getByTestId('audit-undo'))

    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(true))
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')
    expect(url).toBe('/api/v1/queue-tickets/undo/')
    expect(JSON.parse(options.body)).toEqual({ event_id: 11 })
    expect(await screen.findByTestId('toast')).toHaveAttribute('data-toast-color', 'green')
  })

  it('undoes the weighings added to a partita, which the queue undoes like its other events', async () => {
    const attached = { id: 12, event_type: 'queue.weighings_attached', payload: { ticket_id: 5, queue_number: 7, customer_number: 'C0051', weighing_ids: [31, 32] },
      created_at: '2026-11-13T08:10:00Z', actor_username: 'e2e.office', undoable: true }
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (String(url).includes('/audit-events/types/')) return types()
      return options.method === 'POST'
        ? { ok: true, status: 200, json: async () => ({ detail: 'Pesate tolte.' }) }
        : { ok: true, status: 200, json: async () => [attached] }
    })
    renderPage()
    const row = await screen.findByTestId('audit-row-12')
    expect(row).toHaveTextContent('2 pesate aggiunte alla partita n. 7 (C0051)')
    expect(row).toHaveTextContent('Pesate aggiunte a una partita')
    fireEvent.click(within(row).getByTestId('audit-undo'))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(true))
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')
    expect(url).toBe('/api/v1/queue-tickets/undo/')
    expect(JSON.parse(options.body)).toEqual({ event_id: 12 })
    expect(describeAuditEvent({ event_type: 'queue.undo.weighings_attached', payload: { ticket_id: 5, queue_number: 7, campaign: '2026/2027', weighing_ids: [31, 32] } }, t))
      .toBe('Tolte dalla partita n. 7 le 2 pesate aggiunte')
  })

  it('sends the event type of the address to the server and offers the types the role reads', async () => {
    renderPage('/audit?audit.f.event_type=queue.enqueued')
    await waitFor(() => expect(auditCalls().some(([url]) => url.includes('event_type=queue.enqueued'))).toBe(true))
    expect(await screen.findByTestId('audit-server-filter')).toHaveTextContent('Inserimento in coda')
    // the filtered list shows that type only, while the options stay the server's types
    await waitFor(() => expect(screen.queryByTestId('audit-row-10')).toBeNull())
    expect(screen.getByTestId('audit-row-11')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('combobox', { name: /^Tipo evento/ }))
    const listbox = await screen.findByRole('listbox')
    await waitFor(() => expect(within(listbox).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Cliente creato', 'Inserimento in coda', 'Pesata registrata']))
    // a type of another family (the cooperative's, to the office) is never offered
    expect(within(listbox).queryByText(i18n.t('audit.types.cooperative_member_admitted'))).toBeNull()
  })

  it('offers the fixed list of the types when the server\'s cannot be read', async () => {
    types = () => ({ ok: false, status: 500, json: async () => ({ detail: 'down' }) })
    renderPage()
    await screen.findByTestId('audit-row-11')
    fireEvent.click(screen.getByRole('combobox', { name: /^Tipo evento/ }))
    const listbox = await screen.findByRole('listbox')
    // the list is virtualized: every option says how many there are
    await waitFor(() => expect(within(listbox).getAllByRole('option')[0]).toHaveAttribute('aria-setsize', String(AUDIT_EVENT_TYPES.length)))
  })

  it('writes the type under the event only when it says more, the type column only on request', async () => {
    const payment = { id: 13, event_type: 'payment.recorded', payload: {}, created_at: '2026-11-13T08:20:00Z', actor_username: 'e2e.office', undoable: false }
    fetchMock.mockImplementation(async (url) => (String(url).includes('/audit-events/types/')
      ? types()
      : { ok: true, status: 200, json: async () => [...EVENTS, payment] }))
    renderPage()
    const queued = await screen.findByTestId('audit-row-11')
    expect(queued).toHaveTextContent('Partita n. 7 in coda (C0051)')
    expect(within(queued).getByTestId('audit-event-type')).toHaveTextContent(/^Inserimento in coda$/)
    expect(screen.getByTestId('audit-row-10')).toHaveTextContent('Pesata registrata C0051')
    expect(within(screen.getByTestId('audit-row-10')).queryByTestId('audit-event-type')).toBeNull()
    expect(within(screen.getByTestId('audit-row-13')).queryByTestId('audit-event-type')).toBeNull()
    expect(screen.getByTestId('audit-row-13')).toHaveTextContent('Incasso registrato')
    expect(screen.queryByRole('columnheader', { name: /Tipo/ })).toBeNull()
  })

  it('writes under the event the reason a person gave, of any type, never a code of the services', async () => {
    const edited = { id: 14, event_type: 'weighing.edited', payload: { weighing_id: 31, fields: ['net_kg'], validated: true, reason: '  Tara sbagliata  ' },
      created_at: '2026-11-13T08:30:00Z', actor_username: 'e2e.admin', undoable: false }
    const voided = { id: 15, event_type: 'purchase.intake_voided', payload: { intake_id: 4, reason: 'Pesata doppia del fornitore' },
      created_at: '2026-11-13T08:31:00Z', actor_username: 'e2e.admin', undoable: false }
    const removed = { id: 16, event_type: 'queue.removed', payload: { ticket_id: 5, queue_number: 7, customer_number: 'C0051', reason: 'weighing.invalidated' },
      created_at: '2026-11-13T08:32:00Z', actor_username: 'e2e.office', undoable: true }
    fetchMock.mockImplementation(async (url) => (String(url).includes('/audit-events/types/')
      ? types()
      : { ok: true, status: 200, json: async () => [...EVENTS, edited, voided, removed] }))
    renderPage()
    expect(within(await screen.findByTestId('audit-row-14')).getByTestId('audit-event-reason')).toHaveTextContent(/^Motivo: Tara sbagliata$/)
    expect(within(screen.getByTestId('audit-row-15')).getByTestId('audit-event-reason')).toHaveTextContent(/^Motivo: Pesata doppia del fornitore$/)
    expect(within(screen.getByTestId('audit-row-16')).queryByTestId('audit-event-reason')).toBeNull()
    expect(within(screen.getByTestId('audit-row-10')).queryByTestId('audit-event-reason')).toBeNull()
  })

  it('filters the undoable events with the chip', async () => {
    renderPage()
    await screen.findByTestId('audit-row-10')
    fireEvent.click(screen.getByTestId('data-table-chip-undoable'))
    await waitFor(() => expect(screen.queryByTestId('audit-row-10')).toBeNull())
    expect(screen.getByTestId('audit-row-11')).toBeInTheDocument()
  })

  it('undoes the selected undoable events after the confirmation, newest first and one at a time', async () => {
    const older = { id: 9, event_type: 'queue.removed', payload: { ticket_id: 4, queue_number: 6, customer_number: 'C0050' }, created_at: '2026-11-13T07:00:00Z', actor_username: 'e2e.office', undoable: true }
    fetchMock.mockImplementation(async (url, options = {}) => {
      if (String(url).includes('/audit-events/types/')) return types()
      if (options.method === 'POST') return { ok: true, status: 200, json: async () => ({ detail: 'ok' }) }
      return { ok: true, status: 200, json: async () => [...EVENTS, older] }
    })
    renderPage()
    for (const id of [9, 10, 11]) fireEvent.click(within(await screen.findByTestId(`audit-row-${id}`)).getByRole('checkbox'))
    fireEvent.click(screen.getByTestId('audit-bulk-undo'))
    expect(await screen.findByText(/Annullare gli eventi selezionati \(2\)/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(2))
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST').map(([, options]) => JSON.parse(options.body))).toEqual([{ event_id: 11 }, { event_id: 9 }])
  })

  it('keeps the events on screen when a reload fails, with the error', async () => {
    renderPage()
    await screen.findByTestId('audit-row-11')
    fetchMock.mockImplementation(async () => ({ ok: false, status: 502, json: async () => ({ detail: 'Archivio non raggiungibile.' }) }))
    fireEvent.click(screen.getByTestId('audit-refresh'))
    expect(await screen.findByText(/Archivio non raggiungibile/)).toBeInTheDocument()
    expect(screen.getByTestId('audit-row-11')).toBeInTheDocument()
  })
})
