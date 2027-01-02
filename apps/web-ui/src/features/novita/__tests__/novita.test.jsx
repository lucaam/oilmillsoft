import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UiProvider from '../../../ui/UiProvider'
import useCurrentUser from '../../../hooks/useCurrentUser'
import AppShell from '../../../components/AppShell'
import FullscreenLayout from '../../../components/FullscreenLayout'
import { resetInstallForTests } from '../../../pwa/install'
import { resetNewsForTests } from '../news'

vi.mock('../../../notifications/NotificationProvider', () => ({
  useNotificationContext: () => ({ addToast: vi.fn() }),
}))

const setWidth = (width) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
const initialWidth = window.innerWidth

const OFFICE = { id: 7, username: 'e2e.office', role: 'office', first_name: 'Olga', is_superuser: false, auto_close_fullscreen_views: false }
const FORKLIFT = { id: 9, username: 'e2e.forklift', role: 'forklift', first_name: 'Furio', is_superuser: false, auto_close_fullscreen_views: true }

// /novita.json as the release writes it: newest first, only the releases with news
const NEWS = {
  versions: [
    { version: '0.6.1', date: '2027-01-02', items: ['Nel menu utente si vede la versione del gestionale.'] },
    { version: '0.6.0', date: '2026-12-30', items: ['Le email degli avvisi dicono che serve il PIN della ricevuta.', 'La coda mostra il tempo di attesa.'] },
    { version: '0.5.4', date: '2026-12-20', items: ['Le pesate si correggono dalla lista.'] },
  ],
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

// The server at the boundary of fetch: /auth/state/ of `user` with `app`; /novita.json, a 404 when
// `news` is null (outside a release image) and an HTML page when it is a text (a dev server's
// fallback); POST /auth/seen-version/ answering `seenStatus`.
function serve({ user = OFFICE, app, news = NEWS, seenStatus = 204 }) {
  const server = { app: { commit: 'c45d1fd', ...app }, posted: [], newsReads: 0 }
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const { pathname } = new URL(url, window.location.origin)
    if (pathname === '/api/v1/auth/state/') {
      return json({ authenticated: true, has_users: true, oidc_enabled: false, oidc_allow_local_login: true, user, app: server.app })
    }
    if (pathname === '/novita.json') {
      server.newsReads += 1
      if (news === null) return new Response('Not Found', { status: 404, headers: { 'Content-Type': 'text/html' } })
      return typeof news === 'string' ? new Response(news, { status: 200, headers: { 'Content-Type': 'text/html' } }) : json(news)
    }
    if (pathname === '/api/v1/auth/seen-version/' && init.method === 'POST') {
      const { version } = JSON.parse(init.body)
      server.posted.push(version)
      if (seenStatus !== 204) return json({ detail: 'Errore del server.' }, seenStatus)
      server.app = { ...server.app, seen_version: version }
      return new Response(null, { status: 204 })
    }
    return json({ detail: 'Non trovato.' }, 404)
  }))
  return server
}

// The signed-in app as main.jsx mounts it: the shell for the staff pages, the full-screen layout
// for the forklift's key pad.
function SignedIn() {
  const { user, app } = useCurrentUser()
  if (!user) return null
  const shell = (
    <AppShell
      branding={{ mill_name: 'Frantoio', mill_logo_url: '' }}
      currentPage="dashboard"
      user={user}
      app={app}
      error=""
      openPanel={vi.fn()}
      unreadCount={0}
      handleLogout={vi.fn()}
      colorMode="light"
      toggleColorMode={vi.fn()}
      onLanguageChange={vi.fn()}
    />
  )
  return (
    <Routes>
      <Route element={shell}>
        <Route path="/dashboard" element={<p>pagina</p>} />
        <Route path="/weighings" element={<p>pesate</p>} />
      </Route>
      <Route element={<FullscreenLayout branding={{ mill_name: 'Frantoio', mill_logo_url: '' }} landingPath="/tablet_customers" user={user} onLogout={vi.fn()} />}>
        <Route path="/tablet_customers" element={<p>vista tablet</p>} />
      </Route>
    </Routes>
  )
}

