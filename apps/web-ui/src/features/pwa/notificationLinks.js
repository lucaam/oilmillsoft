import { ROUTES, canAccess } from '../../routes'
import { isStaffToastType, staffLink } from '../notifications/staffEvents'

// The weighings and the queue, for toasts and pushes alike: the pages that open an event, in
// order, for the first one the role may open. `focus`: the page highlights the record.
const WEIGHING_PAGES = Object.freeze([{ route: 'weighings', focus: 'weighing' }, { route: 'tablet_customers' }])
const QUEUE_PAGES = Object.freeze([{ route: 'queue', focus: 'queue' }, { route: 'tablet_customers' }])
const OPERATIONAL_LINKS = Object.freeze({
  'weighing.created': WEIGHING_PAGES,
  'weighing.updated': WEIGHING_PAGES,
  'queue.created': QUEUE_PAGES,
  'queue.updated': QUEUE_PAGES,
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
