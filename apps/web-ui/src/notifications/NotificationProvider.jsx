import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { getApiConfig } from '../config'
import { ApiError, DATA_CHANGED_EVENT, RESYNC_EVENT, apiFetch } from '../lib/api'
import { setRealtime } from '../offline/network'
import NotificationPanel from '../components/NotificationPanel'
import { EuiGlobalToastList } from '@elastic/eui'
import { useTranslation } from 'react-i18next'

const NotificationContext = createContext(null)

const NOTIFICATION_TYPES = {
  'customer.created': 'customer.created',
  'customer.updated': 'customer.updated',
  'weighing.created': 'weighing.created',
  'weighing.updated': 'weighing.updated',
  'queue.created': 'queue.created',
  'queue.updated': 'queue.updated',
}

const DEFAULT_PREFERENCES = {
  admin: Object.keys(NOTIFICATION_TYPES),
  office: Object.keys(NOTIFICATION_TYPES),
  tablet: ['customer.created', 'weighing.created', 'weighing.updated'],
  viewer: [], // cannot open customers: a toast would lead nowhere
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
const TOAST_COLORS = { success: 'success', error: 'danger', warning: 'warning', info: 'primary' }
const TOAST_ICONS = { success: 'checkCircleFill', error: 'error', warning: 'warning', info: 'info' }

function decodeBase64Url(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0))
}

function getDefaultPreferences(role) {
  return DEFAULT_PREFERENCES[role] || Object.keys(NOTIFICATION_TYPES)
}

