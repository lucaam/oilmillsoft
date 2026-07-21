import React, { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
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
import PublicUnlockPage from './pages/PublicUnlockPage'
import DebugPage from './pages/DebugPage'
import UsersPage from './pages/UsersPage'
import SettingsPage from './pages/SettingsPage'
import StatsPage from './pages/StatsPage'
import AdminPage from './pages/AdminPage'
import RevenueTodayPage from './pages/RevenueTodayPage'
import { Menu, X, LogOut, Bell } from 'lucide-react'
import UndoButton from './components/UndoButton'
import { getApiConfig, getJsonHeaders } from './config'
import { NotificationProvider } from './notifications/NotificationProvider'
import { registerServiceWorker } from './serviceWorkerRegistration'
import './styles/app.css'
import './i18n'
import { useTranslation } from 'react-i18next'
import i18n from './i18n'

const FULLSCREEN_PAGES = new Set(['tablet_customers', 'public_queue'])

const PAGE_ALIASES = {
  queues: 'queue',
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

export function App({ user, hasUsers, loading, error, refreshUser }) {
  const config = getApiConfig()
  const { notifications, openPanel } = useNotifications()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [compactViewport, setCompactViewport] = useState(() => window.innerWidth < 1000)
  const [currentPage, setCurrentPage] = useState(getInitialPage)
  const [pageRefreshKey, setPageRefreshKey] = useState(0)
  const { t } = useTranslation()
  const isPublicPage = currentPage === 'public_queue' || currentPage === 'public/unlock'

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
    const onResize = () => {
      setCompactViewport(window.innerWidth < 1000)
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
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin inline-block mb-4">⟳</div>
          <p>{t('loading')}</p>
        </div>
      </div>
    )
  }

  if (!user && !isPublicPage) {
    return <LoginPage hasUsers={hasUsers} onAuthSuccess={refreshUser} />
  }

  const canAccessPage = (page) => {
    switch (page) {
      case 'customers':
      case 'weighings':
      case 'tanks':
      case 'settings':
      case 'audit':
        return user?.role === 'admin' || user?.role === 'office'
      case 'queue':
        return user?.role === 'admin' || user?.role === 'tablet'
      case 'tablet_customers':
        return user?.role === 'admin' || user?.role === 'office' || user?.role === 'tablet'
      case 'public_queue':
      case 'public/unlock':
        return true
      case 'debug':
      case 'admin':
        return user?.role === 'admin'
      case 'stats':
        return true
      case 'revenue_today':
        return user?.role === 'admin' || user?.role === 'office'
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
          <SettingsPage user={user} />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'stats':
        return <StatsPage />
      case 'revenue_today':
        return canAccessPage('revenue_today') ? (
          <RevenueTodayPage />
        ) : (
          <div>{t('access_denied')}</div>
        )
      case 'users':
        return user?.role === 'admin' ? (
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

  const fullscreenMode = FULLSCREEN_PAGES.has(currentPage) && user?.role !== 'admin'
  const allowedInFullscreen = canAccessPage(currentPage)
  const effectiveSidebarOpen = compactViewport ? false : sidebarOpen

  if (fullscreenMode) {
    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: 'var(--surface-bg)',
          padding: '1.25rem',
        }}
      >
        {allowedInFullscreen ? (
          renderPage()
        ) : (
          <div style={{
            minHeight: 'calc(100vh - 2.5rem)',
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
      </main>
    )
  }

  return (
    <div className={`app-shell${compactViewport ? ' compact-viewport' : ''}`}>
      {/* Sidebar */}
      <aside
        className='app-sidebar'
        style={{
          width: effectiveSidebarOpen ? '256px' : '72px',
        }}
      >
        {/* Header */}
        <div className='app-sidebar-header' style={{ padding: effectiveSidebarOpen ? '1rem' : '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: effectiveSidebarOpen ? 'space-between' : 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className='app-icon-btn'
              style={{ flexShrink: 0 }}
            >
              {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
            {effectiveSidebarOpen && (
              <h1 style={{ fontSize: '1.125rem', fontWeight: 'bold', margin: 0 }}>{t('brand')}</h1>
            )}
          </div>
          </div>
          <div style={{ display: 'flex', flexDirection: effectiveSidebarOpen ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'nowrap' }}>
            <UndoButton user={user} currentPage={currentPage} compact={!effectiveSidebarOpen} />
            <button
              type="button"
              onClick={openPanel}
              className='app-notify-btn'
              style={{
                gap: effectiveSidebarOpen ? '0.35rem' : 0,
                padding: effectiveSidebarOpen ? '0.45rem 0.75rem' : 0,
                width: effectiveSidebarOpen ? 'auto' : '40px',
                minWidth: effectiveSidebarOpen ? 'auto' : '40px',
                height: '40px',
                flexShrink: 0,
              }}
              aria-label={t('notifications')}
            >
              <Bell size={18} />
              {effectiveSidebarOpen && t('notifications')}
              {notifications.length > 0 && (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: effectiveSidebarOpen ? '1.5rem' : '1rem',
                  height: effectiveSidebarOpen ? '1.5rem' : '1rem',
                  borderRadius: '999px',
                  backgroundColor: 'var(--color-terracotta)',
                  color: '#fff',
                  fontSize: effectiveSidebarOpen ? '0.82rem' : '0.7rem',
                  fontWeight: 700,
                  position: effectiveSidebarOpen ? 'static' : 'absolute',
                  top: effectiveSidebarOpen ? 'auto' : '2px',
                  right: effectiveSidebarOpen ? 'auto' : '2px',
                }}>
                  {notifications.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav className='app-nav'>
          <Navigation sidebarOpen={effectiveSidebarOpen} currentPage={currentPage} setCurrentPage={setCurrentPage} user={user} />
        </nav>

        {/* Footer */}
        <div className='app-sidebar-footer'>
          {effectiveSidebarOpen && (
            <div>
              <div style={{ fontSize: '0.875rem', marginBottom: '0.75rem' }}>
                <div style={{ fontWeight: '500' }}>{user?.first_name || user?.username}</div>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                  {user?.role === 'admin' && t('role_admin')}
                  {user?.role === 'office' && t('role_office')}
                  {user?.role === 'tablet' && t('role_tablet')}
                  {user?.role === 'viewer' && t('role_viewer')}
                </div>
              </div>
              <div style={{ marginBottom: '0.75rem' }}>
                <select
                  value={i18n.language}
                  onChange={(e) => i18n.changeLanguage(e.target.value)}
                  style={{ width: '100%', padding: '0.35rem', borderRadius: '6px' }}
                >
                  <option value="it">{t('language.it')}</option>
                  <option value="en">{t('language.en')}</option>
                </select>
              </div>
            </div>
          )}
          <button
            onClick={async () => {
              try {
                const resp = await fetch(`${config.api.base}/auth/logout/`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: getJsonHeaders({ includeCsrf: true }),
                })
                // backend may return a redirect for SSO logout
                const data = await resp.json().catch(() => ({}))
                if (data && data.redirect) {
                  window.location.href = data.redirect
                  return
                }
              } catch (logoutError) {
                console.error(logoutError)
              }
              await refreshUser()
            }}
            className='ui-btn'
            style={{ width: '100%', justifyContent: effectiveSidebarOpen ? 'center' : 'flex-start', fontSize: '0.875rem' }}
          >
            <LogOut size={16} />
            {effectiveSidebarOpen && t('logout')}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className='app-main'>
        {error && (
          <div className='ui-alert ui-alert-danger' style={{ marginBottom: '1rem', backgroundColor: '#f4d7b6', borderColor: 'var(--color-terracotta)', color: 'var(--color-marrone)' }}>
            Errore: {error}
          </div>
        )}
        <React.Fragment key={`${currentPage}:${pageRefreshKey}`}>
          {renderPage()}
        </React.Fragment>
      </main>
    </div>
  )
}

function AppRoot() {
  const { user, hasUsers, loading, error, refreshUser } = useCurrentUser()

  return (
    <NotificationProvider user={user} enabled={Boolean(user)}>
      <React.StrictMode>
        <App user={user} hasUsers={hasUsers} loading={loading} error={error} refreshUser={refreshUser} />
      </React.StrictMode>
    </NotificationProvider>
  )
}

createRoot(document.getElementById('root')).render(<AppRoot />)

registerServiceWorker()
