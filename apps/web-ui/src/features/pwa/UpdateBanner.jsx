import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Group, Paper, Text } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { useConnectivity } from '../../offline/ConnectivityProvider'
import { applyUpdate, getUpdateState, subscribeUpdate } from '../../pwa/register'

// "Nuova versione disponibile": the new build starts when the user asks, never while the outbox
// is sending.
export default function UpdateBanner() {
  const { t } = useTranslation()
  const { updateAvailable, applying } = useSyncExternalStore(subscribeUpdate, getUpdateState)
  const { progress, items } = useConnectivity()
  if (!updateAvailable) return null
  const sending = Boolean(progress) || items.some((item) => item.displayState === 'sending')
  return (
    <Box px={{ base: 'md', md: 'xl' }} pt="md">
      <Paper withBorder p="sm" data-test-subj="pwa-update-banner" data-sending={sending || undefined}>
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Group gap="xs" wrap="nowrap">
            <IconRefresh size={18} />
            <Text size="sm" fw={600}>{t('pwa.update.title')}</Text>
          </Group>
          <Button
            variant="light"
            size="xs"
            onClick={() => applyUpdate().catch((error) => console.warn('[pwa] update failed', error))}
            disabled={sending}
            loading={applying && !sending}
            data-test-subj="pwa-update-apply"
          >
            {sending ? t('pwa.update.sending') : t('pwa.update.apply')}
          </Button>
        </Group>
      </Paper>
    </Box>
  )
}
