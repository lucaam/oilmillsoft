import { ROUTES, canAccess } from '../../routes'
import { isStaffToastType, staffLink } from '../notifications/staffEvents'

// The operational events that reach tablets and forklifts as a push: the pages that open them,
// in order, for the first one the role may open. `focus`: the page highlights the record.
const OPERATIONAL_LINKS = Object.freeze({
  'weighing.created': [{ route: 'weighings', focus: 'weighing' }, { route: 'tablet_customers' }],
  'queue.updated': [{ route: 'queue', focus: 'queue' }, { route: 'tablet_customers' }],
})

const isId = (value) => Number.isInteger(value) && value > 0

// Where the click on a notification leads this user: { path, focus? }, or null.
export function notificationLink(event, data, user) {
  if (isStaffToastType(event)) return staffLink({ ...data, event })
  for (const candidate of OPERATIONAL_LINKS[event] ?? []) {
    const route = ROUTES.find((item) => item.id === candidate.route)
    if (!canAccess(route, user?.role, user)) continue
    const focus = candidate.focus && isId(data?.id) ? { type: candidate.focus, page: route.id, id: data.id } : null
    return focus ? { path: route.path, focus } : { path: route.path }
  }
  return null
}
