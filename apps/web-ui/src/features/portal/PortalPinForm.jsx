import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiCallOut,
  EuiFieldText,
  EuiForm,
  EuiFormRow,
  EuiPanel,
  EuiSpacer,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { PIN_LENGTH, normalizePin } from './portalSession'

// The PIN of the receipt, under the public page of the QR (F5): 6 digits, numeric keypad on
// phones. `notice` says why it is asked again (the session ended: expired, or a reprint issued
// a new PIN); `error` is the refusal of the last attempt.
export default function PortalPinForm({ onUnlock, unlocking = false, error = null, notice = null }) {
  const { t } = useTranslation()
  const [pin, setPin] = useState('')
  const complete = pin.length === PIN_LENGTH

  const submit = async (event) => {
    event.preventDefault()
    if (!complete || unlocking) return
    await onUnlock(pin)
  }

  return (
    <EuiPanel hasBorder paddingSize="m" data-test-subj="portal-pin-panel">
      <EuiTitle size="s"><h2>{t('portal.title')}</h2></EuiTitle>
      <EuiSpacer size="s" />
      <EuiText size="s" color="subdued"><p>{t('portal.pin_intro')}</p></EuiText>
      <EuiSpacer size="m" />
      {notice && (
        <>
          <EuiCallOut color="warning" iconType="clock" size="s" title={t(`portal.${notice}`)} data-test-subj="portal-session-ended" />
          <EuiSpacer size="m" />
        </>
      )}
      {/* noValidate: EUI marks an isInvalid field natively invalid (setCustomValidity), which
          would block the next attempt after a wrong PIN; the 6 digits are checked here */}
      <EuiForm component="form" onSubmit={submit} noValidate data-test-subj="portal-pin-form">
        <EuiFormRow label={t('portal.pin_label')} helpText={t('portal.pin_help')} isInvalid={Boolean(error)}>
          <EuiFieldText
            value={pin}
            onChange={(event) => setPin(normalizePin(event.target.value))}
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            maxLength={PIN_LENGTH}
            isInvalid={Boolean(error)}
            data-test-subj="portal-pin"
          />
        </EuiFormRow>
        <EuiSpacer size="m" />
        <EuiButton type="submit" fill iconType="lockOpen" isLoading={unlocking} isDisabled={!complete} data-test-subj="portal-unlock">
          {t('portal.unlock')}
        </EuiButton>
      </EuiForm>
      {error && (
        <>
          <EuiSpacer size="m" />
          <EuiCallOut color="danger" iconType="error" size="s" title={error.message} data-test-subj="portal-error" data-code={error.code || undefined} />
        </>
      )}
    </EuiPanel>
  )
}
