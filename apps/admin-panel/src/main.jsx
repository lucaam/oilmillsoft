import React, { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import useCurrentUser from './hooks/useCurrentUser'
import Navigation from './components/Navigation'
import LoginPage from './pages/LoginPage'
import Dashboard from './pages/Dashboard'
import CustomersPage from './pages/CustomersPage'
import WeighingsPage from './pages/WeighingsPage'
import TanksPage from './pages/TanksPage'
import QueuePage from './pages/QueuePage'
import TabletCustomersViewPage from './pages/TabletCustomersViewPage'
import PublicQueueViewPage from './pages/PublicQueueViewPage'
import DebugPage from './pages/DebugPage'
import { Menu, X, LogOut } from 'lucide-react'
import { getApiConfig, getJsonHeaders } from './config'
import './styles/app.css'

export default function App() {
  const config = getApiConfig()
  const { user, hasUsers, loading, error, refreshUser } = useCurrentUser()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [currentPage, setCurrentPage] = useState('dashboard')

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin inline-block mb-4">⟳</div>
          <p>Caricamento...</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return <LoginPage hasUsers={hasUsers} onAuthSuccess={refreshUser} />
  }

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <Dashboard user={user} />
      case 'customers':
        return user?.role === 'admin' || user?.role === 'office' ? (
          <CustomersPage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      case 'weighings':
        return user?.role === 'admin' || user?.role === 'office' ? (
          <WeighingsPage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      case 'tanks':
        return user?.role === 'admin' || user?.role === 'office' ? (
          <TanksPage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      case 'queue':
        return user?.role === 'admin' || user?.role === 'tablet' ? (
          <QueuePage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      case 'tablet_customers':
        return user?.role === 'admin' || user?.role === 'office' || user?.role === 'tablet' ? (
          <TabletCustomersViewPage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      case 'public_queue':
        return user?.role === 'admin' || user?.role === 'office' || user?.role === 'tablet' ? (
          <PublicQueueViewPage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      case 'debug':
        return user?.role === 'admin' ? (
          <DebugPage user={user} />
        ) : (
          <div>Non hai permesso di accedere a questa pagina</div>
        )
      default:
        return <Dashboard user={user} />
    }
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
        <div style={{ padding: '1rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontSize: '1.25rem',
            }}
          >
            {sidebarOpen ? <X size={24} /> : <Menu size={24} />}
          </button>
          {sidebarOpen && (
            <h1 style={{ fontSize: '1.125rem', fontWeight: 'bold', margin: 0 }}>OilMill</h1>
          )}
        </div>

        {/* Navigation */}
        <nav style={{ flex: 1, padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <Navigation sidebarOpen={sidebarOpen} currentPage={currentPage} setCurrentPage={setCurrentPage} user={user} />
        </nav>

        {/* Footer */}
        <div style={{ padding: '1rem', borderTop: '1px solid var(--border-soft)' }}>
          {sidebarOpen && (
            <div style={{ fontSize: '0.875rem', marginBottom: '0.75rem' }}>
              <div style={{ fontWeight: '500' }}>{user?.first_name || user?.username}</div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>
                {user?.role === 'admin' && 'Amministratore'}
                {user?.role === 'office' && 'Ufficio'}
                {user?.role === 'tablet' && 'Tablet'}
                {user?.role === 'viewer' && 'Visualizzatore'}
              </div>
            </div>
          )}
          <button
            onClick={async () => {
              try {
                await fetch(`${config.api.base}/auth/logout/`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: getJsonHeaders({ includeCsrf: true }),
                })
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
            {sidebarOpen && 'Esci'}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main
        style={{
          flex: 1,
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
        {renderPage()}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
