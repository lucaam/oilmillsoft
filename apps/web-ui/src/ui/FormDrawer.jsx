import { useId } from 'react'
import { Box, Button, Drawer, Group, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import useLayoutMode from '../hooks/useLayoutMode'
import OnlineOnly from '../offline/OnlineOnly'
import ErrorAlert from './ErrorAlert'
import useReturnFocus from './useReturnFocus'

const SIZES = { sm: 420, md: 560, lg: 720, xl: 960 }

// A side panel for a detail or a form: a header, a body that scrolls, a footer that stays.
// With `onSubmit` the body is a form and the footer has Cancel and the submit button
// (`submitLabel`, `busy`, `submitDisabled`, `onlineOnly`); `footer` replaces that footer.
// `error` is a refused save, shown above the fields. Full screen on a phone.
export default function FormDrawer({
  opened = true,
  title,
  subtitle,
  size = 'md',
  onClose,
  onSubmit,
  submitLabel,
  busy = false,
  submitDisabled = false,
  onlineOnly = false,
  error,
  footer,
  children,
  'data-test-subj': testSubj,
}) {
  const { t } = useTranslation()
  const { layout } = useLayoutMode()
  const width = layout === 'phone' ? '100%' : SIZES[size] ?? size
  const formId = useId()
  const panel = useReturnFocus(opened)

  const submit = (event) => {
    event.preventDefault()
    if (!busy && !submitDisabled) onSubmit(event)
  }

  const submitButton = onSubmit ? (
    <Button variant="filled" type="submit" form={formId} loading={busy} disabled={submitDisabled} data-test-subj={testSubj ? `${testSubj}-submit` : undefined}>
      {submitLabel ?? t('ui.save')}
    </Button>
  ) : null

  const actions = footer ?? (onSubmit ? (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={testSubj ? `${testSubj}-cancel` : undefined}>{t('common.cancel')}</Button>
      {onlineOnly ? <OnlineOnly>{submitButton}</OnlineOnly> : submitButton}
    </Group>
  ) : null)

  const body = (
    <Stack gap="md">
      <ErrorAlert error={error} data-test-subj={testSubj ? `${testSubj}-error` : 'drawer-error'} />
      {children}
    </Stack>
  )

  return (
    // the column layout goes on the content through `styles`: a style prop on Drawer.Content also
    // lands on its inner wrapper, which then opens on the left at the width of the content
    // the panel never scrolls itself (overflow hidden): its body does, as the containing block of
    // what is placed absolutely inside it (the tables' hidden captions), which would otherwise
    // stretch the panel and slide body and footer up under the wheel
    <Drawer.Root ref={panel} opened={opened} onClose={busy ? () => {} : onClose} position="right" size={width} styles={{ content: { display: 'flex', flexDirection: 'column', overflow: 'hidden' } }}>
      <Drawer.Overlay />
      {/* the subject on the visible panel: the root has no box of its own */}
      <Drawer.Content data-test-subj={testSubj}>
        <Drawer.Header style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <Box miw={0}>
            <Drawer.Title fw={650} fz="lg">{title}</Drawer.Title>
            {subtitle && <Text size="sm" c="dimmed">{subtitle}</Text>}
          </Box>
          <Drawer.CloseButton aria-label={t('ui.close')} data-test-subj="drawer-close" />
        </Drawer.Header>
        {/* the browser scrolls a focused field just into view: the padding keeps it clear of header and footer */}
        <Drawer.Body style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative', overscrollBehavior: 'contain', scrollPaddingBlock: 'var(--mantine-spacing-md)' }} pt="md">
          {onSubmit
            ? <form id={formId} onSubmit={submit} noValidate>{body}</form>
            : body}
        </Drawer.Body>
        {actions && (
          <Box p="md" style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
            {actions}
          </Box>
        )}
      </Drawer.Content>
    </Drawer.Root>
  )
}
