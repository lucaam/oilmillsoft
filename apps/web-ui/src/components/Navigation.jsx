import React from 'react'
import { useTranslation } from 'react-i18next'
import { Home, Users, Droplets, ListChecks, Bug, FlaskConical, MonitorSmartphone, Presentation, UserCog } from 'lucide-react'

const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: Home, requiredRole: null },
  { id: 'stats', label: 'Statistiche', icon: MonitorSmartphone, requiredRole: null },
  { id: 'customers', label: 'Clienti', icon: Users, requiredRole: 'office' },
  { id: 'weighings', label: 'Pesate', icon: Droplets, requiredRole: 'office' },
  { id: 'tanks', label: 'Botti', icon: FlaskConical, requiredRole: 'office' },
  { id: 'queue', label: 'Coda Attiva', icon: ListChecks, requiredRole: 'tablet' },
  { id: 'audit', label: 'Movimenti', icon: MonitorSmartphone, requiredRole: 'office' },
  { id: 'tablet_customers', label: 'Vista Tablet', icon: MonitorSmartphone, requiredRole: 'tablet' },
  { id: 'public_queue', label: 'Vista Pubblica', icon: Presentation, requiredRole: 'tablet' },
  { id: 'settings', label: 'Impostazioni', icon: UserCog, requiredRole: 'office' },
  { id: 'revenue_today', label: 'Ricavi Odierni', icon: Droplets, requiredRole: 'office' },
  { id: 'users', label: 'Utenti', icon: UserCog, requiredRole: 'admin' },
  { id: 'debug', label: 'Debug', icon: Bug, requiredRole: 'admin' },
]

export default function Navigation({ sidebarOpen, currentPage, setCurrentPage, user }) {
  const { t } = useTranslation()
  return (
    <>
      {navItems.map((item) => {
        const canAccess =
          !item.requiredRole ||
          user?.role === 'admin' ||
          user?.role === item.requiredRole

        if (!canAccess) return null

        const Icon = item.icon
        const isActive = currentPage === item.id

        return (
          <button
            key={item.id}
            onClick={() => {
              window.history.replaceState(null, '', `#/${item.id}`)
              setCurrentPage(item.id)
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              borderWidth: '1px',
              borderStyle: 'solid',
              borderColor: isActive ? 'var(--color-terracotta)' : 'transparent',
              cursor: 'pointer',
              transition: 'all 0.2s',
              backgroundColor: isActive ? 'var(--color-pesca)' : 'transparent',
              color: isActive ? 'var(--color-marrone)' : 'var(--text-secondary)',
              boxShadow: isActive ? 'inset 4px 0 0 var(--color-terracotta)' : 'none',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              fontWeight: isActive ? 700 : 500,
            }}
          >
            <Icon size={20} />
            {sidebarOpen && <span style={{ fontSize: '0.875rem' }}>{t(`nav.${item.id}`, { defaultValue: item.label })}</span>}
          </button>
        )
      })}
    </>
  )
}
