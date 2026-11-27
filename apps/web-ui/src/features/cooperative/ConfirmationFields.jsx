import { useTranslation } from 'react-i18next'
import { EuiCallOut, EuiFormRow, EuiSpacer, EuiTextArea } from '@elastic/eui'
import { REASON_MAX, REASON_MIN, cooperativeWarningText, reasonValid } from './cooperativeModel'

// The warnings of a 409 `confirmation_required` (advance_exceeds_estimate, share_value_out_of_statute,
// pool_mismatch...) and the reason that confirms them: the form sends again with `acknowledge` (their
// codes) and `reason` (10-200 characters). Contract: { warnings, reason, onReason, testSubj }.
export default function ConfirmationFields({ warnings, reason, onReason, testSubj }) {
  const { t } = useTranslation()
  if (!warnings?.length) return null
  const touched = reason !== ''
  return (
    <>
      <EuiSpacer size="m" />
      <EuiCallOut color="warning" iconType="warning" size="s" title={t('cooperative.confirm.title')} data-test-subj={`${testSubj}-warnings`}>
        <ul>
          {warnings.map((warning) => <li key={warning.code} data-test-subj={`${testSubj}-warning-${warning.code}`}>{cooperativeWarningText(t, warning)}</li>)}
        </ul>
      </EuiCallOut>
      <EuiSpacer size="s" />
      <EuiFormRow label={t('cooperative.confirm.reason')} helpText={t('cooperative.confirm.reason_help', { min: REASON_MIN, max: REASON_MAX })}
        isInvalid={touched && !reasonValid(reason)} error={t('cooperative.confirm.reason_invalid', { min: REASON_MIN, max: REASON_MAX })}>
        <EuiTextArea rows={2} value={reason} onChange={(event) => onReason(event.target.value)} data-test-subj={`${testSubj}-reason`} />
      </EuiFormRow>
    </>
  )
}
