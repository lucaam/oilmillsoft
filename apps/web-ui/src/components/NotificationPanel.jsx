import { useTranslation } from 'react-i18next'
import {
  EuiFlyout,
  EuiFlyoutHeader,
  EuiFlyoutBody,
  EuiTitle,
  EuiText,
  EuiSpacer,
  EuiFlexGroup,
  EuiFlexItem,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiPanel,
  EuiBadge,
  EuiSwitch,
  EuiEmptyPrompt,
  EuiAccordion,
  EuiDescriptionList,
} from '@elastic/eui'
import { formatDateTime } from '../lib/format'
import { can } from '../capabilities'
import StaffAlertSummary from '../features/notifications/StaffAlertSummary'

// The notification centre (flyout). For the office (staff_alerts.read) it opens with the
// counts of what needs attention (StaffAlertSummary, `staff-alert-summary`); `onOpenLink`
// follows the link of a count. The office's events have their titles in
// notification_events.staff (the toasts) and their labels in notification_events.titles.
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

  if (!open) {
    return null
  }

  const unreadCount = notifications.filter((item) => !item.read).length
  const sortedNotifications = [...notifications].sort((a, b) => {
    if (a.read === b.read) {
      return new Date(b.createdAt) - new Date(a.createdAt)
    }
    return a.read ? 1 : -1
  })

  return (
    <EuiFlyout onClose={onClose} size="m" aria-labelledby="notifications-panel-title">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m">
          <h2 id="notifications-panel-title">{t('notifications_panel.title')}</h2>
        </EuiTitle>
        <EuiText size="s" color="subdued">
          <p>{t('notifications_panel.description')}</p>
        </EuiText>
        <EuiSpacer size="s" />
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiBadge color="hollow">{t('notifications_panel.unread_count', { count: unreadCount })}</EuiBadge>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiBadge color="hollow">{t('notifications_panel.total_count', { count: notifications.length })}</EuiBadge>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiFlyoutHeader>

      <EuiFlyoutBody>
        {can(user, 'staff_alerts.read') && <><StaffAlertSummary user={user} onOpenLink={onOpenLink} /><EuiSpacer size="m" /></>}
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButton size="s" fill onClick={onMarkAllRead} data-test-subj="notifications-mark-all">
              {t('notifications_panel.mark_all')}
            </EuiButton>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" onClick={onClearAll} data-test-subj="notifications-clear-all">
              {t('notifications_panel.clear_all')}
            </EuiButtonEmpty>
          </EuiFlexItem>
        </EuiFlexGroup>

        <EuiSpacer size="m" />

        <EuiAccordion
          id="notification-preferences"
          buttonContent={t('notifications_panel.preferences_title')}
          paddingSize="s"
        >
          <EuiText size="s" color="subdued"><p>{t('notifications_panel.preferences_desc')}</p></EuiText>
          {onTogglePreference && (
            <>
              <EuiSpacer size="s" />
              <EuiFlexGroup direction="column" gutterSize="xs" responsive={false}>
                {Object.keys(notificationTypes).map((type) => (
                  <EuiFlexItem key={type}>
                    <EuiSwitch
                      compressed
                      label={t(`notification_events.titles.${type.replace('.', '_')}`, type)}
                      checked={preferences.includes(type)}
                      onChange={() => onTogglePreference(type)}
                      data-test-subj={`notifications-pref-${type}`}
                    />
                  </EuiFlexItem>
                ))}
              </EuiFlexGroup>
            </>
          )}
          <EuiSpacer size="m" />
          <EuiDescriptionList
            compressed
            listItems={[{ title: t('notifications_panel.permission_status'), description: notificationPermission }]}
          />
          {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
            <>
              <EuiSpacer size="s" />
              <EuiButton size="s" color="success" onClick={onRequestPermission} data-test-subj="notifications-enable-desktop">
                {t('notifications_panel.enable_desktop')}
              </EuiButton>
            </>
          )}
        </EuiAccordion>

        <EuiSpacer size="l" />

        {sortedNotifications.length === 0 ? (
          <EuiEmptyPrompt titleSize="xs" body={<p>{t('notifications_panel.no_notifications')}</p>} />
        ) : (
          <EuiFlexGroup direction="column" gutterSize="s">
            {sortedNotifications.map((notification) => {
              const isUnread = !notification.read
              return (
                <EuiFlexItem key={notification.id}>
                  <EuiPanel
                    paddingSize="m"
                    hasBorder
                    color={isUnread ? 'primary' : 'plain'}
                    onClick={onActivateNotification ? () => onActivateNotification(notification) : undefined}
                    data-test-subj="notification-item"
                    data-event={notification.eventType || undefined}
                  >
                    <EuiFlexGroup justifyContent="spaceBetween" alignItems="flexStart" gutterSize="m">
                      <EuiFlexItem>
                        <EuiFlexGroup alignItems="center" gutterSize="s">
                          <EuiFlexItem grow={false}>
                            <EuiTitle size="xxs"><h3>{notification.title}</h3></EuiTitle>
                          </EuiFlexItem>
                          {isUnread && (
                            <EuiFlexItem grow={false}>
                              <EuiBadge color="accent">{t('notifications_panel.unread_tag', 'UNREAD')}</EuiBadge>
                            </EuiFlexItem>
                          )}
                        </EuiFlexGroup>
                        <EuiText size="s" color="subdued">
                          <p>{notification.message}</p>
                        </EuiText>
                      </EuiFlexItem>
                      <EuiFlexItem grow={false}>
                        <EuiText size="xs" color="subdued">
                          {formatDateTime(notification.createdAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                        </EuiText>
                      </EuiFlexItem>
                    </EuiFlexGroup>
                    <EuiSpacer size="s" />
                    <EuiFlexGroup gutterSize="s" wrap responsive={false}>
                      <EuiFlexItem grow={false}>
                        <EuiButtonEmpty
                          size="xs"
                          onClick={(event) => {
                            event.stopPropagation()
                            onToggleRead(notification.id)
                          }}
                        >
                          {notification.read ? t('notifications_panel.mark_unread') : t('notifications_panel.mark_read')}
                        </EuiButtonEmpty>
                      </EuiFlexItem>
                      <EuiFlexItem grow={false}>
                        <EuiButtonIcon
                          iconType="trash"
                          color="danger"
                          aria-label={t('notifications_panel.delete')}
                          onClick={(event) => {
                            event.stopPropagation()
                            onRemoveNotification(notification.id)
                          }}
                        />
                      </EuiFlexItem>
                    </EuiFlexGroup>
                  </EuiPanel>
                </EuiFlexItem>
              )
            })}
          </EuiFlexGroup>
        )}
      </EuiFlyoutBody>
    </EuiFlyout>
  )
}
