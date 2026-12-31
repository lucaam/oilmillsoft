import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'

import PaymentReminderAction from '../PaymentReminderAction'
import StaffAlertsPolicyPanel from '../StaffAlertsPolicyPanel'
import StaffAlertSummary from '../StaffAlertSummary'
import { SUMMARY_COUNTS, staffLink, staffToast, storedStaffPayload } from '../staffEvents'
import { ROUTES, canAccess, pathFor } from '../../../routes'
import i18n from '../../../i18n'
import { can } from '../../../capabilities'
import { ConnectivityProvider } from '../../../offline/ConnectivityProvider'
import { resetNetworkForTests } from '../../../offline/network'

// The manual payment reminder, the `notifications` policy panel and the office's toast texts.
const office = { id: 3, role: 'office' }
const admin = { id: 1, role: 'admin' }
const wrap = (node) => renderUi(node)
// a channel of the reminder modal, by its label (a checkbox of any library)
const channel = (label) => within(screen.getByTestId('reminder-modal')).getByLabelText(label)
const json = (data, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => data })
const credit = { id: 4, customer_id: 7, residual: '228.52' }

// fetch answering by "METHOD path"; a function gets the parsed body
function routes(table) {
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const path = url.replace('/api/v1', '')
    const method = options.method || 'GET'
    const body = options.body ? JSON.parse(options.body) : undefined
    calls.push({ method, path, body, headers: options.headers || {} })
    const answer = table[`${method} ${path}`]
    if (answer === undefined) return json({ detail: 'not mocked' }, 404)
    return typeof answer === 'function' ? answer(body) : json(answer)
  }))
  return calls
}

