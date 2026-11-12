import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EuiProvider } from '@elastic/eui'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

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

async function openSsoTab(user = { role: 'superuser', sso_available: true }) {
  render(<EuiProvider colorMode="light"><AdminPage user={user} /></EuiProvider>)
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
    // gone with the old flow: the role-sync button and the "link by email" policy
    expect(screen.queryByTestId('admin-sso-sync')).not.toBeInTheDocument()
    expect(screen.queryByTestId('admin-sso-existing-user')).not.toBeInTheDocument()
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
