import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { EuiProvider } from '@elastic/eui'
import { Box, Center, Loader } from '@mantine/core'
import '@elastic/charts/dist/theme_only_light.css'
import '@fontsource-variable/inter'
import { oilmillEuiThemeOverrides } from './theme/oilmillEuiTheme'
import UiProvider from './ui/UiProvider'
import EmptyState from './ui/EmptyState'
import useBranding from './hooks/useBranding'
import useCurrentUser from './hooks/useCurrentUser'
import useNotifications from './hooks/useNotifications'
import AppShell from './components/AppShell'
import ErrorBoundary from './components/ErrorBoundary'
import RootErrorBoundary from './components/RootErrorBoundary'
import { readColorMode, saveColorMode } from './lib/uiPreferences'
import FullscreenLayout from './components/FullscreenLayout'
import { ConnectivityProvider } from './offline/ConnectivityProvider'
import { afterLogout, beforeLogout } from './offline/logoutGuard'
import undoStore from './lib/undoStore'
import LoginPage from './pages/LoginPage'
import PublicQueueViewPage from './pages/PublicQueueViewPage'
import PublicWeighingPage from './pages/PublicWeighingPage'
import PublicPartitaPage from './pages/PublicPartitaPage'
import PublicUnlockPage from './pages/PublicUnlockPage'
import SSOLinkConfirmPage from './pages/SSOLinkConfirmPage'
import PublicBookingManagePage from './features/booking/PublicBookingManagePage'
import PublicBookingPage from './features/booking/PublicBookingPage'
import { ROUTES, canAccess, landingPathFor, pathFor, routeForPath } from './routes'
import { apiFetch } from './lib/api'
import { NotificationProvider } from './notifications/NotificationProvider'
import { captureInstallPrompt } from './pwa/install'
import { captureLaunchNotification } from './pwa/launch'
import { unsubscribePush } from './pwa/push'
import { registerPwa } from './pwa/register'
import { useTranslation } from 'react-i18next'
import { chooseLanguage } from './i18n'

function resolveFullscreenViews(user) {
  if (typeof user?.auto_close_fullscreen_views === 'boolean') return user.auto_close_fullscreen_views
  return !['superuser', 'admin', 'office'].includes(user?.role)
}