const PREVIEW = {
  credit_id: 4,
  channel: 'email',
  language: 'it',
  subject: 'Riepilogo partita n. 12 – Frantoio Collaudo',
  body: 'Gentile cliente,\nimporto 228,52 €, con scadenza il 08/11/2026.',
  last_payment_at: '2026-11-10T09:30:00+01:00',
  last_payment: { id: 2, received_on: '2026-11-10', amount: '50.00', method: 'cash' },
  warnings: [],
}
const ACCEPTED = {
  results: [{ credit_id: 4, ok: true, code: '', channels: { email: { ok: true, status: 'queued', notification_id: 9, code: '' } } }],
  summary: { credits: 1, reminded: 1, refused: 0, queued: 1, skipped: 0, by_reason: {} },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PaymentReminderAction', () => {
  it('is for who may remind, with one credit or a bulk selection', () => {
    vi.stubGlobal('fetch', vi.fn())
    const { container, rerender } = wrap(<PaymentReminderAction credits={[credit]} user={{ role: 'tablet' }} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<PaymentReminderAction credits={[]} user={office} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<PaymentReminderAction credits={[credit]} user={office} />)
    expect(screen.getByTestId('reminder-open')).toBeInTheDocument()
    // the open credits of one customer (its row, its account): one summary, not the bulk send
    rerender(<PaymentReminderAction credits={[credit, { id: 5, customer_id: 7 }]} user={office} />)
    expect(screen.getByTestId('reminder-open')).toHaveTextContent(/^Invia riepilogo$/)
    expect(screen.queryByTestId('reminder-bulk')).toBeNull()
    // credits of several customers are a selection
    rerender(<PaymentReminderAction credits={[credit, { id: 5, customer_id: 8 }]} user={office} />)
    expect(screen.getByTestId('reminder-bulk')).toHaveTextContent('(2)')
    rerender(<PaymentReminderAction credits={[]} bulk user={office} />)
    expect(screen.getByTestId('reminder-bulk')).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("reminds the customer of all of its open credits from its row, in one summary", async () => {
    const calls = routes({ 'POST /credits/remind/preview/': PREVIEW, 'POST /credits/remind/': () => json(ACCEPTED, 202) })
    wrap(<PaymentReminderAction credits={[credit, { id: 5, customer_id: 7, residual: '30.00' }]} user={office} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    const modal = await screen.findByTestId('reminder-modal')
    expect(modal).toHaveTextContent('Riepilogo di pagamento al cliente')
    await screen.findByTestId('reminder-preview-body')
    fireEvent.click(screen.getByTestId('reminder-send'))
    await screen.findByTestId('reminder-results')
    expect(calls.find((call) => call.path === '/credits/remind/').body).toEqual({ credit_ids: [4, 5], channels: ['email'] })
  })

  it('previews the neutral subject with the last payment, then sends with an Idempotency-Key', async () => {
    const calls = routes({ 'POST /credits/remind/preview/': PREVIEW, 'POST /credits/remind/': () => json(ACCEPTED, 202) })
    const onSent = vi.fn()
    wrap(<PaymentReminderAction credits={[credit]} user={office} onSent={onSent} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    const modal = await screen.findByTestId('reminder-modal')
    const preview = await within(modal).findByTestId('reminder-preview-subject')
    expect(preview).toHaveTextContent('Riepilogo partita n. 12 – Frantoio Collaudo')
    expect(within(modal).getByTestId('reminder-preview-body')).toHaveTextContent('importo 228,52 €')
    expect(within(modal).getByTestId('reminder-last-payment')).toHaveTextContent(/Ultimo incasso registrato: .*50,00/)
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/credits/remind/preview/', body: { credit_id: 4, channel: 'email' } })

    fireEvent.click(within(modal).getByTestId('reminder-send'))
    const results = await within(modal).findByTestId('reminder-results')
    expect(results).toHaveAttribute('data-state', 'sent')
    expect(results).toHaveTextContent('Riepiloghi in invio: 1')
    const send = calls.find((call) => call.path === '/credits/remind/')
    expect(send.body).toEqual({ credit_ids: [4], channels: ['email'] })
    expect(send.headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
    expect(onSent).toHaveBeenCalledTimes(1)
    expect(within(modal).queryByTestId('reminder-send')).toBeNull() // sent: only "close" is left
  })

  it('shows the outcome by reason when the channel is off: nothing was sent', async () => {
    routes({
      'POST /credits/remind/preview/': { ...PREVIEW, warnings: [{ code: 'channel_disabled' }] },
      'POST /credits/remind/': () => json({
        results: [{ credit_id: 4, ok: false, code: '', channels: { email: { ok: false, status: 'skipped', notification_id: 9, code: 'channel_disabled' } } }],
        summary: { credits: 1, reminded: 0, refused: 0, queued: 0, skipped: 1, by_reason: { channel_disabled: 1 } },
      }, 202),
    })
    wrap(<PaymentReminderAction credits={[credit]} user={office} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    expect(await screen.findByTestId('reminder-preview-warning-channel_disabled')).toHaveTextContent('Canale non abilitato')
    fireEvent.click(screen.getByTestId('reminder-send'))
    const results = await screen.findByTestId('reminder-results')
    expect(results).toHaveAttribute('data-state', 'none')
    expect(results).toHaveTextContent('Nessun riepilogo inviato')
    expect(screen.getByTestId('reminder-result-channel_disabled')).toHaveTextContent('Canale non abilitato in Configurazione: 1')
  })

  it('reads a 409 refusal as the outcome (sent too recently), not as a broken request', async () => {
    routes({
      'POST /credits/remind/preview/': { ...PREVIEW, warnings: [{ code: 'reminder_too_soon', last_reminder_at: '2026-11-17T10:00:00+01:00' }] },
      'POST /credits/remind/': () => json({
        detail: 'Al cliente è già stato inviato un riepilogo di recente.',
        code: 'reminder_too_soon',
        results: [{ credit_id: 4, ok: false, code: 'reminder_too_soon', channels: {} }],
        summary: { credits: 1, reminded: 0, refused: 1, queued: 0, skipped: 0, by_reason: { reminder_too_soon: 1 } },
      }, 409),
    })
    const onSent = vi.fn()
    wrap(<PaymentReminderAction credits={[credit]} user={office} onSent={onSent} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    expect(await screen.findByTestId('reminder-preview-warning-reminder_too_soon')).toHaveTextContent('di recente')
    fireEvent.click(screen.getByTestId('reminder-send'))
    expect(await screen.findByTestId('reminder-result-reminder_too_soon')).toHaveTextContent(': 1')
    expect(screen.queryByTestId('reminder-error')).toBeNull()
    expect(onSent).toHaveBeenCalledTimes(1)
  })

  it("reads the customer's objection (409 reminders_opt_out) as the outcome, with its reason", async () => {
    routes({
      'POST /credits/remind/preview/': PREVIEW,
      'POST /credits/remind/': () => json({ detail: 'Il cliente si è opposto ai riepiloghi di pagamento.', code: 'reminders_opt_out' }, 409),
    })
    const onSent = vi.fn()
    wrap(<PaymentReminderAction credits={[credit]} user={office} onSent={onSent} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    await screen.findByTestId('reminder-preview-body')
    fireEvent.click(screen.getByTestId('reminder-send'))
    expect(await screen.findByTestId('reminder-results')).toHaveAttribute('data-state', 'none')
    expect(screen.getByTestId('reminder-result-reminders_opt_out')).toHaveTextContent('Il cliente si è opposto ai riepiloghi di pagamento: 1')
    expect(screen.queryByTestId('reminder-error')).toBeNull()
    expect(onSent).toHaveBeenCalledTimes(1)
  })

  it('says in words that the advances already cover the debt, in the preview and as the outcome (409 advances_cover_the_debt)', async () => {
    const refused = { credit_id: 4, ticket_id: 12, ok: false, code: 'advances_cover_the_debt', channels: {} }
    routes({
      'POST /credits/remind/preview/': { ...PREVIEW, warnings: [{ code: 'advances_cover_the_debt' }] },
      'POST /credits/remind/': () => json({
        detail: 'Gli acconti del cliente coprono il debito: imputali invece di inviare il riepilogo.', code: 'advances_cover_the_debt',
        results: [refused], summary: { credits: 1, reminded: 0, refused: 1, queued: 0, skipped: 0, by_reason: { advances_cover_the_debt: 1 } },
      }, 409),
    })
    const onSent = vi.fn()
    wrap(<PaymentReminderAction credits={[credit]} user={office} onSent={onSent} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    expect(await screen.findByTestId('reminder-preview-warning-advances_cover_the_debt'))
      .toHaveTextContent('Gli acconti del cliente coprono il debito: imputali alle partite invece di inviare il riepilogo')
    fireEvent.click(screen.getByTestId('reminder-send'))
    expect(await screen.findByTestId('reminder-results')).toHaveAttribute('data-state', 'none')
    expect(screen.getByTestId('reminder-result-advances_cover_the_debt')).toHaveTextContent('coprono il debito: imputali alle partite invece di inviare il riepilogo: 1')
    expect(screen.queryByTestId('reminder-error')).toBeNull()
    expect(onSent).toHaveBeenCalledTimes(1)
  })

  it('reads a replayed 409 (detail and code only) as the same outcome', async () => {
    routes({
      'POST /credits/remind/preview/': PREVIEW,
      'POST /credits/remind/': () => json({ detail: 'Il cliente ha un incasso registrato nelle ultime 24 ore.', code: 'recent_payment' }, 409),
    })
    wrap(<PaymentReminderAction credits={[credit, { id: 5 }]} user={office} />)
    fireEvent.click(screen.getByTestId('reminder-bulk'))
    await screen.findByTestId('reminder-preview-body')
    fireEvent.click(screen.getByTestId('reminder-send'))
    expect(await screen.findByTestId('reminder-results')).toHaveAttribute('data-state', 'none')
    expect(screen.getByTestId('reminder-result-recent_payment')).toHaveTextContent(': 2')
  })

  it('says when there is no template, and needs a channel to send', async () => {
    const calls = routes({ 'POST /credits/remind/preview/': () => json({ detail: 'Nessun template attivo per questo canale.', code: 'no_template' }, 409) })
    wrap(<PaymentReminderAction credits={[credit]} user={office} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    await waitFor(() => expect(screen.getByTestId('reminder-preview')).toHaveAttribute('data-state', 'error'))
    const preview = screen.getByTestId('reminder-preview')
    expect(preview).toHaveAttribute('data-code', 'no_template')
    expect(preview).toHaveTextContent('Nessun template attivo')

    fireEvent.click(channel('Email')) // no channel left
    expect(screen.getByTestId('reminder-send')).toBeDisabled()
    expect(screen.queryByTestId('reminder-preview')).toBeNull()
    fireEvent.click(channel('SMS'))
    await waitFor(() => expect(calls.at(-1).body).toEqual({ credit_id: 4, channel: 'sms' }))
  })

  it('sends the selected credits and both channels, previewing the first', async () => {
    const calls = routes({ 'POST /credits/remind/preview/': PREVIEW, 'POST /credits/remind/': () => json({ ...ACCEPTED, summary: { ...ACCEPTED.summary, credits: 2, refused: 1, by_reason: { recent_payment: 1 } } }, 202) })
    wrap(<PaymentReminderAction credits={[credit, { id: 5, customer_id: 8 }]} user={office} />)
    fireEvent.click(screen.getByTestId('reminder-bulk'))
    await screen.findByTestId('reminder-preview-body')
    fireEvent.click(channel('SMS'))
    expect(screen.getByTestId('reminder-preview-channel')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('reminder-send'))
    const results = await screen.findByTestId('reminder-results')
    expect(results).toHaveAttribute('data-state', 'partial')
    expect(screen.getByTestId('reminder-result-recent_payment')).toHaveTextContent('24 ore: verificare prima di inviare: 1')
    expect(calls.find((call) => call.path === '/credits/remind/').body).toEqual({ credit_ids: [4, 5], channels: ['email', 'sms'] })
    expect(calls.filter((call) => call.path === '/credits/remind/preview/').every((call) => call.body.credit_id === 4)).toBe(true)
  })

  it('reports a refused request and lets the office try again', async () => {
    routes({ 'POST /credits/remind/preview/': PREVIEW, 'POST /credits/remind/': () => json({ detail: 'Permessi insufficienti per questa operazione.' }, 403) })
    wrap(<PaymentReminderAction credits={[credit]} user={office} />)
    fireEvent.click(screen.getByTestId('reminder-open'))
    await screen.findByTestId('reminder-preview-body')
    fireEvent.click(screen.getByTestId('reminder-send'))
    expect(await screen.findByTestId('reminder-error')).toHaveTextContent('Permessi insufficienti')
    expect(screen.getByTestId('reminder-send')).toBeEnabled()
  })
})

describe('StaffAlertsPolicyPanel', () => {
  const POLICY = {
    reminder_min_interval_days: 7, reminder_requires_consent: false, push_enabled: true, push_staff_events: false,
    staff_digest_enabled: true, updated_at: null, updated_by_username: null,
  }

  it('shows the policy read-only to the office', async () => {
    routes({ 'GET /admin-policy/notifications/': POLICY })
    wrap(<StaffAlertsPolicyPanel user={office} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-notify-interval')).toHaveValue(7)
    expect(screen.getByTestId('policy-notify-interval')).toBeDisabled()
    expect(screen.getByTestId('policy-notify-read-only')).toBeInTheDocument()
    expect(screen.queryByTestId('policy-notify-save')).toBeNull()
  })

  it('saves only what changed, then tells the page', async () => {
    const calls = routes({
      'GET /admin-policy/notifications/': POLICY,
      'PATCH /admin-policy/notifications/': (body) => json({ ...POLICY, ...body, updated_at: '2026-11-19T08:00:00+01:00', updated_by_username: 'e2e.admin' }),
    })
    const onSaved = vi.fn()
    wrap(<StaffAlertsPolicyPanel user={admin} onSaved={onSaved} />)
    const interval = await screen.findByTestId('policy-notify-interval')
    expect(screen.getByTestId('policy-notify-save')).toBeDisabled()
    fireEvent.change(interval, { target: { value: '10' } })
    fireEvent.click(screen.getByLabelText("Notifiche push degli eventi dell'ufficio"))
    fireEvent.click(screen.getByTestId('policy-notify-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ reminder_min_interval_days: 10, push_staff_events: true })
    expect(screen.getByTestId('policy-notify-saved')).toHaveTextContent('Regole delle notifiche salvate')
    expect(screen.getByTestId('policy-notify-updated')).toHaveTextContent('e2e.admin')
    expect(screen.getByTestId('policy-notify-save')).toBeDisabled()
  })

  it('saves the general push switch, which comes before the office events and locks them while off', async () => {
    const calls = routes({
      'GET /admin-policy/notifications/': POLICY,
      'PATCH /admin-policy/notifications/': (body) => json({ ...POLICY, ...body, updated_at: '2026-12-29T08:00:00+01:00', updated_by_username: 'e2e.admin' }),
    })
    const onSaved = vi.fn()
    wrap(<StaffAlertsPolicyPanel user={admin} onSaved={onSaved} />)
    const general = await screen.findByTestId('policy-notify-push-enabled')
    const office = screen.getByTestId('policy-notify-push')
    expect(general.compareDocumentPosition(office) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByLabelText('Notifiche push')).toBe(general)
    expect(screen.getByText('Spente: nessun dispositivo riceve notifiche push.')).toBeInTheDocument()
    expect(general).toBeChecked()
    expect(office).toBeEnabled()

    fireEvent.click(general)
    expect(general).not.toBeChecked()
    expect(office).toBeDisabled()
    fireEvent.click(screen.getByTestId('policy-notify-save'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ push_enabled: false })
    expect(screen.getByTestId('policy-notify-push-enabled')).not.toBeChecked()
    expect(screen.getByTestId('policy-notify-push')).toBeDisabled()
  })

  it('shows the office events locked when the server has the general push switch off', async () => {
    routes({ 'GET /admin-policy/notifications/': { ...POLICY, push_enabled: false, push_staff_events: true } })
    wrap(<StaffAlertsPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-notify-push-enabled')).not.toBeChecked()
    expect(screen.getByTestId('policy-notify-push')).toBeChecked() // the stored choice stays
    expect(screen.getByTestId('policy-notify-push')).toBeDisabled()
    expect(screen.getByTestId('policy-notify-digest')).toBeEnabled()
  })

  it('refuses an interval out of range before asking, and shows the server field errors', async () => {
    const calls = routes({
      'GET /admin-policy/notifications/': POLICY,
      'PATCH /admin-policy/notifications/': () => json({ detail: 'Regole delle notifiche non valide.', code: 'invalid_policy', errors: { staff_digest_enabled: 'Vero o falso.' } }, 400),
    })
    const onSaved = vi.fn()
    wrap(<StaffAlertsPolicyPanel user={admin} onSaved={onSaved} />)
    const interval = await screen.findByTestId('policy-notify-interval')
    fireEvent.change(interval, { target: { value: '0' } })
    expect(screen.getByTestId('policy-notify-save')).toBeDisabled()
    expect(screen.getByText('Un numero intero di giorni tra 1 e 365.')).toBeInTheDocument()
    fireEvent.change(interval, { target: { value: '7' } })
    fireEvent.click(screen.getByLabelText('Riepilogo del mattino (7:30)'))
    fireEvent.click(screen.getByTestId('policy-notify-save'))
    expect(await screen.findByText('Vero o falso.')).toBeInTheDocument()
    expect(screen.getByTestId('policy-notify-save-error')).toBeInTheDocument()
    expect(onSaved).not.toHaveBeenCalled()
    expect(calls.filter((call) => call.method === 'PATCH')).toHaveLength(1)
  })

  it('saves for the roles of notifications.policy only, and never offline', async () => {
    expect(can(admin, 'notifications.policy')).toBe(true)
    expect(can({ role: 'superuser' }, 'notifications.policy')).toBe(true)
    expect(can(office, 'notifications.policy')).toBe(false)
    const calls = routes({ 'GET /admin-policy/notifications/': POLICY })
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    resetNetworkForTests()
    renderUi(<ConnectivityProvider user={admin}><StaffAlertsPolicyPanel user={admin} onSaved={vi.fn()} /></ConnectivityProvider>)
    const interval = await screen.findByTestId('policy-notify-interval')
    fireEvent.change(interval, { target: { value: '10' } })
    expect(screen.getByTestId('policy-notify-save')).toBeDisabled()
    expect(screen.getByTestId('policy-notify-save-offline-reason')).toHaveTextContent('Non disponibile offline')
    // Enter in the field submits the form: nothing leaves either
    fireEvent.submit(interval.closest('form'))
    await new Promise((resolve) => { setTimeout(resolve, 0) })
    expect(calls.filter((call) => call.method === 'PATCH')).toEqual([])
  })

  it('reads the policy again from the retry of a failed read, and shows its form', async () => {
    let failing = true
    const calls = routes({ 'GET /admin-policy/notifications/': () => (failing ? json({ detail: 'Servizio non disponibile.' }, 503) : json(POLICY)) })
    wrap(<StaffAlertsPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-notify-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('policy-notify-interval')).toBeNull()
    failing = false
    const retry = screen.getByTestId('policy-notify-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('policy-notify-interval')).toHaveValue(7)
    expect(screen.queryByTestId('policy-notify-error')).toBeNull()
    expect(calls.filter((call) => call.method === 'GET' && call.path === '/admin-policy/notifications/')).toHaveLength(2)
  })

  it('offers a retry when the policy cannot be read, and is hidden from the other roles', async () => {
    routes({ 'GET /admin-policy/notifications/': () => json({ detail: 'down' }, 503) })
    const { container, rerender } = wrap(<StaffAlertsPolicyPanel user={admin} onSaved={vi.fn()} />)
    expect(await screen.findByTestId('policy-notify-error')).toBeInTheDocument()
    expect(screen.getByTestId('policy-notify-retry')).toBeInTheDocument()
    rerender(<StaffAlertsPolicyPanel user={{ role: 'tablet' }} onSaved={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('staffEvents', () => {
  const t = i18n.t.bind(i18n)

  it('gives each office event a generic text and its link', () => {
    expect(staffToast({ event: 'oil_correction.requested', id: 5, batch_id: 31, ticket_id: 11 }, t)).toEqual({
      kind: 'warning',
      title: 'Correzione olio da confermare',
      message: "Una correzione dell'olio attende la seconda conferma",
      link: { path: '/queue', focus: { type: 'queue', page: 'queue', id: 11 } },
    })
    expect(staffToast({ event: 'credit.overdue', count: 3 }, t)).toMatchObject({ message: 'Nuovi crediti scaduti: 3', link: { path: '/credits?status=overdue' } })
    expect(staffToast({ event: 'reconciliation.digest', count: 2 }, t).link).toEqual({ path: '/reconciliation?tab=items' })
    expect(staffToast({ event: 'oil_correction.decided', id: 5, status: 'applied', ticket_id: 11 }, t)).toMatchObject({ kind: 'success', message: "La correzione dell'olio è stata applicata" })
    expect(staffToast({ event: 'oil_correction.decided', id: 5, status: 'weird' }, t).message).toBe("La correzione dell'olio è stata decisa")
    expect(staffToast({ event: 'credit.updated', id: 1 }, t)).toBeNull()
    expect(staffToast({ event: 'customer.created', id: 1 }, t)).toBeNull()
  })

  it('stores the partita, the count and the state only', () => {
    expect(storedStaffPayload({ event: 'payment.recorded', id: 9, customer_id: 77 })).toEqual({ event: 'payment.recorded' })
    expect(storedStaffPayload({ event: 'oil_correction.decided', id: 5, status: 'applied', ticket_id: 11, note: 'x' })).toEqual({
      event: 'oil_correction.decided', ticket_id: 11, status: 'applied',
    })
    expect(staffLink({ event: 'pickup.open_balance', ticket_id: 4 })).toEqual({ path: '/queue', focus: { type: 'queue', page: 'queue', id: 4 } })
    expect(staffLink({ event: 'queue.updated', id: 1 })).toBeNull()
  })

  it('tells a locked receipt link by its state, linked to the weighing, and keeps only its ids', () => {
    expect(staffToast({ event: 'portal.locked', weighing_id: 59, status: 'locked' }, t)).toEqual({
      kind: 'warning',
      title: 'Link di una ricevuta bloccato',
      message: "Troppi tentativi errati sul portale di una ricevuta: bloccato per un'ora. Dalla pesata puoi rigenerare il link.",
      link: { path: '/weighings', focus: { type: 'weighing', page: 'weighings', id: 59 } },
    })
    expect(staffToast({ event: 'portal.locked', weighing_id: 59, status: 'disabled' }, t)).toMatchObject({ kind: 'error', message: expect.stringContaining('disattivato') })
    expect(staffToast({ event: 'portal.locked', status: 'odd' }, t)).toMatchObject({ kind: 'warning', link: { path: '/weighings' } })
    expect(storedStaffPayload({ event: 'portal.locked', weighing_id: 59, status: 'locked', customer_number: 'C0001', actor_id: 2 }))
      .toEqual({ event: 'portal.locked', weighing_id: 59, status: 'locked' })
  })

  // the SIAN deadlines lead to the route of the SIAN registry
  it('links the SIAN deadlines to the route of the SIAN registry', () => {
    const registry = ROUTES.find((route) => route.id === 'sian_registry')
    expect(registry?.path).toBe('/sian_registry')
    const expected = { path: pathFor('sian_registry') }
    expect(staffLink({ event: 'sian.due', count: 1 })).toEqual(expected)
    expect(staffToast({ event: 'sian.due', count: 1 }, t).link).toEqual(expected)
    expect(SUMMARY_COUNTS.find((item) => item.key === 'sian_due').link).toEqual(expected)
    // the registry is a page of the staff: whoever gets the SIAN counts may open it
    expect(['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer'].filter((role) => canAccess(registry, role)))
      .toEqual(['superuser', 'admin', 'office'])
    // every link of a count or a toast is a route of the app
    const paths = new Set(ROUTES.map((route) => pathFor(route.id)))
    for (const { link } of SUMMARY_COUNTS) expect(paths.has(link.path.split('?')[0]), link.path).toBe(true)
  })

  it('makes a SIAN count above zero open the SIAN registry, a zero count nothing', async () => {
    routes({ 'GET /staff-alerts/summary/': { overdue_credits: 0, pending_corrections: 0, open_items: 0, sian_due: 2 } })
    const onOpenLink = vi.fn()
    const { unmount } = wrap(<StaffAlertSummary user={office} onOpenLink={onOpenLink} />)
    const badge = await screen.findByTestId('staff-alert-count-sian_due')
    await waitFor(() => expect(badge).toHaveAttribute('data-count', '2'))
    // the badge is a button itself, or holds one
    fireEvent.click(badge.tagName === 'BUTTON' ? badge : within(badge).getByRole('button'))
    expect(onOpenLink).toHaveBeenCalledWith({ path: '/sian_registry' })
    unmount()

    routes({ 'GET /staff-alerts/summary/': { overdue_credits: 0, pending_corrections: 0, open_items: 0, sian_due: 0 } })
    onOpenLink.mockClear()
    wrap(<StaffAlertSummary user={office} onOpenLink={onOpenLink} />)
    const none = await screen.findByTestId('staff-alert-count-sian_due')
    await waitFor(() => expect(none).toHaveAttribute('data-count', '0'))
    expect(within(none).queryByRole('button')).toBeNull()
    expect(none.tagName).not.toBe('BUTTON')
    fireEvent.click(none)
    expect(onOpenLink).not.toHaveBeenCalled()
  })
})
