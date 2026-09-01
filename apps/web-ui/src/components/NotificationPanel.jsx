import React from 'react'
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
  EuiEmptyPrompt,
} from '@elastic/eui'
import i18n from '../i18n'

export default function NotificationPanel({
  open,
  notifications,
  onMarkAllRead,
  onClearAll,
  onRemoveNotification,
  onToggleRead,
  onActivateNotification,
  onClose,
  notificationPermission,
  onRequestPermission,
}) {
  if (!open) {
    return null
  }

  const { t } = useTranslation()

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
        <EuiFlexGroup gutterSize="s" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButton size="s" fill onClick={onMarkAllRead}>
              {t('notifications_panel.mark_all')}
            </EuiButton>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" onClick={onClearAll}>
              {t('notifications_panel.clear_all')}
            </EuiButtonEmpty>
          </EuiFlexItem>
        </EuiFlexGroup>

        <EuiSpacer size="m" />

        <EuiPanel color="subdued" paddingSize="m">
          <EuiText size="s">
            <strong>{t('notifications_panel.preferences_title')}</strong>
            <p>{t('notifications_panel.preferences_desc')}</p>
          </EuiText>
        </EuiPanel>

        <EuiSpacer size="m" />

        <EuiFlexGroup justifyContent="spaceBetween" alignItems="center" wrap responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiText size="s">
              <strong>{t('notifications_panel.permission_status')}</strong>
              <p>{notificationPermission}</p>
            </EuiText>
          </EuiFlexItem>
          {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
            <EuiFlexItem grow={false}>
              <EuiButton size="s" color="success" onClick={onRequestPermission}>
                {t('notifications_panel.enable_desktop')}
              </EuiButton>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>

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
                    onClick={() => onActivateNotification?.(notification)}
                    css={{ cursor: onActivateNotification ? 'pointer' : 'default' }}
                  >
                    <EuiFlexGroup justifyContent="spaceBetween" alignItems="flexStart" gutterSize="m">
                      <EuiFlexItem>
                        <EuiFlexGroup alignItems="center" gutterSize="s">
                          <EuiFlexItem grow={false}>
                            <strong>{notification.title}</strong>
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
                          {new Date(notification.createdAt).toLocaleTimeString(i18n.language === 'it' ? 'it-IT' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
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