// Old links (bookmarks, backend redirects, e2e) use `#/page`; map them to real paths.
function LegacyHashRedirect() {
  const navigate = useNavigate()
  useEffect(() => {
    const redirect = () => {
      const legacy = window.location.hash.match(/^#\/?(.+)$/)
      if (!legacy) return
      const [id, query = ''] = legacy[1].split('?')
      const path = id.startsWith('public/') || id === 'confirm-oidc-link' ? `/${id}` : pathFor(id)
      navigate(`${path}${query ? `?${query}` : ''}`, { replace: true })
    }
    redirect()
    window.addEventListener('hashchange', redirect)
    return () => window.removeEventListener('hashchange', redirect)
  }, [navigate])
  return null
}

function PageLoading() {
  return <Center mih="100vh" data-test-subj="app-loading"><Loader /></Center>
}

function PublicLayout({ children }) {
  return <Box component="main" mih="100vh" style={{ background: 'var(--app-page)' }}>{children}</Box>
}

function AccessDenied() {
  const { t } = useTranslation()
  return <EmptyState title={t('unauthorized_title')} description={t('access_denied')} data-test-subj="access-denied" />
}

// A failing logout guard never blocks a logout.
async function runLogoutGuard(hook, user) {
  try {
    return await hook({ user })
  } catch (guardError) {
    console.error(guardError)
    return true
  }
}

function App({ user, hasUsers, loading, error, refreshUser, oidcEnabled, oidcAllowLocalLogin, colorMode, toggleColorMode, branding }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { unreadCount, openPanel, focusTarget } = useNotifications()
  const [pageRefreshKey, setPageRefreshKey] = useState(0)

  // Only when the target changes: re-running on every navigation would send the user back to
  // the target's page while it is still set (the page clears it after highlighting).
  useEffect(() => {
    if (!focusTarget?.page) return
    const target = pathFor(focusTarget.page)
    if (target !== location.pathname) navigate(target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTarget?.page])

  useEffect(() => {
    const onRefreshCurrentPage = () => setPageRefreshKey((value) => value + 1)
    window.addEventListener('oilmill:refresh-current-page', onRefreshCurrentPage)
    return () => window.removeEventListener('oilmill:refresh-current-page', onRefreshCurrentPage)
  }, [])

  if (loading) return <PageLoading />

  if (!user) {
    return (
      <Routes>
        <Route path="/public_queue" element={<PublicLayout><PublicQueueViewPage /></PublicLayout>} />
        <Route path="*" element={<LoginPage branding={branding} hasUsers={hasUsers} onAuthSuccess={refreshUser} oidcEnabled={oidcEnabled} oidcAllowLocalLogin={oidcAllowLocalLogin} />} />
      </Routes>
    )
  }

  const handleLogout = async () => {
    // false: the user chose to stay (operations not sent yet would be lost)
    if ((await runLogoutGuard(beforeLogout, user)) === false) return
    await unsubscribePush()
    try {
      const data = await apiFetch('/auth/logout/', { method: 'POST' })
      // the session is over: this user's offline data goes too
      await runLogoutGuard(afterLogout, user)
      if (data?.redirect) {
        window.location.href = data.redirect
        return
      }
    } catch (logoutError) {
      console.error(logoutError)
    }
    await refreshUser()
    navigate('/', { replace: true })
  }

  const landingPath = landingPathFor(user.role)
  const fullscreenViews = resolveFullscreenViews(user)
  const currentRoute = routeForPath(location.pathname)

  const renderRoute = (route) => {
    if (!canAccess(route, user.role, user)) {
      return route.redirectIfDenied ? <Navigate to={landingPath} replace /> : <AccessDenied />
    }
    const { Component } = route
    return <Component key={`${route.id}:${pageRefreshKey}`} user={user} refreshUser={refreshUser} />
  }

  return (
    <Routes>
      <Route
        element={(
          <AppShell
            branding={branding}
            currentPage={currentRoute?.id}
            user={user}
            error={error}
            openPanel={openPanel}
            unreadCount={unreadCount}
            handleLogout={handleLogout}
            colorMode={colorMode}
            toggleColorMode={toggleColorMode}
            onLanguageChange={chooseLanguage}
          />
        )}
      >
        {ROUTES.filter((route) => !(route.fullscreen && fullscreenViews)).map((route) => (
          <Route key={route.id} path={route.path} element={renderRoute(route)} />
        ))}
      </Route>
      <Route element={<FullscreenLayout branding={branding} landingPath={landingPath} user={user} onLogout={handleLogout} />}>
        {ROUTES.filter((route) => route.fullscreen && fullscreenViews).map((route) => (
          <Route key={route.id} path={route.path} element={renderRoute(route)} />
        ))}
      </Route>
      <Route path="*" element={<Navigate to={landingPath} replace />} />
    </Routes>
  )
}

function AppRoot() {
  const { user, hasUsers, loading, error, refreshUser, oidcEnabled, oidcAllowLocalLogin } = useCurrentUser()
  const branding = useBranding()
  // only 'light' or 'dark': an unknown saved value made EuiProvider throw and the page stayed white
  const [colorMode, setColorMode] = useState(() => readColorMode())

  useEffect(() => {
    saveColorMode(colorMode)
  }, [colorMode])

  // A pending undo belongs to the user who performed the action.
  useEffect(() => {
    if (!loading) undoStore.bindUser(user?.username ?? null)
  }, [loading, user?.username])

  // The realtime channel closed because the session is gone (logout elsewhere, account
  // disabled): re-read the auth state so the UI shows the login page.
  useEffect(() => {
    const onAuthLost = () => refreshUser()
    window.addEventListener('oilmill:auth-lost', onAuthLost)
    return () => window.removeEventListener('oilmill:auth-lost', onAuthLost)
  }, [refreshUser])

  const toggleColorMode = () => setColorMode((mode) => (mode === 'dark' ? 'light' : 'dark'))

  return (
    // the root boundary catches what the providers throw (never a white page)
    <RootErrorBoundary>
    <UiProvider brandColors={branding.brand_colors} colorScheme={colorMode}>
    <EuiProvider colorMode={colorMode} modify={oilmillEuiThemeOverrides}>
      <ErrorBoundary>
      <BrowserRouter>
        <LegacyHashRedirect />
        <ConnectivityProvider user={user} refreshUser={refreshUser}>
        <NotificationProvider user={user} enabled={Boolean(user)}>
          <Routes>
            <Route path="/public/unlock" element={<PublicLayout><PublicUnlockPage /></PublicLayout>} />
            <Route path="/public/weighing" element={<PublicLayout><PublicWeighingPage /></PublicLayout>} />
            {/* the QR of the public TV: the partita, never a receipt */}
            <Route path="/public/partita" element={<PublicLayout><PublicPartitaPage /></PublicLayout>} />
            {/* the online booking, without login (the server answers booking_disabled while it is off) */}
            <Route path="/public/booking" element={<PublicLayout><PublicBookingPage /></PublicLayout>} />
            <Route path="/public/booking/manage" element={<PublicLayout><PublicBookingManagePage /></PublicLayout>} />
            <Route path="/confirm-oidc-link" element={<SSOLinkConfirmPage onAuthSuccess={refreshUser} />} />
            <Route
              path="*"
              element={(
                <App
                  user={user}
                  hasUsers={hasUsers}
                  loading={loading}
                  error={error}
                  refreshUser={refreshUser}
                  oidcEnabled={oidcEnabled}
                  oidcAllowLocalLogin={oidcAllowLocalLogin}
                  colorMode={colorMode}
                  toggleColorMode={toggleColorMode}
                  branding={branding}
                />
              )}
            />
          </Routes>
        </NotificationProvider>
        </ConnectivityProvider>
      </BrowserRouter>
      </ErrorBoundary>
    </EuiProvider>
    </UiProvider>
    </RootErrorBoundary>
  )
}

// before React: the install prompt fires once and early, and the router would drop the query
// of a window opened by a notification
captureInstallPrompt()
captureLaunchNotification()
createRoot(document.getElementById('root')).render(<AppRoot />)

registerPwa()
