import React from 'react'
import { useTranslation } from 'react-i18next'
import { EuiToast } from '@elastic/eui'

const TOAST_COLORS = {
  success: 'success',
  error: 'danger',
  warning: 'warning',
  info: 'primary',
}

export default function NotificationToast({ notification, onClose }) {
  const { t } = useTranslation()
  const { title, message, type, onClick } = notification

  return (
    <EuiToast
      title={title}
      color={TOAST_COLORS[type] || 'primary'}
      onClose={onClose}
      closeButtonAriaLabel={t('common.close_notification')}
      onClick={onClick}
      css={onClick ? { cursor: 'pointer', minWidth: 320, maxWidth: 420 } : { minWidth: 320, maxWidth: 420 }}
    >
      <p>{message}</p>
    </EuiToast>
  )
}
