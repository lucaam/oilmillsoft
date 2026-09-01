import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { EuiProvider, EuiSwitch, EuiIcon, EuiNotificationBadge, EuiButtonIcon, EuiButton, EuiButtonEmpty, EuiCallOut, EuiLoadingSpinner } from '@elastic/eui'
import '@fontsource-variable/inter'
import { oilmillEuiThemeOverrides } from './theme/oilmillEuiTheme'
import useCurrentUser from './hooks/useCurrentUser'
import useNotifications from './hooks/useNotifications'
import Navigation from './components/Navigation'
import LoginPage from './pages/LoginPage'
import Dashboard from './pages/Dashboard'
import CustomersPage from './pages/CustomersPage'
import WeighingsPage from './pages/WeighingsPage'
import TanksPage from './pages/TanksPage'
import QueuePage from './pages/QueuePage'
import AuditPage from './pages/AuditPage'
import TabletCustomersViewPage from './pages/TabletCustomersViewPage'
import PublicQueueViewPage from './pages/PublicQueueViewPage'
import PublicWeighingPage from './pages/PublicWeighingPage'
import PublicUnlockPage from './pages/PublicUnlockPage'
import DebugPage from './pages/DebugPage'
import UsersPage from './pages/UsersPage'
import SettingsPage from './pages/SettingsPage'
import StatsPage from './pages/StatsPage'
import AdminPage from './pages/AdminPage'
import RevenueTodayPage from './pages/RevenueTodayPage'
import SSOLinkConfirmPage from './pages/SSOLinkConfirmPage'
import UndoButton from './components/UndoButton'
import { getApiConfig, getJsonHeaders } from './config'
import { NotificationProvider } from './notifications/NotificationProvider'
import { registerServiceWorker } from './serviceWorkerRegistration'
import './styles/app.css'
import './i18n'
import { useTranslation } from 'react-i18next'
import i18n from './i18n'

const FULLSCREEN_PAGES = new Set(['tablet_customers', 'public_queue', 'public/weighing'])

const PAGE_ALIASES = {
  queues: 'queue',
}

const LANDING_PAGE_BY_ROLE = {
  forklift: 'tablet_customers',
  tablet: 'queue',
  viewer: 'settings',
}

function normalizePage(page) {
  if (!page) return page
  return PAGE_ALIASES[page] || page
}

