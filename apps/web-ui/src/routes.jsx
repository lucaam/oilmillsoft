import Dashboard from './pages/Dashboard'
import CustomersPage from './pages/CustomersPage'
import WeighingsPage from './pages/WeighingsPage'
import TanksPage from './pages/TanksPage'
import QueuePage from './pages/QueuePage'
import AuditPage from './pages/AuditPage'
import TabletCustomersViewPage from './pages/TabletCustomersViewPage'
import PublicQueueViewPage from './pages/PublicQueueViewPage'
import DebugPage from './pages/DebugPage'
import UsersPage from './pages/UsersPage'
import SettingsPage from './pages/SettingsPage'
import StatsPage from './pages/StatsPage'
import AdminPage from './pages/AdminPage'
import RevenueTodayPage from './pages/RevenueTodayPage'

const STAFF = ['superuser', 'admin', 'office']

// Single source of truth for paths, navigation entries and role access.
export const ROUTES = [
  { id: 'dashboard', path: '/dashboard', icon: 'home', roles: STAFF, redirectIfDenied: true, Component: Dashboard },
  { id: 'stats', path: '/stats', icon: 'chartGauge', roles: ['superuser', 'office'], Component: StatsPage },
  { id: 'customers', path: '/customers', icon: 'users', roles: STAFF, Component: CustomersPage },
  { id: 'weighings', path: '/weighings', icon: 'scale', roles: [...STAFF, 'forklift'], Component: WeighingsPage },
  { id: 'tanks', path: '/tanks', icon: 'flask', roles: STAFF, Component: TanksPage },
  { id: 'queue', path: '/queue', icon: 'queue', roles: ['superuser', 'admin', 'tablet'], Component: QueuePage },
  { id: 'audit', path: '/audit', icon: 'listCheck', roles: STAFF, Component: AuditPage },
  { id: 'tablet_customers', path: '/tablet_customers', icon: 'apps', roles: [...STAFF, 'tablet', 'forklift'], fullscreen: true, Component: TabletCustomersViewPage },
  { id: 'public_queue', path: '/public_queue', icon: 'presentation', roles: ['superuser', 'admin', 'tablet', 'viewer'], fullscreen: true, Component: PublicQueueViewPage },
  { id: 'settings', path: '/settings', icon: 'gear', roles: [...STAFF, 'viewer'], Component: SettingsPage },
  { id: 'revenue_today', path: '/revenue_today', icon: 'money', roles: ['superuser', 'office'], Component: RevenueTodayPage },
  { id: 'users', path: '/users', icon: 'usersRolesApp', roles: ['superuser', 'admin'], Component: UsersPage },
  { id: 'admin', path: '/administration', icon: 'advancedSettingsApp', roles: ['superuser'], Component: AdminPage },
  // Only when the backend exposes the (destructive) debug endpoints: dev and E2E stacks.
  { id: 'debug', path: '/debug', icon: 'bug', roles: ['superuser'], requires: 'debug_endpoints_enabled', Component: DebugPage },
]

const LANDING_PAGE_BY_ROLE = {
  forklift: 'tablet_customers',
  tablet: 'queue',
  viewer: 'settings',
}

const LEGACY_IDS = { queues: 'queue' }

export function pathFor(id) {
  const routeId = LEGACY_IDS[id] || id
  return ROUTES.find((route) => route.id === routeId)?.path || `/${routeId}`
}

export function routeForPath(pathname) {
  return ROUTES.find((route) => route.path === pathname)
}

// `user` (from /auth/state/) carries feature flags such as `debug_endpoints_enabled`.
export function canAccess(route, role, user = null) {
  if (!route || !route.roles.includes(role)) return false
  return !route.requires || Boolean(user?.[route.requires])
}

export function landingPathFor(role) {
  return pathFor(LANDING_PAGE_BY_ROLE[role] || 'dashboard')
}
