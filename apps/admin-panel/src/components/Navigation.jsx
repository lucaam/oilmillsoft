import React from 'react'
import { Home, Users, Droplets, ListChecks, Bug, FlaskConical } from 'lucide-react'

const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: Home, requiredRole: null },
  { id: 'customers', label: 'Clienti', icon: Users, requiredRole: 'office' },
  { id: 'weighings', label: 'Pesate', icon: Droplets, requiredRole: 'office' },
  { id: 'tanks', label: 'Botti', icon: FlaskConical, requiredRole: 'office' },
  { id: 'queue', label: 'Coda Attiva', icon: ListChecks, requiredRole: 'tablet' },
  { id: 'debug', label: 'Debug', icon: Bug, requiredRole: 'admin' },
]

export default function Navigation({ sidebarOpen, currentPage, setCurrentPage, user }) {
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
            onClick={() => setCurrentPage(item.id)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              border: 'none',
              cursor: 'pointer',
              transition: 'all 0.2s',
              backgroundColor: isActive ? '#dbeafe' : 'transparent',
              color: isActive ? '#2563eb' : '#4b5563',
              borderLeft: isActive ? '4px solid #2563eb' : '4px solid transparent',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
            }}
          >
            <Icon size={20} />
            {sidebarOpen && <span style={{ fontSize: '0.875rem' }}>{item.label}</span>}
          </button>
        )
      })}
    </>
  )
}
