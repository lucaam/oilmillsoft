import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiForm,
  EuiFormRow,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiSwitch,
  EuiText,
} from '@elastic/eui'
import { can } from '../../capabilities'
import CustomerComboBox from '../../components/CustomerComboBox'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { checkInBooking, errorText, millDate, slotLabel } from './bookingApi'

// The arrival of a booking (WH-B §3.2 point 5; can(user, 'booking.checkin'): the office and the
// tablet). The customer is picked among the existing ones (the booking's own when it has one), or
// left out for now (`booking_unmatched_customer`); a new customer is created from the customers'
// page by the office. The office may record the customer's consent to the notices on the same
// step (`customers.manage`, services.notices.set_consent). The answer says whether the partita is
// already in the queue (the customer's weighed olives) or comes with the first weighing.
// `onDone(booking)` after the server accepted. Touch targets of 48 px on the tablet, no autoFocus
// (it would open the keyboard). Subjects `booking-checkin-*`.
export default function CheckInModal({ booking, user, onDone, onClose }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [customerId, setCustomerId] = useState(booking.customer?.id ?? '')
  const [consentSms, setConsentSms] = useState(false)
  const [consentEmail, setConsentEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const staff = can(user, 'customers.manage')
  const target = touch ? TOUCH_TARGET : undefined

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy) return
    setBusy(true)
    setError('')
    const body = customerId ? { customer_id: Number(customerId) } : {}
    if (staff && customerId && (consentSms || consentEmail)) body.consent = { consent_sms: consentSms, consent_email: consentEmail }
    try {
      onDone(await checkInBooking(booking.id, body))
    } catch (failure) {
      setError(errorText(failure, 'booking.checkin.failed'))
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} aria-labelledby="booking-checkin-title" data-test-subj="booking-checkin-modal">
      <EuiModalHeader>
        <EuiModalHeaderTitle id="booking-checkin-title">{t('booking.checkin.title', { code: booking.code })}</EuiModalHeaderTitle>
      </EuiModalHeader>
      <EuiModalBody>
        <EuiText size="s">
          <p>
            {t('booking.checkin.summary', {
              date: millDate(booking.slot.starts_at), time: slotLabel(booking.slot), line: booking.slot.line_name,
              kg: formatKg(booking.estimated_kg, 0), name: booking.contact_name || booking.customer?.full_name || '—',
            })}
          </p>
        </EuiText>
        <EuiSpacer size="m" />
        <EuiForm component="form" id="booking-checkin-form" onSubmit={submit}>
          <EuiFormRow label={t('booking.checkin.customer')} helpText={t('booking.checkin.customer_help')} fullWidth>
            <CustomerComboBox value={customerId} onChange={setCustomerId} data-test-subj="booking-checkin-customer" />
          </EuiFormRow>
          {staff && customerId && (
            <EuiFormRow label={t('booking.checkin.consent')} helpText={t('booking.checkin.consent_help')} fullWidth>
              <>
                <EuiSwitch label={t('booking.checkin.consent_sms')} checked={consentSms} onChange={(event) => setConsentSms(event.target.checked)}
                  data-test-subj="booking-checkin-consent-sms" />
                <EuiSpacer size="s" />
                <EuiSwitch label={t('booking.checkin.consent_email')} checked={consentEmail} onChange={(event) => setConsentEmail(event.target.checked)}
                  data-test-subj="booking-checkin-consent-email" />
              </>
            </EuiFormRow>
          )}
        </EuiForm>
        {!customerId && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="warning" iconType="user" title={t('booking.warnings.booking_unmatched_customer')}
              data-test-subj="booking-checkin-unmatched" />
          </>
        )}
        {error && (
          <>
            <EuiSpacer size="s" />
            <EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="booking-checkin-error" />
          </>
        )}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} css={target} data-test-subj="booking-checkin-cancel">{t('booking.close')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton type="submit" form="booking-checkin-form" fill isLoading={busy} css={target} data-test-subj="booking-checkin-confirm">
            {t('booking.checkin.confirm')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
