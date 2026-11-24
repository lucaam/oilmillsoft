import { useTranslation } from 'react-i18next'
import { EuiCallOut, EuiFormRow, EuiSelect, EuiSpacer, EuiTextArea } from '@elastic/eui'
import { OTHER_KINDS, REASON_MIN } from './creditsApi'

// The subtype and the note of a fiscal document of kind "other" (review C3, docs/specs/
// amministrazione-revisione-ondata-e.md): self-invoice, exempt operation or other, and a note of
// at least REASON_MIN characters. With "other" the payment stays "without a document" until an
// administrator confirms the document (the callout says so).
// Props: { otherKind, notes, onChange({ otherKind?, notes? }), testSubj }
export function otherDocumentError(t, otherKind, notes) {
  if (!OTHER_KINDS.includes(otherKind)) return t('credits.other_document.subtype_required')
  if ((notes || '').trim().length < REASON_MIN) return t('credits.other_document.note_required', { min: REASON_MIN })
  return ''
}

export default function OtherDocumentFields({ otherKind, notes, onChange, testSubj }) {
  const { t } = useTranslation()
  return (
    <>
      <EuiFormRow label={t('credits.other_document.subtype')}>
        <EuiSelect
          hasNoInitialSelection
          options={OTHER_KINDS.map((value) => ({ value, text: t(`credits.other_kinds.${value}`) }))}
          value={otherKind || ''}
          onChange={(event) => onChange({ otherKind: event.target.value })}
          data-test-subj={`${testSubj}-other-kind`}
        />
      </EuiFormRow>
      <EuiFormRow label={t('credits.other_document.note')} helpText={`${t('credits.reason_min', { min: REASON_MIN })} ${t('credits.no_personal_data')}`}>
        <EuiTextArea rows={2} maxLength={500} value={notes} onChange={(event) => onChange({ notes: event.target.value })}
          data-test-subj={`${testSubj}-notes`} />
      </EuiFormRow>
      {otherKind === 'other' && (
        <>
          <EuiSpacer size="s" />
          <EuiCallOut color="warning" iconType="warning" size="s" title={t('credits.other_document.needs_confirmation')}
            data-test-subj={`${testSubj}-needs-confirmation`} />
        </>
      )}
    </>
  )
}
