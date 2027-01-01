import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderUi } from '../../test/renderUi'
import { describe, expect, it, vi } from 'vitest'

import AdminPage from '../AdminPage'

const SETTINGS = {
  mill_name: 'Frantoio',
  mill_logo_url: '',
  oidc_enabled: true,
  oidc_provider_url: 'http://localhost:5556/dex',
  oidc_client_id: 'oilmill',
  oidc_client_secret_is_set: true,
  oidc_callback_url: '',
  oidc_login_redirect_url: '/',
  oidc_group_attribute: 'groups',
  oidc_scopes: 'openid email profile groups',
  oidc_role_map: { office: ['oilmill-office'] },
  oidc_default_role: 'viewer',
  oidc_allow_local_login: true,
  oidc_auto_create_users: true,
  sso_managed_by_env: true,
}

function mockApi() {
  const patches = []
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    if (init.method === 'PATCH') {
      patches.push(JSON.parse(init.body))
      return { ok: true, status: 200, json: async () => SETTINGS }
    }
    const body = url.endsWith('/app-settings/') ? SETTINGS : { transport_mode: 'tcp_listen' }
    return { ok: true, status: 200, json: async () => body }
  }))
  return patches
}

const renderPage = (user = { role: 'superuser', sso_available: true }) => renderUi(<AdminPage user={user} />, { route: '/administration' })

async function openSsoTab(user = { role: 'superuser', sso_available: true }) {
  renderPage(user)
  fireEvent.click(screen.getByTestId('admin-tab-sso'))
  await waitFor(() => expect(screen.getByTestId('admin-sso-default-role')).toHaveValue('viewer'))
}

describe('AdminPage SSO tab', () => {
  it('shows the new settings, keeps the secret write-only and says when the environment manages them', async () => {
    mockApi()
    await openSsoTab()

    expect(screen.getByTestId('sso-managed-by-env')).toHaveTextContent('OILMILL_OIDC_*')
    expect(screen.getByTestId('admin-sso-client-secret')).toHaveValue('') // never sent back
    expect(screen.getByTestId('admin-sso-role-map').value).toContain('oilmill-office')
    // the JSON in monospace, its label in the font of the other labels
    expect(screen.getByTestId('admin-sso-role-map').getAttribute('style')).toContain('font-family: var(--mantine-font-family-monospace)')
    expect(screen.getByText('Mappa gruppi → ruoli (JSON)').closest('.mantine-Textarea-root').getAttribute('style') ?? '').not.toMatch(/font-family/)
    // gone with the old flow: the role-sync button and the "link by email" policy
    expect(screen.queryByRole('button', { name: /sincronizza/i })).toBeNull()
    expect(screen.queryByRole('combobox', { name: /stessa email/i })).toBeNull()
    const options = [...screen.getByTestId('admin-sso-default-role').querySelectorAll('option')].map((option) => option.value)
    expect(options).toEqual(['', 'viewer', 'forklift', 'tablet', 'office']) // never admin or superuser
  })

  it('saves the default role and an untouched secret as empty (the stored one stays)', async () => {
    const patches = mockApi()
    await openSsoTab()

    fireEvent.change(screen.getByTestId('admin-sso-default-role'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('admin-sso-save'))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ oidc_default_role: '', oidc_client_secret: '', oidc_role_map: { office: ['oilmill-office'] } })
    expect(patches[0]).not.toHaveProperty('oidc_existing_user_policy')
  })

  it('locks the SSO switch while the installation keeps SSO off', async () => {
    mockApi()
    await openSsoTab({ role: 'superuser', sso_available: false })
    expect(screen.getByTestId('sso-unavailable')).toHaveTextContent('OILMILL_OIDC_ENABLED')
    expect(screen.getByTestId('admin-sso-enabled')).toBeDisabled()
  })
})

const SCALE = { transport_mode: 'tcp_listen', scale_host: '', scale_port: 9001, listen_host: '0.0.0.0', serial_port: '', baudrate: 9600, parity: 'N', data_bits: 8, stop_bits: '1', only_stable: true }

