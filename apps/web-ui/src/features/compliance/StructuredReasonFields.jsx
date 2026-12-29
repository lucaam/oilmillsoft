import { Radio, Stack, Textarea } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { millToday } from '../../lib/format'
import { DateField } from '../../ui'
import { GUARD_REASON, REASON_CODES, structuredReasonState } from './complianceModel'

// The structured reason of an override, shared by the milling start guard and the delivery
// confirmation: the code (`<subj>-code-<code>`), the day of the request to the CAA
// (`<subj>-date`, for `caa_pending` only) and the text (`<subj>`).
//   value: { code, date ('YYYY-MM-DD' or ''), text }; onChange(next) with the whole value
export default function StructuredReasonFields({
  value, onChange, showErrors = false, serverRefused = false, testSubj, idPrefix, autoFocus = false,
}) {
  const { t } = useTranslation()
  const state = structuredReasonState(value)
  const invalid = showErrors && state !== 'ok'
  const set = (field, next) => onChange({ ...value, [field]: next })
  const textError = invalid && ['empty', 'short', 'long'].includes(state)
  const dateError = invalid && state.startsWith('date')
  const textMessage = () => {
    if (state === 'empty' && serverRefused) return t('compliance.guard.reason_refused')
    return t(`compliance.reason_${state === 'empty' ? 'short' : state}`, { min: GUARD_REASON.min, max: GUARD_REASON.max })
  }
  return (
    <Stack gap="sm">
      <Radio.Group
        label={t('compliance.reasons.label')}
        name={`${idPrefix}-code`}
        value={value.code}
        onChange={(code) => set('code', code)}
        data-test-subj={`${testSubj}-code`}
      >
        <Stack gap="xs" mt={4}>
          {REASON_CODES.map((code) => (
            <Radio key={code} value={code} label={t(`compliance.reasons.${code}`)} wrapperProps={{ 'data-test-subj': `${testSubj}-code-${code}` }} />
          ))}
        </Stack>
      </Radio.Group>
      {value.code === 'caa_pending' && (
        <DateField
          label={t('compliance.reasons.caa_date')}
          value={value.date || ''}
          max={millToday()}
          onChange={(date) => set('date', date || '')}
          error={dateError ? t(`compliance.reasons.${state}`) : undefined}
          data-test-subj={`${testSubj}-date`}
        />
      )}
      <Textarea
        label={value.code === 'other' ? t('compliance.guard.reason') : t('compliance.reasons.note')}
        description={t('compliance.no_personal_data')}
        value={value.text}
        onChange={(event) => set('text', event.currentTarget.value)}
        error={textError ? textMessage() : undefined}
        maxLength={GUARD_REASON.max + 50}
        autosize
        minRows={3}
        data-autofocus={autoFocus || undefined}
        data-test-subj={testSubj}
      />
    </Stack>
  )
}
