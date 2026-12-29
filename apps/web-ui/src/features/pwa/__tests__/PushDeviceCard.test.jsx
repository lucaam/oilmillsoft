import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderUi } from '../../../test/renderUi'
import PushDeviceCard from '../PushDeviceCard'
import { ENABLED, ENDPOINT, IPHONE, KEY, json, pushBrowser, server } from './pushBrowser'

const status = () => screen.findByTestId('pwa-push-status')

describe('PushDeviceCard', () => {
  it.each([
    ['insecure', { secure: false }, 'Servono il collegamento sicuro (HTTPS).'],
    ['ios_not_installed', { userAgent: IPHONE, apis: false }, 'Aggiungi OilMill alla schermata Home e riaprila da lì.'],
    ['unsupported', { apis: false }, 'Questo browser non riceve notifiche push.'],
  ])('explains %s without asking the server', async (reason, setup, text) => {
    pushBrowser(setup)
    const fetchMock = server()
    renderUi(<PushDeviceCard />)
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', reason))
    expect(await status()).toHaveTextContent(text)
    expect(screen.queryByTestId('pwa-push-enable')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ['server_disabled', {}, { public_key: '', enabled: false }, 'Le notifiche push non sono attive sul server.'],
    ['denied', { permission: 'denied' }, { public_key: KEY, enabled: true }, 'Bloccate nel browser: consentile nelle impostazioni del sito.'],
  ])('explains %s', async (reason, setup, config, text) => {
    pushBrowser(setup)
    server({ 'GET /notifications/push/': () => json(config) })
    renderUi(<PushDeviceCard />)
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', reason))
    expect(await status()).toHaveTextContent(text)
    expect(screen.queryByTestId('pwa-push-enable')).toBeNull()
  })

  describe('on a first visit, while the service worker fetches the app', () => {
    afterEach(() => vi.useRealTimers())

    it('waits for the worker instead of calling the browser unsupported', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      const registration = pushBrowser({ worker: 'installing' })
      server(ENABLED)
      renderUi(<PushDeviceCard />)
      await vi.advanceTimersByTimeAsync(6000)
      expect(await status()).toHaveAttribute('data-state', 'loading')
      registration.activate()
      await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'off'))
      expect(screen.getByTestId('pwa-push-enable')).toBeInTheDocument()
    })

    it('calls it unsupported when no worker was registered', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true })
      pushBrowser({ worker: 'none' })
      server(ENABLED)
      renderUi(<PushDeviceCard />)
      await vi.advanceTimersByTimeAsync(6000)
      await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'unsupported'))
    })
  })

  it('turns push on: permission, subscription, saved on the server', async () => {
    const registration = pushBrowser()
    const saved = []
    server({ ...ENABLED, 'POST /notifications/push/': (body) => { saved.push(body); return json({ subscribed: true }) } })
    renderUi(<PushDeviceCard />)
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'off'))
    fireEvent.click(screen.getByTestId('pwa-push-enable'))
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'on'))
    expect(window.Notification.requestPermission).toHaveBeenCalledTimes(1)
    expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1)
    expect(saved).toEqual([{ subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } } }])
    expect(await screen.findByText('Notifiche attive su questo dispositivo')).toBeInTheDocument()
  })

  it('stays off and says why when the server refuses the endpoint', async () => {
    pushBrowser()
    server({ ...ENABLED, 'POST /notifications/push/': () => json({ detail: 'Endpoint non ammesso.', code: 'push_endpoint_not_allowed' }, 400) })
    renderUi(<PushDeviceCard />)
    fireEvent.click(await screen.findByTestId('pwa-push-enable'))
    expect(await screen.findByTestId('pwa-push-error')).toHaveTextContent('Il servizio push di questo browser non è tra quelli ammessi dal server.')
    expect(await status()).toHaveAttribute('data-state', 'off')
  })

  it.each([
    ['push_subscription_conflict', 409, { detail: "L'endpoint è di un altro utente.", code: 'push_subscription_conflict' }, 'Questo dispositivo è registrato da un altro utente: attiva di nuovo le notifiche.'],
    ['throttled', 429, { detail: 'Request was throttled.' }, 'Troppe richieste ravvicinate. Riprova tra un minuto.'],
  ])('stays off and explains a refused subscription (%s), the browser subscription undone', async (_reason, httpStatus, body, text) => {
    const registration = pushBrowser()
    server({ ...ENABLED, 'POST /notifications/push/': () => json(body, httpStatus) })
    renderUi(<PushDeviceCard />)
    fireEvent.click(await screen.findByTestId('pwa-push-enable'))
    expect(await screen.findByTestId('pwa-push-error')).toHaveTextContent(text)
    expect(await status()).toHaveAttribute('data-state', 'off')
    expect(registration.pushManager.subscribe).toHaveBeenCalledTimes(1)
    expect(registration.current).toBeNull()
  })

  it('sends a test and turns push off', async () => {
    const registration = pushBrowser({ permission: 'granted', subscribed: true })
    const fetchMock = server({
      ...ENABLED,
      'POST /notifications/push/test/': () => json({ sent: 1, failed: 0 }),
      'DELETE /notifications/push/': () => ({ ok: true, status: 204, headers: new Headers(), json: async () => null }),
    })
    renderUi(<PushDeviceCard />)
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'on'))
    fireEvent.click(screen.getByTestId('pwa-push-test'))
    expect(await screen.findByText('Notifica di prova inviata')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('pwa-push-disable'))
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'off'))
    expect(registration.current).toBeNull()
    const bodies = fetchMock.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET').map(([, init]) => [init.method, JSON.parse(init.body)])
    expect(bodies).toEqual([['POST', { endpoint: ENDPOINT }], ['DELETE', { endpoint: ENDPOINT }]])
  })

  it('tells a throttled test apart', async () => {
    pushBrowser({ permission: 'granted', subscribed: true })
    server({ ...ENABLED, 'POST /notifications/push/test/': () => json({ detail: 'Request was throttled.' }, 429) })
    renderUi(<PushDeviceCard />)
    fireEvent.click(await screen.findByTestId('pwa-push-test'))
    const toast = await screen.findByText('Troppe richieste ravvicinate. Riprova tra un minuto.')
    expect(toast.closest('[data-test-subj="toast"]')).toHaveAttribute('data-toast-color', 'red')
  })

  it('says how long to wait after a throttled test, from Retry-After', async () => {
    pushBrowser({ permission: 'granted', subscribed: true })
    server({ ...ENABLED, 'POST /notifications/push/test/': () => ({ ...json({ detail: 'Troppe richieste: riprova tra 8 secondi.', code: 'throttled' }, 429), headers: new Headers({ 'Retry-After': '8' }) }) })
    renderUi(<PushDeviceCard />)
    fireEvent.click(await screen.findByTestId('pwa-push-test'))
    const toast = await screen.findByText('Troppe richieste: riprova tra 8 secondi.')
    expect(toast.closest('[data-test-subj="toast"]')).toHaveAttribute('data-toast-color', 'red')
  })

  it('shows a failed load with a retry, never as "off"', async () => {
    pushBrowser()
    const fetchMock = server({ 'GET /notifications/push/': () => json({ detail: 'Errore del server.' }, 500) })
    renderUi(<PushDeviceCard />)
    expect(await screen.findByTestId('pwa-push-load-error')).toBeInTheDocument()
    expect(screen.queryByTestId('pwa-push-status')).toBeNull()
    fetchMock.mockImplementation(async () => json({ public_key: KEY, enabled: true }))
    fireEvent.click(screen.getByTestId('pwa-push-load-error-retry'))
    await waitFor(async () => expect(await status()).toHaveAttribute('data-state', 'off'))
  })
})
