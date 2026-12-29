import { useState } from 'react'
import { Group, Radio, Stack, Text, TextInput } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { formatDate, millToday } from '../../lib/format'
import { DateField, ErrorAlert, ReasonModal } from '../../ui'
import { VOID_KINDS, VOID_REASON_MIN } from './creditsApi'

// The void of a payment or of a fiscal document: why (a data entry error, or a fiscal
// cancellation) and a reason; a fiscal cancellation names its corrective document (RT void or
// return, credit note): number and date, not before `minDate` (the document's or the payment's).
// `onConfirm({ void_kind, reason, corrective_number?, corrective_date? })` returns a Promise: its
// error (a message) shows in the modal, which stays open; on success the caller closes it.
// `kinds`: the voids offered (VOID_KINDS; a counter sale's document only the entry error), the only
// one already chosen.
// Props: { title, description?, confirmText, minDate?, kinds?, testSubj, onConfirm, onCancel }
export default function VoidModal({ title, description, confirmText, minDate = '', kinds = VOID_KINDS, testSubj, onConfirm, onCancel }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState(kinds.length === 1 ? kinds[0] : '')
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(millToday())
  const [error, setError] = useState('')
  const fiscal = kind === 'fiscal_cancellation'

  const invalid = () => {
    if (!kind) return t('credits.void.kind_required')
    if (fiscal && (!number.trim() || !date)) return t('credits.void.corrective_required')
    if (fiscal && minDate && date < minDate) return t('credits.void.corrective_too_early', { date: formatDate(minDate) })
    return ''
  }

  const confirm = async (reason) => {
    const message = invalid()
    setError(message)
    if (message) return
    try {
      await onConfirm({ void_kind: kind, reason, ...(fiscal ? { corrective_number: number.trim(), corrective_date: date } : {}) })
    } catch (err) {
      setError(err?.message || String(err))
    }
  }

  return (
    <ReasonModal
      title={title}
      description={description}
      label={t('credits.reason')}
      confirmLabel={confirmText}
      minLength={VOID_REASON_MIN}
      testSubj={testSubj}
      onConfirm={confirm}
      onClose={onCancel}
    >
      <Stack gap="sm">
        <Radio.Group label={t('credits.void.kind')} name={`${testSubj}-kind`} value={kind}
          onChange={(value) => { setKind(value); setError('') }} data-test-subj={`${testSubj}-kind`}>
          <Stack gap="xs" mt={4}>
            {kinds.map((value) => (
              <Radio key={value} value={value} label={t(`credits.void.kinds.${value}`)} wrapperProps={{ 'data-test-subj': `${testSubj}-kind-${value}` }} />
            ))}
          </Stack>
        </Radio.Group>
        {fiscal && (
          <>
            <Text size="xs" c="dimmed">{t('credits.void.corrective_help')}</Text>
            <Group grow align="flex-start">
              <TextInput label={t('credits.void.corrective_number')} value={number} maxLength={40}
                onChange={(event) => setNumber(event.currentTarget.value)} data-test-subj={`${testSubj}-corrective-number`} />
              <DateField label={t('credits.void.corrective_date')} value={date} min={minDate || undefined} max={millToday()}
                onChange={setDate} data-test-subj={`${testSubj}-corrective-date`} />
            </Group>
          </>
        )}
        <ErrorAlert error={error} data-test-subj={`${testSubj}-error`} />
      </Stack>
    </ReasonModal>
  )
}
