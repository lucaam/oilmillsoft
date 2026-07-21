import { useNotificationContext } from '../notifications/NotificationProvider'

export default function useNotifications() {
  return useNotificationContext()
}
