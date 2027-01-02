import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import UiProvider from '../../ui/UiProvider'
import { cleanNotifications, notificationsStore } from '@mantine/notifications'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOUCH_MODE_STORAGE_KEY } from '../../hooks/useLayoutMode'
import { DATA_CHANGED_EVENT } from '../../lib/api'
import undoStore from '../../lib/undoStore'
import { ConnectivityProvider } from '../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../offline/network'
import { bindReadCacheUser, saveSnapshot } from '../../offline/readCache'

// The focus target of a notification, as the provider keeps it: set by a test, cleared by the page.
const { focus } = vi.hoisted(() => {
  const listeners = new Set()
  let target = null
  const set = (next) => {
    target = next
    listeners.forEach((listener) => listener())
  }
  return {
    focus: {
      get: () => target,
      set,
      clear: () => set(null),
      reset: () => { target = null },
      subscribe: (listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      addToast: () => {},
    },
  }
})
vi.mock('../../notifications/NotificationProvider', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useNotificationContext: () => ({
      addToast: focus.addToast,
      focusTarget: useSyncExternalStore(focus.subscribe, focus.get),
      clearFocusTarget: focus.clear,
    }),
  }
})

// The customer's document feature: no actions unless a test gives it some, to check where the
// page mounts it.
const { customerDocument } = vi.hoisted(() => ({ customerDocument: { current: null } }))
vi.mock('../../features/compliance/useCustomerDocumentActions', () => ({
  default: () => customerDocument.current ?? { actions: [], element: null, onWeighingCreated: async () => {} },
}))

import WeighingsPage from '../WeighingsPage'

const OFFICE = { id: 2, username: 'e2e.office', role: 'office' }
const FORKLIFT = { id: 4, username: 'e2e.forklift', role: 'forklift' }
const C41 = { id: 41, customer_number: 'C0041', full_name: 'Cliente E2E 41', first_name: 'Cliente', last_name: 'E2E 41' }
const WEIGHINGS = [
  { id: 9, version: 3, source: 'e2e', source_ref: 'e2e-W9', customer: null, occurred_at: '2026-11-13T09:00:00+01:00', gross_kg: null, tare_kg: '11.000', net_kg: '180.000', box_count: null, movement_type: 1, is_validated: false, applied_price_per_kg: null, queue_ticket_id: null },
  { id: 10, version: 2, source: 'manual', source_ref: '', customer: C41, occurred_at: '2026-11-13T09:30:00+01:00', gross_kg: '400.000', tare_kg: '16.500', net_kg: '383.500', box_count: 3, movement_type: 1, is_validated: false, applied_price_per_kg: '0.2000', queue_ticket_id: null },
  { id: 11, version: 5, source: 'scale_device', source_ref: 'S-11', customer: C41, occurred_at: '2026-11-13T10:00:00+01:00', gross_kg: '421.000', tare_kg: '11.000', net_kg: '410.000', box_count: 2, movement_type: 1, is_validated: true, validated_by_username: 'e2e.admin', applied_price_per_kg: '0.1235', queue_ticket_id: 7, queue_ticket_number: 3, queue_ticket_status: 'queued' },
]
const answer = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })

let routes
let fetchMock
const requests = () => fetchMock.mock.calls.map(([url, options = {}]) => ({ url: String(url), method: options.method || 'GET', headers: options.headers || {}, body: options.body ? JSON.parse(options.body) : null }))

beforeEach(() => {
  routes = {}
  fetchMock = vi.fn(async (url, options = {}) => {
    const path = String(url).replace('/api/v1', '')
    const method = options.method || 'GET'
    const handler = routes[`${method} ${path.split('?')[0]}`]
    // a route is the data of a 200, or a function giving the whole answer
    if (handler) return typeof handler === 'function' ? handler(path, options) : answer(handler)
    if (path.startsWith('/weighings/?')) return answer({ count: WEIGHINGS.length, next: null, results: WEIGHINGS })
    if (path === '/weighing-settings/') return answer({ box_tare_kg: '5.500', single_box_weight_limit_kg: '150.000' })
    if (path === '/customers/41/') return answer(C41)
    if (path.startsWith('/customers/?')) return answer({ results: [C41], next: null })
    if (path === '/auth/state/') return answer({ authenticated: true, user: OFFICE })
    return answer({})
  })
  vi.stubGlobal('fetch', fetchMock)
  undoStore.clearLastAction()
})

afterEach(() => {
  cleanNotifications()
  undoStore.clearLastAction()
  customerDocument.current = null
  focus.reset()
})

function Address() {
  const location = useLocation()
  return <output data-test-subj="address">{location.search}</output>
}

function renderPage({ user = OFFICE, url = '/weighings' } = {}) {
  return render(
    <UiProvider env="test">
      <MemoryRouter initialEntries={[url]}>
        <ConnectivityProvider user={user}>
          <WeighingsPage user={user} />
          <Address />
        </ConnectivityProvider>
      </MemoryRouter>
    </UiProvider>,
  )
}

const row = (subject) => screen.findByTestId(`weighing-row-${subject}`)
// the titles of the toasts shown so far
const toastTitles = () => {
  const { notifications, queue } = notificationsStore.getState()
  return [...notifications, ...queue].map((toast) => toast.title)
}
// the customer the picker of the manual weighing shows
const pickedCustomer = (flyout) => within(flyout).getByDisplayValue('C0041 - Cliente E2E 41')

