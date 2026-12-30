import { useTranslation } from 'react-i18next'
import { List, Stack, Textarea } from '@mantine/core'
import { Notice } from '../../ui'
import { REASON_MAX, REASON_MIN, warningText } from './purchasesApi'

// The warnings of an answer (`<testSubj>`, a row `<testSubj>-<code>` each): a warning when one of
// them is more than informative. `extra(warning)`: what follows a row's text (a link to the remedy).
export function WarningsCallout({ warnings, title, testSubj, extra }) {
  const { t } = useTranslation()
  const list = (warnings || []).filter((warning) => warning?.code)
  if (list.length === 0) return null
  const serious = list.some((warning) => warning.severity && warning.severity !== 'info')
  return (
    <Notice tone={serious ? 'warning' : 'info'} title={title ?? t('purchases.common.warnings')} data-test-subj={testSubj}>
      <List size="sm">
        {list.map((warning, index) => (
          <List.Item key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>
            {warningText(warning)}
            {extra?.(warning)}
          </List.Item>
        ))}
      </List>
    </Notice>
  )
}

// The warnings a write asks to confirm (409 confirmation_required {warnings}) and the reason of the
// confirmation (`<testSubj>`, `<testSubj>-reason`): the form sends them again with `acknowledge`.
export function ConfirmWarnings({ warnings, reason, onReason, testSubj, disabled = false }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  return (
    <Notice tone="warning" title={t('purchases.common.confirm_title')} data-test-subj={testSubj}>
      <Stack gap="xs">
        <List size="sm">
          {warnings.map((warning, index) => (
            <List.Item key={`${warning.code}-${index}`} data-test-subj={`${testSubj}-${warning.code}`}>{warningText(warning)}</List.Item>
          ))}
        </List>
        <Textarea
          label={t('purchases.common.confirm_reason')}
          description={t('purchases.common.reason_help', { min: REASON_MIN, max: REASON_MAX })}
          autosize
          minRows={2}
          maxLength={REASON_MAX}
          value={reason}
          disabled={disabled}
          onChange={(event) => onReason(event.currentTarget.value)}
          data-test-subj={`${testSubj}-reason`}
        />
      </Stack>
    </Notice>
  )
}

export const reasonOk = (reason, min = REASON_MIN) => {
  const length = String(reason ?? '').trim().length
  return length >= min && length <= REASON_MAX
}
