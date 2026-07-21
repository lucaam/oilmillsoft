import React from 'react'
import { useTranslation } from 'react-i18next'
import { Home, Users, Droplets, ListChecks, Bug, FlaskConical, MonitorSmartphone, Presentation, UserCog, Settings2 } from 'lucide-react'

const navItems = [
  { id: 'dashboard', icon: Home, requiredRole: null },
  { id: 'stats', icon: MonitorSmartphone, requiredRole: null },
  { id: 'customers', icon: Users, requiredRole: 'office' },
  { id: 'weighings', icon: Droplets, requiredRole: 'office' },
  { id: 'tanks', icon: FlaskConical, requiredRole: 'office' },
  { id: 'queue', icon: ListChecks, requiredRole: 'tablet' },
  { id: 'audit', icon: MonitorSmartphone, requiredRole: 'office' },
  { id: 'tablet_customers', icon: MonitorSmartphone, requiredRole: 'tablet' },
  { id: 'public_queue', icon: Presentation, requiredRole: 'tablet' },
  { id: 'settings', icon: UserCog, requiredRole: 'office' },
  { id: 'revenue_today', icon: Droplets, requiredRole: 'office' },
  { id: 'users', icon: UserCog, requiredRole: 'admin' },
  { id: 'admin', icon: Settings2, requiredRole: 'admin' },
  { id: 'debug', icon: Bug, requiredRole: 'admin' },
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
            className={`nav-item${isActive ? ' active' : ''}${sidebarOpen ? '' : ' compact'}`}
          >
            <Icon size={20} />
            {sidebarOpen && <span style={{ fontSize: '0.875rem' }}>{t(`nav.${item.id}`)}</span>}
          </button>
        )
      })}
    </>
  )
}