function openApp(path = '/dashboard') {
  return render(
    <UiProvider env="test">
      <MemoryRouter initialEntries={[path]}>
        <SignedIn />
      </MemoryRouter>
    </UiProvider>,
  )
}

// A new page load: the news are read again, the user comes from the server again.
function reload(view, path) {
  view.unmount()
  resetNewsForTests()
  return openApp(path)
}

const banner = () => screen.findByTestId('novita-banner')

// The menu offers the news once the file is read: a shell with no banner has read it too.
async function newsReadFromMenu() {
  fireEvent.click(await screen.findByTestId('shell-user-menu'))
  return screen.findByTestId('shell-novita')
}

const versionsIn = (dialog) => within(dialog).queryAllByTestId(/^novita-version-/).map((node) => node.getAttribute('data-test-subj'))

beforeEach(() => setWidth(1440))

afterEach(() => {
  window.localStorage.clear()
  setWidth(initialWidth)
  resetInstallForTests()
})

describe('the news of the versions', () => {
  it('shows the releases after the seen one up to the app, and after «Chiudi» never again', async () => {
    const server = serve({ app: { version: '0.6.1', seen_version: '0.5.4' } })
    const view = openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.6.1')

    fireEvent.click(screen.getByTestId('novita-banner-open'))
    const dialog = screen.getByTestId('novita-dialog')
    expect(dialog).toHaveAttribute('role', 'dialog')
    expect(versionsIn(dialog)).toEqual(['novita-version-0.6.1', 'novita-version-0.6.0'])
    expect(within(dialog).getByText('Le email degli avvisi dicono che serve il PIN della ricevuta.')).toBeInTheDocument()
    expect(within(dialog).getByTestId('novita-version-0.6.0')).toHaveTextContent('Pubblicata il 30 dicembre 2026')
    expect(within(dialog).queryByText('Le pesate si correggono dalla lista.')).toBeNull()
    expect(within(dialog).getByTestId('novita-dialog-all')).toHaveAttribute('href', '/manuale/novita/')
    fireEvent.click(within(dialog).getByTestId('novita-dialog-close'))
    expect(screen.queryByTestId('novita-dialog')).toBeNull()
    await waitFor(() => expect(server.posted).toEqual(['0.6.1']))
    expect(screen.queryByTestId('novita-banner')).toBeNull()

    reload(view)
    await newsReadFromMenu()
    expect(server.newsReads).toBe(2)
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(server.posted).toEqual(['0.6.1'])
  })

  it('«Chiudi» on the banner records the app version, not the newest one with news', async () => {
    const server = serve({ app: { version: '0.6.2', seen_version: '0.5.4' } })
    openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.6.1')
    fireEvent.click(screen.getByTestId('novita-banner-dismiss'))
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    await waitFor(() => expect(server.posted).toEqual(['0.6.2']))
  })

  it('compares the versions as numbers: 0.10.0 is after 0.9.0', async () => {
    serve({
      app: { version: '0.10.0', seen_version: '0.9.0' },
      news: { versions: [{ version: '0.10.0', date: '2027-01-02', items: ['Dieci.'] }, { version: '0.9.0', date: '2026-12-01', items: ['Nove.'] }] },
    })
    openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.10.0')
    fireEvent.click(screen.getByTestId('novita-banner-open'))
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['novita-version-0.10.0'])
  })

  it('shows a new user only the current version, never the history', async () => {
    serve({ app: { version: '0.6.1', seen_version: '' } })
    openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.6.1')
    fireEvent.click(screen.getByTestId('novita-banner-open'))
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['novita-version-0.6.1'])
  })

  it('shows a new user nothing when the current version has no news of its own', async () => {
    const server = serve({ app: { version: '0.6.2', seen_version: '' } })
    openApp()
    await newsReadFromMenu()
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(server.posted).toEqual([])
  })

  it.each([
    ['is missing (404)', null],
    ['is the index.html of a dev server', '<!doctype html><div id="root"></div>'],
  ])('shows nothing and tells nothing when the file %s', async (_case, news) => {
    const warn = vi.spyOn(console, 'warn')
    const server = serve({ app: { version: '0.6.1', seen_version: '' }, news })
    openApp()
    await waitFor(() => expect(server.newsReads).toBe(1))
    await act(async () => {})
    expect(screen.getByText('pagina')).toBeInTheDocument()
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(warn).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    expect(screen.getByTestId('shell-app-version')).toBeInTheDocument()
    expect(screen.queryByTestId('shell-novita')).toBeNull()
    expect(server.posted).toEqual([])
  })

  it('shows the lines as text, never as HTML', async () => {
    serve({
      app: { version: '0.6.1', seen_version: '0.6.0' },
      news: { versions: [{ version: '0.6.1', date: '2027-01-02', items: ['Il <b>PIN</b> & la ricevuta <img src=x onerror=alert(1)>'] }] },
    })
    openApp()
    fireEvent.click(within(await banner()).getByTestId('novita-banner-open'))
    const dialog = screen.getByTestId('novita-dialog')
    expect(within(dialog).getByText('Il <b>PIN</b> & la ricevuta <img src=x onerror=alert(1)>')).toBeInTheDocument()
    expect(dialog.querySelector('b, img')).toBeNull()
  })

  it.each(['sviluppo', '0.0.1-dryrun', '0.06.1'])('never reads the news nor records a version for the build %s', async (version) => {
    const server = serve({ app: { version, seen_version: '' }, news: { versions: [{ version, date: '2027-01-02', items: ['Prova.'] }, ...NEWS.versions] } })
    openApp()
    fireEvent.click(await screen.findByTestId('shell-user-menu'))
    expect(await screen.findByTestId('shell-app-version')).toHaveTextContent(`Versione ${version} (c45d1fd)`)
    await act(async () => {})
    expect(screen.queryByTestId('shell-novita')).toBeNull()
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(server.newsReads).toBe(0)
    expect(server.posted).toEqual([])
  })

  it('hides the banner for the session when the server does not record the version, with no toast, and asks again next time', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = serve({ app: { version: '0.6.1', seen_version: '0.5.4' }, seenStatus: 500 })
    const view = openApp()
    fireEvent.click(within(await banner()).getByTestId('novita-banner-dismiss'))
    await waitFor(() => expect(server.posted).toEqual(['0.6.1']))
    await waitFor(() => expect(warn).toHaveBeenCalledWith('[novita] the seen version was not recorded', expect.anything()))
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()

    reload(view)
    fireEvent.click(within(await banner()).getByTestId('novita-banner-dismiss'))
    await waitFor(() => expect(server.posted).toEqual(['0.6.1', '0.6.1']))
  })

  it('reopens the latest news up to the app from the user menu once seen, at most five versions, recording nothing', async () => {
    const versions = ['0.7.0', '0.6.3', '0.6.2', '0.6.1', '0.6.0', '0.5.4', '0.5.3'].map((version) => ({ version, date: '2027-01-02', items: [`Novità ${version}.`] }))
    const server = serve({ app: { version: '0.6.3', seen_version: '0.6.3' }, news: { versions } })
    openApp()
    const item = await newsReadFromMenu()
    expect(item).toHaveTextContent('Novità')
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    fireEvent.click(item)
    expect(screen.queryByTestId('shell-logout')).toBeNull() // the menu closed
    const dialog = screen.getByTestId('novita-dialog')
    expect(versionsIn(dialog)).toEqual(['0.6.3', '0.6.2', '0.6.1', '0.6.0', '0.5.4'].map((version) => `novita-version-${version}`))
    fireEvent.click(within(dialog).getByTestId('novita-dialog-x'))
    expect(screen.queryByTestId('novita-dialog')).toBeNull()
    await act(async () => {})
    expect(server.posted).toEqual([])
  })

  it('is on the pages of the shell for the forklift driver too', async () => {
    serve({ user: FORKLIFT, app: { version: '0.6.1', seen_version: '0.6.0' } })
    openApp('/weighings')
    expect(await banner()).toHaveTextContent('Novità della versione 0.6.1')
    expect(screen.getByText('pesate')).toBeInTheDocument()
  })

  it('is never on the full-screen key pad', async () => {
    const server = serve({ user: FORKLIFT, app: { version: '0.6.1', seen_version: '0.6.0' } })
    openApp('/tablet_customers')
    expect(await screen.findByText('vista tablet')).toBeInTheDocument()
    await act(async () => {})
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(server.newsReads).toBe(0)
  })
})
