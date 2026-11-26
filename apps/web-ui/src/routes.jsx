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
import PriceListPage from './pages/PriceListPage'
import NotificationTemplatesPage from './pages/NotificationTemplatesPage'
import CreditsPage from './pages/CreditsPage'
import SelfUsePage from './pages/SelfUsePage'
import ReconciliationPage from './pages/ReconciliationPage'
import AdminPoliciesPage from './pages/AdminPoliciesPage'
import BottlingPage from './pages/BottlingPage'
import SianRegistryPage from './pages/SianRegistryPage'
import ByProductsPage from './pages/ByProductsPage'
import QualityPage from './pages/QualityPage'
import HaccpPage from './pages/HaccpPage'
import EInvoicesPage from './pages/EInvoicesPage'
import PurchasesPage from './pages/PurchasesPage'
import CooperativePage from './pages/CooperativePage'
import BookingsPage from './pages/BookingsPage'
import ProductsPage from './pages/ProductsPage'
import RetailPage from './pages/RetailPage'
import { ADMINS, ALL_ROLES, QUEUE_OPERATORS, STAFF } from './capabilities'

// can(user, capability) and the CAPABILITIES map (src/capabilities.js, the mirror of
// apps/backend/oilmill/permissions.py), also from here.
export { CAPABILITIES, can } from './capabilities'

// Single source of truth for paths, navigation entries and role access.
export const ROUTES = [
  { id: 'dashboard', path: '/dashboard', icon: 'home', roles: STAFF, redirectIfDenied: true, Component: Dashboard },
  { id: 'stats', path: '/stats', icon: 'chartGauge', roles: STAFF, Component: StatsPage },
  { id: 'customers', path: '/customers', icon: 'users', roles: STAFF, Component: CustomersPage },
  // wave H (parere-ondata-h.md §0, decisions at the top): WH-P fills in the own account
  // (contracts, olive intakes, bulk oil purchases and sales, supplier documents and payments),
  // WH-C the cooperative (members, contributions, settlements; its "off" state while
  // cooperative_mode is off). The members' register inside is the ADMINS' (cooperative.members).
  { id: 'purchases', path: '/purchases', icon: 'briefcase', roles: STAFF, Component: PurchasesPage },
  { id: 'cooperative', path: '/cooperative', icon: 'cluster', roles: STAFF, Component: CooperativePage },
  // wave E (amministrazione-sian-pacchetti.md §2 E0): ADM-1 fills in the self-use view
  { id: 'self_use', path: '/self_use', icon: 'visGauge', roles: STAFF, Component: SelfUsePage },
  { id: 'weighings', path: '/weighings', icon: 'scale', roles: [...STAFF, 'forklift'], Component: WeighingsPage },
  { id: 'tanks', path: '/tanks', icon: 'flask', roles: STAFF, Component: TanksPage },
  // wave G (parere-ondata-g.md §0, decisions at the top): WG-Q fills in the quality (samples,
  // analyses, laboratories and panels, cold extraction, the tank sign)
  { id: 'quality', path: '/quality', icon: 'inspect', roles: STAFF, Component: QualityPage },
  // wave F (amministrazione-sian-pacchetti.md §2 F0): ADM-3 fills in the bottling (requests,
  // lots, DDT, formats), ADM-6 the by-products
  { id: 'bottling', path: '/bottling', icon: 'package', roles: STAFF, Component: BottlingPage },
  // wave H: WH-E fills in the finished product (articles, labels, the finished-goods stock)
  { id: 'products', path: '/products', icon: 'archive', roles: STAFF, Component: ProductsPage },
  { id: 'byproducts', path: '/byproducts', icon: 'layers', roles: STAFF, Component: ByProductsPage },
  // wave G: WG-H fills in the light HACCP (registers, non-conformities, compliance documents)
  { id: 'haccp', path: '/haccp', icon: 'checkCircle', roles: STAFF, Component: HaccpPage },
  { id: 'queue', path: '/queue', icon: 'queue', roles: [...STAFF, 'tablet'], Component: QueuePage },
  // wave H: WH-B fills in the bookings (calendars, slots, bookings); the tablet reads them and
  // checks a booking in (booking.read, booking.checkin), the STAFF manages them (booking.manage)
  { id: 'bookings', path: '/bookings', icon: 'calendar', roles: QUEUE_OPERATORS, Component: BookingsPage },
  { id: 'audit', path: '/audit', icon: 'listCheck', roles: STAFF, Component: AuditPage },
  { id: 'tablet_customers', path: '/tablet_customers', icon: 'apps', roles: [...STAFF, 'tablet', 'forklift'], fullscreen: true, Component: TabletCustomersViewPage },
  { id: 'public_queue', path: '/public_queue', icon: 'presentation', roles: ALL_ROLES, fullscreen: true, Component: PublicQueueViewPage },
  // personal preferences for everybody; the operational section is admin-only inside the page
  { id: 'settings', path: '/settings', icon: 'gear', roles: ALL_ROLES, Component: SettingsPage },
  { id: 'revenue_today', path: '/revenue_today', icon: 'money', roles: STAFF, Component: RevenueTodayPage },
  // Phase 2 placeholders: F3 and F8 (fase-2-funzioni-competitor.md §5.2) and the open credits
  // (fase-2-pagamenti-e-limiti.md §2.8) fill them in
  { id: 'price_list', path: '/price_list', icon: 'tag', roles: STAFF, Component: PriceListPage },
  { id: 'credits', path: '/credits', icon: 'money', roles: STAFF, Component: CreditsPage },
  // wave G: WG-F fills in the e-invoices (FatturaPA, SdI receipts, the manual adapter)
  { id: 'einvoices', path: '/einvoices', icon: 'document', roles: STAFF, Component: EInvoicesPage },
  // wave H: WH-R fills in the counter (the sales with the cash register, the daily closes)
  { id: 'retail', path: '/retail', icon: 'payment', roles: STAFF, Component: RetailPage },
  // wave E (amministrazione-sian-pacchetti.md §2 E0): WP-PAG+ADM-5 fills in the reconciliation;
  // the administrative rules hold the packages' policy panels
  { id: 'reconciliation', path: '/reconciliation', icon: 'merge', roles: STAFF, Component: ReconciliationPage },
  // wave F (§2 F0): ADM-4 fills in the SIAN registry (also the link of the staff notifications)
  { id: 'sian_registry', path: '/sian_registry', icon: 'documents', roles: STAFF, Component: SianRegistryPage },
  { id: 'notification_templates', path: '/notification_templates', icon: 'mail', roles: ADMINS, Component: NotificationTemplatesPage },
  { id: 'admin_policies', path: '/admin_policies', icon: 'controls', roles: ADMINS, Component: AdminPoliciesPage },
  { id: 'users', path: '/users', icon: 'usersRolesApp', roles: ADMINS, Component: UsersPage },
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