function getInitialPage() {
  const hashValue = normalizePage(window.location.hash.replace(/^#\/?/, '').trim())
  if (hashValue) {
    return hashValue
  }

  const pathValue = normalizePage(window.location.pathname.replace(/^\/+|\/+$/g, ''))
  if (pathValue) {
    return pathValue
  }

  return 'dashboard'
}

function getRouteTarget(page) {
  const hashValue = window.location.hash.replace(/^#\/?/, '').trim()
  if (hashValue || window.location.pathname === '/' || window.location.pathname === '/index.html') {
    return `#/${page}`
  }

  return `/${page}`
}

function getDefaultAutoCloseFullscreenViews(role) {
  return !['superuser', 'admin', 'office'].includes(role)
}

function resolveAutoCloseFullscreenViews(user) {
  if (typeof user?.auto_close_fullscreen_views === 'boolean') {
    return user.auto_close_fullscreen_views
  }
  return getDefaultAutoCloseFullscreenViews(user?.role)
}

export function App({ user, hasUsers, loading, error, refreshUser, oidcEnabled = false, oidcAllowLocalLogin = true, colorMode, toggleColorMode }) {
  const config = getApiConfig()
  const { notifications, unreadCount, openPanel, focusTarget } = useNotifications()
  const [menuOpen, setMenuOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [compactViewport, setCompactViewport] = useState(() => window.innerWidth < 1000)
  const [currentPage, setCurrentPage] = useState(getInitialPage)
  const lastStandardPageRef = useRef('dashboard')
  const [pageRefreshKey, setPageRefreshKey] = useState(0)
  const [branding, setBranding] = useState({ mill_name: 'OilMill', mill_logo_url: '' })
  const { t } = useTranslation()
  const isPublicPage = currentPage === 'public_queue' || currentPage === 'public/unlock' || currentPage === 'public/weighing'
  const autoCloseFullscreenViews = resolveAutoCloseFullscreenViews(user)

  useEffect(() => {
    if (!user || loading) return

    const landingPage = LANDING_PAGE_BY_ROLE[user.role] || 'dashboard'
    const pageIsRestricted = currentPage !== 'dashboard' && !canAccessPage(currentPage)
    if ((currentPage === 'dashboard' && landingPage !== 'dashboard') || pageIsRestricted) {
      window.history.replaceState(null, '', getRouteTarget(landingPage))
      setCurrentPage(landingPage)
    }
  }, [user, loading, currentPage])

  useEffect(() => {
    if (!focusTarget?.page || focusTarget.page === currentPage) return
    goToPage(focusTarget.page)
  }, [focusTarget?.page, currentPage])

  const loadBranding = async () => {
    try {
      const response = await fetch(`${config.api.base}/app-settings/`, { credentials: 'include' })
      if (!response.ok) return
      const data = await response.json()
      setBranding({
        mill_name: data?.mill_name || 'OilMill',
        mill_logo_url: data?.mill_logo_url || '',
      })
    } catch (loadError) {
      console.error(loadError)
    }
  }

  useEffect(() => {
    const onHashChange = () => {
      const nextPage = getInitialPage()
      setCurrentPage(nextPage || 'dashboard')
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  useEffect(() => {
    const onRefreshCurrentPage = () => {
      setPageRefreshKey((value) => value + 1)
    }
    window.addEventListener('oilmill:refresh-current-page', onRefreshCurrentPage)
    return () => window.removeEventListener('oilmill:refresh-current-page', onRefreshCurrentPage)
  }, [])

  useEffect(() => {
    let cancelled = false
    const wrappedLoad = async () => {
      await loadBranding()
    }
    wrappedLoad()
    const onRefreshBranding = () => {
      if (!cancelled) {
        wrappedLoad()
      }
    }
    window.addEventListener('oilmill:refresh-branding', onRefreshBranding)
    return () => {
      cancelled = true
      window.removeEventListener('oilmill:refresh-branding', onRefreshBranding)
    }
  }, [config.api.base])

  useEffect(() => {
    const onResize = () => {
      const nextCompact = window.innerWidth < 1000
      setCompactViewport(nextCompact)
      if (!nextCompact) {
        setMenuOpen(false)
      }
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (compactViewport) {
      setSidebarOpen(false)
    }
  }, [compactViewport])

  useEffect(() => {
    if (!compactViewport && autoCloseFullscreenViews && FULLSCREEN_PAGES.has(currentPage)) {
      setSidebarOpen(false)
    }
  }, [autoCloseFullscreenViews, compactViewport, currentPage])

  useEffect(() => {
    if (!FULLSCREEN_PAGES.has(currentPage)) {
      lastStandardPageRef.current = currentPage
    }
  }, [currentPage])

  useEffect(() => {
    const targetRoute = getRouteTarget(currentPage)
    const currentRoute = window.location.hash.replace(/^#\/?/, '').trim()
      ? `#/${window.location.hash.replace(/^#\/?/, '').trim()}`
      : window.location.pathname

    if (currentRoute !== targetRoute) {
      window.history.replaceState(null, '', targetRoute)
    }
  }, [currentPage])

  if (!loading && !user && isPublicPage) {
    if (currentPage === 'public_queue') {
      return (
        <main
          style={{
            minHeight: '100vh',
            backgroundColor: 'var(--surface-bg)',
            padding: '1.25rem',
          }}
        >
          <PublicQueueViewPage user={null} />
        </main>
      )
    }

    if (currentPage === 'public/weighing') {
      return (
        <main
          style={{
            minHeight: '100vh',
            backgroundColor: 'var(--surface-bg)',
            padding: '1.25rem',
          }}
        >
          <PublicWeighingPage user={null} />
        </main>
      )
    }

    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: 'var(--surface-bg)',
          padding: '1.25rem',
          overflow: 'auto',
        }}
      >
        <PublicUnlockPage />
      </main>
    )
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
        <div style={{ textAlign: 'center' }}>
          <EuiLoadingSpinner size="xl" css={{ marginBottom: '1rem' }} />
          <p>{t('loading')}</p>
        </div>
      </div>
    )
  }

  if (currentPage === 'confirm-oidc-link') {
    return <SSOLinkConfirmPage onAuthSuccess={refreshUser} />
  }

  if (!user && !isPublicPage) {
    return <LoginPage hasUsers={hasUsers} onAuthSuccess={refreshUser} oidcEnabled={oidcEnabled} oidcAllowLocalLogin={oidcAllowLocalLogin} />
  }

  const canAccessPage = (page) => {
    switch (page) {
      case 'customers':
        return ['superuser', 'admin', 'office'].includes(user?.role)
      case 'weighings':
        return ['superuser', 'admin', 'office', 'forklift'].includes(user?.role)
      case 'tanks':
        return ['superuser', 'admin', 'office'].includes(user?.role)
      case 'settings':
        return true
        const fullscreenMode = autoCloseFullscreenViews && FULLSCREEN_PAGES.has(currentPage)
      case 'audit':
        return ['superuser', 'admin', 'office'].includes(user?.role)
      case 'queue':
        return ['superuser', 'admin', 'tablet'].includes(user?.role)
      case 'tablet_customers':
        return ['superuser', 'admin', 'office', 'tablet', 'forklift'].includes(user?.role)
      case 'public_queue':
      case 'public/unlock':
        return true
      case 'debug':
      case 'admin':
        return user?.role === 'superuser'
      case 'stats':
        return ['superuser', 'office'].includes(user?.role)
      case 'revenue_today':
        return ['superuser', 'office'].includes(user?.role)
      case 'users':
        return ['superuser', 'admin'].includes(user?.role)
      default:
        return true
    }
  }

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <Dashboard user={user} />
      case 'customers':
        return canAccessPage('customers') ? (
          <CustomersPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'weighings':
        return canAccessPage('weighings') ? (
          <WeighingsPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'tanks':
        return canAccessPage('tanks') ? (
          <TanksPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'queue':
        return canAccessPage('queue') ? (
          <QueuePage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'audit':
        return canAccessPage('audit') ? (
          <AuditPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'tablet_customers':
        return canAccessPage('tablet_customers') ? (
          <TabletCustomersViewPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'public_queue':
        return <PublicQueueViewPage user={user} />
      case 'public/weighing':
        return <PublicWeighingPage user={user} />
      case 'public/unlock':
        return <PublicUnlockPage />
      case 'debug':
        return canAccessPage('debug') ? (
          <DebugPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'admin':
        return canAccessPage('admin') ? (
          <AdminPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'settings':
        return canAccessPage('settings') ? (
          <SettingsPage user={user} refreshUser={refreshUser} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'stats':
        return canAccessPage('stats') ? (
          <StatsPage />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'revenue_today':
        return canAccessPage('revenue_today') ? (
          <RevenueTodayPage />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'users':
        return canAccessPage('users') ? (
          <UsersPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      default:
        return canAccessPage(currentPage)
          ? <Dashboard user={user} />
          : <div>{t('access_denied')}</div>
    }
  }

  const fullscreenMode = FULLSCREEN_PAGES.has(currentPage) && !['superuser', 'admin'].includes(user?.role)
  const allowedInFullscreen = canAccessPage(currentPage)
  const effectiveSidebarOpen = compactViewport ? false : sidebarOpen

  const goToPage = (page) => {
    window.history.replaceState(null, '', getRouteTarget(page))
    setCurrentPage(page)
  }

  const goBackFromFullscreen = () => {
    const fallbackPage = lastStandardPageRef.current && !FULLSCREEN_PAGES.has(lastStandardPageRef.current)
      ? lastStandardPageRef.current
      : 'dashboard'
    goToPage(fallbackPage)
  }

  const handleLogout = async () => {
    try {
      const resp = await fetch(`${config.api.base}/auth/logout/`, {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
      })
      const data = await resp.json().catch(() => ({}))
      if (data && data.redirect) {
        window.location.href = data.redirect
        return
      }
    } catch (logoutError) {
      console.error(logoutError)
    }
    await refreshUser()
  }

  if (fullscreenMode) {
    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: 'var(--surface-bg)',
          padding: '1rem',
          display: 'grid',
          gridTemplateRows: 'auto minmax(0, 1fr)',
          gap: '0.75rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
            backgroundColor: 'rgba(255, 250, 240, 0.94)',
            border: '1px solid var(--border-soft)',
            borderRadius: '16px',
            boxShadow: '0 8px 20px rgba(54, 37, 24, 0.18)',
            padding: '0.5rem 0.65rem',
          }}
        >
          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div style={{ fontWeight: 800, color: 'var(--color-marrone)', fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {currentPage === 'tablet_customers' ? t('tablet_customers.title') : currentPage === 'public_queue' ? t('navigation.public_queue') : t('dashboard.title')}
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', flexShrink: 0 }}>
            <EuiButtonEmpty
              size="s"
              onClick={goBackFromFullscreen}
              css={{ borderRadius: '999px' }}
            >
              Indietro
            </EuiButtonEmpty>
            <EuiButton
              size="s"
              onClick={() => goToPage('dashboard')}
              css={{ borderRadius: '999px' }}
            >
              Dashboard
            </EuiButton>
          </div>
        </div>
        <div style={{ minHeight: 0, overflow: 'hidden' }}>
          {allowedInFullscreen ? (
            renderPage()
          ) : (
            <div style={{
              minHeight: 'calc(100vh - 5rem)',
              display: 'grid',
              placeItems: 'center',
              textAlign: 'center',
              background: 'var(--surface-panel)',
              border: '1px solid var(--border-soft)',
              borderRadius: '12px',
            }}>
              <div>
                <h1 style={{ fontSize: '2rem', marginBottom: '0.6rem' }}>{t('unauthorized_title')}</h1>
                <p style={{ color: 'var(--text-secondary)' }}>{t('unauthorized_desc')}</p>
              </div>
            </div>
          )}
        </div>
      </main>
    )
  }

  if (!compactViewport) {
    return (
      <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
        <aside
          style={{
            width: effectiveSidebarOpen ? '256px' : '72px',
            background: 'linear-gradient(180deg, #f3ddb6 0%, #efcf97 100%)',
            borderRight: '1px solid var(--border-soft)',
            display: 'flex',
            flexDirection: 'column',
            transition: 'width 0.28s ease',
            overflowX: 'hidden',
            overflowY: 'hidden',
            minHeight: 0,
            color: 'var(--text-primary)',
            boxShadow: '10px 0 20px rgba(54, 37, 24, 0.08)',
          }}
        >
          <div style={{ display: 'grid', gap: '0.75rem', padding: effectiveSidebarOpen ? '1rem' : '0.75rem' }}>
            {effectiveSidebarOpen ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: 'space-between' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, flex: '1 1 auto', maxWidth: '100%' }}>
                  {branding.mill_logo_url ? (
                    <img style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff', objectFit: 'cover', flexShrink: 0 }} src={branding.mill_logo_url} alt={branding.mill_name || 'OilMill'} />
                  ) : (
                    <span style={{ width: '34px', height: '34px', borderRadius: '8px', border: '1px solid var(--border-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.9rem', background: '#fff', color: 'var(--color-terracotta)', flexShrink: 0 }}>{(branding.mill_name || 'O').slice(0, 1).toUpperCase()}</span>
                  )}
                  <span style={{ display: 'block', minWidth: 0, maxWidth: '100%', fontSize: '0.98rem', fontWeight: 800, color: 'var(--color-marrone)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.2 }}>{branding.mill_name || 'OilMill'}</span>
                </div>
                <EuiButtonIcon
                  iconType="cross"
                  size="m"
                  color="text"
                  onClick={() => setSidebarOpen((value) => !value)}
                  aria-label='Chiudi sidebar'
                  css={{ flexShrink: 0 }}
                />
              </div>
            ) : (
              <div style={{ display: 'grid', justifyItems: 'center', gap: '0.35rem' }}>
                <EuiButtonIcon
                  iconType="menu"
                  size="m"
                  color="text"
                  onClick={() => setSidebarOpen(true)}
                  aria-label='Apri sidebar'
                  css={{ border: '1px solid var(--border-soft)', background: 'rgba(255, 250, 240, 0.92)' }}
                />
                <div style={{ display: 'inline-flex', justifyContent: 'center', flex: '0 0 auto' }}>
                  {branding.mill_logo_url ? (
                    <img style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff', objectFit: 'cover', flexShrink: 0 }} src={branding.mill_logo_url} alt={branding.mill_name || 'OilMill'} />
                  ) : (
                    <span style={{ width: '34px', height: '34px', borderRadius: '8px', border: '1px solid var(--border-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.9rem', background: '#fff', color: 'var(--color-terracotta)', flexShrink: 0 }}>{(branding.mill_name || 'O').slice(0, 1).toUpperCase()}</span>
                  )}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: effectiveSidebarOpen ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'nowrap' }}>
              <UndoButton user={user} currentPage={currentPage} compact={!effectiveSidebarOpen} />
              <button
                type='button'
                onClick={openPanel}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  border: '1px solid var(--border-soft)',
                  borderRadius: '999px',
                  backgroundColor: 'var(--surface-panel)',
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                  position: 'relative',
                  gap: effectiveSidebarOpen ? '0.35rem' : 0,
                  padding: effectiveSidebarOpen ? '0.45rem 0.75rem' : 0,
                  width: effectiveSidebarOpen ? 'auto' : '40px',
                  minWidth: effectiveSidebarOpen ? 'auto' : '40px',
                  height: '40px',
                  flexShrink: 0,
                }}
                aria-label={t('notifications')}
              >
                <EuiIcon type="bell" size="m" />
                {effectiveSidebarOpen && t('notifications')}
                {unreadCount > 0 && (
                  <EuiNotificationBadge
                    css={{
                      position: effectiveSidebarOpen ? 'static' : 'absolute',
                      top: effectiveSidebarOpen ? 'auto' : '2px',
                      right: effectiveSidebarOpen ? 'auto' : '2px',
                    }}
                  >
                    {unreadCount}
                  </EuiNotificationBadge>
                )}
              </button>
            </div>
          </div>

          <nav style={{ flex: 1, minHeight: 0, padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem', overflowY: 'auto' }}>
            <Navigation sidebarOpen={effectiveSidebarOpen} currentPage={currentPage} setCurrentPage={setCurrentPage} user={user} />
          </nav>

          <div style={{ padding: '1rem', borderTop: '1px solid var(--border-soft)', background: 'linear-gradient(180deg, rgba(243, 221, 182, 0.35) 0%, rgba(239, 207, 151, 0.95) 100%)' }}>
            {effectiveSidebarOpen && (
              <div>
                <div style={{ fontSize: '0.875rem', marginBottom: '0.75rem' }}>
                  <div style={{ fontWeight: '500' }}>{user?.first_name || user?.username}</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                    {user?.role === 'superuser' && t('role_superuser')}
                    {user?.role === 'admin' && t('role_admin')}
                    {user?.role === 'office' && t('role_office')}
                    {user?.role === 'tablet' && t('role_tablet')}
                    {user?.role === 'forklift' && t('role_forklift')}
                    {user?.role === 'viewer' && t('role_viewer')}
                  </div>
                </div>
                <div style={{ marginBottom: '0.75rem' }}>
                  <select
                    value={i18n.language}
                    onChange={(e) => i18n.changeLanguage(e.target.value)}
                    style={{ width: '100%', padding: '0.35rem', borderRadius: '6px' }}
                  >
                    <option value='it'>{t('language.it')}</option>
                    <option value='en'>{t('language.en')}</option>
                  </select>
                </div>
                <EuiSwitch
                  compressed
                  label={t('dark_mode', { defaultValue: 'Tema scuro' })}
                  checked={colorMode === 'dark'}
                  onChange={toggleColorMode}
                  css={{ marginBottom: '0.75rem' }}
                />
              </div>
            )}
            <EuiButton
              onClick={handleLogout}
              fullWidth
              iconType="logOut"
              size="s"
              css={{ justifyContent: effectiveSidebarOpen ? 'center' : 'flex-start' }}
            >
              {effectiveSidebarOpen && t('logout')}
            </EuiButton>
          </div>
        </aside>

        <main style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '2rem' }}>
          {error && (
            <>
              <EuiCallOut color="danger" title={`Errore: ${error}`} />
            </>
          )}
          <React.Fragment key={`${currentPage}:${pageRefreshKey}`}>
            {renderPage()}
          </React.Fragment>
        </main>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden', flexDirection: 'column' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.8rem', background: 'linear-gradient(180deg, #f3ddb6 0%, #efcf97 100%)', borderBottom: '1px solid var(--border-soft)', padding: '0.7rem 1rem' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, flex: '1 1 auto', maxWidth: '100%' }}>
          {branding.mill_logo_url ? (
            <img style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff', objectFit: 'cover', flexShrink: 0 }} src={branding.mill_logo_url} alt={branding.mill_name || 'OilMill'} />
          ) : (
            <span style={{ width: '34px', height: '34px', borderRadius: '8px', border: '1px solid var(--border-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.9rem', background: '#fff', color: 'var(--color-terracotta)', flexShrink: 0 }}>{(branding.mill_name || 'O').slice(0, 1).toUpperCase()}</span>
          )}
          <span style={{ display: 'block', minWidth: 0, maxWidth: '100%', fontSize: '0.98rem', fontWeight: 800, color: 'var(--color-marrone)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.2 }}>{branding.mill_name || 'OilMill'}</span>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', flexShrink: 0 }}>
          <EuiButtonIcon
            iconType={menuOpen ? 'cross' : 'menu'}
            size="m"
            color="text"
            onClick={() => setMenuOpen((value) => !value)}
            aria-label='Toggle navigation menu'
          />
        </div>
      </header>

      {menuOpen && (
        <div style={{ background: 'linear-gradient(180deg, #f3ddb6 0%, #efcf97 100%)', borderBottom: '1px solid var(--border-soft)', boxShadow: '0 8px 20px rgba(54, 37, 24, 0.12)', display: 'grid', gap: '0.85rem', padding: '0.95rem 1rem' }}>
          <nav style={{ padding: 0, overflow: 'visible' }}>
            <Navigation sidebarOpen={true} currentPage={currentPage} setCurrentPage={(page) => { setCurrentPage(page); setMenuOpen(false) }} user={user} />
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <UndoButton user={user} currentPage={currentPage} compact={false} />
            <button
              type="button"
              onClick={openPanel}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--border-soft)',
                borderRadius: '999px',
                backgroundColor: 'var(--surface-panel)',
                cursor: 'pointer',
                color: 'var(--text-primary)',
                position: 'relative',
                gap: '0.35rem',
                padding: '0.45rem 0.75rem',
                width: 'auto',
                minWidth: 'auto',
                height: '40px',
                flexShrink: 0,
              }}
              aria-label={t('notifications')}
            >
              <EuiIcon type="bell" size="m" />
              {t('notifications')}
              {unreadCount > 0 && (
                <EuiNotificationBadge>{unreadCount}</EuiNotificationBadge>
              )}
            </button>

          <EuiButton
            onClick={handleLogout}
            iconType="logOut"
            size="s"
          >
            {t('logout')}
          </EuiButton>

          <div style={{ marginLeft: 'auto', minWidth: '180px' }}>
            <select
              value={i18n.language}
              onChange={(e) => i18n.changeLanguage(e.target.value)}
              style={{ width: '100%', padding: '0.35rem', borderRadius: '6px' }}
            >
              <option value="it">{t('language.it')}</option>
              <option value="en">{t('language.en')}</option>
            </select>
          </div>
          <EuiSwitch
            compressed
            label={t('dark_mode', { defaultValue: 'Tema scuro' })}
            checked={colorMode === 'dark'}
            onChange={toggleColorMode}
          />
        </div>
        </div>
      )}

      {/* Main Content */}
      <main style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '2rem', paddingTop: '1.25rem' }}>
        {error && (
          <EuiCallOut color="danger" title={`Errore: ${error}`} />
        )}
        <React.Fragment key={`${currentPage}:${pageRefreshKey}`}>
          {renderPage()}
        </React.Fragment>
      </main>
    </div>
  )
}

function AppRoot() {
  const { user, hasUsers, loading, error, refreshUser, oidcEnabled, oidcAllowLocalLogin } = useCurrentUser()
  const [colorMode, setColorMode] = useState(() => localStorage.getItem('oilmill-color-mode') || 'light')

  useEffect(() => {
    localStorage.setItem('oilmill-color-mode', colorMode)
  }, [colorMode])

  const toggleColorMode = () => setColorMode((mode) => (mode === 'dark' ? 'light' : 'dark'))

  return (
    <EuiProvider colorMode={colorMode} modify={oilmillEuiThemeOverrides}>
      <NotificationProvider user={user} enabled={Boolean(user)}>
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
      </NotificationProvider>
    </EuiProvider>
  )
}

createRoot(document.getElementById('root')).render(<AppRoot />)

registerServiceWorker()
