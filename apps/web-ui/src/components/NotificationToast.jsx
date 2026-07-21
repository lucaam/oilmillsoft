import React from 'react'
import { useTranslation } from 'react-i18next'

export default function NotificationToast({ notification, onClose }) {
  const { t } = useTranslation()
  const { title, message, type, onClick } = notification
  const colors = {
    success: { background: '#ecfdf5', border: '#22c55e', text: '#166534' },
    error: { background: '#fee2e2', border: '#dc2626', text: '#991b1b' },
    warning: { background: '#fefce8', border: '#eab308', text: '#854d0e' },
    info: { background: '#eff6ff', border: '#3b82f6', text: '#1e40af' },
  }
  const style = colors[type] || colors.info

  return (
    <div
      onClick={onClick}
      style={{
        minWidth: '320px',
        maxWidth: '420px',
        borderRadius: '14px',
        border: `1px solid ${style.border}`,
        backgroundColor: style.background,
        color: style.text,
        boxShadow: '0 16px 40px rgba(15, 23, 42, 0.12)',
        padding: '1rem 1rem 0.75rem 1rem',
        cursor: onClick ? 'pointer' : 'default',
        userSelect: 'none',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
        <div>
          <strong style={{ display: 'block', marginBottom: '0.35rem' }}>{title}</strong>
          <div style={{ fontSize: '0.95rem', lineHeight: '1.4' }}>{message}</div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
          style={{
            border: 'none',
            background: 'transparent',
            color: style.text,
            cursor: 'pointer',
            padding: 0,
            fontSize: '1rem',
            lineHeight: 1,
          }}
          aria-label={t('common.close_notification')}
        >
          ×
        </button>
      </div>
    </div>
  )
}
