import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiContextMenuItem,
  EuiContextMenuPanel,
  EuiEmptyPrompt,
  EuiHeader,
  EuiHeaderSection,
  EuiHeaderSectionItem,
  EuiHeaderLogo,
  EuiLoadingLogo,
  EuiPageTemplate,
  EuiPopover,
  EuiProvider,
} from '@elastic/eui'
import '@elastic/charts/dist/theme_only_light.css'
import '@fontsource-variable/inter'
import { oilmillEuiThemeOverrides } from './theme/oilmillEuiTheme'
import useCurrentUser from './hooks/useCurrentUser'
import useNotifications from './hooks/useNotifications'
import AppShell from './components/AppShell'
import ErrorBoundary from './components/ErrorBoundary'
import undoStore from './lib/undoStore'
import LoginPage from './pages/LoginPage'
import PublicQueueViewPage from './pages/PublicQueueViewPage'
import PublicWeighingPage from './pages/PublicWeighingPage'
import PublicUnlockPage from './pages/PublicUnlockPage'
import SSOLinkConfirmPage from './pages/SSOLinkConfirmPage'
import { ROUTES, canAccess, landingPathFor, pathFor, routeForPath } from './routes'
import { getApiConfig, getJsonHeaders } from './config'
import { NotificationProvider } from './notifications/NotificationProvider'
import { registerServiceWorker } from './serviceWorkerRegistration'
import './i18n'
import { useTranslation } from 'react-i18next'
import i18n from './i18n'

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
  return (
    <EuiPageTemplate minHeight="100vh">
      <EuiPageTemplate.EmptyPrompt icon={<EuiLoadingLogo logo="logoElastic" size="xl" />} />
    </EuiPageTemplate>
  )
}

function PublicLayout({ children }) {
  return (
    <EuiPageTemplate panelled={false} minHeight="100vh" restrictWidth={false}>
      {children}
    </EuiPageTemplate>
  )
}

function AccessDenied() {
  const { t } = useTranslation()
  return (
    <EuiPageTemplate.EmptyPrompt
      iconType="lock"
      color="subdued"
      title={<h2>{t('unauthorized_title')}</h2>}
      body={<p>{t('access_denied')}</p>}
    />
  )
}

// Fullscreen views (tablet, forklift, TV) still need a way to reach the other pages the
// role can use and to log out: without it a forklift driver was trapped on the tablet view.
function FullscreenLayout({ branding, landingPath, user, onLogout }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const route = routeForPath(location.pathname)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuItems = ROUTES
    .filter((item) => canAccess(item, user?.role, user) && item.path !== location.pathname)
    .map((item) => (
      <EuiContextMenuItem
        key={item.id}
        icon={item.icon}
        data-test-subj={`fullscreen-nav-${item.id}`}
        onClick={() => { setMenuOpen(false); navigate(item.path) }}
      >
        {t(`nav.${item.id}`)}
      </EuiContextMenuItem>
    ))

  return (
    <>
      <EuiHeader position="fixed">
        <EuiHeaderSection side="left">
          <EuiHeaderSectionItem>
            <EuiHeaderLogo iconType={branding.mill_logo_url || 'logoElastic'}>
              {route ? t(`nav.${route.id}`) : branding.mill_name}
            </EuiHeaderLogo>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
        <EuiHeaderSection side="right">
          <EuiHeaderSectionItem>
            <EuiButtonEmpty size="s" iconType="chevronSingleLeft" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(landingPath))}>
              {t('common.back')}
            </EuiButtonEmpty>
          </EuiHeaderSectionItem>
          <EuiHeaderSectionItem>
            <EuiButton size="s" iconType="home" onClick={() => navigate(landingPath)}>{t('common.home')}</EuiButton>
          </EuiHeaderSectionItem>
          {menuItems.length > 0 && (
            <EuiHeaderSectionItem>
              <EuiPopover
                button={(
                  <EuiButtonEmpty size="s" iconType="menu" data-test-subj="fullscreen-nav-menu" onClick={() => setMenuOpen((open) => !open)}>
                    {t('common.menu')}
                  </EuiButtonEmpty>
                )}
                isOpen={menuOpen}
                closePopover={() => setMenuOpen(false)}
                panelPaddingSize="none"
                anchorPosition="downRight"
                aria-label={t('common.navigation')}
              >
                <EuiContextMenuPanel size="m" items={menuItems} />
              </EuiPopover>
            </EuiHeaderSectionItem>
          )}
          <EuiHeaderSectionItem>
            <EuiButtonEmpty size="s" iconType="exit" color="danger" data-test-subj="fullscreen-logout" onClick={onLogout}>
              {t('logout')}
            </EuiButtonEmpty>
          </EuiHeaderSectionItem>
        </EuiHeaderSection>
      </EuiHeader>
      <EuiPageTemplate panelled={false} grow restrictWidth={false} minHeight="100vh">
        <Outlet />
      </EuiPageTemplate>
    </>
  )
}

