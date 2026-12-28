// What a notification hands to the app, in the service worker and in the page: its event and the
// ids, state and count the server sends (STAFF_PUSH_DATA_KEYS). Never a URL, a text or anything
// else of the payload: the app resolves the link itself.
export const NOTIFICATION_CLICK = 'oilmill:notification-click'
export const NOTIFICATION_PARAM = 'notification'

const EVENT = /^[a-z_]+(?:\.[a-z_]+)+$/
const VALUE = /^[\w.-]{1,64}$/
const isDataKey = (key) => key === 'id' || key === 'status' || key === 'count' || /^[a-z_]+_id$/.test(key)
const isValue = (value) => (Number.isInteger(value) && value >= 0) || (typeof value === 'string' && VALUE.test(value))

export function notificationData(raw) {
  const data = {}
  if (!raw || typeof raw !== 'object') return data
  if (typeof raw.event === 'string' && EVENT.test(raw.event)) data.event = raw.event
  for (const [key, value] of Object.entries(raw)) {
    if (isDataKey(key) && isValue(value)) data[key] = value
  }
  return data
}

// The same-origin address that opens the app on the notification's page.
export function notificationUrl(data) {
  const params = new URLSearchParams()
  if (data.event) params.set(NOTIFICATION_PARAM, data.event)
  for (const [key, value] of Object.entries(data)) {
    if (key !== 'event') params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `/?${query}` : '/'
}

// { click, search }: the notification named by an address built by notificationUrl (null without
// one) and the query string left once its parameters are gone.
export function parseNotificationSearch(search) {
  const params = new URLSearchParams(search)
  const event = params.get(NOTIFICATION_PARAM)
  if (!event) return { click: null, search }
  const raw = { event }
  for (const [key, value] of [...params]) {
    if (key === NOTIFICATION_PARAM || !isDataKey(key)) continue
    raw[key] = key !== 'status' && /^\d+$/.test(value) ? Number(value) : value
    params.delete(key)
  }
  params.delete(NOTIFICATION_PARAM)
  const data = notificationData(raw)
  const rest = params.toString()
  return { click: data.event ? { event: data.event, data } : null, search: rest ? `?${rest}` : '' }
}
