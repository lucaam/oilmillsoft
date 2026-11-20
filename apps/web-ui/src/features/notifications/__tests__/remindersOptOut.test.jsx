import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import RemindersOptOutPanel from '../RemindersOptOutPanel'
import ConsentPanel from '../ConsentPanel'
import undoStore from '../../../lib/undoStore'
import { can } from '../../../capabilities'

// Review of wave E, D1 (amministrazione-revisione-ondata-e.md): the customer's objection to the
// payment reminders, in the customer's flyout after the notice consent.
const wrap = (node) => render(<EuiProvider colorMode="light">{node}</EuiProvider>)
const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })
const office = { role: 'office' }
const customer = { id: 3, customer_number: 'C0003', reminders_opt_out: false, reminders_opt_out_at: null }

function routes(table) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET'
    const path = url.replace('/api/v1', '')
    calls.push({ method, path, body: options.body ? JSON.parse(options.body) : undefined })
    const answer = table[`${method} ${path}`]
    return answer ? answer() : json({ detail: 'not mocked' }, 404)
  }))
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  toasts.length = 0
  undoStore.clearLastAction()
})

describe('RemindersOptOutPanel', () => {
  it('is for the staff only (capability reminders.opt_out), on an existing customer', () => {
    for (const role of ['tablet', 'forklift', 'viewer']) expect(can({ role }, 'reminders.opt_out')).toBe(false)
    for (const role of ['office', 'admin', 'superuser']) expect(can({ role }, 'reminders.opt_out')).toBe(true)
    const { container, rerender } = wrap(<RemindersOptOutPanel customer={customer} user={{ role: 'tablet' }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<EuiProvider colorMode="light"><RemindersOptOutPanel customer={{}} user={office} /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
  })

  it('saves the objection through its endpoint and registers the undo after the ok', async () => {
    const calls = routes({
      'PUT /customers/3/reminders-opt-out/': () => json({ id: 3, customer_number: 'C0003', reminders_opt_out: true, reminders_opt_out_at: '2026-11-20T10:00:00Z', version: 2 }),
    })
    const onChanged = vi.fn()
    wrap(<ConsentPanel customer={customer} user={office} onChanged={onChanged} />)
    expect(screen.getByTestId('notice-consent-panel')).toBeInTheDocument()
    expect(screen.getByTestId('reminders-opt-out-updated')).toHaveTextContent('Mai modificata')
    fireEvent.click(screen.getByTestId('reminders-opt-out-switch'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls).toEqual([{ method: 'PUT', path: '/customers/3/reminders-opt-out/', body: { reminders_opt_out: true } }])
    expect(screen.getByTestId('reminders-opt-out-switch')).toBeChecked()
    expect(screen.getByTestId('reminders-opt-out-updated')).not.toHaveTextContent('Mai modificata')
    expect(toasts.at(-1)).toMatchObject({ color: 'success', title: 'Opposizione ai riepiloghi registrata' })
    expect(undoStore.getLastAction()).toMatchObject({
      page: 'customers', undo: { endpoint: '/customers/3/reminders-opt-out/', method: 'PUT', body: { reminders_opt_out: false } },
    })
  })

  it('keeps the value and registers no undo when the save is refused', async () => {
    routes({ 'PUT /customers/3/reminders-opt-out/': () => json({ detail: 'No.', code: 'invalid' }, 400) })
    const before = undoStore.getLastAction()
    wrap(<RemindersOptOutPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByTestId('reminders-opt-out-switch'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(toasts[0].color).toBe('danger')
    expect(screen.getByTestId('reminders-opt-out-switch')).not.toBeChecked()
    expect(undoStore.getLastAction()).toBe(before)
  })
})
