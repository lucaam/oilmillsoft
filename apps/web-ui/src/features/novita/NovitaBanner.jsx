import { useTranslation } from 'react-i18next'
import { Anchor, Box, Button, Group, List, Modal, Paper, Stack, Text, Title } from '@mantine/core'
import { IconNews } from '@tabler/icons-react'
import { manualUrl } from '../../helpLinks'
import { formatDate } from '../../lib/format'

// The releases as they are in /novita.json: the lines are Italian plain text, shown as text.
function NovitaDialog({ opened, versions, onClose }) {
  const { t } = useTranslation()
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('novita.title')}
      closeButtonProps={{ 'aria-label': t('ui.close'), 'data-test-subj': 'novita-dialog-x' }}
      attributes={{ content: { 'data-test-subj': 'novita-dialog' } }}
    >
      <Stack gap="lg">
        {versions.map(({ version, date, items }) => (
          <Stack key={version} component="section" gap={4} data-test-subj={`novita-version-${version}`}>
            <Title order={3} size="h5">{t('novita.version', { version })}</Title>
            {date && <Text size="xs" c="dimmed">{t('novita.published', { date: formatDate(date, { dateStyle: 'long' }) })}</Text>}
            <List size="sm" spacing={4} mt={4}>
              {items.map((item, index) => <List.Item key={index}>{item}</List.Item>)}
            </List>
          </Stack>
        ))}
        <Group justify="space-between" gap="sm">
          <Anchor href={manualUrl('novita/')} target="_blank" rel="noopener" size="sm" data-test-subj="novita-dialog-all">
            {t('novita.all')}
          </Anchor>
          <Button onClick={onClose} data-test-subj="novita-dialog-close">{t('novita.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}

// «Novità della versione X» at the top of the shell, under the offline and the update banners,
// while the user has news not seen yet; and the dialog, opened from it or from the user menu.
export default function NovitaBanner({ novita }) {
  const { t } = useTranslation()
  const { unseen, dialog, openUnseen, dismiss, close } = novita
  return (
    <>
      {unseen.length > 0 && (
        <Box px={{ base: 'md', md: 'xl' }} pt="md">
          <Paper withBorder p="sm" data-test-subj="novita-banner">
            <Group justify="space-between" gap="sm">
              <Group gap="xs" wrap="nowrap" miw={0}>
                <IconNews size={18} />
                <Text size="sm" fw={600}>{t('novita.banner', { version: unseen[0].version })}</Text>
              </Group>
              <Group gap="xs" wrap="nowrap">
                <Button variant="light" size="xs" onClick={openUnseen} data-test-subj="novita-banner-open">{t('novita.open')}</Button>
                <Button variant="subtle" color="gray" size="xs" onClick={dismiss} data-test-subj="novita-banner-dismiss">{t('novita.close')}</Button>
              </Group>
            </Group>
          </Paper>
        </Box>
      )}
      <NovitaDialog opened={dialog.opened} versions={dialog.versions} onClose={close} />
    </>
  )
}
