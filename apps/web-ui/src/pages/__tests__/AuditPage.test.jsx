import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n'

configure({ asyncUtilTimeout: 10_000 })

const toasts = []
vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import AuditPage, { AUDIT_EVENT_TYPES, describeAuditEvent } from '../AuditPage'

const t = i18n.t.bind(i18n)
const EVENTS = [
  { id: 11, event_type: 'queue.enqueued', payload: { ticket_id: 5, queue_number: 7, customer_number: 'C0051' }, created_at: '2026-11-13T08:00:00Z', actor_username: 'e2e.office', undoable: true },
  { id: 10, event_type: 'weighing.created', payload: { customer_number: 'C0051', net_kg: 383.5 }, created_at: '2026-11-13T07:59:00Z', actor_username: 'e2e.forklift', undoable: false },
]

let fetchMock
beforeEach(() => {
  toasts.length = 0
  fetchMock = vi.fn(async (url, options = {}) => {
    if (options.method === 'POST') return { ok: true, status: 200, json: async () => ({ detail: 'Inserimento in coda annullato.' }) }
    const type = new URL(url, 'http://test').searchParams.get('event_type')
    return { ok: true, status: 200, json: async () => (type ? EVENTS.filter((event) => event.event_type === type) : EVENTS) }
  })
  vi.stubGlobal('fetch', fetchMock)
})

const renderPage = (entry = '/audit') => render(
  <EuiProvider colorMode="light">
    <MemoryRouter initialEntries={[entry]}>
      <AuditPage user={{ role: 'office', username: 'e2e.office' }} />
    </MemoryRouter>
  </EuiProvider>,
)

const auditCalls = () => fetchMock.mock.calls.filter(([url, options]) => String(url).includes('/audit-events/') && (options?.method ?? 'GET') === 'GET')

describe('describeAuditEvent', () => {
  it('formats the kilos of a weighing whether they come as a decimal string or as a number', () => {
    expect(describeAuditEvent({ event_type: 'weighing.validated', payload: { customer_number: 'C0001', net_kg: '312.500' } }, t)).toBe('Pesata validata C0001 312,5 kg')
    expect(describeAuditEvent({ event_type: 'weighing.created', payload: { customer_number: 'C0001', net_kg: 383.5 } }, t)).toBe('Pesata registrata C0001 383,5 kg')
    expect(describeAuditEvent({ event_type: 'weighing.created', payload: { customer_number: 'C0001' } }, t)).toBe('Pesata registrata C0001 ')
  })

  it('translates the queue statuses and falls back to the type label', () => {
    expect(describeAuditEvent({ event_type: 'queue.status_changed', payload: { queue_number: 3, previous_status: 'queued', current_status: 'milling' } }, t)).toBe('Partita #3: In coda → In molitura')
    expect(describeAuditEvent({ event_type: 'sso.login', payload: {} }, t)).toBe('Accesso SSO')
    expect(describeAuditEvent({ event_type: 'future.thing', payload: {} }, t)).toBe('future.thing')
  })

  it('has a label for every event type of the fixed list, in both languages', () => {
    for (const language of ['it', 'en']) {
      for (const eventType of AUDIT_EVENT_TYPES) {
        expect(i18n.exists(`audit.types.${eventType.replace(/\./g, '_')}`, { lng: language }), `${language} ${eventType}`).toBe(true)
      }
    }
  })
})

describe('AuditPage', { timeout: 20_000 }, () => {
  it('undoes an undoable event as its primary action, and nothing else has one', async () => {
    renderPage()
    const row = await screen.findByTestId('audit-row-11')
    expect(within(await screen.findByTestId('audit-row-10')).queryByTestId('audit-undo')).toBeNull()
    fireEvent.click(within(row).getByTestId('audit-undo'))

    await waitFor(() => expect(fetchMock.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(true))
    const [url, options] = fetchMock.mock.calls.find(([, call]) => call?.method === 'POST')
    expect(url).toBe('/api/v1/queue-tickets/undo/')
    expect(JSON.parse(options.body)).toEqual({ event_id: 11 })
    await waitFor(() => expect(toasts.some((toast) => toast.color === 'success')).toBe(true))
  })

  it('sends the event type of the address to the server and keeps every type among the options', async () => {
    renderPage('/audit?audit.q=event_type%3Aqueue.enqueued')
    await waitFor(() => expect(auditCalls().some(([url]) => url.includes('event_type=queue.enqueued'))).toBe(true))
    expect(await screen.findByTestId('audit-server-filter')).toHaveTextContent('Inserimento in coda')
    // the filtered list shows that type only, while the options stay the fixed list
    await waitFor(() => expect(screen.queryByTestId('audit-row-10')).toBeNull())
    expect(screen.getByTestId('audit-row-11')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Tipo evento/ }))
    const listbox = await screen.findByRole('listbox')
    // the list is virtualized: every option says how many there are
    expect(within(listbox).getAllByRole('option')[0]).toHaveAttribute('aria-setsize', String(AUDIT_EVENT_TYPES.length))
    expect(within(listbox).getByText('Cliente creato')).toBeInTheDocument()
    expect(within(listbox).getByText('Pesata registrata')).toBeInTheDocument()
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
