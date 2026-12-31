import { Alert, Button } from '@mantine/core'
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { describeError } from '../lib/api'

// A failure the user has to see where it happened (a load, a refused save). `error` is an
// ApiError, an Error or a text; nothing renders without one. With `onRetry`, a "Retry" button
// on its own line, named `retryTestSubj`, `<data-test-subj>-retry` by default.
export default function ErrorAlert({ error, fallback, title, onRetry, retryTestSubj, children, 'data-test-subj': testSubj = 'error-alert', ...rest }) {
  const { t } = useTranslation()
  if (!error) return null
  const text = typeof error === 'string' ? error : describeError(error, fallback ?? t('ui.error_generic'))
  return (
    <Alert
      color="red"
      variant="light"
      icon={<IconAlertTriangle size={18} />}
      title={title ?? text}
      data-test-subj={testSubj}
      role="alert"
      {...rest}
    >
      {title && text}
      {children}
      {onRetry && (
        <Button display="block" mt="xs" size="xs" variant="outline" color="red" leftSection={<IconRefresh size={14} />} onClick={onRetry} data-test-subj={retryTestSubj ?? `${testSubj}-retry`}>
          {t('table.retry')}
        </Button>
      )}
    </Alert>
  )
}
