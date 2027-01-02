import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UiProvider from '../../../ui/UiProvider'
import useCurrentUser from '../../../hooks/useCurrentUser'
import AppShell from '../../../components/AppShell'
import FullscreenLayout from '../../../components/FullscreenLayout'
import { resetInstallForTests } from '../../../pwa/install'
import { getNetworkState } from '../../../offline/network'
import { routeForPath } from '../../../routes'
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
// `news` is null (outside a release image), an HTML page when it is a text (a dev server's
// fallback), the answer of `news` when it is a function; POST /auth/seen-version/ answering
// `seenStatus`.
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
      if (typeof news === 'function') return news()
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

// The signed-in app as main.jsx mounts it: the shell for the staff pages (the TV board too), the
// full-screen layout for the forklift's key pad.
function SignedIn() {
  const { user, app } = useCurrentUser()
  const location = useLocation()
  if (!user) return null
  const shell = (
    <AppShell
      branding={{ mill_name: 'Frantoio', mill_logo_url: '' }}
      currentPage={routeForPath(location.pathname)?.id}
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
        <Route path="/public_queue" element={<p>tabellone</p>} />
      </Route>
      <Route element={<FullscreenLayout branding={{ mill_name: 'Frantoio', mill_logo_url: '' }} landingPath="/tablet_customers" user={user} onLogout={vi.fn()} />}>
        <Route path="/tablet_customers" element={<p>vista tablet</p>} />
      </Route>
    </Routes>
  )
}

