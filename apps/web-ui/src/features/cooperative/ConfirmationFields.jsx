import { useTranslation } from 'react-i18next'
import { List, Stack, Textarea } from '@mantine/core'
import { Notice } from '../../ui'
import { REASON_MAX, REASON_MIN, cooperativeWarningText, reasonValid } from './cooperativeModel'

// The warnings of a 409 `confirmation_required` and the reason that confirms them: the form sends
// again with `acknowledge` (their codes) and `reason`. { warnings, reason, onReason, testSubj }.
export default function ConfirmationFields({ warnings, reason, onReason, testSubj }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  const touched = reason !== ''
  return (
    <Stack gap="xs">
      <Notice tone="warning" title={t('cooperative.confirm.title')} data-test-subj={`${testSubj}-warnings`}>
        <List size="sm">
          {warnings.map((warning) => <List.Item key={warning.code} data-test-subj={`${testSubj}-warning-${warning.code}`}>{cooperativeWarningText(t, warning)}</List.Item>)}
        </List>
      </Notice>
      <Textarea label={t('cooperative.confirm.reason')} description={t('cooperative.confirm.reason_help', { min: REASON_MIN, max: REASON_MAX })}
        error={touched && !reasonValid(reason) ? t('cooperative.confirm.reason_invalid', { min: REASON_MIN, max: REASON_MAX }) : null}
        autosize minRows={2} maxLength={REASON_MAX} value={reason} onChange={(event) => onReason(event.currentTarget.value)} data-test-subj={`${testSubj}-reason`} />
    </Stack>
  )
}
