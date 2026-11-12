import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { afterEach, describe, expect, it, vi } from 'vitest'

const toasts = []
vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: (toast) => toasts.push(toast) }),
}))

import NotifyActions from '../NotifyActions'
import QueueNoticeToolbar from '../QueueNoticeToolbar'
import ConsentPanel from '../ConsentPanel'

const office = { role: 'office', username: 'e2e.office' }
const ready = (customer = {}) => ({
  id: 12,
  status: 'completed',
  customer: { customer_number: 'C0004', full_name: 'Anna Maria De Luca', email: 'anna@example.org', mobile: '', ...customer },
})
const wrap = (node) => render(<EuiProvider colorMode="light">{node}</EuiProvider>)

afterEach(() => {
  toasts.length = 0
})

// WP0: today's email/SMS buttons of the queue card, moved here without changes.
describe('NotifyActions (WP0)', () => {
  it("is the office's, on ready or collected partite only", () => {
    const { rerender, container } = wrap(<NotifyActions ticket={ready()} user={{ role: 'tablet' }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<EuiProvider colorMode="light"><NotifyActions ticket={{ ...ready(), status: 'milling' }} user={office} /></EuiProvider>)
    expect(container).toBeEmptyDOMElement()
    rerender(<EuiProvider colorMode="light"><NotifyActions ticket={{ ...ready(), status: 'collected' }} user={office} /></EuiProvider>)
    expect(screen.getByTestId('queue-notify-email')).toBeEnabled()
    expect(screen.getByTestId('queue-notify-sms')).toBeDisabled() // no mobile number
  })

  it('sends the email only after the confirmation and says it was sent', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: { email: { ok: true } } }) })
    vi.stubGlobal('fetch', fetchMock)
    wrap(<NotifyActions ticket={ready()} user={office} />)
    fireEvent.click(screen.getByTestId('queue-notify-email'))
    expect(await screen.findByText(/Inviare a Anna Maria De Luca l'email/)).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/notifications/customer/')
    expect(JSON.parse(options.body)).toEqual({ ticket_id: 12, channels: ['email'] })
    expect(toasts[0]).toMatchObject({ title: 'Email inviata a Anna Maria De Luca', color: 'success' })
  })

  it("reports a channel the server could not use, with the server's reason", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ results: { sms: { ok: false, detail: 'SMS non configurato.' } } }) }))
    wrap(<NotifyActions ticket={ready({ mobile: '+39 333 1234567' })} user={office} />)
    fireEvent.click(screen.getByTestId('queue-notify-sms'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(toasts).toHaveLength(1))
    expect(toasts[0]).toMatchObject({ title: 'Invio non riuscito', text: 'SMS non configurato.', color: 'danger' })
  })

  it('sends nothing when the confirmation is cancelled', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    wrap(<NotifyActions ticket={ready()} user={office} />)
    fireEvent.click(screen.getByTestId('queue-notify-email'))
    fireEvent.click(await screen.findByTestId('confirmModalCancelButton'))
    await waitFor(() => expect(screen.queryByTestId('confirmModalCancelButton')).not.toBeInTheDocument())
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('notice slots not built yet (WP-AVV)', () => {
  it('render nothing and call no API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = wrap(
      <>
        <QueueNoticeToolbar user={office} onChanged={vi.fn()} />
        <ConsentPanel customer={{ id: 3, customer_number: 'C0003' }} user={office} onChanged={vi.fn()} />
      </>,
    )
    expect(container).toBeEmptyDOMElement()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
