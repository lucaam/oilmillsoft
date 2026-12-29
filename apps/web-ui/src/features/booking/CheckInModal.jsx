import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Group, Input, Modal, Stack, Switch, Text } from '@mantine/core'
import { IconUser } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, ErrorAlert, Notice } from '../../ui'
import { checkInBooking, errorText, millDate, slotLabel } from './bookingApi'

// The arrival of a booking (the office and the tablet). The customer is one of the existing ones
// (the booking's own when it has one), or none for now; a new customer is created by the office
// from the customers' page. The office may record the customer's consent to the notices on the
// same step. `onDone(booking)` after the server accepted. No autofocus: it would open the
// tablet's keyboard.
export default function CheckInModal({ booking, user, onDone, onClose }) {
  const { t } = useTranslation()
  const [customerId, setCustomerId] = useState(booking.customer?.id ?? '')
  const [consentSms, setConsentSms] = useState(false)
  const [consentEmail, setConsentEmail] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const staff = can(user, 'customers.manage')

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
    <Modal opened onClose={onClose} title={t('booking.checkin.title', { code: booking.code })} size="lg" attributes={{ content: { 'data-test-subj': 'booking-checkin-modal' } }}>
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <Text size="sm">
            {t('booking.checkin.summary', {
              date: millDate(booking.slot.starts_at), time: slotLabel(booking.slot), line: booking.slot.line_name,
              kg: formatKg(booking.estimated_kg, 0), name: booking.contact_name || booking.customer?.full_name || '—',
            })}
          </Text>
          <CustomerPicker
            label={t('booking.checkin.customer')}
            description={t('booking.checkin.customer_help')}
            value={customerId}
            onChange={setCustomerId}
            data-test-subj="booking-checkin-customer"
          />
          {staff && customerId && (
            <Input.Wrapper label={t('booking.checkin.consent')} description={t('booking.checkin.consent_help')}>
              <Stack gap="xs" mt="xs">
                <Switch label={t('booking.checkin.consent_sms')} checked={consentSms} onChange={(event) => setConsentSms(event.currentTarget.checked)} data-test-subj="booking-checkin-consent-sms" />
                <Switch label={t('booking.checkin.consent_email')} checked={consentEmail} onChange={(event) => setConsentEmail(event.currentTarget.checked)} data-test-subj="booking-checkin-consent-email" />
              </Stack>
            </Input.Wrapper>
          )}
          {!customerId && (
            <Notice tone="warning" icon={<IconUser size={18} />} title={t('booking.warnings.booking_unmatched_customer')} data-test-subj="booking-checkin-unmatched" />
          )}
          <ErrorAlert error={error} data-test-subj="booking-checkin-error" />
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={busy} data-test-subj="booking-checkin-cancel">{t('booking.close')}</Button>
            <OnlineOnly>
              <Button variant="filled" type="submit" loading={busy} data-test-subj="booking-checkin-confirm">{t('booking.checkin.confirm')}</Button>
            </OnlineOnly>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
