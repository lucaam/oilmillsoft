import { Alert, NativeSelect, Textarea } from '@mantine/core'
import { IconAlertTriangle } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { OTHER_KINDS, REASON_MIN } from './creditsApi'

// The subtype and the note of a fiscal document of kind "other": self-invoice, exempt operation or
// other, and a note of at least REASON_MIN characters. With "other" the payment stays "without a
// document" until an administrator confirms the document.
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
      <NativeSelect
        label={t('credits.other_document.subtype')}
        data={[{ value: '', label: '', disabled: true }, ...OTHER_KINDS.map((value) => ({ value, label: t(`credits.other_kinds.${value}`) }))]}
        value={otherKind || ''}
        onChange={(event) => onChange({ otherKind: event.currentTarget.value })}
        data-test-subj={`${testSubj}-other-kind`}
      />
      <Textarea
        label={t('credits.other_document.note')}
        description={`${t('credits.reason_min', { min: REASON_MIN })} ${t('credits.no_personal_data')}`}
        autosize
        minRows={2}
        maxLength={500}
        value={notes}
        onChange={(event) => onChange({ notes: event.currentTarget.value })}
        data-test-subj={`${testSubj}-notes`}
      />
      {otherKind === 'other' && (
        <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={18} />} title={t('credits.other_document.needs_confirmation')}
          data-test-subj={`${testSubj}-needs-confirmation`} />
      )}
    </>
  )
}
