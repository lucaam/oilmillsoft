import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHANNELS, LANGUAGES, PLACEHOLDERS_BY_EVENT } from '../../features/notifications/noticeText'


import NotificationTemplatesPage from '../NotificationTemplatesPage'

const json = (body, status = 200) => ({ ok: status < 400, status, headers: new Headers({ 'Content-Type': 'application/json' }), json: async () => body })

const SMS = { id: 2, event: 'oil_ready', channel: 'sms', language: 'it', subject: '', body: 'Olio pronto: {oil_kg} kg', is_active: true, updated_at: '2026-11-13T09:30:00Z', updated_by_username: 'e2e.admin', warnings: [] }
const EMAIL = { id: 3, event: 'oil_ready', channel: 'email', language: 'en', subject: 'Your oil', body: 'Ready: {oil_kg} kg', is_active: false, updated_at: null, updated_by_username: null, warnings: [] }

let calls
let answers
beforeEach(() => {
  calls = []
  answers = {
    'GET /notification-templates/': () => json([SMS, EMAIL]),
    'GET /queue-tickets/?status=completed&page_size=50': () => json({ count: 1, next: null, results: [{ id: 41, queue_number: 7, customer: { customer_number: 'C0007' } }] }),
  }
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
    calls.push({ method, path, body })
    const answer = answers[`${method} ${path}`]
    if (!answer) throw new Error(`richiesta non prevista: ${method} ${path}`)
    return answer(body, init)
  }))
})

const renderPage = (user) => renderUi(<NotificationTemplatesPage user={user} />)
const ADMIN = { role: 'admin', username: 'e2e.admin' }