// The server by method and path, every request recorded; any other request fails the test.
function server(overrides = {}) {
  const calls = []
  const answers = {
    'GET /app-settings/': () => ({ ok: true, status: 200, json: async () => SETTINGS }),
    'GET /admin/scale-config/': () => ({ ok: true, status: 200, json: async () => SCALE }),
    'PATCH /app-settings/': () => ({ ok: true, status: 200, json: async () => ({ ...SETTINGS, mill_name: 'Frantoio Nuovo', mill_logo_url: '' }) }),
    'PATCH /admin/scale-config/': () => ({ ok: true, status: 200, json: async () => SCALE }),
    ...overrides,
  }
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/v1/, '')
    const method = init.method || 'GET'
    calls.push({ method, path, body: init.body })
    const answer = answers[`${method} ${path}`]
    if (!answer) throw new Error(`richiesta non prevista: ${method} ${path}`)
    return answer()
  }))
  return calls
}

describe('AdminPage', () => {
  it('is for the superuser only: anyone else sees the restriction and nothing is read', () => {
    const calls = server()
    renderPage({ role: 'admin' })
    expect(screen.queryByTestId('admin-tab-branding')).toBeNull()
    expect(screen.queryByTestId('admin-mill-name')).toBeNull()
    expect(calls).toEqual([])
  })

  it('saves the name of the mill as JSON and tells the shell to reload the branding', async () => {
    const calls = server()
    const refreshed = vi.fn()
    window.addEventListener('oilmill:refresh-branding', refreshed)
    try {
      renderPage()
      // the fields come with the stored values
      const name = await screen.findByTestId('admin-mill-name')
      await waitFor(() => expect(name).toHaveValue('Frantoio'))
      fireEvent.change(name, { target: { value: 'Frantoio Nuovo' } })
      fireEvent.click(screen.getByTestId('admin-branding-save'))
      await waitFor(() => expect(refreshed).toHaveBeenCalledTimes(1))
      const patch = calls.find((call) => call.method === 'PATCH')
      expect(patch.path).toBe('/app-settings/')
      expect(JSON.parse(patch.body)).toEqual({ mill_name: 'Frantoio Nuovo' })
    } finally {
      window.removeEventListener('oilmill:refresh-branding', refreshed)
    }
  })

  it('sends a new logo as a file, with the name', async () => {
    const calls = server()
    renderPage()
    expect(await screen.findByTestId('admin-mill-name')).toHaveValue('Frantoio')
    const logo = new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' })
    fireEvent.change(screen.getByTestId('admin-mill-logo'), { target: { files: [logo] } })
    fireEvent.click(screen.getByTestId('admin-branding-save'))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    const body = calls.find((call) => call.method === 'PATCH').body
    expect(body).toBeInstanceOf(FormData)
    expect(body.get('mill_name')).toBe('Frantoio')
    expect(body.get('mill_logo')).toBe(logo)
  })

  it('saves the scale with its numbers as numbers', async () => {
    const calls = server()
    renderPage()
    fireEvent.click(screen.getByTestId('admin-tab-scale'))
    const port = await screen.findByTestId('admin-scale-port')
    await waitFor(() => expect(port.value).toBe('9001'))
    fireEvent.change(port, { target: { value: '9123' } })
    fireEvent.click(screen.getByTestId('admin-scale-save'))
    await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true))
    const patch = calls.find((call) => call.method === 'PATCH')
    expect(patch.path).toBe('/admin/scale-config/')
    expect(JSON.parse(patch.body)).toEqual({ ...SCALE, scale_port: 9123 })
  })

  it('offers no save of the branding without the settings, and reads them again from the retry', async () => {
    let failing = true
    const calls = server({
      'GET /app-settings/': () => (failing
        ? { ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }
        : { ok: true, status: 200, json: async () => SETTINGS }),
    })
    renderPage()
    expect(await screen.findByTestId('admin-load-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('admin-mill-name')).toBeNull()
    expect(screen.queryByTestId('admin-branding-save')).toBeNull()
    failing = false
    const retry = screen.getByTestId('admin-load-error-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect(await screen.findByTestId('admin-mill-name')).toHaveValue('Frantoio')
    expect(screen.queryByTestId('admin-load-error')).toBeNull()
    expect(calls.filter((call) => call.method === 'GET' && call.path === '/app-settings/')).toHaveLength(2)
    expect(calls.filter((call) => call.method === 'PATCH')).toEqual([])
  })

  it.each([
    ['sso', 'admin-sso-save', 'admin-sso-provider-url', 'http://localhost:5556/dex'],
    ['notifications', 'admin-notifications-save', 'admin-smtp-host', 'smtp.frantoio.it'],
  ])('offers no save on the %s tab without the settings, and its form comes back with the retry', async (tab, save, field, value) => {
    let failing = true
    const calls = server({
      'GET /app-settings/': () => (failing
        ? { ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }
        : { ok: true, status: 200, json: async () => ({ ...SETTINGS, notification_smtp_host: 'smtp.frantoio.it' }) }),
    })
    renderPage()
    fireEvent.click(screen.getByTestId(`admin-tab-${tab}`))
    expect(await screen.findByTestId('admin-load-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId(save)).toBeNull()
    expect(screen.queryByTestId(field)).toBeNull()
    failing = false
    fireEvent.click(screen.getByTestId('admin-load-error-retry'))
    expect(await screen.findByTestId(field)).toHaveValue(value)
    expect(screen.getByTestId(save)).toBeEnabled()
    expect(screen.queryByTestId('admin-load-error')).toBeNull()
    expect(calls.filter((call) => call.method === 'PATCH')).toEqual([])
  })

  it('offers no save of the SSO or of the notices while the settings are on their way', async () => {
    let answer = null
    server({ 'GET /app-settings/': () => new Promise((resolve) => { answer = resolve }) })
    renderPage()
    await waitFor(() => expect(answer).not.toBeNull())
    fireEvent.click(screen.getByTestId('admin-tab-sso'))
    expect(screen.queryByTestId('admin-sso-save')).toBeNull()
    fireEvent.click(screen.getByTestId('admin-tab-notifications'))
    expect(screen.queryByTestId('admin-notifications-save')).toBeNull()
    expect(screen.getByTestId('admin-settings-loading')).toBeInTheDocument()
    answer({ ok: true, status: 200, json: async () => SETTINGS })
    expect(await screen.findByTestId('admin-notifications-save')).toBeEnabled()
    expect(screen.queryByTestId('admin-settings-loading')).toBeNull()
  })

  it('offers no save of the scale without its configuration, and its form comes back with the retry', async () => {
    let failing = true
    const calls = server({
      'GET /admin/scale-config/': () => (failing
        ? { ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }
        : { ok: true, status: 200, json: async () => ({ ...SCALE, scale_port: 9123 }) }),
    })
    renderPage()
    fireEvent.click(screen.getByTestId('admin-tab-scale'))
    expect(await screen.findByTestId('admin-scale-error')).toHaveTextContent('Servizio non disponibile.')
    expect(screen.queryByTestId('admin-scale-save')).toBeNull()
    expect(screen.queryByTestId('admin-scale-port')).toBeNull()
    failing = false
    const retry = screen.getByTestId('admin-scale-error-retry')
    expect(retry).toHaveAccessibleName('Riprova')
    fireEvent.click(retry)
    expect((await screen.findByTestId('admin-scale-port')).value).toBe('9123')
    expect(screen.getByTestId('admin-scale-save')).toBeEnabled()
    expect(screen.queryByTestId('admin-scale-error')).toBeNull()
    expect(calls.filter((call) => call.method === 'GET' && call.path === '/admin/scale-config/')).toHaveLength(2)
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('offers no save of the scale while its configuration is on its way', async () => {
    let answer = null
    const calls = server({ 'GET /admin/scale-config/': () => new Promise((resolve) => { answer = resolve }) })
    renderPage()
    await waitFor(() => expect(answer).not.toBeNull())
    fireEvent.click(screen.getByTestId('admin-tab-scale'))
    expect(screen.queryByTestId('admin-scale-save')).toBeNull()
    expect(screen.queryByTestId('admin-scale-port')).toBeNull()
    expect(screen.getByTestId('admin-scale-loading')).toBeInTheDocument()
    answer({ ok: true, status: 200, json: async () => SCALE })
    expect(await screen.findByTestId('admin-scale-save')).toBeEnabled()
    expect(screen.getByTestId('admin-scale-port').value).toBe('9001')
    expect(screen.queryByTestId('admin-scale-loading')).toBeNull()
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([])
  })

  it('shows a failed read of the settings', async () => {
    server({ 'GET /app-settings/': () => ({ ok: false, status: 503, json: async () => ({ detail: 'Servizio non disponibile.' }) }) })
    renderPage()
    expect(await screen.findByText(/Servizio non disponibile/)).toBeInTheDocument()
  })

  it('names the branding tab «Marchio» and keeps the port as wide as a port', async () => {
    server()
    renderPage()
    expect(screen.getByTestId('admin-tab-branding')).toHaveTextContent(/^Marchio$/)
    fireEvent.click(screen.getByTestId('admin-tab-scale'))
    const port = await screen.findByTestId('admin-scale-port')
    expect(port.closest('.mantine-InputWrapper-root').style.maxWidth).toContain('20rem')
  })
})