// transitions: the dialog leaves as in a browser, still on the page while it fades out
function openApp(path = '/dashboard', { transitions = false } = {}) {
  return render(
    <UiProvider env={transitions ? undefined : 'test'}>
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

  it('shows a new user the latest versions up to the current one', async () => {
    serve({ app: { version: '0.6.1', seen_version: '' } })
    openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.6.1')
    fireEvent.click(screen.getByTestId('novita-banner-open'))
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['novita-version-0.6.1', 'novita-version-0.6.0', 'novita-version-0.5.4'])
  })

  it('shows a new user the latest news when the current version has none, named by the latest, and records the current one', async () => {
    const server = serve({ app: { version: '0.6.2', seen_version: '' } })
    openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.6.1')
    fireEvent.click(screen.getByTestId('novita-banner-open'))
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['novita-version-0.6.1', 'novita-version-0.6.0', 'novita-version-0.5.4'])
    fireEvent.click(screen.getByTestId('novita-dialog-close'))
    await waitFor(() => expect(server.posted).toEqual(['0.6.2']))
  })

  it('shows a new user at most the 5 latest versions', async () => {
    const versions = ['0.7.0', '0.6.5', '0.6.4', '0.6.3', '0.6.2', '0.6.1', '0.6.0'].map((version) => ({ version, date: '2027-01-02', items: [`Novità ${version}.`] }))
    serve({ app: { version: '0.7.0', seen_version: '' }, news: { versions } })
    openApp()
    await banner()
    fireEvent.click(screen.getByTestId('novita-banner-open'))
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['0.7.0', '0.6.5', '0.6.4', '0.6.3', '0.6.2'].map((version) => `novita-version-${version}`))
  })

  it('shows a new user nothing when no version up to the current one has news', async () => {
    const server = serve({ app: { version: '0.5.0', seen_version: '' } })
    openApp()
    await waitFor(() => expect(server.newsReads).toBe(1))
    await act(async () => {})
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    fireEvent.click(screen.getByTestId('shell-user-menu'))
    expect(screen.queryByTestId('shell-novita')).toBeNull()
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

  it('is never over the TV board the shell holds, while the menu keeps the news', async () => {
    const server = serve({ app: { version: '0.6.1', seen_version: '0.6.0' } })
    openApp('/public_queue')
    expect(await screen.findByText('tabellone')).toBeInTheDocument()
    fireEvent.click(await newsReadFromMenu())
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['novita-version-0.6.1', 'novita-version-0.6.0', 'novita-version-0.5.4'])
    expect(screen.queryByTestId('novita-banner')).toBeNull()
    expect(server.newsReads).toBe(1)
  })

  it('lists at most the five newest unseen versions from the banner', async () => {
    const versions = ['0.7.0', '0.6.3', '0.6.2', '0.6.1', '0.6.0', '0.5.2', '0.5.1'].map((version) => ({ version, date: '2027-01-02', items: [`Novità ${version}.`] }))
    serve({ app: { version: '0.7.0', seen_version: '0.5.0' }, news: { versions } })
    openApp()
    expect(await banner()).toHaveTextContent('Novità della versione 0.7.0')
    fireEvent.click(screen.getByTestId('novita-banner-open'))
    expect(versionsIn(screen.getByTestId('novita-dialog'))).toEqual(['0.7.0', '0.6.3', '0.6.2', '0.6.1', '0.6.0'].map((version) => `novita-version-${version}`))
  })

  it('keeps the first of a version given twice, and shows no date that is not a day', async () => {
    serve({
      app: { version: '0.6.1', seen_version: '0.5.0' },
      news: {
        versions: [
          { version: '0.6.1', date: 'ieri', items: ['La prima.'] },
          { version: '0.6.1', date: '2027-01-02', items: ['La seconda.'] },
          { version: '0.6.0', date: '2026-12-30T10:00:00', items: ['Con un orario.'] },
          { version: '0.5.4', date: '2026-12-20', items: ['Con la data.'] },
        ],
      },
    })
    openApp()
    fireEvent.click(within(await banner()).getByTestId('novita-banner-open'))
    const dialog = screen.getByTestId('novita-dialog')
    expect(versionsIn(dialog)).toEqual(['novita-version-0.6.1', 'novita-version-0.6.0', 'novita-version-0.5.4'])
    expect(within(dialog).getByTestId('novita-version-0.6.1')).toHaveTextContent('La prima.')
    expect(within(dialog).queryByText('La seconda.')).toBeNull()
    for (const version of ['0.6.1', '0.6.0']) expect(within(dialog).getByTestId(`novita-version-${version}`)).not.toHaveTextContent('Pubblicata')
    expect(within(dialog).getByTestId('novita-version-0.5.4')).toHaveTextContent('Pubblicata il 20 dicembre 2026')
  })

  it('reads the file once per page load, however many times the shell comes back', async () => {
    const server = serve({ user: FORKLIFT, app: { version: '0.6.1', seen_version: '0.6.0' } })
    openApp('/tablet_customers')
    fireEvent.click(await screen.findByTestId('fullscreen-nav-menu'))
    fireEvent.click(screen.getByTestId('fullscreen-nav-weighings'))
    expect(await banner()).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('app-sidebar')).getByTestId('shell-nav-item-tablet_customers'))
    expect(await screen.findByText('vista tablet')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('fullscreen-nav-menu'))
    fireEvent.click(screen.getByTestId('fullscreen-nav-weighings'))
    expect(await banner()).toBeInTheDocument()
    expect(server.newsReads).toBe(1)
  })

  it.each([
    ['a proxy page 503', () => new Response('<h1>503</h1>', { status: 503, headers: { 'Content-Type': 'text/html' } })],
    ['a network error', () => { throw new TypeError('Failed to fetch') }],
  ])('leaves the state of the network alone when the file fails with %s', async (_case, news) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const server = serve({ app: { version: '0.6.1', seen_version: '' }, news })
    openApp()
    await waitFor(() => expect(server.newsReads).toBe(1))
    await act(async () => {})
    expect(getNetworkState()).toMatchObject({ reachable: true, failureReason: null })
    expect(screen.queryByTestId('novita-banner')).toBeNull()
  })

  it('is a region named by its title, inside a polite live region that is there before it', async () => {
    let answer
    const server = serve({ app: { version: '0.6.1', seen_version: '0.6.0' }, news: () => new Promise((resolve) => { answer = resolve }) })
    openApp()
    await waitFor(() => expect(server.newsReads).toBe(1))
    const live = screen.getByTestId('novita-live')
    expect(live).toHaveAttribute('aria-live', 'polite')
    expect(live).toBeEmptyDOMElement()
    answer(json(NEWS))
    const shown = await banner()
    expect(screen.getByRole('region', { name: 'Novità della versione 0.6.1' })).toBe(shown)
    expect(shown.parentElement.closest('[aria-live="polite"]')).toBe(live)
  })

  it('gives the links of the menu and of the dialog the touch target', async () => {
    serve({ app: { version: '0.6.1', seen_version: '0.6.1' } })
    openApp()
    const item = await newsReadFromMenu()
    fireEvent.click(item)
    const all = within(screen.getByTestId('novita-dialog')).getByTestId('novita-dialog-all')
    for (const link of [item, all]) {
      expect(link.style.minHeight).toBe('var(--app-touch-target)')
      expect(link.style.display).toBe('inline-flex')
    }
  })

  describe('gives the focus back to the user menu when the opener is gone', () => {
    const menuButton = () => screen.getByTestId('shell-user-menu')

    it('after the dialog of the banner', async () => {
      serve({ app: { version: '0.6.1', seen_version: '0.6.0' } })
      openApp()
      fireEvent.click(within(await banner()).getByTestId('novita-banner-open'))
      fireEvent.click(within(screen.getByTestId('novita-dialog')).getByTestId('novita-dialog-x'))
      expect(screen.queryByTestId('novita-banner')).toBeNull()
      await waitFor(() => expect(menuButton()).toHaveFocus())
    })

    it('after the exit of the dialog, when the focus was still in it', async () => {
      serve({ app: { version: '0.6.1', seen_version: '0.6.0' } })
      openApp('/dashboard', { transitions: true })
      fireEvent.click(within(await banner()).getByTestId('novita-banner-open'))
      const close = await screen.findByTestId('novita-dialog-x')
      close.focus()
      fireEvent.click(close)
      await waitFor(() => expect(menuButton()).toHaveFocus())
      expect(screen.queryByTestId('novita-dialog')).toBeNull()
    })

    it('after the dialog of the menu', async () => {
      serve({ app: { version: '0.6.1', seen_version: '0.6.1' } })
      openApp()
      fireEvent.click(await newsReadFromMenu())
      expect(screen.queryByTestId('shell-novita')).toBeNull() // the menu closed
      fireEvent.click(within(screen.getByTestId('novita-dialog')).getByTestId('novita-dialog-close'))
      await waitFor(() => expect(menuButton()).toHaveFocus())
    })

    it('after «Chiudi» on the banner', async () => {
      serve({ app: { version: '0.6.1', seen_version: '0.6.0' } })
      openApp()
      const dismiss = within(await banner()).getByTestId('novita-banner-dismiss')
      dismiss.focus()
      fireEvent.click(dismiss)
      expect(screen.queryByTestId('novita-banner')).toBeNull()
      expect(menuButton()).toHaveFocus()
    })
  })
})
