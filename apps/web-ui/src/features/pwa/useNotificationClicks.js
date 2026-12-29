import { useEffect, useRef } from 'react'
import { keepNotificationClick, takeLaunchNotification } from '../../pwa/launch'
import { NOTIFICATION_CLICK, notificationData } from '../../pwa/notificationData'
import { notificationLink } from './notificationLinks'

// The click on a system notification opens its page with the router: the message of the service
// worker to an open window, or the address of the window it opened (pwa/launch.js). Before the
// login the click waits, and opens once the user is known.
export default function useNotificationClicks({ user, openLink }) {
  const latest = useRef({ user, openLink })
  latest.current = { user, openLink }
  const signedIn = Boolean(user?.id)

  const open = (event, data, options) => {
    const link = notificationLink(event, data, latest.current.user)
    if (link) latest.current.openLink(link, options)
  }

  useEffect(() => {
    const container = typeof navigator === 'undefined' ? null : navigator.serviceWorker
    if (!container) return undefined
    const onMessage = (message) => {
      if (message.data?.type !== NOTIFICATION_CLICK) return
      const data = notificationData(message.data.data)
      if (!data.event) return
      if (latest.current.user?.id) open(data.event, data)
      else keepNotificationClick({ event: data.event, data })
    }
    container.addEventListener('message', onMessage)
    return () => container.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (!signedIn) return
    const click = takeLaunchNotification()
    if (click) open(click.event, click.data, { replace: true })
  }, [signedIn])
}
