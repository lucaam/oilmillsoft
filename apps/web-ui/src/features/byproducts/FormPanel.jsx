import { Button, Group } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import OnlineOnly from '../../offline/OnlineOnly'
import { ErrorAlert, FormDrawer } from '../../ui'

// The forms of the by-products, the pomace and the spreading: a FormDrawer whose buttons and error
// keep the subjects the E2E read (`<testSubj>-cancel`, `-save`, `-error`; the panel
// `<testSubj>-modal` unless `panelTestSubj` says otherwise). Saving is online only; Enter saves
// only with `submitOnEnter` (a picker uses Enter to choose).
export default function FormPanel({
  title,
  subtitle,
  size = 'sm',
  testSubj,
  panelTestSubj = `${testSubj}-modal`,
  busy = false,
  disabled = false,
  error,
  saveLabel,
  onSave,
  onClose,
  submitOnEnter = false,
  children,
}) {
  const { t } = useTranslation()
  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} disabled={busy} data-test-subj={`${testSubj}-cancel`}>{t('common.cancel')}</Button>
      <OnlineOnly>
        <Button variant="filled" loading={busy} disabled={disabled} onClick={() => onSave()} data-test-subj={`${testSubj}-save`}>{saveLabel ?? t('ui.save')}</Button>
      </OnlineOnly>
    </Group>
  )
  return (
    <FormDrawer
      title={title}
      subtitle={subtitle}
      size={size}
      onClose={onClose}
      onSubmit={submitOnEnter ? () => onSave() : undefined}
      busy={busy}
      submitDisabled={disabled}
      footer={footer}
      data-test-subj={panelTestSubj}
    >
      {children}
      <ErrorAlert error={error || null} data-test-subj={`${testSubj}-error`} />
    </FormDrawer>
  )
}
