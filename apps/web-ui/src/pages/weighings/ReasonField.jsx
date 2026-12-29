import { useTranslation } from 'react-i18next'
import { TextInput } from '@mantine/core'

// services.weighings.REASON_MAX: the reason of an edit, written in its audit event
export const REASON_MAX = 300

// The reason of a correction (PATCH /weighings/<id>/ `reason`): never required, so an empty one
// sends nothing.
export const reasonBody = (text) => (text.trim() ? { reason: text.trim() } : {})

// The server's refusal of the reason (400 invalid_reason, field reason) as the text under it, else null.
export const reasonRefusal = (t, error) => (error?.code === 'invalid_reason' ? t('weighings_lifecycle.reason_too_long', { max: REASON_MAX }) : null)

export default function ReasonField({ value, onChange, error = null, disabled = false, 'data-test-subj': testSubj }) {
  const { t } = useTranslation()
  return (
    <TextInput
      label={t('weighings_lifecycle.reason')}
      description={t('weighings_lifecycle.reason_help')}
      maxLength={REASON_MAX}
      value={value}
      error={error}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value)}
      data-test-subj={testSubj}
    />
  )
}