export function NotificationProvider({ children, user, enabled = true }) {
  const [notifications, setNotifications] = useState([])
  const [panelOpen, setPanelOpen] = useState(false)
  const [focusTarget, setFocusTarget] = useState(null)
  // a new customer opens where the role works: the office's registry (search + highlight),
  // the tablet/forklift's customers view
  const customerPage = ['superuser', 'admin', 'office'].includes(user?.role) ? 'customers' : 'tablet_customers'
  const [permission, setPermission] = useState('default')
  const [preferences, setPreferences] = useState(Object.keys(NOTIFICATION_TYPES))
  const preferencesRef = useRef(preferences)
  const userIdRef = useRef(user?.id ?? null)
  userIdRef.current = user?.id ?? null
  // True only after the user toggles a preference: the initial/hydrated values must never
  // be PATCHed back (that used to overwrite the server preferences on every page load).
  const userEditedPreferencesRef = useRef(false)
  const storageKey = user?.username ? `${PREFERENCES_STORAGE_KEY}:${user.username}` : PREFERENCES_STORAGE_KEY
  const changePreferences = (updater) => {
    userEditedPreferencesRef.current = true
    setPreferences(updater)
  }
  const timers = useRef({})
  const [appToasts, setAppToasts] = useState([])
  const { t } = useTranslation()

  // Transient feedback (save results, errors) that is not stored in the notification history.
  const addToast = ({ title, text, color = 'success', iconType }) => {
    const id = `app-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const icon = iconType || TOAST_ICONS[{ danger: 'error', success: 'success', warning: 'warning' }[color] || 'info']
    setAppToasts((prev) => [...prev, { id, title, text, color, iconType: icon, isAppToast: true }])
  }
  const removeAppToast = (id) => setAppToasts((prev) => prev.filter((toast) => toast.id !== id))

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
    const serializable = notifications.slice(0, MAX_STORED_NOTIFICATIONS).map(({ onClick, ...item }) => item)
    window.localStorage.setItem(notificationsStorageKey, JSON.stringify(serializable))
  }, [enabled, user?.id, notifications, notificationsStorageKey])

  useEffect(() => {
    if (!enabled) {
      setNotifications([])
      setPanelOpen(false)
      setFocusTarget(null)
      return
    }
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermission(Notification.permission)
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    if (typeof window === 'undefined') return

    // Prefer server-side per-user preferences when available
    if (user?.notification_preferences && Array.isArray(user.notification_preferences)) {
      setPreferences(user.notification_preferences.filter((type) => type in NOTIFICATION_TYPES))
      return
    }

    const stored = window.localStorage.getItem(storageKey)
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
          setPreferences(parsed.filter((type) => type in NOTIFICATION_TYPES))
          return
        }
      } catch (error) {
        console.warn('[NotificationProvider] invalid saved notification preferences', error)
      }
    }

    if (user?.role) {
      setPreferences(getDefaultPreferences(user.role))
    }
  }, [enabled, user?.notification_preferences, user?.role, storageKey])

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
  }, [enabled, preferences, user?.id, storageKey])

  useEffect(() => {
    if (!enabled) return
    if (typeof window === 'undefined') return

    const config = getApiConfig()
    const wsOrigin = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`
    const configuredUrl = config?.websocket?.operations || '/ws/operations/'
    // Absolute URL: older tablet browsers throw on relative WebSocket URLs.
    const socketUrl = configuredUrl.startsWith('/') ? `${wsOrigin}${configuredUrl}` : configuredUrl
    if (!socketUrl) {
      console.warn('[NotificationProvider] no websocket URL available')
      return
    }

    let socket = null
    let retryCount = 0
    let retryTimer = null
    let disposed = false
    // the first open is the page's start (it loads its data itself); every later one follows a
    // gap in which events were lost
    let everOpened = false

    const scheduleReconnect = () => {
      if (disposed) return
      if (retryTimer) clearTimeout(retryTimer)
      const delay = Math.min(30000, 1000 * 2 ** retryCount)
      retryCount += 1
      retryTimer = window.setTimeout(() => {
        if (!disposed) connect()
      }, delay)
    }

    // The network is back: reconnect now instead of waiting for the backoff (up to 30 s).
    const reconnectNow = () => {
      if (disposed || !retryTimer) return
      clearTimeout(retryTimer)
      retryTimer = null
      retryCount = 0
      connect()
    }

    const isNotificationEnabled = (eventType) => preferencesRef.current.includes(eventType)

    const handleIncomingEvent = (payload) => {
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
      if (!isNotificationEnabled(payload.event)) {
        return
      }

      switch (payload.event) {
        case 'customer.created': {
          notify({
            type: 'success',
            title: t('notification_events.titles.customer_created'),
            message: payload.full_name
              ? t('notification_events.messages.customer_created_with_name', { name: payload.full_name })
              : t('notification_events.messages.customer_created_generic', { number: payload.customer_number }),
            payload,
            eventType: payload.event,
            onClick: () => setFocusTarget({ type: 'customer', page: customerPage, id: payload.id, label: payload.full_name || payload.customer_number }),
            openPanelOnClick: false,
          })
          break
        }
        case 'customer.updated': {
          notify({
            type: 'info',
            title: t('notification_events.titles.customer_updated'),
            message: payload.full_name
              ? t('notification_events.messages.customer_updated_with_name', { name: payload.full_name })
              : t('notification_events.messages.customer_updated_generic', { number: payload.customer_number }),
            payload,
            eventType: payload.event,
            onClick: () => setFocusTarget({ type: 'customer', page: customerPage, id: payload.id, label: payload.full_name || payload.customer_number }),
            openPanelOnClick: false,
          })
          break
        }
        case 'weighing.created': {
          notify({
            type: 'info',
            title: t('notification_events.titles.weighing_created'),
            message: payload.customer_number
              ? t('notification_events.messages.weighing_created_with_number', { number: payload.customer_number })
              : t('notification_events.messages.weighing_created_generic'),
            payload,
            eventType: payload.event,
            onClick: () => setFocusTarget({ type: 'weighing', page: 'weighings', id: payload.id, label: `${payload.customer_number || 'Customer'} • ${payload.net_kg} kg` }),
            openPanelOnClick: false,
          })
          break
        }
        case 'weighing.updated': {
          notify({
            type: 'warning',
            title: t('notification_events.titles.weighing_updated'),
            message: payload.customer_number
              ? t('notification_events.messages.weighing_updated_with_number', { id: payload.id, number: payload.customer_number })
              : t('notification_events.messages.weighing_updated_generic', { id: payload.id }),
            payload,
            eventType: payload.event,
            onClick: () => setFocusTarget({ type: 'weighing', page: 'weighings', id: payload.id, label: `${payload.customer_number || 'Customer'} • ${payload.net_kg} kg` }),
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
            onClick: () => setFocusTarget({ type: 'queue', page: 'queue', id: payload.id, label: `Coda #${payload.queue_number}` }),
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
            onClick: () => setFocusTarget({ type: 'queue', page: 'queue', id: payload.id, label: `Coda #${payload.queue_number}` }),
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

    const connect = () => {
      try {
        socket = new WebSocket(socketUrl)
      } catch (error) {
        console.warn('[NotificationProvider] cannot open websocket', error)
        scheduleReconnect()
        return
      }

      socket.addEventListener('open', () => {
        retryCount = 0
        retryTimer = null
        setRealtime('live')
        // events sent while the socket was closed are lost: every page reloads (oilmill:resync)
        if (everOpened) window.dispatchEvent(new CustomEvent(RESYNC_EVENT, { detail: { source: 'websocket' } }))
        everOpened = true
      })

      socket.addEventListener('message', (event) => {
        try {
          const payload = JSON.parse(event.data)
          handleIncomingEvent(payload)
        } catch (error) {
          console.warn('Invalid websocket payload', error)
        }
      })

      socket.addEventListener('error', (event) => {
        console.warn('Notifications websocket error', event)
      })

      // After logout/unmount the cleanup sets `disposed`: never reconnect a zombie socket
      // (that produced duplicate toasts after the next login).
      socket.addEventListener('close', (event) => {
        if (disposed) return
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
            .then(() => scheduleReconnect())
            .catch((error) => {
              if (disposed) return
              if (error instanceof ApiError && (error.status === 401 || error.status === 403)) authLost()
              else scheduleReconnect()
            })
          return
        }
        // 4000 (permissions changed) and network drops reconnect with backoff.
        scheduleReconnect()
      })
    }

    connect()
    window.addEventListener('online', reconnectNow)

    return () => {
      disposed = true
      window.removeEventListener('online', reconnectNow)
      setRealtime('connecting')
      if (retryTimer) {
        clearTimeout(retryTimer)
      }
      if (socket) {
        socket.close()
      }
    }
  }, [enabled])

  useEffect(() => {
    return () => {
      Object.values(timers.current).forEach((timerId) => clearTimeout(timerId))
    }
  }, [])

  const notify = ({ type = 'info', title, message, payload = null, onClick = null, eventType = null, openPanelOnClick = true }) => {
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

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        navigator.serviceWorker?.ready.then((registration) => registration.showNotification(title, {
          body: message,
          tag: id,
          renotify: true,
          data: { eventType, payload },
        })).catch(() => new Notification(title, { body: message, tag: id, renotify: true }))
      } catch (error) {
        console.error('Web Notification failed', error)
      }
    }

    return id
  }

  const hideToast = (id) => {
    if (timers.current[id]) {
      clearTimeout(timers.current[id])
      delete timers.current[id]
    }
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, toastVisible: false } : item)))
  }

  const removeNotification = (id) => {
    if (timers.current[id]) {
      clearTimeout(timers.current[id])
      delete timers.current[id]
    }
    setNotifications((prev) => prev.filter((item) => item.id !== id))
  }

  const markAsRead = (id) => {
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read: true } : item)))
  }

  const markAsUnread = (id) => {
    setNotifications((prev) => prev.map((item) => (item.id === id ? { ...item, read: false } : item)))
  }

  const markAllRead = () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })))
  }

  const clearAllNotifications = () => {
    Object.values(timers.current).forEach((timerId) => clearTimeout(timerId))
    timers.current = {}
    setNotifications([])
  }

  const requestPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported'
    }
    const result = await Notification.requestPermission()
    setPermission(result)
    if (result === 'granted' && 'serviceWorker' in navigator && 'PushManager' in window && user?.id) {
      try {
        const { public_key: publicKey } = (await apiFetch('/notifications/push/')) || {}
        if (publicKey) {
          const registration = await navigator.serviceWorker.ready
          const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeBase64Url(publicKey) })
          await apiFetch('/notifications/push/', { method: 'POST', body: { subscription: subscription.toJSON() } })
        }
      } catch (error) {
        console.warn('[NotificationProvider] push subscription failed', error)
      }
    }
    return result
  }

  const openPanel = () => setPanelOpen(true)
  const closePanel = () => setPanelOpen(false)
  const clearFocusTarget = () => setFocusTarget(null)

  const activateNotification = (notification) => {
    if (!notification) return
    markAsRead(notification.id)
    const payload = notification.payload || {}
    const targets = {
      'customer.created': customerPage,
      'customer.updated': customerPage,
      'weighing.created': 'weighings',
      'weighing.updated': 'weighings',
      'queue.created': 'queue',
      'queue.updated': 'queue',
    }
    const page = targets[notification.eventType]
    if (page && payload.id) {
      setFocusTarget({ type: notification.eventType.startsWith('customer') ? 'customer' : notification.eventType.startsWith('weighing') ? 'weighing' : 'queue', page, id: payload.id })
    }
    setPanelOpen(false)
  }

  const contextValue = useMemo(
    () => ({
      notifications,
      preferences,
      notificationTypes: NOTIFICATION_TYPES,
      notify,
      addToast,
      hideToast,
      removeNotification,
      markAsRead,
      markAsUnread,
      markAllRead,
      clearAllNotifications,
      togglePreference: (notificationType) => {
        changePreferences((prev) => {
          const next = prev.includes(notificationType)
            ? prev.filter((type) => type !== notificationType)
            : [...prev, notificationType]
          return next
        })
      },
      panelOpen,
      openPanel,
      closePanel,
      focusTarget,
      setFocusTarget,
      clearFocusTarget,
      notificationPermission: permission,
      requestPermission,
      unreadCount: notifications.filter((item) => !item.read).length,
      activateNotification,
    }),
    [notifications, preferences, panelOpen, focusTarget, permission]
  )

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}
      <EuiGlobalToastList
        side="right"
        toastLifeTimeMs={TOAST_LIFETIME_MS}
        dismissToast={(toast) => (toast.isAppToast ? removeAppToast(toast.id) : hideToast(toast.id))}
        toasts={[
          ...appToasts,
          ...(enabled ? notifications.filter((item) => item.toastVisible).map((notification) => ({
            id: notification.id,
            title: notification.title,
            color: TOAST_COLORS[notification.type] || 'primary',
            iconType: TOAST_ICONS[notification.type] || 'info',
            text: <p>{notification.message}</p>,
            onClick: (event) => {
              if (event?.target?.closest?.('button')) return
              notification.onClick?.()
              hideToast(notification.id)
            },
          })) : []),
        ]}
      />
      {enabled && (
        <>          <NotificationPanel
            open={panelOpen}
            notifications={notifications}
            notificationTypes={NOTIFICATION_TYPES}
            preferences={preferences}
            onTogglePreference={(type) => changePreferences((prev) => prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type])}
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
            notificationPermission={permission}
            onRequestPermission={requestPermission}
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
