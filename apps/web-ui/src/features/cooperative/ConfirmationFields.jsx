import { useTranslation } from 'react-i18next'
import { Stack, Textarea } from '@mantine/core'
import { ConfirmationNotice, WarningList } from '../../ui'
import { REASON_MAX, REASON_MIN, cooperativeWarningText, reasonValid } from './cooperativeModel'

// The warnings of a 409 `confirmation_required` and the reason that confirms them, in the frame that
// `confirmation` (useConfirmation) reveals: the form sends again with `acknowledge` (their codes) and
// `reason`. { warnings, confirmation, reason, onReason, testSubj }.
export default function ConfirmationFields({ warnings, confirmation, reason, onReason, testSubj }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  const touched = reason !== ''
  return (
    <ConfirmationNotice confirmation={confirmation}>
      <Stack gap="xs">
        <WarningList warnings={warnings} textOf={(warning) => cooperativeWarningText(t, warning)} title={t('cooperative.confirm.title')}
          testSubj={`${testSubj}-warnings`} itemTestSubj={`${testSubj}-warning`} />
        <Textarea label={t('cooperative.confirm.reason')} description={t('cooperative.confirm.reason_help', { min: REASON_MIN, max: REASON_MAX })}
          error={touched && !reasonValid(reason) ? t('cooperative.confirm.reason_invalid', { min: REASON_MIN, max: REASON_MAX }) : null}
          autosize minRows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => onReason(event.currentTarget.value)} data-test-subj={`${testSubj}-reason`} />
      </Stack>
    </ConfirmationNotice>
  )
}