describe('WeighingsPage', () => {
  it('reads today on the server and counts the chips on what it shows (no header badges)', async () => {
    renderPage()
    await row('e2e-W9')
    const listCall = requests().find((request) => request.url.includes('/weighings/?'))
    expect(listCall.url).toMatch(/occurred_after=\d{4}-\d\d-\d\dT00%3A00%3A00/)
    expect(listCall.url).toContain('page_size=200')
    expect(screen.getByTestId('data-table-chip-unvalidated')).toHaveTextContent('1')
    expect(screen.getByTestId('data-table-chip-no_customer')).toHaveTextContent('1')
    expect(screen.getByTestId('data-table-chip-validated')).toHaveTextContent('1')
    expect(screen.getByTestId('data-table-chip-queued')).toHaveTextContent('1')
    // the counts are the chips' alone: no «Validata: 1» badges by the title any more
    expect(screen.queryByText(/^(Da validare|Senza cliente|Validata): \d+$/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('data-table-chip-no_customer'))
    await waitFor(() => expect(screen.queryByTestId('weighing-row-S-11')).not.toBeInTheDocument())
    expect(screen.getByTestId('weighing-row-e2e-W9')).toBeInTheDocument()
  })

  it('switches the period on the server and keeps it in the address', async () => {
    renderPage()
    await row('e2e-W9')
    fetchMock.mockClear()
    fireEvent.click(screen.getByTestId('weighings-period-all'))
    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('period=all'))
    await waitFor(() => expect(requests().some((request) => request.url.includes('/weighings/?'))).toBe(true))
    const listCall = requests().find((request) => request.url.includes('/weighings/?'))
    expect(listCall.url).not.toContain('occurred_after')
  })

  it('reads the period shown again when a weighing changes elsewhere', async () => {
    renderPage()
    await row('e2e-W9')
    fireEvent.click(screen.getByTestId('weighings-period-all'))
    await waitFor(() => expect(requests().some((request) => request.url.includes('/weighings/?') && !request.url.includes('occurred_after'))).toBe(true))
    // a weighing of another day arrives: only a list read over every period brings it
    const arrived = { ...WEIGHINGS[2], id: 12, source_ref: 'S-12', occurred_at: '2026-10-02T08:15:00+02:00' }
    routes['GET /weighings/'] = (path) => {
      const results = path.includes('occurred_after') ? WEIGHINGS : [...WEIGHINGS, arrived]
      return answer({ count: results.length, next: null, results })
    }
    act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: 'weighing.created', id: 12 } })) })
    expect(await row('S-12')).toBeInTheDocument()
  })

  it('one primary action per row, by state: assign → validate → queue', async () => {
    renderPage()
    expect(within(await row('e2e-W9')).getByTestId('weighing-assign')).toBeInTheDocument()
    expect(within(await row(10)).getByTestId('weighing-validate')).toBeInTheDocument()
    const queued = await row('S-11')
    expect(within(queued).queryByTestId('weighing-validate')).not.toBeInTheDocument()
    expect(within(queued).queryByTestId('weighing-enqueue')).not.toBeInTheDocument() // already in partita n. 3
    expect(queued).toHaveTextContent('Partita n. 3')
  })

  it('validates with If-Match and registers the undo only after the answer', async () => {
    let release
    routes['POST /weighings/10/validate/'] = () => new Promise((resolve) => {
      release = () => resolve(answer({ ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false }))
    })
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
    await waitFor(() => expect(release).toBeTypeOf('function'))
    expect(undoStore.getLastAction()).toBeNull() // nothing before the server answered

    release()
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'weighing_validate', undo: { endpoint: '/weighings/10/invalidate/', method: 'POST' } }))
    const call = requests().find((request) => request.url.endsWith('/weighings/10/validate/'))
    expect(call.headers['If-Match']).toBe('"2"')
    expect(call.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
  })

  describe('a validation the settings enqueue at once', () => {
    it('says the partita it joined and registers the undo of that enqueue, only after the answer', async () => {
      let release
      routes['POST /weighings/10/validate/'] = () => new Promise((resolve) => {
        release = () => resolve(answer({ ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false, warnings: [],
          queue: { queue_ticket_id: 7, queue_number: 3, attached: true, event_id: 501 } }))
      })
      renderPage()
      fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
      await waitFor(() => expect(release).toBeTypeOf('function'))
      expect(undoStore.getLastAction()).toBeNull()
      release()
      await waitFor(() => expect(toastTitles()).toContain('Pesata 10 validata e aggiunta alla partita n. 3'))
      expect(undoStore.getLastAction()).toMatchObject({
        type: 'weighing_enqueue',
        description: 'Togli dalla partita n. 3',
        undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 501 } },
      })
    })

    it('says the new partita it made, with the undo that takes it out of the queue', async () => {
      routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false, warnings: [],
        queue: { queue_ticket_id: 8, queue_number: 4, attached: false, event_id: 502 } }
      renderPage()
      fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
      await waitFor(() => expect(toastTitles()).toContain('Pesata 10 validata e accodata nella partita n. 4'))
      expect(undoStore.getLastAction()).toMatchObject({ description: 'Togli dalla coda la partita n. 4', undo: { body: { event_id: 502 } } })
    })

    describe('of the selected weighings', () => {
      const W12 = { ...WEIGHINGS[1], id: 12, version: 4, source_ref: 'e2e-W12' }
      const W13 = { ...WEIGHINGS[1], id: 13, version: 1, source_ref: 'e2e-W13' }
      const validated = (weighing, queue) => ({ ...weighing, is_validated: true, version: weighing.version + 1, already_applied: false, warnings: [],
        ...(queue ? { queue } : {}) })
      const toastOf = (title) => {
        const { notifications, queue } = notificationsStore.getState()
        return [...notifications, ...queue].find((toast) => toast.title === title)
      }
      const validateSelected = async (ids) => {
        for (const id of ids) fireEvent.click(within(await row(id)).getByRole('checkbox'))
        fireEvent.click(screen.getByTestId('weighings-bulk-validate'))
      }
      beforeEach(() => {
        routes['GET /weighings/'] = { count: 3, next: null, results: [WEIGHINGS[1], W12, W13] }
      })

      it('names in one toast the partite it made or joined, each once, and registers no undo', async () => {
        routes['POST /weighings/10/validate/'] = validated(WEIGHINGS[1], { queue_ticket_id: 7, queue_number: 3, attached: true, event_id: 501 })
        routes['POST /weighings/12/validate/'] = validated(W12, { queue_ticket_id: 8, queue_number: 4, attached: false, event_id: 502 })
        routes['POST /weighings/13/validate/'] = validated(W13, { queue_ticket_id: 7, queue_number: 3, attached: true, event_id: 503 })
        renderPage()
        await validateSelected([10, 'e2e-W12', 'e2e-W13'])
        await waitFor(() => expect(toastTitles()).toContain('Partite in coda: n. 3, n. 4'))
        expect(toastOf('Partite in coda: n. 3, n. 4').message).toBe('Ogni inserimento in coda si annulla dal Registro attività.')
        expect(undoStore.getLastAction()).toBeNull()
      })

      it('counts only the validations the server answered, and says nothing of a queue it did not touch', async () => {
        routes['POST /weighings/10/validate/'] = validated(WEIGHINGS[1], { queue_ticket_id: 7, queue_number: 3, attached: true, event_id: 501 })
        routes['POST /weighings/12/validate/'] = () => answer({ detail: 'Impossibile validare', code: 'customer_required' }, 400)
        routes['POST /weighings/13/validate/'] = validated(W13)
        renderPage()
        await validateSelected([10, 'e2e-W12', 'e2e-W13'])
        await waitFor(() => expect(toastTitles()).toContain('Partita in coda: n. 3'))
        expect(toastTitles().filter((title) => /^Partit[ae] in coda/.test(title))).toEqual(['Partita in coda: n. 3'])
        expect(undoStore.getLastAction()).toBeNull()
      })

      it('gives the forklift the partite without the activity log it cannot open', async () => {
        routes['GET /auth/state/'] = { authenticated: true, user: FORKLIFT }
        routes['POST /weighings/10/validate/'] = validated(WEIGHINGS[1], { queue_ticket_id: 8, queue_number: 4, attached: false, event_id: 502 })
        renderPage({ user: FORKLIFT })
        await validateSelected([10])
        await waitFor(() => expect(toastTitles()).toContain('Partita in coda: n. 4'))
        expect(toastOf('Partita in coda: n. 4').message).toBeNull()
      })
    })

    it('gives the forklift the partita without an undo it could not run', async () => {
      routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false,
        queue: { queue_ticket_id: 8, queue_number: 4, attached: false, event_id: 502 } }
      routes['GET /auth/state/'] = { authenticated: true, user: FORKLIFT }
      renderPage({ user: FORKLIFT })
      fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
      await waitFor(() => expect(toastTitles()).toContain('Pesata 10 validata e accodata nella partita n. 4'))
      expect(undoStore.getLastAction()).toBeNull()
    })
  })

  describe('an invalidation the olive intake refuses', () => {
    const OWN = { ...WEIGHINGS[1], id: 14, version: 6, source_ref: 'e2e-W14', account: 'own', is_validated: true, validated_by_username: 'e2e.admin',
      validated_at: new Date().toISOString() }
    const ADMIN = { id: 1, username: 'e2e.admin', role: 'admin' }
    const invalidate = async () => {
      fireEvent.click(within(await row('e2e-W14')).getByTestId('weighing-open-details'))
      fireEvent.click(within(await screen.findByTestId('weighing-detail-flyout')).getByTestId('weighing-detail-invalidate'))
    }
    const refuse = (data) => {
      routes['GET /weighings/'] = { count: 1, next: null, results: [OWN] }
      routes['POST /weighings/14/invalidate/'] = () => answer({ detail: 'Testo del server', intake_id: 3, ...data }, 409)
    }

    it('says who revokes the approved price first, as the purchases page does', async () => {
      refuse({ code: 'intake_approved' })
      renderPage()
      await invalidate()
      expect(await screen.findByTestId('weighings-error')).toHaveTextContent("Il prezzo dell'assunzione è approvato: un amministratore ne revoca l'approvazione, poi si storna.")
      expect(screen.getByTestId('weighings-error')).not.toHaveTextContent('Testo del server')
    })

    it('tells an administrator to void the member\'s advances, the office to ask one', async () => {
      refuse({ code: 'intake_settled', plan_ids: [], settlement_ids: [9] })
      routes['GET /auth/state/'] = { authenticated: true, user: ADMIN }
      const { unmount } = renderPage({ user: ADMIN })
      await invalidate()
      expect(await screen.findByTestId('weighings-error')).toHaveTextContent(/^Il socio ha acconti nella campagna: storna prima gli acconti \(Soci › Liquidazioni\), e di un acconto pagato prima i suoi pagamenti\.$/)
      unmount()
      routes['GET /auth/state/'] = { authenticated: true, user: OFFICE }
      renderPage()
      await invalidate()
      expect(await screen.findByTestId('weighings-error')).toHaveTextContent('chiedi a un amministratore di stornarli')
    })

    it('keeps the server\'s text for the other refusals', async () => {
      refuse({ code: 'not_editable' })
      renderPage()
      await invalidate()
      expect(await screen.findByTestId('weighings-error')).toHaveTextContent('Testo del server')
    })
  })

  it('registers no undo when the validation fails, and says why', async () => {
    routes['POST /weighings/10/validate/'] = () => answer({ detail: 'Impossibile validare', code: 'customer_required' }, 400)
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
    expect(await screen.findByTestId('weighings-error')).toHaveTextContent('Impossibile validare')
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('hides the earlier undo while a validation is on its way, and gives it back when it is refused', async () => {
    const earlier = { type: 'weighing_enqueue', page: 'weighings', description: 'Annulla', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 400 } } }
    undoStore.setLastAction(earlier)
    let release
    routes['POST /weighings/10/validate/'] = () => new Promise((resolve) => {
      release = () => resolve(answer({ detail: 'Impossibile validare', code: 'customer_required' }, 400))
    })
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
    await waitFor(() => expect(release).toBeTypeOf('function'))
    expect(undoStore.getLastAction()).toBeNull()
    release()
    expect(await screen.findByTestId('weighings-error')).toHaveTextContent('Impossibile validare')
    expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 400 } } })
  })

  it('keeps the rows when a reload fails, with the error and a retry: never "no weighings"', async () => {
    renderPage()
    await row('e2e-W9')
    routes['GET /weighings/'] = () => answer({ detail: 'boom' }, 500)
    fireEvent.click(screen.getByTestId('weighings-refresh'))
    expect(await screen.findByTestId('data-table-error')).toBeInTheDocument()
    expect(screen.getByTestId('weighing-row-e2e-W9')).toBeInTheDocument()
    expect(screen.queryByTestId('data-table-empty')).not.toBeInTheDocument()
  })

  it('opens the manual weighing for the customer of the link (?new=1&customer_id=)', async () => {
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    // no field has the focus: on a tablet it would open the keyboard
    expect(document.activeElement?.tagName).not.toBe('INPUT')

    fireEvent.click(within(flyout).getByTestId('manual-weighing-cancel'))
    await waitFor(() => expect(screen.queryByTestId('manual-weighing-flyout')).not.toBeInTheDocument())
    expect(screen.getByTestId('address')).not.toHaveTextContent('new=1')
  })

  it('hides the earlier undo while a manual weighing is on its way, and gives it back when it is refused', async () => {
    let release
    routes['POST /weighings/manual/'] = () => new Promise((resolve) => {
      release = () => resolve(answer({ gross_kg: ['Il lordo deve essere maggiore della tara.'] }, 400))
    })
    undoStore.setLastAction({ type: 'weighing_enqueue', page: 'weighings', description: 'Annulla', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 400 } } })
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('manual-weighing-gross'), { target: { value: '400' } })
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    await waitFor(() => expect(release).toBeTypeOf('function'))
    expect(undoStore.getLastAction()).toBeNull()
    release()
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ undo: { body: { event_id: 400 } } }))
    expect(screen.getByTestId('manual-weighing-flyout')).toBeInTheDocument()
  })

  it('creates a manual weighing with decimal strings and an Idempotency-Key; the undo deletes it', async () => {
    routes['POST /weighings/manual/'] = () => answer({ id: 88, version: 1, customer: C41, gross_kg: '400.000', tare_kg: '16.500', net_kg: '383.500' }, 201)
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('manual-weighing-gross'), { target: { value: '400' } })
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-tare-preview')).toHaveValue('16,500'))
    expect(within(flyout).getByTestId('manual-weighing-net-preview')).toHaveAttribute('data-net-kg', '383.500')

    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled()) // the crate settings are in
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'weighing_create', undo: { endpoint: '/weighings/88/', method: 'DELETE' } }))
    const call = requests().find((request) => request.url.endsWith('/weighings/manual/'))
    expect(call.body).toMatchObject({ customer_id: 41, gross_kg: '400', movement_type: 1 })
    expect(call.body).not.toHaveProperty('box_count') // the backend counts the crates
    expect(call.body).not.toHaveProperty('applied_price_per_kg')
    expect(call.body.occurred_at).toMatch(/[+-]\d\d:\d\d$/)
    expect(call.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('after a manual weighing: the provenance flyout first, the receipt toast only once it is closed', async () => {
    routes['POST /weighings/manual/'] = () => answer({ id: 88, version: 1, customer: C41, gross_kg: '400.000', tare_kg: '16.500', net_kg: '383.500' }, 201)
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('manual-weighing-gross'), { target: { value: '400' } })
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))

    const provenance = await screen.findByTestId('prov-flyout')
    // the manual flyout is gone: one flyout at a time, and no receipt yet
    expect(screen.queryByTestId('manual-weighing-flyout')).not.toBeInTheDocument()
    const receiptToasts = () => toastTitles().filter((title) => title === 'Pesata registrata: vuoi la ricevuta?')
    expect(receiptToasts()).toHaveLength(0)
    expect(screen.queryByTestId('receipt-modal')).not.toBeInTheDocument()

    fireEvent.click(within(provenance).getByTestId('prov-cancel'))
    await waitFor(() => expect(receiptToasts()).toHaveLength(1))
    expect(screen.queryByTestId('prov-flyout')).not.toBeInTheDocument()
    expect(screen.queryByTestId('receipt-modal')).not.toBeInTheDocument() // auto-open is off
  })

  it('the forklift sees no price and cannot delete; its validation registers no undo', async () => {
    routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false }
    renderPage({ user: FORKLIFT })
    const open = await row(10)
    expect(screen.queryByTestId('weighing-price-open')).not.toBeInTheDocument()
    expect(screen.queryByText('Prezzo/kg')).not.toBeInTheDocument()
    expect(screen.queryByTestId('weighings-bulk-delete')).not.toBeInTheDocument()

    fireEvent.click(within(open).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    expect(within(detail).queryByTestId('weighing-price')).not.toBeInTheDocument()
    expect(within(detail).queryByTestId('weighing-detail-delete')).not.toBeInTheDocument()
    fireEvent.click(within(detail).getByTestId('weighing-detail-validate'))
    await waitFor(() => expect(requests().some((request) => request.url.endsWith('/weighings/10/validate/'))).toBe(true))
    await waitFor(() => expect(requests().filter((request) => request.url.includes('/weighings/?')).length).toBeGreaterThan(1))
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('offers the receipt and the provenance of the slots in the detail flyout; their modal or flyout replaces it', async () => {
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    let detail = await screen.findByTestId('weighing-detail-flyout')
    const receipt = within(detail).getByTestId('receipt-open')
    expect(receipt).toHaveTextContent('Ricevuta')
    expect(receipt).toBeEnabled()
    // the provenance button carries the row's badges ("to be given" when nothing is recorded)
    expect(within(detail).getByTestId('prov-open')).toHaveTextContent('Provenienza')
    expect(within(within(detail).getByTestId('prov-open')).getByTestId('prov-badge-missing')).toBeInTheDocument()

    fireEvent.click(receipt)
    const modal = await screen.findByTestId('receipt-modal')
    expect(within(modal).getByTestId('receipt-weighing')).toHaveTextContent('C0041')
    expect(screen.queryByTestId('weighing-detail-flyout')).not.toBeInTheDocument() // one at a time
    fireEvent.click(within(modal).getByTestId('receipt-close'))
    await waitFor(() => expect(screen.queryByTestId('receipt-modal')).not.toBeInTheDocument())

    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('prov-open'))
    expect(await screen.findByTestId('prov-flyout')).toBeInTheDocument()
    expect(screen.queryByTestId('weighing-detail-flyout')).not.toBeInTheDocument()
    await waitFor(() => expect(requests().some((request) => request.url.endsWith('/weighings/10/provenance/'))).toBe(true))
  })

  it('offers no receipt in the details of a weighing without a customer, but its provenance', async () => {
    renderPage()
    fireEvent.click(within(await row('e2e-W9')).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    expect(within(detail).queryByTestId('receipt-open')).not.toBeInTheDocument() // the server answers 400 customer_required
    expect(within(detail).getByTestId('prov-open')).toBeInTheDocument()
  })

  it('edits the price in the detail flyout, out of the table cell', async () => {
    routes['PATCH /weighings/10/'] = { ...WEIGHINGS[1], applied_price_per_kg: '0.2500', version: 3 }
    renderPage()
    const open = await row(10)
    expect(within(open).queryByTestId('weighing-price')).not.toBeInTheDocument()
    fireEvent.click(within(open).getByTestId('weighing-price-open'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    expect(within(detail).getByTestId('weighing-total')).toHaveDisplayValue('76,70') // 0.20 × 383.5
    fireEvent.change(within(detail).getByTestId('weighing-price'), { target: { value: '0.25' } })
    fireEvent.click(within(detail).getByTestId('weighing-price-save'))
    await waitFor(() => expect(requests().some((request) => request.method === 'PATCH')).toBe(true))
    const call = requests().find((request) => request.method === 'PATCH')
    expect(call.headers['If-Match']).toBe('"2"')
    expect(call.body).toEqual({ applied_price_per_kg: '0.25' })
  })

  it("mounts the customer's document slot like the provenance: row and detail actions, its element, after a new weighing", async () => {
    const onClick = vi.fn()
    const order = []
    customerDocument.current = {
      actions: [{ name: 'DDT cliente', description: 'DDT cliente', type: 'button', icon: 'document', 'data-test-subj': 'custdoc-open', available: (weighing) => Boolean(weighing.customer), onClick }],
      element: <div data-test-subj="custdoc-element" />,
      onWeighingCreated: vi.fn(async (weighing) => { order.push(['custdoc', weighing.id]) }),
    }
    routes['POST /weighings/manual/'] = () => answer({ id: 88, version: 1, customer: C41, gross_kg: '400.000', tare_kg: '16.500', net_kg: '383.500' }, 201)
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    expect(await screen.findByTestId('custdoc-element')).toBeInTheDocument()

    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('manual-weighing-gross'), { target: { value: '400' } })
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    // after the provenance (its flyout first), before the receipt
    const provenance = await screen.findByTestId('prov-flyout')
    expect(customerDocument.current.onWeighingCreated).not.toHaveBeenCalled()
    fireEvent.click(within(provenance).getByTestId('prov-cancel'))
    await waitFor(() => expect(toastTitles()).toContain('Pesata registrata: vuoi la ricevuta?'))
    expect(order).toEqual([['custdoc', 88]])

    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('custdoc-open'))
    expect(onClick).toHaveBeenCalledWith(expect.objectContaining({ id: 10 }))
    expect(screen.queryByTestId('weighing-detail-flyout')).not.toBeInTheDocument() // one at a time
  })

  it('draws in the detail the icon of a feature action given as a function component', async () => {
    // the customer document's icon (useCustomerDocumentActions): a component, never called with the row
    const DocumentIcon = (props) => <svg data-test-subj="custdoc-icon" width={props.size} />
    customerDocument.current = {
      actions: [{ name: 'DDT cliente', type: 'button', icon: DocumentIcon, 'data-test-subj': 'custdoc-open', available: (weighing) => Boolean(weighing.customer), onClick: vi.fn() }],
      element: null,
      onWeighingCreated: async () => {},
    }
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    expect(within(within(detail).getByTestId('custdoc-open')).getByTestId('custdoc-icon')).toHaveAttribute('width', '16')
  })

  it('says the period is empty, never as an error', async () => {
    routes['GET /weighings/'] = { count: 0, next: null, results: [] }
    renderPage()
    expect(await screen.findByTestId('data-table-empty')).toHaveTextContent('Nessuna pesata nel periodo')
    expect(screen.queryByTestId('data-table-error')).not.toBeInTheDocument()
  })

  it('shows a first load that fails as an error with a retry, never as "no weighings"', async () => {
    routes['GET /weighings/'] = () => answer({ detail: 'Servizio non disponibile.' }, 503)
    renderPage()
    expect(await screen.findByTestId('data-table-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('data-table-empty')).not.toBeInTheDocument()
    routes['GET /weighings/'] = { count: WEIGHINGS.length, next: null, results: WEIGHINGS }
    fireEvent.click(screen.getByTestId('data-table-retry'))
    expect(await row('e2e-W9')).toBeInTheDocument()
  })

  it('sends one validation for a double tap', async () => {
    let release
    routes['POST /weighings/10/validate/'] = () => new Promise((resolve) => {
      release = () => resolve(answer({ ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false }))
    })
    renderPage()
    const button = within(await row(10)).getByTestId('weighing-validate')
    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(release).toBeTypeOf('function'))
    release()
    await waitFor(() => expect(undoStore.getLastAction()).not.toBeNull())
    expect(requests().filter((request) => request.url.endsWith('/weighings/10/validate/'))).toHaveLength(1)
  })

  it('shows the whole weighing in the detail', async () => {
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    expect(detail).toHaveTextContent('Pesata #10')
    const list = within(detail).getByTestId('weighing-detail-list')
    expect(list).toHaveTextContent('400,000 kg')
    expect(list).toHaveTextContent('16,500 kg')
    expect(list).toHaveTextContent('383,500 kg')
    expect(list).toHaveTextContent('Manuale')
    expect(list).toHaveTextContent('Non in coda')
    expect(within(detail).getByTestId('weighing-status')).toHaveTextContent('Da validare')
  })

  it('deletes a weighing only after the confirmation, and registers no undo', async () => {
    routes['DELETE /weighings/10/'] = () => ({ ok: true, status: 204, headers: new Headers(), json: async () => null })
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    let detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-detail-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalCancelButton'))
    await waitFor(() => expect(screen.queryByTestId('confirmModalCancelButton')).not.toBeInTheDocument())
    expect(requests().some((request) => request.method === 'DELETE')).toBe(false)

    detail = screen.getByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-detail-delete'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(requests().filter((request) => request.method === 'DELETE').map((request) => request.url)).toEqual(['/api/v1/weighings/10/']))
    await waitFor(() => expect(screen.queryByTestId('weighing-detail-flyout')).not.toBeInTheDocument())
    expect(undoStore.getLastAction()).toBeNull()
  })

  it('reissues the public link only after a confirmation that says the old QR and the PIN stop working', async () => {
    routes['POST /weighings/10/reissue-public-link/'] = { public_weighing_url: 'http://localhost/public/weighing?t=new' }
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-detail-reissue-public-link'))
    expect(await screen.findByTestId('confirm-modal')).toHaveTextContent(
      'Nuovo QR: il vecchio smette di funzionare e il PIN viene cancellato. Ristampa la copia per il cliente per darne uno nuovo.')
    fireEvent.click(screen.getByTestId('confirmModalCancelButton'))
    await waitFor(() => expect(screen.queryByTestId('confirm-modal')).not.toBeInTheDocument())
    expect(requests().some((request) => request.url.endsWith('/reissue-public-link/'))).toBe(false)

    fireEvent.click(within(screen.getByTestId('weighing-detail-flyout')).getByTestId('weighing-detail-reissue-public-link'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(requests().filter((request) => request.url.endsWith('/reissue-public-link/')).map((request) => request.method)).toEqual(['POST']))
    await waitFor(() => expect(toastTitles()).toContain('Link pubblico rigenerato'))
  })

  it('puts a validated weighing in the queue for its customer, with the undo of the server', async () => {
    const W12 = { ...WEIGHINGS[1], id: 12, version: 4, source_ref: 'e2e-W12', is_validated: true, validated_by_username: 'e2e.office' }
    routes['GET /weighings/'] = { count: 1, next: null, results: [W12] }
    routes['POST /queue-tickets/enqueue-weighings/'] = { id: 70, queue_number: 5, event_id: 'ev-5' }
    renderPage()
    fireEvent.click(within(await row('e2e-W12')).getByTestId('weighing-enqueue'))
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'weighing_enqueue', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 'ev-5' } } }))
    const call = requests().find((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))
    expect(call.body).toEqual({ customer_id: 41, weighing_ids: [12] })
    expect(toastTitles()).toContain('Pesata inserita in coda')
  })

  it('says when the weighing joined a partita already in the queue, and its undo takes it out of that partita', async () => {
    const W12 = { ...WEIGHINGS[1], id: 12, version: 4, source_ref: 'e2e-W12', is_validated: true, validated_by_username: 'e2e.office' }
    routes['GET /weighings/'] = { count: 1, next: null, results: [W12] }
    routes['POST /queue-tickets/enqueue-weighings/'] = {
      id: 7, queue_ticket_id: 7, queue_number: 3, status: 'queued', olives_kg: '793.500', weighing_ids: [11, 12], event_id: 88, attached: true,
    }
    renderPage()
    fireEvent.click(within(await row('e2e-W12')).getByTestId('weighing-enqueue'))
    await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({
      type: 'weighing_enqueue', description: 'Togli dalla partita n. 3', undo: { endpoint: '/queue-tickets/undo/', method: 'POST', body: { event_id: 88 } },
    }))
    expect(toastTitles()).toContain('Pesata aggiunta alla partita n. 3')
    expect(toastTitles()).not.toContain('Pesata inserita in coda')
  })

  it("tells the forklift the partita its weighing joined, with no undo (the queue's undo is not its)", async () => {
    const W12 = { ...WEIGHINGS[1], id: 12, version: 4, source_ref: 'e2e-W12', is_validated: true, validated_by_username: 'e2e.forklift' }
    routes['GET /weighings/'] = { count: 1, next: null, results: [W12] }
    routes['POST /weighings/12/enqueue/'] = { queue_ticket_id: 7, queue_number: 3, event_id: 88, attached: true }
    renderPage({ user: FORKLIFT })
    fireEvent.click(within(await row('e2e-W12')).getByTestId('weighing-enqueue'))
    await waitFor(() => expect(toastTitles()).toContain('Pesata aggiunta alla partita n. 3'))
    expect(undoStore.getLastAction()).toBeNull()
  })

  describe('the partita of an enqueue', () => {
    const JOINABLE = [{ id: 7, queue_number: 3, status: 'queued', same_day: true }, { id: 8, queue_number: 5, status: 'queued', same_day: false }]
    const W12 = { ...WEIGHINGS[1], id: 12, version: 4, source_ref: 'e2e-W12', is_validated: true, validated_by_username: 'e2e.office', joinable_partite: JOINABLE }
    const optionInput = (modal, id) => within(within(modal).getByTestId(`weighing-enqueue-target-${id}`)).getByRole('radio')
    const settingsRead = async () => {
      await waitFor(() => expect(requests().some((request) => request.url.endsWith('/app-settings/'))).toBe(true))
      await act(async () => {})
    }
    beforeEach(() => {
      routes['GET /weighings/'] = { count: 1, next: null, results: [W12] }
    })

    it('offers the partite the weighing can join, the one of the same day chosen, and sends the choice', async () => {
      routes['GET /app-settings/'] = { partita_join_mode: 'same_day' }
      routes['POST /queue-tickets/enqueue-weighings/'] = { id: 7, queue_ticket_id: 7, queue_number: 3, status: 'queued', olives_kg: '793.500', weighing_ids: [11, 12], event_id: 88, attached: true }
      renderPage()
      const line = await row('e2e-W12')
      await settingsRead()
      fireEvent.click(within(line).getByTestId('weighing-enqueue'))
      const modal = await screen.findByTestId('weighing-enqueue-modal')
      expect(optionInput(modal, 7)).toBeChecked()
      expect(within(modal).getByTestId('weighing-enqueue-target-7')).toHaveTextContent('In coda · pesate dello stesso giorno')
      expect(within(modal).getByTestId('weighing-enqueue-target-8')).toHaveTextContent('Aggiungi alla partita n. 5')
      expect(within(modal).getByTestId('weighing-enqueue-target-8')).toHaveTextContent('In coda · pesate di un altro giorno')
      expect(requests().some((request) => request.url.endsWith('/enqueue-weighings/'))).toBe(false) // nothing before the choice

      fireEvent.click(within(modal).getByTestId('weighing-enqueue-submit'))
      await waitFor(() => expect(requests().some((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))).toBe(true))
      expect(screen.queryByTestId('weighing-enqueue-modal')).not.toBeInTheDocument()
      const call = requests().find((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))
      expect(call.body).toEqual({ customer_id: 41, weighing_ids: [12], target_ticket_id: 7 })
      await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ description: 'Togli dalla partita n. 3', undo: { body: { event_id: 88 } } }))
    })

    it('with "ask" chooses nothing in advance, and sends a new partita when asked', async () => {
      routes['GET /app-settings/'] = { partita_join_mode: 'ask' }
      routes['POST /queue-tickets/enqueue-weighings/'] = () => answer({ id: 9, queue_ticket_id: 9, queue_number: 9, status: 'queued', olives_kg: '383.500', weighing_ids: [12], event_id: 89, attached: false }, 201)
      renderPage()
      const line = await row('e2e-W12')
      await settingsRead()
      fireEvent.click(within(line).getByTestId('weighing-enqueue'))
      const modal = await screen.findByTestId('weighing-enqueue-modal')
      expect(optionInput(modal, 7)).not.toBeChecked()
      expect(within(modal).getByTestId('weighing-enqueue-submit')).toBeDisabled()
      expect(modal).toHaveTextContent('Scegli dove accodare la pesata.')

      fireEvent.click(optionInput(modal, 'new'))
      expect(within(modal).getByTestId('weighing-enqueue-submit')).toHaveTextContent('Crea una partita nuova')
      fireEvent.click(within(modal).getByTestId('weighing-enqueue-submit'))
      await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ description: 'Togli dalla coda la partita n. 9', undo: { body: { event_id: 89 } } }))
      const call = requests().find((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))
      expect(call.body).toEqual({ customer_id: 41, weighing_ids: [12], target: 'new' })
      expect(toastTitles()).toContain('Pesata inserita in coda')
    })

    it('sends nothing when the operator closes the choice', async () => {
      renderPage()
      fireEvent.click(within(await row('e2e-W12')).getByTestId('weighing-enqueue'))
      const modal = await screen.findByTestId('weighing-enqueue-modal')
      fireEvent.click(within(modal).getByTestId('weighing-enqueue-cancel'))
      await waitFor(() => expect(screen.queryByTestId('weighing-enqueue-modal')).not.toBeInTheDocument())
      expect(requests().some((request) => request.method === 'POST')).toBe(false)
    })

    describe('with the rows read from the device', () => {
      // the list from the device's snapshot (the server is unreachable): it has no partite to join
      const fromDevice = async () => {
        bindReadCacheUser(OFFICE.id)
        await saveSnapshot('weighings', { count: 1, next: null, results: [W12] })
        routes['GET /weighings/'] = () => { throw new TypeError('Failed to fetch') }
        renderPage()
        // the snapshot keeps no source_ref: the row goes by its id
        const line = await row('12')
        expect(await screen.findByTestId('data-table-stale')).toBeInTheDocument()
        return line
      }

      it("says the server's rule decides the partita, and sends no target", async () => {
        routes['POST /queue-tickets/enqueue-weighings/'] = { id: 7, queue_ticket_id: 7, queue_number: 3, event_id: 88, attached: true }
        const line = await fromDevice()
        fireEvent.click(within(line).getByTestId('weighing-enqueue'))
        const modal = await screen.findByTestId('weighing-enqueue-modal')
        expect(within(modal).getByTestId('weighing-enqueue-offline')).toHaveTextContent('Senza rete la partita la decide il server secondo le Impostazioni.')
        expect(within(modal).queryByTestId('weighing-enqueue-target-7')).not.toBeInTheDocument()
        expect(optionInput(modal, 'rule')).toBeChecked()
        expect(requests().some((request) => request.url.endsWith('/enqueue-weighings/'))).toBe(false)

        fireEvent.click(within(modal).getByTestId('weighing-enqueue-submit'))
        await waitFor(() => expect(requests().some((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))).toBe(true))
        const call = requests().find((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))
        expect(call.body).toEqual({ customer_id: 41, weighing_ids: [12] })
      })

      it('sends a new partita when the operator asks for one', async () => {
        routes['POST /queue-tickets/enqueue-weighings/'] = () => answer({ id: 9, queue_ticket_id: 9, queue_number: 9, event_id: 89, attached: false }, 201)
        const line = await fromDevice()
        fireEvent.click(within(line).getByTestId('weighing-enqueue'))
        const modal = await screen.findByTestId('weighing-enqueue-modal')
        fireEvent.click(optionInput(modal, 'new'))
        fireEvent.click(within(modal).getByTestId('weighing-enqueue-submit'))
        await waitFor(() => expect(requests().some((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))).toBe(true))
        const call = requests().find((request) => request.url.endsWith('/queue-tickets/enqueue-weighings/'))
        expect(call.body).toEqual({ customer_id: 41, weighing_ids: [12], target: 'new' })
      })
    })

    it("sends the forklift's choice to the weighing's own enqueue", async () => {
      routes['POST /weighings/12/enqueue/'] = { queue_ticket_id: 8, queue_number: 5, event_id: 90, attached: true }
      renderPage({ user: FORKLIFT })
      fireEvent.click(within(await row('e2e-W12')).getByTestId('weighing-enqueue'))
      const modal = await screen.findByTestId('weighing-enqueue-modal')
      fireEvent.click(optionInput(modal, 8))
      fireEvent.click(within(modal).getByTestId('weighing-enqueue-submit'))
      await waitFor(() => expect(toastTitles()).toContain('Pesata aggiunta alla partita n. 5'))
      const call = requests().find((request) => request.url.endsWith('/weighings/12/enqueue/'))
      expect(call.body).toEqual({ target_ticket_id: 8 })
    })

    it('chooses nothing in advance for the forklift either when the settings say to ask', async () => {
      // partita_join_mode is the intake's to read too
      routes['GET /app-settings/'] = { partita_join_mode: 'ask' }
      renderPage({ user: FORKLIFT })
      const line = await row('e2e-W12')
      await settingsRead()
      fireEvent.click(within(line).getByTestId('weighing-enqueue'))
      const modal = await screen.findByTestId('weighing-enqueue-modal')
      expect(optionInput(modal, 7)).not.toBeChecked()
      expect(within(modal).getByTestId('weighing-enqueue-submit')).toBeDisabled()
    })
  })

  describe('a price typed by hand that stays', () => {
    const KEPT = [{ code: 'manual_price_kept', manual: '0.1000', list: '0.1200' }]
    const toastOf = (title) => {
      const { notifications, queue } = notificationsStore.getState()
      return [...notifications, ...queue].find((toast) => toast.title === title)
    }

    it('warns the office after a change of customer, next to the done toast', async () => {
      routes['POST /weighings/10/assign-customer/'] = { ...WEIGHINGS[1], version: 3, public_link_reissued: false, warnings: KEPT }
      renderPage()
      fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
      fireEvent.click(within(await screen.findByTestId('weighing-detail-flyout')).getByTestId('weighing-detail-change-customer'))
      const modal = await screen.findByTestId('assign-customer-modal')
      await within(modal).findByDisplayValue('C0041 - Cliente E2E 41')
      fireEvent.click(within(modal).getByTestId('weighing-assign-submit'))
      await waitFor(() => expect(toastTitles()).toContain('Prezzo scritto a mano mantenuto'))
      expect(toastTitles()).toContain('Cliente C0041 associato')
      expect(toastOf('Prezzo scritto a mano mantenuto').color).toBe('yellow')
      expect(toastOf('Prezzo scritto a mano mantenuto').message).toMatch(/^La pesata 10 resta a 0,10\s€\/kg, il listino del cliente dice 0,12\s€\/kg\. Dal dettaglio puoi tornare al prezzo del listino\.$/)
    })

    it('warns the office after a validation that kept it, and sends it to an administrator for the validated price', async () => {
      routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false, warnings: KEPT }
      renderPage()
      fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
      await waitFor(() => expect(toastTitles()).toContain('Prezzo scritto a mano mantenuto'))
      expect(toastOf('Prezzo scritto a mano mantenuto').message).toMatch(/0,12\s€\/kg\. Per tornare al prezzo del listino chiedi a un amministratore\.$/)
    })

    it('tells an administrator the list price is in the detail, also of a validated weighing', async () => {
      routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false, warnings: KEPT }
      renderPage({ user: { id: 1, username: 'e2e.admin', role: 'admin' } })
      fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
      await waitFor(() => expect(toastTitles()).toContain('Prezzo scritto a mano mantenuto'))
      expect(toastOf('Prezzo scritto a mano mantenuto').message).toMatch(/Dal dettaglio puoi tornare al prezzo del listino\.$/)
    })

    it('sums up the prices kept by a validation of the selected weighings', async () => {
      const W12 = { ...WEIGHINGS[1], id: 12, version: 4, source_ref: 'e2e-W12' }
      routes['GET /weighings/'] = { count: 2, next: null, results: [WEIGHINGS[1], W12] }
      routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false, warnings: KEPT }
      routes['POST /weighings/12/validate/'] = { ...W12, is_validated: true, version: 5, already_applied: false, warnings: KEPT }
      renderPage()
      for (const id of [10, 'e2e-W12']) fireEvent.click(within(await row(id)).getByRole('checkbox'))
      fireEvent.click(screen.getByTestId('weighings-bulk-validate'))
      await waitFor(() => expect(toastTitles()).toContain('Prezzo scritto a mano mantenuto'))
      expect(toastOf('Prezzo scritto a mano mantenuto').message)
        .toBe('Le pesate 10, 12 restano con il prezzo scritto a mano, diverso dal listino del cliente. Per tornare al prezzo del listino chiedi a un amministratore.')
    })

    it('says nothing when the server warns of nothing', async () => {
      routes['POST /weighings/10/validate/'] = { ...WEIGHINGS[1], is_validated: true, version: 3, already_applied: false }
      renderPage()
      fireEvent.click(within(await row(10)).getByTestId('weighing-validate'))
      await waitFor(() => expect(undoStore.getLastAction()).toMatchObject({ type: 'weighing_validate' }))
      expect(toastTitles()).not.toContain('Prezzo scritto a mano mantenuto')
    })
  })

  it('sends a manual tare with its confirmation and no crates', async () => {
    routes['POST /weighings/manual/'] = () => answer({ id: 89, version: 1, customer: C41, gross_kg: '400.000', tare_kg: '20.000', net_kg: '380.000' }, 201)
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    fireEvent.change(within(flyout).getByTestId('manual-weighing-gross'), { target: { value: '400' } })
    fireEvent.click(within(flyout).getByTestId('manual-weighing-tare-mode-manual'))
    // the crates' tare the server would take (3 × 5,5 kg), with the comma
    expect(within(flyout).getByTestId('manual-weighing-tare')).toHaveAttribute('placeholder', '16,5')
    fireEvent.change(within(flyout).getByTestId('manual-weighing-tare'), { target: { value: '20' } })
    fireEvent.click(within(flyout).getByTestId('manual-weighing-tare-confirmed'))
    expect(within(flyout).getByTestId('manual-weighing-net-preview')).toHaveAttribute('data-net-kg', '380.000')
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    await waitFor(() => expect(requests().some((request) => request.url.endsWith('/weighings/manual/'))).toBe(true))
    const call = requests().find((request) => request.url.endsWith('/weighings/manual/'))
    expect(call.body).toMatchObject({ customer_id: 41, gross_kg: '400', tare_kg: '20', tare_confirmed: true, movement_type: 1 })
    expect(call.body).not.toHaveProperty('box_count')
  })

  it('refuses a manual weighing without the gross weight before sending it', async () => {
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    expect(await within(flyout).findByText('Il peso lordo deve essere maggiore di 0.')).toBeInTheDocument()
    expect(requests().some((request) => request.url.endsWith('/weighings/manual/'))).toBe(false)
  })

  it('says every missing field under it and puts the focus on the first one', async () => {
    renderPage({ url: '/weighings?new=1' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    fireEvent.click(within(flyout).getByTestId('manual-weighing-tare-mode-manual'))
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))

    const customer = within(flyout).getByTestId('manual-weighing-customer')
    const gross = within(flyout).getByTestId('manual-weighing-gross')
    const tare = within(flyout).getByTestId('manual-weighing-tare')
    await waitFor(() => expect(customer).toHaveFocus())
    expect(customer).toHaveAccessibleDescription(/Il cliente è obbligatorio\./)
    expect(gross).toHaveAccessibleDescription(/Il peso lordo deve essere maggiore di 0\./)
    expect(tare).toHaveAccessibleDescription(/Inserisci la tara manuale/)
    expect(requests().some((request) => request.url.endsWith('/weighings/manual/'))).toBe(false)

    // a corrected field stops saying it; the others keep their error
    fireEvent.change(gross, { target: { value: '400' } })
    await waitFor(() => expect(within(flyout).queryByText('Il peso lordo deve essere maggiore di 0.')).not.toBeInTheDocument())
    expect(within(flyout).getByText('Il cliente è obbligatorio.')).toBeInTheDocument()
    expect(within(flyout).getByText(/Inserisci la tara manuale/)).toBeInTheDocument()
  })

  it('offline, puts the focus on the confirmation of a manual tare other than the crates\' one', async () => {
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    act(() => resetNetworkForTests({ browserOnline: false }))
    fireEvent.change(within(flyout).getByTestId('manual-weighing-gross'), { target: { value: '400' } })
    fireEvent.click(within(flyout).getByTestId('manual-weighing-tare-mode-manual'))
    fireEvent.change(within(flyout).getByTestId('manual-weighing-tare'), { target: { value: '20' } })
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    // read afresh at each try: the focus and the error mark land on the checkbox in the same wait
    await waitFor(() => {
      const confirmed = within(flyout).getByTestId('manual-weighing-tare-confirmed')
      expect(confirmed).toHaveFocus()
      expect(confirmed).toHaveAttribute('aria-invalid', 'true')
    })
    expect(within(flyout).getByText('Conferma la tara manuale per continuare.')).toBeInTheDocument()
    expect(requests().some((request) => request.url.endsWith('/weighings/manual/'))).toBe(false)
  })

  it('puts the focus on the gross weight when it is the only field missing', async () => {
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-gross')).toHaveFocus())
    expect(within(flyout).queryByText('Il cliente è obbligatorio.')).not.toBeInTheDocument()
  })

  it('says a gross weight with too many decimals is refused for its decimals', async () => {
    renderPage({ url: '/weighings?new=1&customer_id=41' })
    const flyout = await screen.findByTestId('manual-weighing-flyout')
    await waitFor(() => expect(pickedCustomer(flyout)).toBeInTheDocument())
    const gross = within(flyout).getByTestId('manual-weighing-gross')
    fireEvent.change(gross, { target: { value: '400,1234' } })
    await waitFor(() => expect(within(flyout).getByTestId('manual-weighing-submit')).toBeEnabled())
    fireEvent.click(within(flyout).getByTestId('manual-weighing-submit'))
    await waitFor(() => expect(gross).toHaveFocus())
    expect(gross).toHaveAccessibleDescription(/Il peso lordo ha troppi decimali: al massimo 3\./)
    expect(within(flyout).queryByText('Il peso lordo deve essere maggiore di 0.')).not.toBeInTheDocument()
    expect(requests().some((request) => request.url.endsWith('/weighings/manual/'))).toBe(false)
  })

  it('gives the gross weight a format hint and no example value', async () => {
    renderPage({ url: '/weighings?new=1' })
    const gross = within(await screen.findByTestId('manual-weighing-flyout')).getByTestId('manual-weighing-gross')
    expect(gross).not.toHaveAttribute('placeholder')
    expect(gross).toHaveAccessibleDescription('Al massimo 3 decimali.')
  })

  it('offers to set a missing price instead of showing an empty price per kg', async () => {
    renderPage()
    const missing = within(await row('e2e-W9')).getByTestId('weighing-price-open')
    expect(missing).toHaveTextContent('Imposta prezzo')
    expect(within(await row(10)).getByTestId('weighing-price-open')).toHaveTextContent('0,20 €/kg')
    fireEvent.click(missing)
    expect(await screen.findByTestId('weighing-detail-flyout')).toHaveTextContent('Pesata #9')
  })

  it('keeps the warnings of the customer in the row and the informative codes in the detail', async () => {
    const compliance = [{ code: 'FASCICOLO_REQUIRED', severity: 'danger' }, { code: 'COMPLIANCE_PROFILE_MISSING', severity: 'info' }]
    routes['GET /weighings/'] = { count: 1, next: null, results: [{ ...WEIGHINGS[1], compliance }] }
    renderPage()
    const line = await row(10)
    expect(within(line).getByTestId('compliance-badge-FASCICOLO_REQUIRED')).toBeInTheDocument()
    expect(within(line).queryByTestId('compliance-badge-COMPLIANCE_PROFILE_MISSING')).not.toBeInTheDocument()
    fireEvent.click(within(line).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    expect(within(detail).getByTestId('compliance-badge-COMPLIANCE_PROFILE_MISSING')).toHaveTextContent('Profilo da completare')
  })

  it('from an empty period shows all the weighings', async () => {
    routes['GET /weighings/'] = { count: 0, next: null, results: [] }
    renderPage()
    fireEvent.click(await screen.findByTestId('weighings-empty-all'))
    await waitFor(() => expect(screen.getByTestId('address')).toHaveTextContent('period=all'))
    expect(await screen.findByTestId('data-table-empty')).toHaveTextContent('Nessuna pesata')
  })

  it('shows the customer code the forklift read when no customer has it', async () => {
    routes['GET /weighings/'] = { count: 1, next: null, results: [{ ...WEIGHINGS[0], source: 'forklift.log', raw: { unmatched_customer_code: 'C9999' } }] }
    renderPage()
    const line = await row('e2e-W9')
    expect(within(line).getByTestId('weighing-unmatched-code')).toHaveTextContent('Il muletto ha letto il codice C9999')
    fireEvent.click(within(line).getByTestId('weighing-assign'))
    expect(await screen.findByTestId('assign-customer-unmatched-code')).toHaveTextContent('C9999')
  })

  it('corrects the tare of a weighing not validated yet, with If-Match; the net follows', async () => {
    routes['PATCH /weighings/10/'] = { ...WEIGHINGS[1], tare_kg: '20.000', net_kg: '380.000', version: 3 }
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-weights-edit'))
    const value = within(detail).getByTestId('weighing-weights-value')
    expect(value).toHaveDisplayValue('16,500')
    fireEvent.change(value, { target: { value: '401' } })
    expect(within(detail).getByText('La tara non può superare il peso lordo.')).toBeInTheDocument()
    expect(within(detail).getByTestId('weighing-weights-save')).toBeDisabled()
    fireEvent.change(value, { target: { value: '20' } })
    expect(within(detail).getByTestId('weighing-weights-net')).toHaveAttribute('data-net-kg', '380.000')
    fireEvent.click(within(detail).getByTestId('weighing-weights-save'))
    await waitFor(() => expect(requests().some((request) => request.method === 'PATCH')).toBe(true))
    const call = requests().find((request) => request.method === 'PATCH')
    expect(call.url).toBe('/api/v1/weighings/10/')
    expect(call.body).toEqual({ tare_kg: '20' })
    expect(call.headers['If-Match']).toBe('"2"')
    await waitFor(() => expect(toastTitles()).toContain('Pesi corretti'))
    expect(within(detail).queryByTestId('weighing-weights-editor')).not.toBeInTheDocument()
  })

  it('sends the reason of a correction of the weights, and says under it when the server refuses it', async () => {
    routes['PATCH /weighings/10/'] = () => answer({ detail: 'Il motivo è un testo di al massimo 300 caratteri.', code: 'invalid_reason', field: 'reason' }, 400)
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-weights-edit'))
    fireEvent.change(within(detail).getByTestId('weighing-weights-value'), { target: { value: '20' } })
    const reason = within(detail).getByTestId('weighing-weights-reason')
    expect(reason).toHaveAttribute('maxlength', '300')
    fireEvent.change(reason, { target: { value: '  Cassoni pesati due volte  ' } })
    fireEvent.click(within(detail).getByTestId('weighing-weights-save'))
    await waitFor(() => expect(requests().some((request) => request.method === 'PATCH')).toBe(true))
    expect(requests().find((request) => request.method === 'PATCH').body).toEqual({ tare_kg: '20', reason: 'Cassoni pesati due volte' })
    expect(await within(detail).findByText('Il motivo è al massimo di 300 caratteri.')).toBeInTheDocument()
    expect(within(detail).queryByTestId('weighing-weights-error')).not.toBeInTheDocument()
  })

  it('corrects the net of an old weighing without a gross, and never a validated one for the office', async () => {
    renderPage()
    fireEvent.click(within(await row('e2e-W9')).getByTestId('weighing-open-details'))
    let detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-weights-edit'))
    expect(within(detail).getByLabelText(/Netto/)).toHaveDisplayValue('180,000')
    fireEvent.click(within(detail).getByTestId('drawer-close'))
    await waitFor(() => expect(screen.queryByTestId('weighing-detail-flyout')).not.toBeInTheDocument())

    fireEvent.click(within(await row('S-11')).getByTestId('weighing-open-details'))
    detail = await screen.findByTestId('weighing-detail-flyout')
    expect(within(detail).queryByTestId('weighing-weights-edit')).not.toBeInTheDocument()
  })

  it('says the weighing changed meanwhile (412) and saves the next correction on the new version', async () => {
    const answers = [answer({ detail: 'cambiata', code: 'version_mismatch', current_version: 5 }, 412), answer({ ...WEIGHINGS[1], tare_kg: '20.000', version: 6 })]
    routes['PATCH /weighings/10/'] = () => answers.shift()
    renderPage()
    fireEvent.click(within(await row(10)).getByTestId('weighing-open-details'))
    const detail = await screen.findByTestId('weighing-detail-flyout')
    fireEvent.click(within(detail).getByTestId('weighing-weights-edit'))
    fireEvent.change(within(detail).getByTestId('weighing-weights-value'), { target: { value: '20' } })
    fireEvent.click(within(detail).getByTestId('weighing-weights-save'))
    expect(await within(detail).findByTestId('weighing-weights-error')).toBeInTheDocument()
    fireEvent.click(within(detail).getByTestId('weighing-weights-save'))
    await waitFor(() => expect(toastTitles()).toContain('Pesi corretti'))
    expect(requests().filter((request) => request.method === 'PATCH').map((request) => request.headers['If-Match'])).toEqual(['"2"', '"5"'])
  })
})

