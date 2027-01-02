import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Anchor, Box, Button, Flex, Group, List, Modal, Paper, Stack, Text, Title } from '@mantine/core'
import { IconNews } from '@tabler/icons-react'
import { manualUrl } from '../../helpLinks'
import { formatDate } from '../../lib/format'

// The releases as they are in /novita.json: the lines are Italian plain text, shown as text.
function NovitaDialog({ opened, versions, onClose, returnFocusTo }) {
  const { t } = useTranslation()
  const dialog = useRef(null)
  // its opener is gone by now; at the end of the exit the dialog is still there, maybe with the focus
  const returnFocus = () => {
    const current = document.activeElement
    const lost = !current || current === document.body || Boolean(dialog.current?.contains(current))
    if (lost) returnFocusTo?.current?.focus({ preventScroll: true })
  }
  return (
    <Modal
      ref={dialog}
      opened={opened}
      onClose={onClose}
      returnFocus={false}
      onExitTransitionEnd={returnFocus}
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
          <Anchor href={manualUrl('novita/')} target="_blank" rel="noopener" size="sm" display="inline-flex" mih="var(--app-touch-target)" data-test-subj="novita-dialog-all">
            <Flex component="span" align="center">{t('novita.all')}</Flex>
          </Anchor>
          <Button onClick={onClose} data-test-subj="novita-dialog-close">{t('novita.close')}</Button>
        </Group>
      </Stack>
    </Modal>
  )
}

// «Novità della versione X» at the top of the shell, under the offline and the update banners,
// while the user has news not seen yet (`showBanner` false: a page that never shows them); and
// the dialog, opened from it or from the user menu. `returnFocusTo`: the ref of the element that
// takes the focus when the banner or the dialog leaves with it.
export default function NovitaBanner({ novita, showBanner = true, returnFocusTo }) {
  const { t } = useTranslation()
  const titleId = useId()
  const { unseen, dialog, openUnseen, dismiss, close } = novita
  const dismissBanner = () => {
    dismiss()
    returnFocusTo?.current?.focus({ preventScroll: true })
  }
  return (
    <>
      {/* there before the banner, so that a screen reader announces it when it comes */}
      <Box aria-live="polite" data-test-subj="novita-live">
        {showBanner && unseen.length > 0 && (
          <Box px={{ base: 'md', md: 'xl' }} pt="md">
            <Paper component="section" aria-labelledby={titleId} withBorder p="sm" data-test-subj="novita-banner">
              <Group justify="space-between" gap="sm">
                <Group gap="xs" wrap="nowrap" miw={0}>
                  <IconNews size={18} aria-hidden />
                  <Text id={titleId} size="sm" fw={600}>{t('novita.banner', { version: unseen[0].version })}</Text>
                </Group>
                <Group gap="xs" wrap="nowrap">
                  <Button variant="light" size="xs" onClick={openUnseen} data-test-subj="novita-banner-open">{t('novita.open')}</Button>
                  <Button variant="subtle" color="gray" size="xs" onClick={dismissBanner} data-test-subj="novita-banner-dismiss">{t('novita.close')}</Button>
                </Group>
              </Group>
            </Paper>
          </Box>
        )}
      </Box>
      <NovitaDialog opened={dialog.opened} versions={dialog.versions} onClose={close} returnFocusTo={returnFocusTo} />
    </>
  )
}
