import { useTranslation } from 'react-i18next'
import EmptyState from '../ui/EmptyState'

// A page of the app the user's role may not open.
export default function AccessDenied() {
  const { t } = useTranslation()
  return <EmptyState title={t('unauthorized_title')} description={t('access_denied')} data-test-subj="access-denied" />
}
