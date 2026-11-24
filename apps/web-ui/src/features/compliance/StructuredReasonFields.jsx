import { useTranslation } from 'react-i18next'
import moment from 'moment'
import { EuiFieldText, EuiFormRow, EuiRadioGroup, EuiSpacer, EuiTextArea } from '@elastic/eui'
import { GUARD_REASON, REASON_CODES, structuredReasonState } from './complianceModel'

// The structured reason of an override (domain review A8): the code (`<subj>-code`, a radio per
// code `<subj>-code-<code>`), the day of the request to the CAA (`<subj>-date`, only for
// `caa_pending`) and the text (`<subj>`: required for `other`, a note for the others). Shared by
// the milling start guard and the delivery confirmation (FASCICOLO_NO_SALE). Owner: ADM-1.
//   <StructuredReasonFields value onChange showErrors serverRefused testSubj idPrefix autoFocus />
//   value: { code, date ('YYYY-MM-DD' or ''), text }; onChange(next) with the whole value.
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
    <>
      <EuiFormRow label={t('compliance.reasons.label')} fullWidth>
        <EuiRadioGroup
          idSelected={`${idPrefix}-${value.code}`}
          onChange={(id) => set('code', id.slice(idPrefix.length + 1))}
          options={REASON_CODES.map((code) => ({
            id: `${idPrefix}-${code}`,
            label: t(`compliance.reasons.${code}`),
            'data-test-subj': `${testSubj}-code-${code}`,
          }))}
          name={`${idPrefix}-code`}
          data-test-subj={`${testSubj}-code`}
        />
      </EuiFormRow>
      {value.code === 'caa_pending' && (
        <EuiFormRow
          label={t('compliance.reasons.caa_date')}
          isInvalid={dateError}
          error={dateError ? t(`compliance.reasons.${state}`) : undefined}
          fullWidth
        >
          <EuiFieldText
            type="date"
            value={value.date || ''}
            max={moment().format('YYYY-MM-DD')}
            onChange={(event) => set('date', event.target.value || '')}
            isInvalid={dateError}
            fullWidth
            data-test-subj={`${testSubj}-date`}
          />
        </EuiFormRow>
      )}
      <EuiSpacer size="s" />
      <EuiFormRow
        label={value.code === 'other' ? t('compliance.guard.reason') : t('compliance.reasons.note')}
        helpText={t('compliance.no_personal_data')}
        isInvalid={textError}
        error={textError ? textMessage() : undefined}
        fullWidth
      >
        <EuiTextArea
          value={value.text}
          onChange={(event) => set('text', event.target.value)}
          isInvalid={textError}
          maxLength={GUARD_REASON.max + 50}
          rows={3}
          fullWidth
          autoFocus={autoFocus}
          data-test-subj={testSubj}
        />
      </EuiFormRow>
    </>
  )
}
