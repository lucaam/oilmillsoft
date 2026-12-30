import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { beforeEach, describe, expect, it, vi } from 'vitest'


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
    return answer(body)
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
    answers['POST /notification-templates/'] = () => json({ detail: 'Esiste già un template per evento, canale e lingua.', code: 'template_exists' }, 400)
    renderPage(ADMIN)
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    fireEvent.click(screen.getByTestId('notice-template-new'))
    const flyout = await screen.findByTestId('notice-template-flyout')
    fireEvent.change(within(flyout).getByTestId('notice-template-body'), { target: { value: 'Olio pronto' } })
    fireEvent.click(within(flyout).getByTestId('notice-template-save'))
    expect(await within(flyout).findByTestId('notice-template-error')).toHaveTextContent('Esiste già un template')
  })

  it('offers no new template to who cannot write them', async () => {
    renderPage({ role: 'office' })
    await screen.findByTestId('notice-template-row-oil_ready-sms-it')
    expect(screen.queryByTestId('notice-template-new')).toBeNull()
  })
})
