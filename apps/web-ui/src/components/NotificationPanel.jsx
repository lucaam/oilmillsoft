import React from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '../i18n'

export default function NotificationPanel({
  open,
  notifications,
  notificationTypes,
  preferences,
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
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(54, 37, 24, 0.36)', zIndex: 999, padding: '1.5rem', overflowY: 'auto' }}>
      <div style={{ maxWidth: '720px', margin: '0 auto', backgroundColor: 'var(--surface-panel)', border: '1px solid var(--border-soft)', borderRadius: '16px', padding: '1.25rem', boxShadow: 'var(--shadow)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{t('notifications_panel.title')}</h2>
            <p style={{ margin: '0.35rem 0 0', color: 'var(--text-secondary)' }}>
              {t('notifications_panel.description')}
            </p>
            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', color: 'var(--text-secondary)', fontSize: '0.92rem' }}>
              <span>{t('notifications_panel.unread_count', { count: unreadCount })}</span>
              <span>{t('notifications_panel.total_count', { count: notifications.length })}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close_notification')}
            style={{ border: 'none', background: 'transparent', color: 'var(--text-primary)', fontSize: '1.4rem', cursor: 'pointer' }}
          >
            ×
          </button>
        </div>

        <div style={{ display: 'grid', gap: '1rem', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
              type="button"
              onClick={onMarkAllRead}
              style={{ border: '1px solid var(--color-terracotta)', borderRadius: '10px', backgroundColor: 'var(--color-terracotta)', color: '#fff', padding: '0.75rem 1rem', cursor: 'pointer', fontWeight: 700 }}
            >
              {t('notifications_panel.mark_all')}
            </button>
              <button
              type="button"
              onClick={onClearAll}
              style={{ border: '1px solid var(--border-soft)', borderRadius: '10px', backgroundColor: 'var(--surface-bg)', color: 'var(--text-primary)', padding: '0.75rem 1rem', cursor: 'pointer', fontWeight: 700 }}
            >
              {t('notifications_panel.clear_all')}
            </button>
          </div>

          <div style={{ padding: '1rem', borderRadius: '14px', border: '1px solid var(--border-soft)', backgroundColor: 'var(--surface-bg)' }}>
            <div style={{ fontWeight: 700, marginBottom: '0.75rem' }}>{t('notifications_panel.preferences_title')}</div>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              {t('notifications_panel.preferences_desc')}
            </p>
          </div>

          <div style={{ display: 'grid', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div>
                <strong style={{ fontSize: '1rem' }}>{t('notifications_panel.permission_status')}</strong>
                <div style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>{notificationPermission}</div>
              </div>
              {notificationPermission !== 'granted' && notificationPermission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={onRequestPermission}
                  style={{ border: '1px solid var(--color-verde-oliva)', borderRadius: '10px', backgroundColor: 'var(--color-verde-oliva)', color: '#fff', padding: '0.75rem 1rem', cursor: 'pointer', fontWeight: 700 }}
                >
                  {t('notifications_panel.enable_desktop')}
                </button>
              )}
            </div>
          </div>
        </div>

        {sortedNotifications.length === 0 ? (
          <div style={{ padding: '1rem', borderRadius: '12px', border: '1px solid var(--border-soft)', backgroundColor: 'var(--surface-bg)', color: 'var(--text-secondary)' }}>
            {t('notifications_panel.no_notifications')}
          </div>
        ) : (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {sortedNotifications.map((notification) => {
              const isUnread = !notification.read
              return (
                <div
                  key={notification.id}
                  onClick={() => onActivateNotification?.(notification)}
                  style={{
                    borderRadius: '12px',
                    border: `1px solid ${isUnread ? 'var(--color-terracotta)' : 'var(--border-soft)'}`,
                    backgroundColor: isUnread ? 'var(--surface-strong)' : 'var(--surface-bg)',
                    padding: '1rem',
                    cursor: onActivateNotification ? 'pointer' : 'default',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
                        <strong style={{ fontWeight: 700 }}>{notification.title}</strong>
                        {isUnread && (
                          <span style={{ fontSize: '0.78rem', padding: '0.15rem 0.6rem', borderRadius: '999px', backgroundColor: 'var(--color-terracotta)', color: '#fff' }}>
                            {t('notifications_panel.unread_tag', 'UNREAD')}
                          </span>
                        )}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.95rem', lineHeight: 1.6 }}>{notification.message}</div>
                    </div>
                    <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                      {new Date(notification.createdAt).toLocaleTimeString(i18n.language === 'it' ? 'it-IT' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onToggleRead(notification.id)
                      }}
                      style={{ border: '1px solid var(--border-soft)', borderRadius: '10px', backgroundColor: 'var(--surface-panel)', color: 'var(--text-primary)', padding: '0.55rem 0.9rem', cursor: 'pointer' }}
                    >
                      {notification.read ? t('notifications_panel.mark_unread') : t('notifications_panel.mark_read')}
                    </button>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        onRemoveNotification(notification.id)
                      }}
                      style={{ border: '1px solid var(--color-terracotta)', borderRadius: '10px', backgroundColor: '#f4d7b6', color: 'var(--color-marrone)', padding: '0.55rem 0.9rem', cursor: 'pointer' }}
                    >
                      {t('notifications_panel.delete')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