describe('WeighingsPage, the link of a notification', () => {
  // a weighing of a past day, which the list of today does not have: C0041's, without a reference
  const OLD = { ...WEIGHINGS[1], id: 77, version: 1, occurred_at: '2026-10-02T08:15:00+02:00', is_validated: true }
  const target = { type: 'weighing', page: 'weighings', id: 77 }
  // the server's list: C0041's weighings of every period when searched for, today's otherwise
  const listing = (path) => {
    const query = new URLSearchParams(path.split('?')[1])
    const results = query.get('search') === 'C0041' && !query.has('occurred_after') ? [OLD, WEIGHINGS[1], WEIGHINGS[2]] : WEIGHINGS
    return answer({ count: results.length, next: null, results })
  }

  it('highlights a listed weighing without reading it again', async () => {
    focus.set({ ...target, id: 10 })
    renderPage()
    await waitFor(async () => expect(await row(10)).toHaveAttribute('data-highlighted', 'true'))
    expect(screen.getByTestId('weighing-row-e2e-W9')).not.toHaveAttribute('data-highlighted')
    expect(requests().some((request) => request.url.endsWith('/weighings/10/'))).toBe(false)
    expect(screen.getByTestId('address')).not.toHaveTextContent('period=all')
  })

  it('reads by id a weighing the list has not loaded, then lists its customer over every period and highlights it', async () => {
    routes['GET /weighings/77/'] = OLD
    routes['GET /weighings/'] = listing
    focus.set(target)
    renderPage()
    await row('e2e-W9') // today's list, without it
    await waitFor(async () => expect(await row(77)).toHaveAttribute('data-highlighted', 'true'))
    expect(requests().filter((request) => request.url.endsWith('/weighings/77/'))).toHaveLength(1)
    expect(screen.getByTestId('address')).toHaveTextContent('period=all')
    expect(screen.getByRole('textbox', { name: 'Cerca per cliente o numero' })).toHaveValue('C0041')
    expect(screen.queryByTestId('weighing-row-e2e-W9')).not.toBeInTheDocument()
    expect(focus.get()).toEqual(target) // cleared only once the highlight is over
  })

  it('searches a weighing by its reference when it has one', async () => {
    const scaleReading = { ...OLD, source: 'scale_device', source_ref: 'S-77' }
    routes['GET /weighings/77/'] = scaleReading
    routes['GET /weighings/'] = (path) => {
      const query = new URLSearchParams(path.split('?')[1])
      const results = query.get('search') === 'S-77' && !query.has('occurred_after') ? [scaleReading] : WEIGHINGS
      return answer({ count: results.length, next: null, results })
    }
    focus.set(target)
    renderPage()
    await waitFor(async () => expect(await row('S-77')).toHaveAttribute('data-highlighted', 'true'))
    expect(screen.getByRole('textbox', { name: 'Cerca per cliente o numero' })).toHaveValue('S-77')
  })

  it('says a weighing that no longer exists was not found, and clears the link', async () => {
    routes['GET /weighings/77/'] = () => answer({ detail: 'No Weighing matches the given query.' }, 404)
    focus.set(target)
    renderPage()
    await waitFor(() => expect(toastTitles()).toContain('Pesata #77 non trovata: forse è stata eliminata.'))
    expect(focus.get()).toBeNull()
    expect(screen.getByTestId('address')).not.toHaveTextContent('period=all')
  })

  it('says it was not found when the list searched for it comes back without it', async () => {
    routes['GET /weighings/77/'] = OLD
    routes['GET /weighings/'] = (path) => {
      const query = new URLSearchParams(path.split('?')[1])
      const results = query.get('search') === 'C0041' ? [WEIGHINGS[1]] : WEIGHINGS
      return answer({ count: results.length, next: null, results })
    }
    focus.set(target)
    renderPage()
    await waitFor(() => expect(toastTitles()).toContain('Pesata #77 non trovata: forse è stata eliminata.'))
    expect(focus.get()).toBeNull()
    expect(requests().filter((request) => request.url.endsWith('/weighings/77/'))).toHaveLength(1)
    expect(screen.getByRole('textbox', { name: 'Cerca per cliente o numero' })).toHaveValue('C0041')
  })

  it('shows the failure of the read, never an empty result', async () => {
    routes['GET /weighings/77/'] = () => answer({}, 500)
    focus.set(target)
    renderPage()
    expect(await screen.findByTestId('weighings-error')).toHaveTextContent('Impossibile leggere la pesata #77: riprova dalla notifica. (HTTP 500)')
    expect(focus.get()).toBeNull()
    expect(toastTitles()).not.toContain('Pesata #77 non trovata: forse è stata eliminata.')
  })

  describe('the mark', () => {
    const scrolled = vi.fn()
    beforeEach(() => {
      scrolled.mockClear()
      Element.prototype.scrollIntoView = scrolled
    })
    afterEach(() => {
      delete Element.prototype.scrollIntoView
      vi.useRealTimers()
    })

    it('has the selection background and scrolls the row into view', async () => {
      renderPage()
      const line = await row(10)
      act(() => focus.set({ ...target, id: 10 }))
      await waitFor(() => expect(line).toHaveAttribute('data-highlighted', 'true'))
      expect(line.style.background).toBe('var(--app-selection)')
      expect(screen.getByTestId('weighing-row-e2e-W9').style.background).toBe('')
      await waitFor(() => expect(scrolled).toHaveBeenCalled())
      expect(scrolled.mock.contexts.at(-1)).toBe(line)
      expect(scrolled).toHaveBeenLastCalledWith({ behavior: 'smooth', block: 'center' })
    })

    it('shows a listed weighing that is on another page of the list', async () => {
      // 30 weighings of today, the oldest last: it is never on the first page
      const many = Array.from({ length: 30 }, (_, index) => ({ ...WEIGHINGS[1], id: 100 + index, source_ref: `R-${100 + index}`, occurred_at: `2026-11-13T09:${String(index).padStart(2, '0')}:00+01:00` }))
      routes['GET /weighings/'] = { count: many.length, next: null, results: many }
      renderPage()
      await row('R-129')
      expect(screen.queryByTestId('weighing-row-R-100')).not.toBeInTheDocument()
      act(() => focus.set({ ...target, id: 100 }))
      await waitFor(async () => expect(await row('R-100')).toHaveAttribute('data-highlighted', 'true'))
      expect(screen.queryByTestId('weighing-row-R-129')).not.toBeInTheDocument()
      expect(scrolled.mock.contexts.at(-1)).toBe(screen.getByTestId('weighing-row-R-100'))
    })

    it('goes 6 s later and releases the link', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      renderPage()
      const line = await row(10)
      act(() => focus.set({ ...target, id: 10 }))
      await waitFor(() => expect(line).toHaveAttribute('data-highlighted', 'true'))
      expect(focus.get()).toEqual({ ...target, id: 10 })

      act(() => { vi.advanceTimersByTime(6000) })
      await waitFor(() => expect(focus.get()).toBeNull())
      await waitFor(() => expect(line).not.toHaveAttribute('data-highlighted'))
      expect(line.style.background).toBe('')
    })
  })
})

