import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { can } from '../capabilities'
import { getApiConfig } from '../config'
import { ApiError, DATA_CHANGED_EVENT, RESYNC_EVENT, apiFetch } from '../lib/api'
import { formatKg } from '../lib/format'
import { setRealtime } from '../offline/network'
import NotificationPanel from '../components/NotificationPanel'
import { notifications as toasts } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { isStaffToastType, staffLink, staffToast, storedStaffPayload } from '../features/notifications/staffEvents'
import { notificationLink } from '../features/pwa/notificationLinks'
import useNotificationClicks from '../features/pwa/useNotificationClicks'
import { clearAppBadge, setAppBadge } from '../pwa/badge'
import { currentSubscription, getPushConfig, resyncPush, PUSH_CONFIG_REFRESH_MS } from '../pwa/push'
import { NOTIFICATION_TYPES, defaultPreferencesFor, notificationTypesFor } from './notificationTypes'
import { absoluteSocketUrl, openRealtimeSocket } from './realtimeSocket'

const NotificationContext = createContext(null)

// The types this role may choose, as the { type: type } map of the context and the panel.
const typeMapFor = (role) => Object.freeze(Object.fromEntries(notificationTypesFor(role).map((type) => [type, type])))

// What a staff event tells the pages: its name and the ids and states it carries (the server
// sends nothing else: realtime.slim_event), never the rest of a payload.
function staffEventDetail(payload) {
  const detail = { event: payload.event, channel: 'staff' }
  for (const [key, value] of Object.entries(payload)) {
    if (['id', 'status', 'count'].includes(key) || key.endsWith('_id') || key.endsWith('_ids')) detail[key] = value
  }
  return detail
}

const PREFERENCES_STORAGE_KEY = 'oilmill_notification_preferences'
// v2: entries saved before the realtime payloads were slimmed down contain customers'
// personal data (names, tax codes, phones): the old keys are deleted, never read.
const NOTIFICATIONS_STORAGE_KEY = 'oilmill_notifications:v2'
const LEGACY_NOTIFICATIONS_PREFIX = 'oilmill_notifications'

function removeLegacyNotificationHistory() {
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(LEGACY_NOTIFICATIONS_PREFIX) && !key.startsWith(NOTIFICATIONS_STORAGE_KEY))
      .forEach((key) => window.localStorage.removeItem(key))
  } catch (error) {
    console.warn('[NotificationProvider] cannot clean the old notification history', error)
  }
}
const MAX_STORED_NOTIFICATIONS = 100
const MAX_VISIBLE_TOASTS = 4
const TOAST_LIFETIME_MS = 10000
// notification types and addToast colours -> theme colours
const TOAST_COLORS = { success: 'green', error: 'red', danger: 'red', warning: 'yellow', info: 'blue', primary: 'blue' }

// The router's navigate for the links of the office's toasts (their paths carry a query, which
// the focus target cannot): rendered only inside a router, so the provider works without one.
function RouterBridge({ navigateRef }) {
  const navigate = useNavigate()
  useEffect(() => {
    navigateRef.current = navigate
    return () => { navigateRef.current = null }
  }, [navigate, navigateRef])
  return null
}

