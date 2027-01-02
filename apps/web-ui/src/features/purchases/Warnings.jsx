import { useTranslation } from 'react-i18next'
import { Textarea } from '@mantine/core'
import { ConfirmationNotice, WarningList } from '../../ui'
import { REASON_MAX, REASON_MIN, warningText } from './purchasesApi'

// The warnings of an answer (`<testSubj>`, a row `<testSubj>-<code>` each): a warning when one of
// them is more than informative. `extra(warning)`: what follows a row's text (a link to the remedy).
export function WarningsCallout({ warnings, title, testSubj, extra }) {
  const { t } = useTranslation()
  const serious = (warnings || []).some((warning) => warning?.code && warning.severity && warning.severity !== 'info')
  return (
    <WarningList warnings={warnings} textOf={warningText} title={title ?? t('purchases.common.warnings')} tone={serious ? 'warning' : 'info'}
      extra={extra} testSubj={testSubj} />
  )
}

// The warnings a write asks to confirm (409 confirmation_required {warnings}) and the reason of the
// confirmation (`<testSubj>`, `<testSubj>-reason`), in the frame that `confirmation` (useConfirmation)
// reveals: the form sends them again with `acknowledge`.
export function ConfirmWarnings({ warnings, confirmation, reason, onReason, testSubj, disabled = false }) {
  const { t } = useTranslation()
  if (!warnings) return null
  return (
    <ConfirmationNotice confirmation={confirmation}>
      <WarningList warnings={warnings} textOf={warningText} title={t('purchases.common.confirm_title')} testSubj={testSubj}>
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
      </WarningList>
    </ConfirmationNotice>
  )
}

export const reasonOk = (reason, min = REASON_MIN) => {
  const length = String(reason ?? '').trim().length
  return length >= min && length <= REASON_MAX
}
