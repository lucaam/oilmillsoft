import { parseNotificationSearch } from './notificationData'

let pending = null

// A window the service worker opened for a notification (/?notification=<event>&<id>=…): read
// before the router starts, which would redirect "/" and drop the query, and removed from the
// address. The app opens the page once the user is known (takeLaunchNotification).
export function captureLaunchNotification(location = window.location, history = window.history) {
  const { click, search } = parseNotificationSearch(location.search)
  if (location.search === search) return
  pending = click
  history.replaceState(history.state, '', `${location.pathname}${search}${location.hash}`)
}

// A click that reached the login page: opened once somebody signs in.
export function keepNotificationClick(click) {
  pending = click
}

export function takeLaunchNotification() {
  const click = pending
  pending = null
  return click
}
