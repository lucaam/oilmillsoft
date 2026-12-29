import { useEffect, useRef } from 'react'
import { takeLaunchNotification } from '../../pwa/launch'
import { NOTIFICATION_CLICK, notificationData } from '../../pwa/notificationData'
import { notificationLink } from './notificationLinks'

// The click on a system notification opens its page with the router: the message of the service
// worker to an open window, or the address of the window it opened (pwa/launch.js).
export default function useNotificationClicks({ user, openLink }) {
  const latest = useRef({ user, openLink })
  latest.current = { user, openLink }
  const signedIn = Boolean(user?.id)

  useEffect(() => {
    if (!signedIn) return undefined
    const open = (event, data, options) => {
      const link = notificationLink(event, data, latest.current.user)
      if (link) latest.current.openLink(link, options)
    }
    const launch = takeLaunchNotification()
    if (launch) open(launch.event, launch.data, { replace: true })

    const container = typeof navigator === 'undefined' ? null : navigator.serviceWorker
    if (!container) return undefined
    const onMessage = (message) => {
      if (message.data?.type !== NOTIFICATION_CLICK) return
      const data = notificationData(message.data.data)
      if (data.event) open(data.event, data)
    }
    container.addEventListener('message', onMessage)
    return () => container.removeEventListener('message', onMessage)
  }, [signedIn])
}
