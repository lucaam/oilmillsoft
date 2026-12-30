import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Modal, Stack, Text } from '@mantine/core'
import { registerLogoutDialog } from './logoutGuard'

// The questions of offline/logoutGuard.js: the logout is not available offline; operations
// not sent yet (focus on "Stay", the safe choice).
export default function LogoutDialog() {
  const { t } = useTranslation()
  const [request, setRequest] = useState(null)

  useEffect(() => registerLogoutDialog((ask) => new Promise((resolve) => setRequest({ ...ask, resolve }))), [])

  if (!request) return null
  const close = (choice) => {
    request.resolve(choice)
    setRequest(null)
  }

  if (request.kind === 'offline') {
    return (
      <Modal opened onClose={() => close('ok')} title={t('offline.logout.offline_title')} attributes={{ content: { 'data-test-subj': 'logout-offline-modal' } }}>
        <Stack gap="md">
          <Text size="sm">{t('offline.logout.offline_text')}</Text>
          <Group justify="flex-end">
            <Button variant="filled" data-autofocus data-test-subj="confirmModalConfirmButton" onClick={() => close('ok')}>{t('offline.logout.understood')}</Button>
          </Group>
        </Stack>
      </Modal>
    )
  }

  return (
    <Modal opened onClose={() => close('cancel')} title={t('offline.logout.pending_title', { count: request.pending })} attributes={{ content: { 'data-test-subj': 'logout-pending-modal' } }}>
      <Stack gap="md">
        <Text size="sm">{t('offline.logout.pending_keep', { count: request.pending })}</Text>
        {request.personal > 0 && <Text size="sm">{t('offline.logout.pending_personal', { count: request.personal })}</Text>}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" data-autofocus data-test-subj="logout-pending-cancel" onClick={() => close('cancel')}>{t('offline.logout.stay')}</Button>
          <Button variant="light" color="red" data-test-subj="logout-pending-discard" onClick={() => close('discard')}>{t('offline.logout.discard')}</Button>
          <Button variant="filled" data-test-subj="logout-pending-keep" onClick={() => close('keep')}>{t('offline.logout.keep')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}
