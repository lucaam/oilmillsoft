import { lazy } from 'react'
import {
  IconAdjustments, IconArrowsDiff, IconBarrel, IconBasket, IconBottle, IconBug, IconBuildingStore,
  IconCalendarEvent, IconCash, IconChartBar, IconDeviceTablet, IconDeviceTv, IconFileInvoice, IconFlask,
  IconHistory, IconHome, IconLayoutDashboard, IconListNumbers, IconMail, IconNotebook, IconPackage,
  IconRecycle, IconReportMoney, IconScale, IconSettings, IconShieldCheck, IconTag, IconTool, IconUserCog,
  IconUsers, IconUsersGroup,
} from '@tabler/icons-react'
import { ADMINS, ALL_ROLES, QUEUE_OPERATORS, STAFF } from './capabilities'

export { CAPABILITIES, can } from './capabilities'

// a page loaded with its route; `load` resolves to its module
const page = (load) => Object.assign(lazy(load), { load })

// The navigation groups, in order.
export const SECTIONS = ['operations', 'sales', 'production', 'office', 'system']

// Paths, navigation entries and role access. `fullscreen` pages open without the shell for the
// roles that use them on a dedicated screen.
export const ROUTES = [
  { id: 'dashboard', section: 'operations', path: '/dashboard', icon: IconLayoutDashboard, roles: STAFF, redirectIfDenied: true, Component: page(() => import('./pages/Dashboard')) },
  { id: 'weighings', section: 'operations', path: '/weighings', icon: IconScale, roles: [...STAFF, 'forklift'], Component: page(() => import('./pages/WeighingsPage')) },
  { id: 'queue', section: 'operations', path: '/queue', icon: IconListNumbers, roles: [...STAFF, 'tablet'], Component: page(() => import('./pages/QueuePage')) },
  { id: 'bookings', section: 'operations', path: '/bookings', icon: IconCalendarEvent, roles: QUEUE_OPERATORS, Component: page(() => import('./pages/BookingsPage')) },
  { id: 'tablet_customers', section: 'operations', path: '/tablet_customers', icon: IconDeviceTablet, roles: [...STAFF, 'tablet', 'forklift'], fullscreen: true, Component: page(() => import('./pages/TabletCustomersViewPage')) },
  { id: 'public_queue', section: 'operations', path: '/public_queue', icon: IconDeviceTv, roles: ALL_ROLES, fullscreen: true, Component: page(() => import('./pages/PublicQueueViewPage')) },

  { id: 'customers', section: 'sales', path: '/customers', icon: IconUsers, roles: STAFF, Component: page(() => import('./pages/CustomersPage')) },
  { id: 'credits', section: 'sales', path: '/credits', icon: IconReportMoney, roles: STAFF, Component: page(() => import('./pages/CreditsPage')) },
  { id: 'einvoices', section: 'sales', path: '/einvoices', icon: IconFileInvoice, roles: STAFF, Component: page(() => import('./pages/EInvoicesPage')) },
  { id: 'retail', section: 'sales', path: '/retail', icon: IconBuildingStore, roles: STAFF, Component: page(() => import('./pages/RetailPage')) },
  { id: 'price_list', section: 'sales', path: '/price_list', icon: IconTag, roles: STAFF, Component: page(() => import('./pages/PriceListPage')) },
  { id: 'revenue_today', section: 'sales', path: '/revenue_today', icon: IconCash, roles: STAFF, Component: page(() => import('./pages/RevenueTodayPage')) },

  { id: 'tanks', section: 'production', path: '/tanks', icon: IconBarrel, roles: STAFF, Component: page(() => import('./pages/TanksPage')) },
  { id: 'quality', section: 'production', path: '/quality', icon: IconFlask, roles: STAFF, Component: page(() => import('./pages/QualityPage')) },
  { id: 'bottling', section: 'production', path: '/bottling', icon: IconBottle, roles: STAFF, Component: page(() => import('./pages/BottlingPage')) },
  { id: 'products', section: 'production', path: '/products', icon: IconPackage, roles: STAFF, Component: page(() => import('./pages/ProductsPage')) },
  { id: 'byproducts', section: 'production', path: '/byproducts', icon: IconRecycle, roles: STAFF, Component: page(() => import('./pages/ByProductsPage')) },
  { id: 'haccp', section: 'production', path: '/haccp', icon: IconShieldCheck, roles: STAFF, Component: page(() => import('./pages/HaccpPage')) },

  { id: 'sian_registry', section: 'office', path: '/sian_registry', icon: IconNotebook, roles: STAFF, Component: page(() => import('./pages/SianRegistryPage')) },
  { id: 'reconciliation', section: 'office', path: '/reconciliation', icon: IconArrowsDiff, roles: STAFF, Component: page(() => import('./pages/ReconciliationPage')) },
  { id: 'self_use', section: 'office', path: '/self_use', icon: IconHome, roles: STAFF, Component: page(() => import('./pages/SelfUsePage')) },
  { id: 'purchases', section: 'office', path: '/purchases', icon: IconBasket, roles: STAFF, Component: page(() => import('./pages/PurchasesPage')) },
  { id: 'cooperative', section: 'office', path: '/cooperative', icon: IconUsersGroup, roles: STAFF, Component: page(() => import('./pages/CooperativePage')) },
  { id: 'stats', section: 'office', path: '/stats', icon: IconChartBar, roles: STAFF, Component: page(() => import('./pages/StatsPage')) },

  { id: 'users', section: 'system', path: '/users', icon: IconUserCog, roles: ADMINS, Component: page(() => import('./pages/UsersPage')) },
  { id: 'admin_policies', section: 'system', path: '/admin_policies', icon: IconAdjustments, roles: ADMINS, Component: page(() => import('./pages/AdminPoliciesPage')) },
  { id: 'notification_templates', section: 'system', path: '/notification_templates', icon: IconMail, roles: ADMINS, Component: page(() => import('./pages/NotificationTemplatesPage')) },
  { id: 'audit', section: 'system', path: '/audit', icon: IconHistory, roles: STAFF, Component: page(() => import('./pages/AuditPage')) },
  { id: 'settings', section: 'system', path: '/settings', icon: IconSettings, roles: ALL_ROLES, Component: page(() => import('./pages/SettingsPage')) },
  { id: 'admin', section: 'system', path: '/administration', icon: IconTool, roles: ['superuser'], Component: page(() => import('./pages/AdminPage')) },
  // only where the backend exposes its destructive debug endpoints (development and E2E stacks)
  { id: 'debug', section: 'system', path: '/debug', icon: IconBug, roles: ['superuser'], requires: 'debug_endpoints_enabled', Component: page(() => import('./pages/DebugPage')) },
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
