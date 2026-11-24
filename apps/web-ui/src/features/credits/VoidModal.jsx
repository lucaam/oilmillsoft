import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiRadioGroup,
  EuiSpacer,
  EuiText,
  EuiTextArea,
} from '@elastic/eui'
import { millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { VOID_KINDS, VOID_REASON_MIN } from './creditsApi'

// The void of a payment or of a fiscal document (review C4, docs/specs/
// amministrazione-revisione-ondata-e.md): why (a data entry error, or a fiscal cancellation) and
// a reason; a fiscal cancellation names its corrective document (RT void or return, credit
// note art. 26): number and date, not before `minDate` (the document's or the payment's date).
// `onConfirm({ void_kind, reason, corrective_number?, corrective_date? })` returns a Promise: its
// error (a message) shows in the modal, which stays open; on success the caller closes it.
// Props: { title, description?, confirmText, minDate?, testSubj, onConfirm, onCancel }
export default function VoidModal({ title, description, confirmText, minDate = '', testSubj, onConfirm, onCancel }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState('')
  const [reason, setReason] = useState('')
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(millToday())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fiscal = kind === 'fiscal_cancellation'

  const confirm = async () => {
    if (!kind) {
      setError(t('credits.void.kind_required'))
      return
    }
    if (reason.trim().length < VOID_REASON_MIN) {
      setError(t('credits.reason_short', { min: VOID_REASON_MIN }))
      return
    }
    if (fiscal && (!number.trim() || !date)) {
      setError(t('credits.void.corrective_required'))
      return
    }
    if (fiscal && minDate && date < minDate) {
      setError(t('credits.void.corrective_too_early', { date: minDate }))
      return
    }
    setBusy(true)
    setError('')
    try {
      await onConfirm({
        void_kind: kind,
        reason: reason.trim(),
        ...(fiscal ? { corrective_number: number.trim(), corrective_date: date } : {}),
      })
    } catch (err) {
      setError(err?.message || String(err))
    } finally {
      setBusy(false)
    }
  }

  const options = VOID_KINDS.map((value) => ({
    id: `${testSubj}-kind-${value}`,
    label: t(`credits.void.kinds.${value}`),
    'data-test-subj': `${testSubj}-kind-${value}`,
  }))

  return (
    <EuiModal onClose={onCancel} data-test-subj={`${testSubj}-modal`}>
      <EuiModalHeader><EuiModalHeaderTitle>{title}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        {description && <EuiText size="s"><p>{description}</p></EuiText>}
        <EuiSpacer size="s" />
        <EuiFormRow label={t('credits.void.kind')}>
          <EuiRadioGroup
            options={options}
            idSelected={kind ? `${testSubj}-kind-${kind}` : undefined}
            onChange={(id) => { setKind(id.replace(`${testSubj}-kind-`, '')); setError('') }}
            name={`${testSubj}-kind`}
            data-test-subj={`${testSubj}-kind`}
          />
        </EuiFormRow>
        {fiscal && (
          <>
            <EuiSpacer size="s" />
            <EuiText size="xs" color="subdued"><p>{t('credits.void.corrective_help')}</p></EuiText>
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('credits.void.corrective_number')}>
                  <EuiFieldText value={number} maxLength={40} onChange={(event) => setNumber(event.target.value)}
                    data-test-subj={`${testSubj}-corrective-number`} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('credits.void.corrective_date')}>
                  <EuiFieldText type="date" value={date} min={minDate || undefined} max={millToday()}
                    onChange={(event) => setDate(event.target.value)} data-test-subj={`${testSubj}-corrective-date`} />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
          </>
        )}
        <EuiFormRow label={t('credits.reason')} helpText={`${t('credits.reason_min', { min: VOID_REASON_MIN })} ${t('credits.no_personal_data')}`}>
          <EuiTextArea rows={3} maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} data-test-subj={`${testSubj}-reason`} />
        </EuiFormRow>
        {error && <EuiCallOut color="danger" size="s" title={error} data-test-subj={`${testSubj}-error`} />}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onCancel} data-test-subj={`${testSubj}-cancel`}>{t('credits.cancel')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton fill color="danger" isLoading={busy} onClick={confirm} data-test-subj={`${testSubj}-confirm`}>
            {confirmText}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
