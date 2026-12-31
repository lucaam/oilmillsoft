import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'

import NotifyActions from '../NotifyActions'
import QueueNoticeToolbar from '../QueueNoticeToolbar'
import ConsentPanel from '../ConsentPanel'
import NotificationTemplatesPage from '../../../pages/NotificationTemplatesPage'
import undoStore from '../../../lib/undoStore'
import { DATA_CHANGED_EVENT } from '../../../lib/api'
import { earlierUndoIsBack, heldAnswer, registerEarlierUndo } from '../../../test/undo'
import { NOTICES_CHANGED_EVENT, PLACEHOLDERS, PLACEHOLDERS_BY_EVENT, insertPlaceholder, latestByChannel, placeholdersFor, reasonKey, reasonsList, statusColor } from '../noticeText'

const office = { role: 'office', username: 'e2e.office' }
const ready = (customer = {}) => ({
  id: 12,
  status: 'completed',
  customer: { id: 4, customer_number: 'C0004', full_name: 'Anna Maria De Luca', email: 'anna@example.org', mobile: '', ...customer },
})
const wrap = (node) => renderUi(node)
const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })
const available = { email: { ok: true, reason: '' }, sms: { ok: false, reason: 'no_consent' } }

// fetch answering by path: { 'GET /customer-notifications/?ticket_id=12': body, ... }
function routes(table) {
  const calls = []
  const fetchMock = vi.fn(async (url, options = {}) => {
    const path = url.replace('/api/v1', '')
    const method = options.method || 'GET'
    calls.push({ method, path, body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers || {} })
    const answer = table[`${method} ${path}`]
    if (answer === undefined) return json({ detail: 'not mocked' }, 404)
    return typeof answer === 'function' ? answer() : json(answer)
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
  undoStore.clearLastAction()
})

describe('noticeText helpers', () => {
  it('inserts a placeholder at the cursor, replacing the selection', () => {
    expect(insertPlaceholder('Olio  kg', 'oil_kg', 5)).toEqual({ text: 'Olio {oil_kg} kg', cursor: 13 })
    expect(insertPlaceholder('Olio XX kg', 'oil_kg', 5, 7)).toEqual({ text: 'Olio {oil_kg} kg', cursor: 13 })
    expect(insertPlaceholder('Olio', 'oil_kg')).toEqual({ text: 'Olio{oil_kg}', cursor: 12 })
    expect(insertPlaceholder('', 'mill_name', 40)).toEqual({ text: '{mill_name}', cursor: 11 })
  })

  it('keeps the newest notice per channel, maps reasons and statuses', () => {
    const list = [{ id: 3, channel: 'sms', status: 'failed' }, { id: 2, channel: 'email', status: 'sent' }, { id: 1, channel: 'sms', status: 'sent' }]
    expect(latestByChannel(list)).toEqual({ sms: list[0], email: list[1] })
    const exists = (key) => key === 'notices.reason.no_consent'
    expect(reasonKey('no_consent', exists)).toBe('notices.reason.no_consent')
    expect(reasonKey('sms_http_502', exists)).toBe('notices.reason.sms_http')
    expect(reasonKey('whatever', exists)).toBe('notices.reason.unknown')
    expect(reasonKey('', exists)).toBeNull()
    expect(statusColor('sent')).toBe('success')
    expect(statusColor('failed')).toBe('danger')
    expect(reasonsList({ no_contact: 1, no_consent: 3 })).toEqual([{ code: 'no_consent', count: 3 }, { code: 'no_contact', count: 1 }])
  })
})

describe('NotifyActions', () => {
  it("is the office's, on ready or collected partite only", () => {
    const calls = routes({})
    const { rerender, container } = wrap(<NotifyActions ticket={ready()} user={{ role: 'tablet' }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<NotifyActions ticket={{ ...ready(), status: 'milling' }} user={office} />)
    expect(container).toBeEmptyDOMElement()
    expect(calls).toEqual([])
  })

  it('disables a channel the server would skip, with the reason, and shows the latest outcome', async () => {
    routes({
      'GET /customer-notifications/?ticket_id=12': { results: [{ id: 9, channel: 'email', status: 'failed', error_code: 'smtp_error' }], availability: available },
    })
    wrap(<NotifyActions ticket={{ ...ready(), status: 'collected' }} user={office} />)
    await waitFor(() => expect(screen.getByTestId('queue-notify-email')).toBeEnabled())
    const sms = screen.getByTestId('queue-notify-sms')
    expect(sms).toBeDisabled()
    expect(sms).toHaveAttribute('data-reason', 'no_consent')
    expect(sms).toHaveAccessibleName(/consenso/)
    const badge = screen.getByTestId('notice-status')
    expect(badge).toHaveAttribute('data-status', 'failed')
    expect(badge).toHaveTextContent('Email: non inviato')
  })

  it('shows the latest "oil ready" notice, never a payment reminder of the partita', async () => {
    routes({
      'GET /customer-notifications/?ticket_id=12': {
        results: [
          { id: 11, event: 'payment_reminder', channel: 'sms', status: 'sent', error_code: '' },
          { id: 9, event: 'oil_ready', channel: 'email', status: 'failed', error_code: 'smtp_error' },
        ],
        availability: available,
      },
    })
    wrap(<NotifyActions ticket={{ ...ready(), status: 'collected' }} user={office} />)
    const badge = await screen.findByTestId('notice-status')
    expect(badge).toHaveAttribute('data-channel', 'email')
    expect(badge).toHaveAttribute('data-status', 'failed')
  })

  it('gives the outcome of each partita its own subject, around the generic one', async () => {
    routes({
      'GET /customer-notifications/?ticket_id=12': { results: [{ id: 9, channel: 'email', status: 'failed', error_code: 'smtp_error' }], availability: available },
      'GET /customer-notifications/?ticket_id=13': { results: [{ id: 10, channel: 'sms', status: 'sent', error_code: '' }], availability: available },
    })
    wrap(
      <>
        <NotifyActions ticket={{ ...ready(), status: 'collected' }} user={office} />
        <NotifyActions ticket={{ ...ready({ id: 5 }), id: 13 }} user={office} />
      </>,
    )
    const first = await screen.findByTestId('notice-status-12')
    const second = await screen.findByTestId('notice-status-13')
    expect(first).toHaveTextContent('Email: non inviato')
    expect(within(first).getByTestId('notice-status')).toHaveAttribute('data-status', 'failed')
    expect(within(second).getByTestId('notice-status')).toHaveAttribute('data-status', 'sent')
    expect(within(second).getByTestId('notice-status')).toHaveAttribute('data-channel', 'sms')
    expect(screen.getAllByTestId('notice-status')).toHaveLength(2)
    // the reason in the tooltip of the outcome
    fireEvent.mouseEnter(first)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Server email non raggiungibile o invio rifiutato')
  })

  it('writes the reason of a failed or skipped notice next to its outcome, which the keyboard reaches', async () => {
    routes({
      'GET /customer-notifications/?ticket_id=12': { results: [{ id: 9, channel: 'email', status: 'failed', error_code: 'smtp_error' }], availability: available },
      'GET /customer-notifications/?ticket_id=13': { results: [{ id: 10, channel: 'sms', status: 'skipped', error_code: 'no_consent' }], availability: available },
      'GET /customer-notifications/?ticket_id=14': { results: [{ id: 11, channel: 'email', status: 'sent', error_code: '' }], availability: available },
    })
    wrap(
      <>
        <NotifyActions ticket={{ ...ready(), status: 'collected' }} user={office} />
        <NotifyActions ticket={{ ...ready({ id: 5 }), id: 13 }} user={office} />
        <NotifyActions ticket={{ ...ready({ id: 6 }), id: 14 }} user={office} />
      </>,
    )
    expect(await screen.findByTestId('notice-reason-12')).toHaveTextContent('Server email non raggiungibile o invio rifiutato')
    expect(await screen.findByTestId('notice-reason-13')).toHaveTextContent('Il cliente non ha dato il consenso per questo canale')
    await screen.findByTestId('notice-status-14')
    expect(screen.queryByTestId('notice-reason-14')).toBeNull() // sent: nothing to explain
    // the tooltip of the outcome opens from the keyboard too
    const target = screen.getByTestId('notice-status-12')
    expect(target).toHaveAttribute('tabindex', '0')
    fireEvent.focus(target)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Server email non raggiungibile o invio rifiutato')
  })

  it('queues the email only after the confirmation, with an Idempotency-Key, and says it is sending', async () => {
    let sent = false
    const calls = routes({
      'GET /customer-notifications/?ticket_id=12': () => json({
        results: sent ? [{ id: 10, channel: 'email', status: 'queued', error_code: '' }] : [],
        availability: available,
      }),
      'POST /notifications/customer/': () => {
        sent = true
        return json({ ticket_id: 12, results: { email: { ok: true, status: 'queued', notification_id: 10, code: '', detail: '' } } }, 202)
      },
    })
    wrap(<NotifyActions ticket={ready()} user={office} />)
    await waitFor(() => expect(screen.getByTestId('queue-notify-email')).toBeEnabled())
    fireEvent.click(screen.getByTestId('queue-notify-email'))
    expect(await screen.findByText(/Inviare a Anna Maria De Luca l'email/)).toBeInTheDocument()
    expect(calls.filter((call) => call.method === 'POST')).toEqual([])

    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    const toast = await screen.findByTestId('toast')
    const post = calls.find((call) => call.method === 'POST')
    expect(post.path).toBe('/notifications/customer/')
    expect(post.body).toEqual({ ticket_id: 12, channels: ['email'] })
    expect(post.headers['Idempotency-Key']).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(toast).toHaveTextContent('Email in invio a Anna Maria De Luca')
    expect(toast).toHaveAttribute('data-toast-color', 'blue')
    expect(await screen.findByTestId('notice-status')).toHaveAttribute('data-status', 'queued')
  })

  it('after an uncertain outcome a second press replays the same key, and a queued channel waits', async () => {
    let posts = 0
    const calls = routes({
      'GET /customer-notifications/?ticket_id=12': () => json({
        results: posts > 1 ? [{ id: 10, channel: 'email', status: 'queued', error_code: '' }] : [],
        availability: available,
      }),
      'POST /notifications/customer/': () => {
        posts += 1
        if (posts === 1) throw new TypeError('Failed to fetch') // the answer is lost
        return json({ results: { email: { ok: true, status: 'queued', notification_id: 10, code: '' } } }, 202)
      },
    })
    wrap(<NotifyActions ticket={ready()} user={office} />)
    const email = screen.getByTestId('queue-notify-email')
    await waitFor(() => expect(email).toBeEnabled())
    fireEvent.click(email)
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    // not "not sent": it may have been accepted
    expect(await screen.findByTestId('toast')).toHaveAttribute('data-toast-color', 'yellow')
    await waitFor(() => expect(email).toBeEnabled())
    fireEvent.click(email)
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    await waitFor(() => expect(screen.getAllByTestId('toast')).toHaveLength(2))
    const keys = calls.filter((call) => call.method === 'POST').map((call) => call.headers['Idempotency-Key'])
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
    await waitFor(() => expect(email).toBeDisabled()) // its notice is queued
  })

  it('reports a channel the server skipped, with the reason', async () => {
    routes({
      'GET /customer-notifications/?ticket_id=12': { results: [], availability: { email: { ok: true, reason: '' }, sms: { ok: true, reason: '' } } },
      'POST /notifications/customer/': () => json({ results: { sms: { ok: false, status: 'skipped', code: 'channel_disabled' } } }, 202),
    })
    wrap(<NotifyActions ticket={ready({ mobile: '+39 333 1234567' })} user={office} />)
    await waitFor(() => expect(screen.getByTestId('queue-notify-sms')).toBeEnabled())
    fireEvent.click(screen.getByTestId('queue-notify-sms'))
    fireEvent.click(await screen.findByTestId('confirmModalConfirmButton'))
    const toast = await screen.findByTestId('toast')
    expect(toast).toHaveTextContent('Avviso non inviato')
    expect(toast).toHaveTextContent('Canale non abilitato in Configurazione')
    expect(toast).toHaveAttribute('data-toast-color', 'yellow')
  })

  it('sends nothing when the confirmation is cancelled', async () => {
    const calls = routes({ 'GET /customer-notifications/?ticket_id=12': { results: [], availability: available } })
    wrap(<NotifyActions ticket={ready()} user={office} />)
    await waitFor(() => expect(screen.getByTestId('queue-notify-email')).toBeEnabled())
    fireEvent.click(screen.getByTestId('queue-notify-email'))
    fireEvent.click(await screen.findByTestId('confirmModalCancelButton'))
    await waitFor(() => expect(screen.queryByTestId('confirmModalCancelButton')).not.toBeInTheDocument())
    expect(calls.filter((call) => call.method === 'POST')).toEqual([])
  })

  it('reads again on a notice event only while one is queued, and on a change of its customer', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }) // no polling: every read below comes from an event
    try {
      let status = 'queued'
      const calls = routes({
        'GET /customer-notifications/?ticket_id=12': () => json({ results: [{ id: 10, channel: 'email', status, error_code: '' }], availability: available }),
      })
      const reads = () => calls.filter((call) => call.method === 'GET').length
      const changed = (detail) => act(() => { window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail })) })
      wrap(<NotifyActions ticket={ready()} user={office} />)
      await waitFor(() => expect(screen.getByTestId('notice-status')).toHaveAttribute('data-status', 'queued'))
      const first = reads()
      status = 'sent'
      changed({ event: 'customer_notification.updated', id: 10 })
      await waitFor(() => expect(screen.getByTestId('notice-status')).toHaveAttribute('data-status', 'sent'))
      expect(reads()).toBe(first + 1)
      // nothing queued now: a notice event reads nothing, a change of the customer or of the notices does
      changed({ event: 'customer.updated', id: 4 })
      await waitFor(() => expect(reads()).toBe(first + 2))
      changed({ event: 'customer_notification.updated', id: 10 })
      changed({ event: 'customer.updated', id: 5 }) // another customer
      act(() => { window.dispatchEvent(new Event(NOTICES_CHANGED_EVENT)) })
      await waitFor(() => expect(reads()).toBeGreaterThanOrEqual(first + 3))
      await new Promise((resolve) => { setTimeout(resolve, 50) })
      expect(reads()).toBe(first + 3)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('QueueNoticeToolbar', () => {
  it('is hidden from who cannot notify', () => {
    const { container } = wrap(<QueueNoticeToolbar user={{ role: 'viewer' }} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('confirms with the count, sends the chosen channels and shows the summary', async () => {
    const calls = routes({
      'GET /notifications/oil-ready/candidates/': { tickets: 3 },
      'POST /notifications/oil-ready/bulk/': () => json({ tickets: 3, queued: 2, skipped: 1, by_reason: { no_consent: 1 } }, 202),
    })
    const onChanged = vi.fn()
    wrap(<QueueNoticeToolbar user={office} onChanged={onChanged} />)
    fireEvent.click(screen.getByTestId('notice-bulk'))
    expect(await screen.findByTestId('notice-bulk-count')).toHaveTextContent('3 partite completate')
    fireEvent.click(within(screen.getByTestId('notice-bulk-modal')).getByLabelText('Email')) // SMS only
    fireEvent.click(screen.getByTestId('confirmModalConfirmButton'))
    const summary = await screen.findByTestId('notice-bulk-summary')
    expect(summary).toHaveTextContent('3 partite · avvisi in invio: 2, saltati: 1')
    expect(screen.getByTestId('notice-bulk-reason-no_consent')).toHaveTextContent('consenso per questo canale: 1')
    expect(calls.find((call) => call.method === 'POST').body).toEqual({ channels: ['sms'] })
    expect(onChanged).toHaveBeenCalled()
  })
})

describe('ConsentPanel', () => {
  const customer = { id: 3, customer_number: 'C0003', consent_email: false, consent_sms: false, preferred_language: 'it', consent_updated_at: null }

  it('is the office\'s, on an existing customer only', () => {
    const { container, rerender } = wrap(<ConsentPanel customer={customer} user={{ role: 'tablet' }} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<ConsentPanel customer={{}} user={office} onChanged={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('saves through its endpoint and registers the undo after the ok', async () => {
    const calls = routes({
      'PUT /customers/3/notification-consent/': () => json({ ...customer, consent_sms: true, preferred_language: 'en', consent_updated_at: '2026-11-13T10:00:00Z', version: 4 }),
    })
    const onChanged = vi.fn()
    wrap(<ConsentPanel customer={customer} user={office} onChanged={onChanged} />)
    expect(screen.getByTestId('notice-consent-updated')).toHaveTextContent('Mai registrato')
    expect(screen.getByTestId('notice-consent-save')).toBeDisabled()
    fireEvent.click(screen.getByLabelText('Avvisi via SMS'))
    fireEvent.change(screen.getByTestId('notice-consent-language'), { target: { value: 'en' } })
    expect(undoStore.getLastAction()).toBeNull()
    fireEvent.click(screen.getByTestId('notice-consent-save'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls[0].body).toEqual({ consent_email: false, consent_sms: true, preferred_language: 'en' })
    expect(undoStore.getLastAction()).toMatchObject({
      page: 'customers',
      undo: { endpoint: '/customers/3/notification-consent/', method: 'PUT', body: { consent_email: false, consent_sms: false, preferred_language: 'it' } },
    })
    expect(screen.getByTestId('notice-consent-updated')).not.toHaveTextContent('Mai registrato')
    expect(screen.getByTestId('notice-consent-save')).toBeDisabled()
  })

  it('hides the undo before while the consent is on its way, and gives it back when it is refused', async () => {
    const answer = heldAnswer()
    routes({ 'PUT /customers/3/notification-consent/': () => answer.promise })
    registerEarlierUndo()
    wrap(<ConsentPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Avvisi via email'))
    fireEvent.click(screen.getByTestId('notice-consent-save'))
    await waitFor(() => expect(undoStore.getLastAction()).toBeNull())
    answer.send(json({ detail: 'Consenso non valido.', code: 'invalid' }, 400))
    expect(await screen.findByTestId('toast')).toHaveAttribute('data-toast-color', 'red')
    expect(earlierUndoIsBack()).toBe(true)
  })

  it('follows newer values of the customer, keeping what is being edited', () => {
    const calls = routes({})
    const { rerender } = wrap(<ConsentPanel customer={customer} user={office} onChanged={vi.fn()} />)
    const email = () => screen.getByLabelText('Avvisi via email')
    const sms = () => screen.getByLabelText('Avvisi via SMS')
    // nothing edited: the form takes the new values
    rerender(<ConsentPanel customer={{ ...customer, consent_email: true, consent_updated_at: '2026-11-13T10:00:00Z' }} user={office} onChanged={vi.fn()} />)
    expect(email()).toBeChecked()
    expect(screen.getByTestId('notice-consent-updated')).not.toHaveTextContent('Mai registrato')
    expect(screen.getByTestId('notice-consent-save')).toBeDisabled()
    // an edit on the way: it stays, against the newer saved values
    fireEvent.click(sms())
    rerender(<ConsentPanel customer={{ ...customer, consent_email: false, preferred_language: 'en', consent_updated_at: '2026-11-14T10:00:00Z' }} user={office} onChanged={vi.fn()} />)
    expect(sms()).toBeChecked()
    expect(email()).toBeChecked()
    expect(screen.getByTestId('notice-consent-language')).toHaveValue('it')
    expect(screen.getByTestId('notice-consent-save')).toBeEnabled()
    expect(calls).toEqual([])
  })

  it('registers no undo when the save is refused', async () => {
    routes({ 'PUT /customers/3/notification-consent/': () => json({ detail: 'Consenso non valido.', code: 'invalid' }, 400) })
    wrap(<ConsentPanel customer={customer} user={office} onChanged={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('Avvisi via email'))
    fireEvent.click(screen.getByTestId('notice-consent-save'))
    expect(await screen.findByTestId('toast')).toHaveAttribute('data-toast-color', 'red')
    expect(undoStore.getLastAction()).toBeNull()
  })
})

describe('NotificationTemplatesPage', () => {
  const template = { id: 2, event: 'oil_ready', channel: 'sms', language: 'it', subject: '', body: 'Olio pronto: kg', is_active: true, updated_at: null, warnings: [] }

  it('inserts a placeholder from its badge and previews the draft, showing the refusal of an invented one', async () => {
    const calls = routes({
      'GET /notification-templates/': [template],
      'GET /queue-tickets/?status=completed&page_size=50': { results: [] },
      'POST /notification-templates/2/preview/': () => {
        const draft = calls.at(-1).body.body
        return draft.includes('{invented}')
          ? json({ detail: 'Segnaposto non ammessi: {invented}.', code: 'invalid_placeholder' }, 400)
          : json({ subject: '', body: draft.replace('{oil_kg}', '37,79'), warnings: [] })
      },
    })
    wrap(<NotificationTemplatesPage />)
    expect(await screen.findByTestId('notice-template-row-oil_ready-sms-it')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('notice-template-edit-oil_ready-sms-it'))
    const body = await screen.findByTestId('notice-template-body')
    body.setSelectionRange(13, 13)
    fireEvent.select(body)
    fireEvent.click(screen.getByTestId('notice-placeholder-oil_kg'))
    expect(body).toHaveValue('Olio pronto: {oil_kg}kg')
    fireEvent.click(screen.getByTestId('notice-preview-run'))
    expect(await screen.findByTestId('notice-preview-body')).toHaveTextContent('Olio pronto: 37,79kg')

    fireEvent.change(body, { target: { value: 'Olio {invented}' } })
    fireEvent.click(screen.getByTestId('notice-preview-run'))
    await waitFor(() => expect(screen.getByTestId('notice-preview')).toHaveAttribute('data-state', 'error'))
    expect(screen.getByTestId('notice-preview')).toHaveTextContent('{invented}')
  })

  it('offers the badges of each event: the payment reminder has the amounts, not the oil', async () => {
    const reminder = { ...template, id: 3, event: 'payment_reminder', channel: 'email', subject: 'Riepilogo', body: 'Da saldare: ' }
    routes({
      'GET /notification-templates/': [template, reminder],
      'GET /queue-tickets/?status=completed&page_size=50': { results: [] },
    })
    wrap(<NotificationTemplatesPage />)
    const badges = () => screen.getAllByTestId(/^notice-placeholder-/).map((badge) => badge.getAttribute('data-test-subj').replace('notice-placeholder-', ''))

    fireEvent.click(await screen.findByTestId('notice-template-edit-payment_reminder-email-it'))
    const body = await screen.findByTestId('notice-template-body')
    expect(badges()).toEqual(PLACEHOLDERS_BY_EVENT.payment_reminder)
    expect(badges()).toEqual(expect.arrayContaining(['amount_due', 'due_date', 'open_total', 'partita_count']))
    expect(badges()).not.toContain('oil_kg')
    body.setSelectionRange(12, 12)
    fireEvent.select(body)
    fireEvent.click(screen.getByTestId('notice-placeholder-amount_due'))
    expect(body).toHaveValue('Da saldare: {amount_due}')
    fireEvent.click(screen.getByTestId('notice-template-cancel'))
    await waitFor(() => expect(screen.queryByTestId('notice-template-flyout')).toBeNull())

    fireEvent.click(screen.getByTestId('notice-template-edit-oil_ready-sms-it'))
    await screen.findByTestId('notice-template-body')
    expect(badges()).toEqual(PLACEHOLDERS)
    expect(badges()).not.toContain('amount_due')
    // an event the list does not know: the "oil ready" badges
    expect(placeholdersFor('unknown_event')).toBe(PLACEHOLDERS)
  })
})
