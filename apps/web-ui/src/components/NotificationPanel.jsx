import { useTranslation } from 'react-i18next'
import { Accordion, ActionIcon, Box, Button, Drawer, Group, Paper, Stack, Switch, Text } from '@mantine/core'
import { IconTrash } from '@tabler/icons-react'
import useLayoutMode from '../hooks/useLayoutMode'
import { formatDateTime } from '../lib/format'
import { can } from '../capabilities'
import StaffAlertSummary from '../features/notifications/StaffAlertSummary'
import EmptyState from '../ui/EmptyState'

const byUnreadThenNewest = (a, b) => (a.read === b.read ? new Date(b.createdAt) - new Date(a.createdAt) : a.read ? 1 : -1)

// The notification centre. For the office it opens with the counts of what needs attention
// (StaffAlertSummary); `onOpenLink` follows the link of a count.
export default function NotificationPanel({
  open,
  user = null,
  onOpenLink,
  notifications,
  notificationTypes = {},
  preferences = [],
  onTogglePreference,
  onMarkAllRead,
  onClearAll,
  onRemoveNotification,
  onToggleRead,
  onActivateNotification,
  onClose,
  notificationPermission,
  onRequestPermission,
}) {
  const { t } = useTranslation()
  const { layout } = useLayoutMode()
  const unreadCount = notifications.filter((item) => !item.read).length
  const sorted = [...notifications].sort(byUnreadThenNewest)

  return (
    <Drawer
      opened={open}
      onClose={onClose}
      position="right"
      size={layout === 'phone' ? '100%' : 460}
      // the title is <h2 id="notifications-panel-title">, the dialog is labelled by it
      id="notifications-panel"
      title={t('notifications_panel.title')}
      styles={{ title: { fontWeight: 650, fontSize: 'var(--mantine-font-size-lg)' } }}
      closeButtonProps={{ 'aria-label': t('ui.close'), 'data-test-subj': 'drawer-close' }}
      attributes={{ content: { 'data-test-subj': 'notifications-panel' } }}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">{t('notifications_panel.unread_count', { count: unreadCount })}</Text>
        {can(user, 'staff_alerts.read') && <StaffAlertSummary user={user} onOpenLink={onOpenLink} />}
        <Group gap="xs">
          <Button size="xs" onClick={onMarkAllRead} disabled={unreadCount === 0} data-test-subj="notifications-mark-all">{t('notifications_panel.mark_all')}</Button>
          <Button size="xs" variant="subtle" color="gray" onClick={onClearAll} disabled={notifications.length === 0} data-test-subj="notifications-clear-all">{t('notifications_panel.clear_all')}</Button>
        </Group>

        <Accordion variant="contained" chevronPosition="right">
          <Accordion.Item value="preferences">
            <Accordion.Control data-test-subj="notifications-preferences">{t('notifications_panel.preferences_title')}</Accordion.Control>
            <Accordion.Panel>
              <Stack gap="xs">
                {onTogglePreference && Object.keys(notificationTypes).map((type) => (
                  <Switch
                    key={type}
                    size="sm"
                    label={t(`notification_events.titles.${type.replace('.', '_')}`, type)}
                    checked={preferences.includes(type)}
                    onChange={() => onTogglePreference(type)}
                    data-test-subj={`notifications-pref-${type}`}
                  />
                ))}
                <Text size="xs" c="dimmed">{t('notifications_panel.permission_status')}: {notificationPermission}</Text>
                {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
                  <Box><Button size="xs" variant="light" onClick={onRequestPermission} data-test-subj="notifications-enable-desktop">{t('notifications_panel.enable_desktop')}</Button></Box>
                )}
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>

        {sorted.length === 0 ? (
          <EmptyState compact title={t('notifications_panel.no_notifications')} />
        ) : (
          <Stack gap="xs">
            {sorted.map((notification) => {
              const unread = !notification.read
              return (
                <Paper
                  key={notification.id}
                  withBorder
                  p="sm"
                  onClick={onActivateNotification ? () => onActivateNotification(notification) : undefined}
                  style={{
                    cursor: onActivateNotification ? 'pointer' : undefined,
                    borderLeft: unread ? '3px solid var(--mantine-color-brand-6)' : undefined,
                  }}
                  data-test-subj="notification-item"
                  data-event={notification.eventType || undefined}
                  data-unread={unread || undefined}
                >
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Box miw={0}>
                      <Text fw={unread ? 650 : 500} size="sm">{notification.title}</Text>
                      {notification.message && <Text size="sm" c="dimmed">{notification.message}</Text>}
                    </Box>
                    <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                      {formatDateTime(notification.createdAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </Group>
                  <Group gap="xs" mt={6}>
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      onClick={(event) => {
                        event.stopPropagation()
                        onToggleRead(notification.id)
                      }}
                    >
                      {notification.read ? t('notifications_panel.mark_unread') : t('notifications_panel.mark_read')}
                    </Button>
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      color="red"
                      aria-label={t('notifications_panel.delete')}
                      onClick={(event) => {
                        event.stopPropagation()
                        onRemoveNotification(notification.id)
                      }}
                    >
                      <IconTrash size={14} />
                    </ActionIcon>
                  </Group>
                </Paper>
              )
            })}
          </Stack>
        )}
      </Stack>
    </Drawer>
  )
}