describe('WeighingsPage columns on a touch screen', () => {
  // the window's width: narrower than 1440 px or not
  let media = null
  const windowWidth = ({ narrow }) => {
    media = vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
      matches: narrow && query === '(max-width: 1439.98px)',
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }))
  }
  const narrowWindow = () => windowWidth({ narrow: true })
  const header = (name) => screen.queryByRole('columnheader', { name: new RegExp(`^${name}`) })
  afterEach(() => {
    media?.mockRestore()
    media = null
    window.localStorage.removeItem(TOUCH_MODE_STORAGE_KEY)
    window.localStorage.removeItem('oilmill-table:weighings')
  })

  it('starts without Tare and Source, so the row actions never cover the status', async () => {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'on')
    narrowWindow()
    renderPage()
    await row('e2e-W9')
    expect(header('Stato')).toBeInTheDocument()
    expect(header('Netto')).toBeInTheDocument()
    expect(header('Tara')).toBeNull()
    expect(header('Fonte')).toBeNull()

    // the Columns menu gives them back, and this device keeps the choice
    fireEvent.click(screen.getByTestId('data-table-columns'))
    fireEvent.click(await screen.findByTestId('data-table-column-tare_kg'))
    await waitFor(() => expect(header('Tara')).toBeInTheDocument())
    expect(JSON.parse(window.localStorage.getItem('oilmill-table:weighings')).hiddenColumns).toContain('source_key')
  })

  it('keeps every column on a touch screen of 1440 px or more', async () => {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'on')
    windowWidth({ narrow: false })
    renderPage()
    await row('e2e-W9')
    expect(header('Tara')).toBeInTheDocument()
    expect(header('Fonte')).toBeInTheDocument()
    expect(header('Stato')).toBeInTheDocument()
  })

  it('keeps every column with a mouse, at the same width', async () => {
    window.localStorage.setItem(TOUCH_MODE_STORAGE_KEY, 'off')
    narrowWindow()
    renderPage()
    await row('e2e-W9')
    expect(header('Tara')).toBeInTheDocument()
    expect(header('Fonte')).toBeInTheDocument()
  })
})
