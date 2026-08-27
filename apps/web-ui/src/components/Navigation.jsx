import React from 'react'
import { useTranslation } from 'react-i18next'
import { Home, Users, Droplets, ListChecks, Bug, FlaskConical, MonitorSmartphone, Presentation, UserCog, Settings2 } from 'lucide-react'

const navItems = [
  { id: 'dashboard', icon: Home },
  { id: 'stats', icon: MonitorSmartphone, allowedRoles: ['superuser', 'office'] },
  { id: 'customers', icon: Users, allowedRoles: ['superuser', 'admin', 'office'] },
  { id: 'weighings', icon: Droplets, allowedRoles: ['superuser', 'admin', 'office', 'forklift'] },
  { id: 'tanks', icon: FlaskConical, allowedRoles: ['superuser', 'admin', 'office'] },
  { id: 'queue', icon: ListChecks, allowedRoles: ['superuser', 'admin', 'office', 'tablet'] },
  { id: 'audit', icon: MonitorSmartphone, allowedRoles: ['superuser', 'admin', 'office'] },
  { id: 'tablet_customers', icon: MonitorSmartphone, allowedRoles: ['superuser', 'admin', 'office', 'tablet', 'forklift'] },
  { id: 'public_queue', icon: Presentation, allowedRoles: ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer'] },
  { id: 'settings', icon: UserCog, allowedRoles: ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer'] },
  { id: 'revenue_today', icon: Droplets, allowedRoles: ['superuser', 'office'] },
  { id: 'users', icon: UserCog, allowedRoles: ['superuser', 'admin'] },
  { id: 'admin', icon: Settings2, allowedRoles: ['superuser'] },
  { id: 'debug', icon: Bug, allowedRoles: ['superuser'] },
]

export default function Navigation({ sidebarOpen, currentPage, setCurrentPage, user, variant = 'stack' }) {
  const { t } = useTranslation()
  return (
    <>
      {navItems.map((item) => {
        const canAccess =
          !item.allowedRoles || item.allowedRoles.includes(user?.role)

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
            className={`nav-item${isActive ? ' active' : ''}${sidebarOpen ? '' : ' compact'}${variant === 'inline' ? ' inline' : ''}`}
          >
            <Icon size={20} />
            {sidebarOpen && <span style={{ fontSize: '0.875rem' }}>{t(`nav.${item.id}`)}</span>}
          </button>
        )
      })}
    </>
  )
}
