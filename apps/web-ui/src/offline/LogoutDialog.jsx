import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiConfirmModal,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiText,
} from '@elastic/eui'
import { registerLogoutDialog } from './logoutGuard'

// The questions of offline/logoutGuard.js: the logout is not available offline; operations
// not sent yet (focus on "Cancel", the safe choice).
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
      <EuiConfirmModal
        data-test-subj="logout-offline-modal"
        title={t('offline.logout.offline_title')}
        onCancel={() => close('ok')}
        onConfirm={() => close('ok')}
        confirmButtonText={t('offline.logout.understood')}
        defaultFocusedButton="confirm"
      >
        <EuiText size="s"><p>{t('offline.logout.offline_text')}</p></EuiText>
      </EuiConfirmModal>
    )
  }

  return (
    <EuiModal
      data-test-subj="logout-pending-modal"
      onClose={() => close('cancel')}
      initialFocus="[data-test-subj=logout-pending-cancel]"
      aria-labelledby="logout-pending-title"
    >
      <EuiModalHeader>
        <EuiModalHeaderTitle id="logout-pending-title">{t('offline.logout.pending_title', { count: request.pending })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s">
          <p>{t('offline.logout.pending_keep', { count: request.pending })}</p>
          {request.personal > 0 && <p>{t('offline.logout.pending_personal', { count: request.personal })}</p>}
        </EuiText>
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty data-test-subj="logout-pending-cancel" onClick={() => close('cancel')}>{t('offline.logout.stay')}</EuiButtonEmpty>
        <EuiButton color="danger" data-test-subj="logout-pending-discard" onClick={() => close('discard')}>{t('offline.logout.discard')}</EuiButton>
        <EuiButton fill data-test-subj="logout-pending-keep" onClick={() => close('keep')}>{t('offline.logout.keep')}</EuiButton>
      </EuiModalFooter>
    </EuiModal>
  )
}
