import React from 'react'
import { useTranslation } from 'react-i18next'
import { EuiListGroup, EuiListGroupItem, EuiToolTip } from '@elastic/eui'

const navItems = [
  { id: 'dashboard', icon: 'home' },
  { id: 'stats', icon: 'chartGauge', allowedRoles: ['superuser', 'office'] },
  { id: 'customers', icon: 'users', allowedRoles: ['superuser', 'admin', 'office'] },
  { id: 'weighings', icon: 'scale', allowedRoles: ['superuser', 'admin', 'office', 'forklift'] },
  { id: 'tanks', icon: 'flask', allowedRoles: ['superuser', 'admin', 'office'] },
  { id: 'queue', icon: 'queue', allowedRoles: ['superuser', 'admin', 'office', 'tablet'] },
  { id: 'audit', icon: 'listCheck', allowedRoles: ['superuser', 'admin', 'office'] },
  { id: 'tablet_customers', icon: 'apps', allowedRoles: ['superuser', 'admin', 'office', 'tablet', 'forklift'] },
  { id: 'public_queue', icon: 'presentation', allowedRoles: ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer'] },
  { id: 'settings', icon: 'gear', allowedRoles: ['superuser', 'admin', 'office', 'tablet', 'forklift', 'viewer'] },
  { id: 'revenue_today', icon: 'money', allowedRoles: ['superuser', 'office'] },
  { id: 'users', icon: 'usersRolesApp', allowedRoles: ['superuser', 'admin'] },
  { id: 'admin', icon: 'advancedSettingsApp', allowedRoles: ['superuser'] },
  { id: 'debug', icon: 'bug', allowedRoles: ['superuser'] },
]

export default function Navigation({ sidebarOpen, currentPage, setCurrentPage, user, variant = 'stack' }) {
  const { t } = useTranslation()

  return (
    <EuiListGroup flush gutterSize="none" maxWidth={false}>
      {navItems.map((item) => {
        const canAccess = !item.allowedRoles || item.allowedRoles.includes(user?.role)
        if (!canAccess) return null

        const label = t(`nav.${item.id}`)
        const isActive = currentPage === item.id

        const listItem = (
          <EuiListGroupItem
            key={item.id}
            label={sidebarOpen ? label : ''}
            aria-label={label}
            iconType={item.icon}
            isActive={isActive}
            size={variant === 'inline' ? 'm' : 's'}
            onClick={() => {
              window.history.replaceState(null, '', `#/${item.id}`)
              setCurrentPage(item.id)
            }}
          />
        )

        return sidebarOpen ? (
          listItem
        ) : (
          <EuiToolTip key={item.id} position="right" content={label}>
            {listItem}
          </EuiToolTip>
        )
      })}
    </EuiListGroup>
  )
}