export function NotificationProvider({ children, user, enabled = true }) {
  const [notifications, setNotifications] = useState([])
  const [panelOpen, setPanelOpen] = useState(false)
  const [focusTarget, setFocusTarget] = useState(null)
  // a new customer opens where the role works: the office's registry (search + highlight),
  // the tablet/forklift's customers view
  const customerPage = ['superuser', 'admin', 'office'].includes(user?.role) ? 'customers' : 'tablet_customers'
  // the types of notificationTypes.js this role may choose
  const notificationTypes = useMemo(() => typeMapFor(user?.role), [user?.role])
  const [preferences, setPreferences] = useState(() => [...NOTIFICATION_TYPES])
  const preferencesRef = useRef(preferences)
  const userIdRef = useRef(user?.id ?? null)
  userIdRef.current = user?.id ?? null
  // True only after the user toggles a preference: the initial/hydrated values must never
  // be PATCHed back (that used to overwrite the server preferences on every page load).
  const userEditedPreferencesRef = useRef(false)
  const storageKey = user?.username ? `${PREFERENCES_STORAGE_KEY}:${user.username}` : PREFERENCES_STORAGE_KEY
  const changePreferences = useCallback((updater) => {
    userEditedPreferencesRef.current = true
    setPreferences(updater)
  }, [])
  const togglePreference = useCallback((type) => {
    changePreferences((prev) => (prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type]))
  }, [changePreferences])
  const shownToasts = useRef(new Set())
  const { t } = useTranslation()
  // The websockets outlive the renders: they hand every event to the latest handler (current
  // role, language and callbacks), assigned below.
  const handleEventRef = useRef(() => {})
  const handleStaffEventRef = useRef(() => {})
  const inRouter = useInRouterContext()
  const navigateRef = useRef(null)
  // A staff link: the focus target (the page highlights what it names), then the path.
  const openLink = useCallback((link, { replace = false } = {}) => {
    if (!link?.path) return
    if (link.focus) setFocusTarget(link.focus)
    if (navigateRef.current) navigateRef.current(link.path, { replace })
    else if (replace) window.location.replace(link.path)
    else window.location.assign(link.path)
  }, [])
  useNotificationClicks({ user: enabled ? user : null, openLink })

  // Transient feedback (save results, errors) that is not stored in the notification history.
  const addToast = useCallback(({ title, text, color = 'success' }) => {
    const toastColor = TOAST_COLORS[color] || 'blue'
    toasts.show({ title, message: text ?? null, color: toastColor, withBorder: true, autoClose: TOAST_LIFETIME_MS, 'data-test-subj': 'toast', 'data-toast-color': toastColor, closeButtonProps: { 'data-test-subj': 'toast-close' } })
  }, [])

  const notificationsStorageKey = user?.id
    ? `${NOTIFICATIONS_STORAGE_KEY}:${user.id}`
    : NOTIFICATIONS_STORAGE_KEY

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !user?.id) {
      setNotifications([])
      return
    }
    removeLegacyNotificationHistory()
    try {
      const stored = JSON.parse(window.localStorage.getItem(notificationsStorageKey) || '[]')
      if (Array.isArray(stored)) {
        setNotifications(stored.slice(0, MAX_STORED_NOTIFICATIONS).map((item) => ({
          ...item,
          toastVisible: false,
          onClick: undefined,
        })))
      }
    } catch (error) {
      console.warn('[NotificationProvider] invalid saved notifications', error)
    }
  }, [enabled, user?.id, notificationsStorageKey])

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !user?.id) return
    const serializable = notifications.slice(0, MAX_STORED_NOTIFICATIONS).map(({ onClick: _onClick, ...item }) => item)
    window.localStorage.setItem(notificationsStorageKey, JSON.stringify(serializable))
  }, [enabled, user?.id, notifications, notificationsStorageKey])

  useEffect(() => {
    if (!enabled) {
      setNotifications([])
      setPanelOpen(false)
      setFocusTarget(null)
    }
  }, [enabled])

  // After the login and at start-up with a valid session: this device's push subscription goes to
  // the user signed in now, and the session keeps the events the server pushes to this user.
  const pushSession = enabled && can(user, 'notifications.push') && Boolean(user?.id) && !user?.session_unverified
  const pushConfigRef = useRef(null)
  useEffect(() => {
    pushConfigRef.current = null
    if (!pushSession) return undefined
    let current = true
    const read = () => getPushConfig().then((config) => {
      if (current) pushConfigRef.current = config
      return config
    })
    read()
      .then((config) => (config.enabled ? resyncPush(config.publicKey) : null))
      .catch((error) => console.warn('[NotificationProvider] push resync failed', error))
    // a failed read keeps the last configuration known
    const refresh = () => {
      if (document.visibilityState === 'visible') read().catch(() => {})
    }
    const timer = window.setInterval(refresh, PUSH_CONFIG_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      current = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [pushSession, user?.id])

  useEffect(() => {
    if (!enabled) return
    if (typeof window === 'undefined') return

    const known = (type) => Object.prototype.hasOwnProperty.call(notificationTypes, type)
    // Prefer server-side per-user preferences when available
    if (user?.notification_preferences && Array.isArray(user.notification_preferences)) {
      setPreferences(user.notification_preferences.filter(known))
      return
    }

    const stored = window.localStorage.getItem(storageKey)
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
          setPreferences(parsed.filter(known))
          return
        }
      } catch (error) {
        console.warn('[NotificationProvider] invalid saved notification preferences', error)
      }
    }

    if (user?.role) {
      setPreferences(defaultPreferencesFor(user.role))
    }
  }, [enabled, user?.notification_preferences, user?.role, storageKey, notificationTypes])

  useEffect(() => {
    if (!enabled) return
    if (typeof window === 'undefined') return
    preferencesRef.current = preferences
    window.localStorage.setItem(storageKey, JSON.stringify(preferences))

    // Persist per-user preferences to backend only when the user changed them.
    if (!userEditedPreferencesRef.current) return
    const serverPreferences = JSON.stringify(user?.notification_preferences || null)
    if (user?.id && serverPreferences !== JSON.stringify(preferences)) {
      // background save: the panel already shows the choice, a failure is only logged
      apiFetch('/me/', { method: 'PATCH', body: { notification_preferences: preferences } })
        .catch((err) => console.warn('[NotificationProvider] saving notification preferences failed', err?.status || err))
    }
  }, [enabled, preferences, user?.id, user?.notification_preferences, storageKey])

  // The operations channel (/ws/operations/, every role): the realtime indicator, the session's
  // close codes, the toasts and the pages' refetch signal.
  useEffect(() => {
    if (!enabled) return
    if (typeof window === 'undefined') return

    const socketUrl = absoluteSocketUrl(getApiConfig()?.websocket?.operations || '/ws/operations/')
    if (!socketUrl) {
      console.warn('[NotificationProvider] no websocket URL available')
      return
    }

    const dispose = openRealtimeSocket(socketUrl, {
      label: 'NotificationProvider',
      onOpen: ({ gap }) => {
        setRealtime('live')
        // events sent while the socket was closed are lost: every page reloads (oilmill:resync)
        if (gap) window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'websocket' } }))
      },
      onMessage: (payload) => handleEventRef.current(payload),
      onClose: (event, { reconnect, isDisposed }) => {
        setRealtime('polling')
        const authLost = () => window.dispatchEvent(new CustomEvent('oilmill:auth-lost', { detail: { code: event.code } }))
        // 4403 = role not allowed on this channel: retrying is pointless.
        if (event.code === 4403) {
          authLost()
          return
        }
        // 4401 = this session ended (logout, account disabled, password reset). Ask the API
        // before giving up: if the session is still valid, reconnect instead of going silent.
        if (event.code === 4401) {
          apiFetch('/me/')
            .then(() => reconnect())
            .catch((error) => {
              if (isDisposed()) return
              if (error instanceof ApiError && (error.status === 401 || error.status === 403)) authLost()
              else reconnect()
            })
          return
        }
        // 4000 (permissions changed) and network drops reconnect with backoff.
        reconnect()
      },
    })

    return () => {
      dispose()
      setRealtime('connecting')
    }
  }, [enabled])

  // The staff channel (/ws/staff/, STAFF only: amministrazione-sian-pacchetti.md §1.4): the
  // events of the administration packages, ids and states only. E0 forwards them to the pages
  // (onDataChanged) and shows no toast; WP-NOT adds its toasts in handleStaffEventRef (§7.5).
  // A secondary channel: it never moves the realtime indicator and never signs the user out
  // (the operations channel owns the session). A refusal (4403) stops it, any other close
  // reconnects with the backoff, and a reconnection after a gap emits `oilmill:resync`.
  const staffChannel = enabled && can(user, 'staff_alerts.read')
  useEffect(() => {
    if (!staffChannel) return
    if (typeof window === 'undefined') return

    const socketUrl = absoluteSocketUrl(getApiConfig()?.websocket?.staff || '/ws/staff/')
    if (!socketUrl) return

    return openRealtimeSocket(socketUrl, {
      label: 'NotificationProvider:staff',
      onOpen: ({ gap }) => {
        if (gap) window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'staff_websocket' } }))
      },
      onMessage: (payload) => handleStaffEventRef.current(payload),
      onClose: (event, { reconnect }) => {
        if (event.code === 4403) return
        reconnect()
      },
    })
  }, [staffChannel])

  // Stable callbacks: the context value below changes only with the state it carries.
  const markAsRead = useCallback((id) => {
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read: true } : item)))
  }, [])

  const markAsUnread = useCallback((id) => {
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read: false } : item)))
  }, [])

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })))
  }, [])

  const hideToast = useCallback((id) => {
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, toastVisible: false } : item)))
  }, [])

  const removeNotification = useCallback((id) => {
    setNotifications((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clearAllNotifications = useCallback(() => setNotifications([]), [])

  const openPanel = useCallback(() => setPanelOpen(true), [])
  const closePanel = useCallback(() => setPanelOpen(false), [])
  const clearFocusTarget = useCallback(() => setFocusTarget(null), [])

  const notify = useCallback(({ type = 'info', title, message, payload = null, onClick = null, eventType = null, openPanelOnClick = true }) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    const entry = {
      id,
      type,
      title,
      message,
      payload,
      eventType,
      createdAt: new Date().toISOString(),
      read: false,
      toastVisible: true,
      onClick: () => {
        markAsRead(id)
        if (typeof onClick === 'function') {
          onClick()
        } else if (openPanelOnClick) {
          openPanel()
        }
      },
    }

    setNotifications((prev) => {
      let visibleCount = 0
      return [entry, ...prev]
        .map((item) => (item.toastVisible && ++visibleCount > MAX_VISIBLE_TOASTS ? { ...item, toastVisible: false } : item))
        .slice(0, MAX_STORED_NOTIFICATIONS)
    })

    // the push brings the system notification only for an event the server pushes to this
    // subscribed device (the office's events wait for AdminPolicy.push_staff_events)
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      const pushConfig = pushConfigRef.current
      currentSubscription()
        .catch(() => null) // unknown: the socket's notification shows
        .then((subscription) => {
          if (subscription && pushConfig?.enabled && pushConfig.pushEvents.includes(eventType)) return
          return navigator.serviceWorker?.ready.then((registration) => registration.showNotification(title, {
            body: message,
            tag: id,
            renotify: true,
            data: { eventType, payload },
          })).catch(() => new Notification(title, { body: message, tag: id, renotify: true }))
        })
        .catch((error) => console.error('Web Notification failed', error))
    }

    return id
  }, [markAsRead, openPanel])

  // Events of the staff channel: the pages' refetch signal (onDataChanged with the event's
  // prefix), with its ids; then, for the office's types of §7.3 the user chose, a toast with a
  // generic text and its link (staffEvents.js). The synchronisation events (credit.updated,
  // stock.updated...) only refresh the pages.
  handleStaffEventRef.current = (payload) => {
    if (!payload || typeof payload.event !== 'string' || !payload.event) {
      console.warn('[NotificationProvider] staff payload missing event')
      return
    }
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: staffEventDetail(payload) }))

    if (!isStaffToastType(payload.event)) return
    if (payload.actor_id != null && payload.actor_id === userIdRef.current) return
    if (!preferencesRef.current.includes(payload.event)) return
    const toast = staffToast(payload, t)
    notify({
      type: toast.kind,
      title: toast.title,
      message: toast.message,
      payload: storedStaffPayload(payload),
      eventType: payload.event,
      // a toast without a page to open (the SIAN registry before wave F) is not clickable
      onClick: toast.link ? () => openLink(toast.link) : null,
      openPanelOnClick: false,
    })
  }

  // Events from the operations websocket (the effect above): refetch signal, then the toast.
  handleEventRef.current = (payload) => {
    if (!payload || !payload.event) {
      console.warn('[NotificationProvider] websocket payload missing event', payload)
      return
    }

    // Pages refetch what changed (independently of the user's toast preferences, and also
    // for our own actions: the same account can be open on several tablets).
    window.dispatchEvent(new CustomEvent(DATA_CHANGED_EVENT, { detail: { event: payload.event, id: payload.id } }))

    // No toast for what this user just did.
    if (payload.actor_id != null && payload.actor_id === userIdRef.current) {
      return
    }
    if (!preferencesRef.current.includes(payload.event)) {
      return
    }

    // weighings and queue: the page this role may open, or no click at all
    const link = notificationLink(payload.event, payload, user)
    const openOperationalLink = link ? () => openLink(link) : null

    switch (payload.event) {
      case 'customer.created': {
        notify({
          type: 'success',
          title: t('notification_events.titles.customer_created'),
          message: t('notification_events.messages.customer_created_generic', { number: payload.customer_number }),
          payload,
          eventType: payload.event,
          onClick: () => setFocusTarget({ type: 'customer', page: customerPage, id: payload.id }),
          openPanelOnClick: false,
        })
        break
      }
      case 'customer.updated': {
        notify({
          type: 'info',
          title: t('notification_events.titles.customer_updated'),
          message: t('notification_events.messages.customer_updated_generic', { number: payload.customer_number }),
          payload,
          eventType: payload.event,
          onClick: () => setFocusTarget({ type: 'customer', page: customerPage, id: payload.id }),
          openPanelOnClick: false,
        })
        break
      }
      case 'weighing.created': {
        notify({
          type: 'info',
          title: t('notification_events.titles.weighing_created'),
          // net_kg: a decimal string ("412.500"), formatted for people ("412,5 kg")
          message: payload.customer_number
            ? t('notification_events.messages.weighing_created_with_number', { number: payload.customer_number, kg: formatKg(payload.net_kg) })
            : t('notification_events.messages.weighing_created_generic', { kg: formatKg(payload.net_kg) }),
          payload,
          eventType: payload.event,
          onClick: openOperationalLink,
          openPanelOnClick: false,
        })
        break
      }
      case 'weighing.updated': {
        notify({
          type: 'warning',
          title: t('notification_events.titles.weighing_updated'),
          message: payload.customer_number
            ? t('notification_events.messages.weighing_updated_with_number', { id: payload.id, number: payload.customer_number, kg: formatKg(payload.net_kg) })
            : t('notification_events.messages.weighing_updated_generic', { id: payload.id, kg: formatKg(payload.net_kg) }),
          payload,
          eventType: payload.event,
          onClick: openOperationalLink,
          openPanelOnClick: false,
        })
        break
      }
      case 'queue.created': {
        notify({
          type: 'info',
          title: t('notification_events.titles.queue_created'),
          message: t('notification_events.messages.queue_created', { queue_number: payload.queue_number, number: payload.customer_number }),
          payload,
          eventType: payload.event,
          onClick: openOperationalLink,
          openPanelOnClick: false,
        })
        break
      }
      case 'queue.updated': {
        notify({
          type: 'warning',
          title: t('notification_events.titles.queue_updated'),
          message: t('notification_events.messages.queue_updated', { queue_number: payload.queue_number, status: payload.status }),
          payload,
          eventType: payload.event,
          onClick: openOperationalLink,
          openPanelOnClick: false,
        })
        break
      }
      default:
        notify({
          type: 'info',
          title: payload.event,
          message: payload.message || t('notification_events.messages.new_notification'),
          payload,
          eventType: payload.event,
          onClick: () => openPanel(),
        })
        break
    }
  }

  const activateNotification = useCallback((notification) => {
    if (!notification) return
    markAsRead(notification.id)
    const payload = notification.payload || {}
    if (isStaffToastType(notification.eventType)) {
      setPanelOpen(false)
      openLink(staffLink({ ...payload, event: notification.eventType }))
      return
    }
    setPanelOpen(false)
    const link = notificationLink(notification.eventType, payload, user)
    if (link) {
      openLink(link)
      return
    }
    const customerEvent = ['customer.created', 'customer.updated'].includes(notification.eventType)
    if (customerEvent && payload.id) setFocusTarget({ type: 'customer', page: customerPage, id: payload.id })
  }, [customerPage, markAsRead, openLink, user])

  const openPanelLink = useCallback((link) => {
    setPanelOpen(false)
    openLink(link)
  }, [openLink])

  // The history's visible entries as toasts; a toast closed by hand or by time is hidden in it.
  useEffect(() => {
    const visible = enabled ? notifications.filter((item) => item.toastVisible) : []
    const visibleIds = new Set(visible.map((item) => item.id))
    for (const id of shownToasts.current) {
      if (!visibleIds.has(id)) {
        shownToasts.current.delete(id)
        toasts.hide(id)
      }
    }
    for (const notification of visible) {
      if (shownToasts.current.has(notification.id)) continue
      shownToasts.current.add(notification.id)
      const color = TOAST_COLORS[notification.type] || 'blue'
      toasts.show({
        id: notification.id,
        title: notification.title,
        message: notification.message,
        color,
        withBorder: true,
        autoClose: TOAST_LIFETIME_MS,
        onClose: () => hideToast(notification.id),
        onClick: (event) => {
          if (event?.target?.closest?.('button')) return
          notification.onClick?.()
          hideToast(notification.id)
        },
        style: { cursor: 'pointer' },
        'data-test-subj': 'toast',
        'data-toast-color': color,
        closeButtonProps: { 'data-test-subj': 'toast-close' },
      })
    }
  }, [enabled, notifications, hideToast])

  const unreadCount = notifications.filter((item) => !item.read).length
  useEffect(() => {
    if (enabled) setAppBadge(unreadCount)
    else clearAppBadge()
  }, [enabled, unreadCount])

  const contextValue = useMemo(
    () => ({
      notifications,
      preferences,
      notificationTypes,
      notify,
      addToast,
      hideToast,
      removeNotification,
      markAsRead,
      markAsUnread,
      markAllRead,
      clearAllNotifications,
      togglePreference,
      panelOpen,
      openPanel,
      closePanel,
      focusTarget,
      setFocusTarget,
      clearFocusTarget,
      unreadCount,
      activateNotification,
    }),
    [
      notifications, preferences, notificationTypes, panelOpen, focusTarget, notify, addToast, hideToast, removeNotification,
      markAsRead, markAsUnread, markAllRead, clearAllNotifications, togglePreference, openPanel, closePanel,
      clearFocusTarget, unreadCount, activateNotification,
    ]
  )

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
      {enabled && inRouter && <RouterBridge navigateRef={navigateRef} />}
      {enabled && (
        <>
          <NotificationPanel
            open={panelOpen}
            user={user}
            onOpenLink={openPanelLink}
            notifications={notifications}
            notificationTypes={notificationTypes}
            preferences={preferences}
            onTogglePreference={togglePreference}
            onMarkAllRead={markAllRead}
            onClearAll={clearAllNotifications}
            onRemoveNotification={removeNotification}
            onToggleRead={(id) => {
              const notification = notifications.find((item) => item.id === id)
              if (notification?.read) {
                markAsUnread(id)
              } else {
                markAsRead(id)
              }
            }}
            onActivateNotification={activateNotification}
            onClose={closePanel}
          />
        </>
      )}
    </NotificationContext.Provider>
  )
}

export function useNotificationContext() {
  const context = useContext(NotificationContext)
  if (!context) {
    throw new Error('useNotificationContext must be used within NotificationProvider')
  }
  return context
}