function App({ user, hasUsers, loading, error, refreshUser, oidcEnabled, oidcAllowLocalLogin, colorMode, toggleColorMode }) {
  const config = getApiConfig()
  const navigate = useNavigate()
  const location = useLocation()
  const { unreadCount, openPanel, focusTarget } = useNotifications()
  const [pageRefreshKey, setPageRefreshKey] = useState(0)
  const [branding, setBranding] = useState({ mill_name: 'OilMill', mill_logo_url: '' })

  useEffect(() => {
    if (!focusTarget?.page) return
    const target = pathFor(focusTarget.page)
    if (target !== location.pathname) navigate(target)
  }, [focusTarget?.page])

  useEffect(() => {
    const onRefreshCurrentPage = () => setPageRefreshKey((value) => value + 1)
    window.addEventListener('oilmill:refresh-current-page', onRefreshCurrentPage)
    return () => window.removeEventListener('oilmill:refresh-current-page', onRefreshCurrentPage)
  }, [])

  useEffect(() => {
    const loadBranding = async () => {
      try {
        const response = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
        if (!response.ok) return
        const data = await response.json()
        setBranding({ mill_name: data?.mill_name || 'OilMill', mill_logo_url: data?.mill_logo_url || '' })
      } catch (loadError) {
        console.error(loadError)
      }
    }
    loadBranding()
    window.addEventListener('oilmill:refresh-branding', loadBranding)
    return () => window.removeEventListener('oilmill:refresh-branding', loadBranding)
  }, [config.api.base])

  if (loading) return <PageLoading />

  if (!user) {
    return (
      <Routes>
        <Route path="/public_queue" element={<PublicLayout><PublicQueueViewPage /></PublicLayout>} />
        <Route path="*" element={<LoginPage hasUsers={hasUsers} onAuthSuccess={refreshUser} oidcEnabled={oidcEnabled} oidcAllowLocalLogin={oidcAllowLocalLogin} />} />
      </Routes>
    )
  }

  const handleLogout = async () => {
    try {
      const resp = await fetch(`${config.api.base}/auth/logout/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await resp.json().catch(() => ({}))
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
            language={i18n.language}
            onLanguageChange={(language) => i18n.changeLanguage(language)}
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
  const [colorMode, setColorMode] = useState(() => localStorage.getItem('oilmill-color-mode') || 'light')

  useEffect(() => {
    localStorage.setItem('oilmill-color-mode', colorMode)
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
    // brand palette of the mill (lost in the EUI migration, restored from 2e1f86d)
    <EuiProvider colorMode={colorMode} modify={oilmillEuiThemeOverrides}>
      <ErrorBoundary>
      <BrowserRouter>
        <LegacyHashRedirect />
        <NotificationProvider user={user} enabled={Boolean(user)}>
          <Routes>
            <Route path="/public/unlock" element={<PublicLayout><PublicUnlockPage /></PublicLayout>} />
            <Route path="/public/weighing" element={<PublicLayout><PublicWeighingPage /></PublicLayout>} />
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
                />
              )}
            />
          </Routes>
        </NotificationProvider>
      </BrowserRouter>
      </ErrorBoundary>
    </EuiProvider>
  )
}

createRoot(document.getElementById('root')).render(<AppRoot />)

registerServiceWorker()
