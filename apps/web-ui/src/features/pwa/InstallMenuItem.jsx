import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Anchor, Group, List, Modal } from '@mantine/core'
import { IconDownload } from '@tabler/icons-react'
import { getInstallState, promptInstall, setIosHelpOpen, subscribeInstall } from '../../pwa/install'

// Installing on this device: the browser's dialog, or on iOS the Home Screen instructions
// (InstallHelpModal). null once installed and where the browser cannot install.
export function useInstallAction() {
  const { mode } = useSyncExternalStore(subscribeInstall, getInstallState)
  if (!mode) return null
  return () => {
    if (mode === 'ios') setIosHelpOpen(true)
    else promptInstall().catch((error) => console.warn('[pwa] install prompt failed', error))
  }
}

// "Installa app" in the user menu. `onSelect` closes the menu.
export default function InstallMenuItem({ onSelect }) {
  const { t } = useTranslation()
  const install = useInstallAction()
  if (!install) return null
  const select = () => {
    onSelect?.()
    install()
  }
  return (
    <Anchor component="button" type="button" size="sm" ta="left" onClick={select} data-test-subj="pwa-install">
      <Group gap={6} wrap="nowrap"><IconDownload size={16} />{t('pwa.install.action')}</Group>
    </Anchor>
  )
}

// Outside the menu's popover, which unmounts its content when it closes.
export function InstallHelpModal() {
  const { t } = useTranslation()
  const { iosHelpOpen } = useSyncExternalStore(subscribeInstall, getInstallState)
  if (!iosHelpOpen) return null
  return (
    <Modal
      opened
      onClose={() => setIosHelpOpen(false)}
      title={t('pwa.install.ios_title')}
      closeButtonProps={{ 'aria-label': t('ui.close'), 'data-test-subj': 'pwa-install-ios-close' }}
      attributes={{ content: { 'data-test-subj': 'pwa-install-ios' } }}
    >
      <List type="ordered" spacing="xs">
        <List.Item>{t('pwa.install.ios_share')}</List.Item>
        <List.Item>{t('pwa.install.ios_add')}</List.Item>
      </List>
    </Modal>
  )
}
