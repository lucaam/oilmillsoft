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
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      {/* Sidebar */}
      <aside
        style={{
          width: sidebarOpen ? '256px' : '80px',
          backgroundColor: 'var(--surface-strong)',
          borderRight: '1px solid var(--border-soft)',
          display: 'flex',
          flexDirection: 'column',
          transition: 'width 0.3s ease',
          overflow: 'hidden',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div style={{ padding: sidebarOpen ? '1rem' : '0.75rem', display: 'grid', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', justifyContent: sidebarOpen ? 'space-between' : 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: '1.25rem',
                color: 'var(--text-primary)',
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
            {sidebarOpen && (
              <h1 style={{ fontSize: '1.125rem', fontWeight: 'bold', margin: 0 }}>{t('brand')}</h1>
            )}
          </div>
          </div>
          <div style={{ display: 'flex', flexDirection: sidebarOpen ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', flexWrap: 'nowrap' }}>
            <UndoButton user={user} currentPage={currentPage} compact={!sidebarOpen} />
            <button
              type="button"
              onClick={openPanel}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: sidebarOpen ? '0.35rem' : 0,
                border: '1px solid var(--border-soft)',
                borderRadius: '999px',
                backgroundColor: 'var(--surface-panel)',
                padding: sidebarOpen ? '0.45rem 0.75rem' : 0,
                width: sidebarOpen ? 'auto' : '40px',
                minWidth: sidebarOpen ? 'auto' : '40px',
                height: '40px',
                cursor: 'pointer',
                flexShrink: 0,
                color: 'var(--text-primary)',
                position: 'relative',
              }}
              aria-label={t('notifications')}
            >
              <Bell size={18} />
              {sidebarOpen && t('notifications')}
              {notifications.length > 0 && (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minWidth: sidebarOpen ? '1.5rem' : '1rem',
                  height: sidebarOpen ? '1.5rem' : '1rem',
                  borderRadius: '999px',
                  backgroundColor: 'var(--color-terracotta)',
                  color: '#fff',
                  fontSize: sidebarOpen ? '0.82rem' : '0.7rem',
                  fontWeight: 700,
                  position: sidebarOpen ? 'static' : 'absolute',
                  top: sidebarOpen ? 'auto' : '2px',
                  right: sidebarOpen ? 'auto' : '2px',
                }}>
                  {notifications.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Navigation */}
        <nav style={{ flex: 1, padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <Navigation sidebarOpen={sidebarOpen} currentPage={currentPage} setCurrentPage={setCurrentPage} user={user} />
        </nav>

        {/* Footer */}
        <div style={{ padding: '1rem', borderTop: '1px solid var(--border-soft)' }}>
          {sidebarOpen && (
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
            style={{
              width: '100%',
              padding: '0.5rem',
              fontSize: '0.875rem',
              border: '1px solid var(--border-soft)',
              borderRadius: '6px',
              cursor: 'pointer',
              backgroundColor: 'var(--surface-panel)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarOpen ? 'center' : 'flex-start',
              gap: '0.5rem',
            }}
          >
            <LogOut size={16} />
            {sidebarOpen && t('logout')}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: '2rem',
          backgroundColor: 'var(--surface-bg)',
        }}
      >
        {error && (
          <div style={{
            backgroundColor: '#f4d7b6',
            border: '1px solid var(--color-terracotta)',
            color: 'var(--color-marrone)',
            padding: '1rem',
            borderRadius: '8px',
            marginBottom: '1rem',
          }}>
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
