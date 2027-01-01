import { Link } from 'react-router-dom'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import EmptyState from '../ui/EmptyState'

// A page of the app the user's role may not open, with the way back to the role's start page.
export default function AccessDenied({ home }) {
  const { t } = useTranslation()
  return (
    <EmptyState
      title={t('unauthorized_title')}
      description={t('access_denied')}
      action={<Button component={Link} to={home} variant="filled" data-test-subj="access-denied-home">{t('shell.back_to_start')}</Button>}
      data-test-subj="access-denied"
    />
  )
}