describe('NotificationTemplatesPage', () => {
  it('lists one row per event, channel and language, with its text and state', async () => {
    renderPage()
    const sms = await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    expect(sms).toHaveTextContent('Olio pronto: {oil_kg} kg')
    expect(sms).toHaveTextContent('Attivo')
    const email = screen.getByTestId('notice-template-row-oil_ready-email-en')
    expect(email).toHaveTextContent('Your oil · Ready: {oil_kg} kg')
    expect(email).toHaveTextContent('Spento')
  })

  it('lists the templates by event (oil ready first), then channel and language, whatever the order of the API', async () => {
    const booking = { ...EMAIL, id: 7, event: 'booking_cancelled', channel: 'email', language: 'it', subject: 'Annullata', body: 'Prenotazione annullata' }
    const reminder = { ...SMS, id: 8, event: 'payment_reminder', channel: 'sms', language: 'it', body: 'Da saldare' }
    answers['GET /notification-templates/'] = () => json([booking, reminder, SMS, EMAIL])
    renderPage()
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    expect(screen.getAllByTestId(/^notice-template-row-/).map((row) => row.getAttribute('data-test-subj'))).toEqual([
      'notice-template-row-oil_ready-email-en',
      'notice-template-row-oil_ready-sms-it',
      'notice-template-row-payment_reminder-sms-it',
      'notice-template-row-booking_cancelled-email-it',
    ])
  })

  it('saves the subject, the text and the state, then shows the saved text in its row', async () => {
    answers['PATCH /notification-templates/3/'] = (body) => json({ ...EMAIL, ...body, updated_at: '2026-11-14T10:00:00Z' })
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-email-en'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.change(within(flyout).getByTestId('notice-template-subject'), { target: { value: 'Oil ready' } })
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Collect {oil_kg} kg' } })
    fireEvent.click(within(flyout).getByLabelText('Attivo'))
    fireEvent.click(within(flyout).getByTestId('notice-template-save'))
    await waitFor(() => expect(screen.queryByTestId('notice-template-flyout')).toBeNull())
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ subject: 'Oil ready', body: 'Collect {oil_kg} kg', is_active: true })
    expect(screen.getByTestId('notice-template-row-oil_ready-email-en')).toHaveTextContent('Oil ready · Collect {oil_kg} kg')
  })

  it('keeps the editor open with the refusal of the server', async () => {
    answers['PATCH /notification-templates/2/'] = () => json({ detail: 'Segnaposto non ammessi: {inventato}.', code: 'invalid_placeholder' }, 400)
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Olio {inventato}' } })
    fireEvent.click(within(flyout).getByTestId('notice-template-save'))
    expect(await within(flyout).findByTestId('notice-template-error')).toHaveTextContent('{inventato}')
    expect(screen.getByTestId('notice-template-row-oil_ready-sms-it')).toHaveTextContent('Olio pronto: {oil_kg} kg')
  })

  it('previews the draft on a completed partita', async () => {
    answers['POST /notification-templates/2/preview/'] = (body) => json({ subject: '', body: body.body.replace('{oil_kg}', '37,79'), warnings: [] })
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    const ticket = within(flyout).getByTestId('notice-preview-ticket')
    await waitFor(() => expect(within(ticket).getAllByRole('option')).toHaveLength(2))
    fireEvent.change(ticket, { target: { value: '41' } })
    fireEvent.click(within(flyout).getByTestId('notice-preview-run'))
    expect(await within(flyout).findByTestId('notice-preview-body')).toHaveTextContent('Olio pronto: 37,79 kg')
    expect(calls.find((call) => call.method === 'POST').body).toEqual({ subject: '', body: 'Olio pronto: {oil_kg} kg', ticket_id: 41 })
  })

  it('says when the partite could not be read, keeps the sample values, and reads them again from the retry', async () => {
    answers['GET /queue-tickets/?status=completed&page_size=50'] = () => json({ detail: 'Servizio non disponibile.' }, 503)
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    const failure = await within(flyout).findByTestId('notice-preview-tickets-error')
    expect(failure).toHaveTextContent('Servizio non disponibile.')
    // the preview still runs, on the sample values only
    expect(within(within(flyout).getByTestId('notice-preview-ticket')).getAllByRole('option')).toHaveLength(1)
    expect(within(flyout).getByTestId('notice-preview-run')).toBeEnabled()
    answers['GET /queue-tickets/?status=completed&page_size=50'] = () => json({ count: 1, next: null, results: [{ id: 41, queue_number: 7, customer: { customer_number: 'C0007' } }] })
    fireEvent.click(within(failure).getByTestId('notice-preview-tickets-error-retry'))
    await waitFor(() => expect(within(within(flyout).getByTestId('notice-preview-ticket')).getAllByRole('option')).toHaveLength(2))
    expect(within(flyout).queryByTestId('notice-preview-tickets-error')).toBeNull()
  })

  it("retries the editor's failed preview on the same draft", async () => {
    answers['POST /notification-templates/2/preview/'] = () => json({ detail: 'Servizio non disponibile.' }, 503)
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Olio pronto: {oil_kg} kg, ritiralo' } })
    fireEvent.click(within(flyout).getByTestId('notice-preview-run'))
    await waitFor(() => expect(within(flyout).getByTestId('notice-preview')).toHaveAttribute('data-state', 'error'))
    expect(within(flyout).getByTestId('notice-preview')).toHaveTextContent('Servizio non disponibile.')
    answers['POST /notification-templates/2/preview/'] = (body) => json({ subject: '', body: body.body.replace('{oil_kg}', '37,79'), warnings: [], html: null })
    const retry = within(flyout).getByTestId('notice-preview-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await within(flyout).findByTestId('notice-preview-body')).toHaveTextContent('Olio pronto: 37,79 kg, ritiralo')
    const posts = calls.filter((call) => call.method === 'POST')
    expect(posts).toHaveLength(2)
    expect(posts[1].body).toEqual(posts[0].body)
  })

  it('previews the sample link on a placeholder host, never the server\'s fallback address', async () => {
    answers['POST /notification-templates/2/preview/'] = () => json({ subject: '',
      body: 'Olio pronto: http://localhost:5173/public/weighing?t=esempio', warnings: [] })
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Olio pronto: {portal_url}' } })
    fireEvent.click(within(flyout).getByTestId('notice-preview-run'))
    expect(await within(flyout).findByTestId('notice-preview-body'))
      .toHaveTextContent(/^Olio pronto: https:\/\/\[indirizzo pubblico\]\/public\/weighing\?t=esempio$/)
  })

  it('warns from the preview of a portal link without the public address', async () => {
    answers['POST /notification-templates/2/preview/'] = () => json({ subject: '', body: 'Olio pronto: http://localhost:5173/public/weighing?t=esempio',
      warnings: [{ code: 'public_base_url_missing' }] })
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    // the saved text has no link: no warning until the preview of the draft says so
    expect(within(flyout).queryByTestId('notice-base-url-missing')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Olio pronto: {portal_url}' } })
    fireEvent.click(within(flyout).getByTestId('notice-preview-run'))
    expect(await within(flyout).findByTestId('notice-base-url-missing'))
      .toHaveTextContent('Indirizzo pubblico non configurato: il link potrebbe non aprirsi dal telefono del cliente.')
  })

  it('keeps the link of a real partita as the server writes it', async () => {
    answers['POST /notification-templates/2/preview/'] = () => json({ subject: '', body: 'Olio pronto: https://frantoio.example/public/weighing?t=Ab12', warnings: [] })
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.click(within(flyout).getByTestId('notice-preview-run'))
    expect(await within(flyout).findByTestId('notice-preview-body')).toHaveTextContent('https://frantoio.example/public/weighing?t=Ab12')
  })

  it('says where a channel that is off gets turned on: the Configurazione page', async () => {
    answers['GET /notification-templates/'] = () => json([{ ...SMS, warnings: [{ code: 'channel_disabled' }] }, EMAIL])
    renderPage()
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-sms-it'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    expect(within(flyout).getByTestId('notice-channel-disabled')).toHaveTextContent('Il canale non è abilitato in Configurazione: gli avvisi verranno saltati.')
  })

  it('shows a failed load as an error with a retry, not as "no templates"', async () => {
    answers['GET /notification-templates/'] = () => json({ detail: 'Servizio non disponibile.' }, 503)
    renderPage()
    expect(await screen.findByTestId('notice-templates-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByText('Nessun template')).toBeNull()
    answers['GET /notification-templates/'] = () => json([SMS])
    fireEvent.click(screen.getByTestId('notice-templates-error-retry'))
    expect(await screen.findByTestId('notice-template-row-oil_ready-sms-it')).toBeInTheDocument()
    expect(screen.queryByTestId('notice-templates-error')).toBeNull()
  })

  it('creates a template for a combination that has none, without a preview until it exists', async () => {
    answers['POST /notification-templates/'] = (body) => json({ id: 9, ...body, updated_at: '2026-11-14T10:00:00Z', updated_by_username: 'e2e.admin', warnings: [] }, 201)
    renderPage(ADMIN)
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    fireEvent.click(screen.getByTestId('notice-template-new'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    const kind = within(flyout).getByTestId('notice-template-new-key')
    // the combinations without a template only: the SMS in Italian has one
    expect(within(kind).queryByRole('option', { name: 'Olio pronto · SMS · Italiano' })).toBeNull()
    expect(kind).toHaveValue('oil_ready-email-it')
    fireEvent.change(kind, { target: { value: 'payment_reminder-sms-it' } })
    expect(within(flyout).getByTestId('notice-placeholder-amount_due')).toBeInTheDocument()
    expect(within(flyout).queryByTestId('notice-preview-run')).toBeNull()
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Da saldare: {amount_due}' } })
    fireEvent.click(within(flyout).getByTestId('notice-template-save'))
    await waitFor(() => expect(screen.queryByTestId('notice-template-flyout')).toBeNull())
    expect(calls.find((call) => call.method === 'POST').body).toEqual({ event: 'payment_reminder', channel: 'sms', language: 'it', subject: '', body: 'Da saldare: {amount_due}', is_active: true })
    expect(screen.getByTestId('notice-template-row-payment_reminder-sms-it')).toHaveTextContent('Da saldare: {amount_due}')
  })

  it('keeps the new template open with the refusal of the server', async () => {
    answers['POST /notification-templates/'] = () => json({ detail: 'Esiste già un template per evento, canale e lingua.', code: 'template_exists' }, 409)
    renderPage(ADMIN)
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    fireEvent.click(screen.getByTestId('notice-template-new'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Olio pronto' } })
    fireEvent.click(within(flyout).getByTestId('notice-template-save'))
    expect(await within(flyout).findByTestId('notice-template-error')).toHaveTextContent('Esiste già un template')
  })

  it('previews a row\'s email on the sample values without the editor: the subject, then the HTML in a sandboxed frame', async () => {
    const html = '<!DOCTYPE html><html lang="en"><body><h1>Frantoio Esempio</h1><p>Ready: 37.79 kg</p></body></html>'
    let answer
    answers['POST /notification-templates/3/preview/'] = () => new Promise((resolve) => { answer = resolve })
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-preview-oil_ready-email-en'))
    const drawer = await screen.findByTestId('notice-template-preview-flyout')
    expect(within(drawer).getByTestId('notice-preview')).toHaveAttribute('data-state', 'loading')
    expect(within(drawer).queryByTestId('notice-preview-html')).toBeNull()
    expect(calls.filter((call) => call.method === 'POST')).toEqual([{ method: 'POST', path: '/notification-templates/3/preview/', body: undefined }])
    answer(json({ subject: 'Your oil', body: 'Ready: 37.79 kg', warnings: [], html }))
    const frame = await within(drawer).findByTestId('notice-preview-html')
    expect(frame.tagName).toBe('IFRAME')
    expect(frame).toHaveAttribute('srcdoc', html)
    expect(frame).toHaveAttribute('sandbox', '')
    expect(frame).toHaveAccessibleName('Anteprima dell\'email')
    expect(within(drawer).getByTestId('notice-preview-subject')).toHaveTextContent('Oggetto: Your oil')
    expect(within(drawer).getByTestId('notice-preview-sample')).toHaveTextContent('Dati di esempio, non di un cliente reale.')
    expect(within(drawer).queryByTestId('notice-preview-bubble')).toBeNull()
    expect(screen.queryByTestId('notice-template-flyout')).toBeNull()
  })

  it('opens the editor from the preview', async () => {
    answers['POST /notification-templates/3/preview/'] = () => json({ subject: 'Your oil', body: 'Ready: 37.79 kg', warnings: [], html: '<p>Ready</p>' })
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-preview-oil_ready-email-en'))
    const drawer = await screen.findByTestId('notice-template-preview-flyout')
    await within(drawer).findByTestId('notice-preview-html')
    fireEvent.click(within(drawer).getByTestId('notice-template-preview-edit'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    expect(within(flyout).getByTestId('notice-template-subject')).toHaveValue('Your oil')
    expect(screen.queryByTestId('notice-template-preview-flyout')).toBeNull()
  })

  it('shows the placeholder host in the HTML of the sample link too', async () => {
    const link = 'http://localhost:5173/public/weighing?t=esempio'
    answers['POST /notification-templates/3/preview/'] = () => json({ subject: 'Your oil', body: `Status: ${link}`, warnings: [],
      html: `<p>Status: <a href="${link}">${link}</a></p>` })
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-preview-oil_ready-email-en'))
    const frame = await screen.findByTestId('notice-preview-html')
    const shown = 'https://[indirizzo pubblico]/public/weighing?t=esempio'
    expect(frame).toHaveAttribute('srcdoc', `<p>Status: <a href="${shown}">${shown}</a></p>`)
  })

  it('previews a row\'s SMS as a message bubble with its length and the preview\'s warnings, without a frame', async () => {
    const body = `Olio pronto: 37,79 kg. ${'x'.repeat(470)}`
    answers['POST /notification-templates/2/preview/'] = () => json({ subject: '', body, warnings: [{ code: 'sms_too_long', length: body.length }, { code: 'channel_disabled' }], html: null })
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-preview-oil_ready-sms-it'))
    const drawer = await screen.findByTestId('notice-template-preview-flyout')
    expect(await within(drawer).findByTestId('notice-preview-bubble')).toHaveTextContent(body)
    expect(within(drawer).getByTestId('notice-preview-body')).toHaveTextContent(body)
    expect(within(drawer).getByTestId('notice-preview-length')).toHaveTextContent('493 caratteri (avviso oltre 480)')
    expect(within(drawer).getByTestId('notice-sms-long')).toBeInTheDocument()
    expect(within(drawer).getByTestId('notice-channel-disabled')).toBeInTheDocument()
    expect(within(drawer).queryByTestId('notice-preview-html')).toBeNull()
    expect(within(drawer).queryByTestId('notice-preview-subject')).toBeNull()
    expect(drawer.querySelector('iframe')).toBeNull()
  })

  it('shows a failed preview as an error with a retry, and the preview once the retry succeeds', async () => {
    answers['POST /notification-templates/2/preview/'] = () => json({ detail: 'Servizio non disponibile.' }, 503)
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-preview-oil_ready-sms-it'))
    const drawer = await screen.findByTestId('notice-template-preview-flyout')
    await waitFor(() => expect(within(drawer).getByTestId('notice-preview')).toHaveAttribute('data-state', 'error'))
    expect(within(drawer).getByTestId('notice-preview')).toHaveTextContent('Anteprima non disponibile')
    expect(within(drawer).getByTestId('notice-preview')).toHaveTextContent('Servizio non disponibile.')
    expect(within(drawer).queryByTestId('notice-preview-bubble')).toBeNull()
    let answer
    answers['POST /notification-templates/2/preview/'] = () => new Promise((resolve) => { answer = resolve })
    fireEvent.click(within(drawer).getByTestId('notice-preview-retry'))
    // while the retry is pending, its skeleton: never the error of the attempt before
    expect(within(drawer).getByTestId('notice-preview')).toHaveAttribute('data-state', 'loading')
    expect(within(drawer).queryByText('Servizio non disponibile.')).toBeNull()
    answer(json({ subject: '', body: 'Olio pronto: 37,79 kg', warnings: [], html: null }))
    expect(await within(drawer).findByTestId('notice-preview-body')).toHaveTextContent('Olio pronto: 37,79 kg')
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(2)
  })

  it('stops the request of a preview closed before its answer', async () => {
    let signal
    answers['POST /notification-templates/2/preview/'] = (_body, init) => new Promise((_resolve, reject) => {
      signal = init.signal
      signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')))
    })
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-preview-oil_ready-sms-it'))
    const drawer = await screen.findByTestId('notice-template-preview-flyout')
    await waitFor(() => expect(signal).toBeDefined())
    expect(signal.aborted).toBe(false)
    fireEvent.click(within(drawer).getByTestId('notice-template-preview-close'))
    await waitFor(() => expect(screen.queryByTestId('notice-template-preview-flyout')).toBeNull())
    expect(signal.aborted).toBe(true)
  })

  it('previews the editor\'s email draft as its HTML, on the partita chosen', async () => {
    const html = '<!DOCTYPE html><html><body><p>Collect 37.79 kg</p></body></html>'
    answers['POST /notification-templates/3/preview/'] = () => json({ subject: 'Oil ready', body: 'Collect 37.79 kg', warnings: [], html })
    renderPage(ADMIN)
    fireEvent.click(await screen.findByTestId('notice-template-edit-oil_ready-email-en'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    const ticket = within(flyout).getByTestId('notice-preview-ticket')
    await waitFor(() => expect(within(ticket).getAllByRole('option')).toHaveLength(2))
    fireEvent.change(ticket, { target: { value: '41' } })
    fireEvent.change(within(flyout).getByTestId('notice-template-subject'), { target: { value: 'Oil ready' } })
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Collect {oil_kg} kg' } })
    fireEvent.click(within(flyout).getByTestId('notice-preview-run'))
    const frame = await within(flyout).findByTestId('notice-preview-html')
    expect(frame).toHaveAttribute('srcdoc', html)
    expect(frame).toHaveAttribute('sandbox', '')
    expect(within(flyout).getByTestId('notice-preview-subject')).toHaveTextContent('Oggetto: Oil ready')
    // a real partita's values: no "sample data" line
    expect(within(flyout).queryByTestId('notice-preview-sample')).toBeNull()
    expect(calls.find((call) => call.method === 'POST').body).toEqual({ subject: 'Oil ready', body: 'Collect {oil_kg} kg', ticket_id: 41 })
  })

  it('offers no new template to who cannot write them', async () => {
    renderPage({ role: 'office' })
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    expect(screen.queryByTestId('notice-template-new')).toBeNull()
  })

  it('says why there is no new template when every notice, channel and language has one', async () => {
    const every = Object.keys(PLACEHOLDERS_BY_EVENT).flatMap((event) => CHANNELS.flatMap((channel) => LANGUAGES.map((language) => ({ event, channel, language }))))
    answers['GET /notification-templates/'] = () => json(every.map((kind, index) => ({ ...SMS, id: 100 + index, ...kind })))
    renderPage(ADMIN)
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    const create = screen.getByTestId('notice-template-new')
    expect(create).toBeDisabled()
    // in words beside the button, so a tablet reads it too, and as the button's description
    const reason = screen.getByTestId('notice-template-new-reason')
    expect(reason).toHaveTextContent('Esiste già un modello per ogni avviso, canale e lingua.')
    expect(create).toHaveAccessibleDescription('Esiste già un modello per ogni avviso, canale e lingua.')
  })

  it('says nothing beside the new template while some combination has none', async () => {
    renderPage(ADMIN)
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    expect(screen.getByTestId('notice-template-new')).toBeEnabled()
    expect(screen.queryByTestId('notice-template-new-reason')).toBeNull()
  })
})

describe('NotificationTemplatesPage on a phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('titles each card with the event, the channel and the language', async () => {
    vi.stubGlobal('innerWidth', 412)
    renderPage(ADMIN)
    const sms = await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    expect(within(screen.getByTestId('data-table-cards')).getByTestId('notice-template-row-oil_ready-sms-it')).toBe(sms)
    expect(sms.querySelector('div')).toHaveTextContent(/^Olio pronto · SMS · Italiano/)
    expect(screen.getByTestId('notice-template-row-oil_ready-email-en').querySelector('div')).toHaveTextContent(/^Olio pronto · Email · Inglese/)
    // the three are in the title, not repeated as pairs under it
    expect(sms).not.toHaveTextContent('Canale')
  })
})
