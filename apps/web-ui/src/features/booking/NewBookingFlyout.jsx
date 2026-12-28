import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Checkbox, CopyButton, Group, NativeSelect, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core'
import { IconAlertTriangle, IconCalendar, IconCheck, IconCopy, IconInfoCircle } from '@tabler/icons-react'
import { ApiError } from '../../lib/api'
import { apiDecimal, formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CustomerPicker, DateField, DecimalInput, ErrorAlert, FormDrawer } from '../../ui'
import { CERTIFICATIONS, DESTINATIONS, REASON_MAX, createBooking, errorText, loadSlots, slotLabel } from './bookingApi'

const FORM_ID = 'booking-new-form'

// A booking typed by the office: the line and the slot of a day (with the kilos still free), the
// estimated kilos, organic and DOP/IGP (a partita does not mix them), the destination of the oil,
// the customer or the contact of who books, the language of the messages; confirmed at once
// unless switched off. Beyond the slot's capacity the server answers 409 `slot_full`: the office
// goes on only with a reason. The management link is shown once, to give it to the customer.
export default function NewBookingFlyout({ lines, initial = {}, onClose, onCreated }) {
  const { t } = useTranslation()
  const bookable = lines.filter((line) => line.calendar_id && line.calendar_active)
  const [lineId, setLineId] = useState(String(initial.line_id ?? bookable[0]?.id ?? ''))
  const [day, setDay] = useState(initial.day ?? millToday())
  const [slots, setSlots] = useState([])
  const [startsAt, setStartsAt] = useState(initial.starts_at ?? '')
  const [kg, setKg] = useState('')
  const [organic, setOrganic] = useState(false)
  const [certification, setCertification] = useState('')
  const [destination, setDestination] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [language, setLanguage] = useState('it')
  const [confirm, setConfirm] = useState(true)
  const [overbook, setOverbook] = useState(null)
  const [overbookReason, setOverbookReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState(null)

  useEffect(() => {
    if (!lineId || !day) {
      setSlots([])
      return undefined
    }
    const controller = new AbortController()
    loadSlots({ line: lineId, from: day, to: day }, { signal: controller.signal })
      .then((data) => setSlots((data?.results || []).filter((slot) => !slot.closed && !slot.past)))
      .catch((failure) => { if (failure.name !== 'AbortError') setSlots([]) })
    return () => controller.abort()
  }, [lineId, day])

  const slotOptions = useMemo(() => [
    { value: '', label: t('booking.new.pick_slot') },
    ...slots.map((slot) => ({ value: slot.starts_at, label: `${slotLabel(slot)} · ${t('booking.new.free', { kg: formatKg(slot.remaining_kg, 0) })}` })),
  ], [slots, t])
  const kgValue = apiDecimal(kg)
  const kgValid = /^\d+(\.\d{1,3})?$/.test(kgValue) && Number(kgValue) > 0
  const contactGiven = Boolean(customerId || name.trim() || phone.trim() || email.trim())
  const ready = lineId && startsAt && kgValid && contactGiven

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    const body = {
      line_id: Number(lineId), starts_at: startsAt, estimated_kg: kgValue, is_organic: organic, certification,
      oil_destination: destination, contact_name: name.trim(), contact_phone: phone.trim(), contact_email: email.trim(),
      language, confirm,
      ...(customerId ? { customer_id: Number(customerId) } : {}),
      ...(overbook && overbookReason.trim() ? { overbook_reason: overbookReason.trim() } : {}),
    }
    try {
      const booking = await createBooking(body)
      setCreated(booking)
      onCreated?.(booking)
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'slot_full' && failure.data?.overbookable && confirm) setOverbook(failure.data)
      else setError(errorText(failure, 'booking.new.failed'))
    } finally {
      setBusy(false)
    }
  }

  const footer = (
    <Group justify="flex-end" gap="sm">
      <Button variant="default" onClick={onClose} data-test-subj="booking-new-close">{t('booking.close')}</Button>
      {!created && (
        <OnlineOnly>
          <Button type="submit" form={FORM_ID} loading={busy} disabled={!ready || Boolean(overbook && !overbookReason.trim())} data-test-subj="booking-new-save">
            {overbook ? t('booking.flyout.overbook_confirm') : t('booking.new.save')}
          </Button>
        </OnlineOnly>
      )}
    </Group>
  )

  return (
    <FormDrawer title={t('booking.new.title')} onClose={onClose} footer={footer} data-test-subj="booking-new-flyout">
      {created ? (
        <Alert color="green" icon={<IconCheck size={18} />} title={t('booking.new.created', { code: created.code })} data-test-subj="booking-new-created">
          <Text size="sm">{t('booking.new.link_help')}</Text>
          <Text size="sm" style={{ overflowWrap: 'anywhere' }} data-test-subj="booking-new-link">{created.manage_url}</Text>
          <CopyButton value={created.manage_url}>
            {({ copy }) => <Button mt="xs" variant="subtle" leftSection={<IconCopy size={14} />} onClick={copy} data-test-subj="booking-new-link-copy">{t('booking.copy')}</Button>}
          </CopyButton>
        </Alert>
      ) : (
        <form id={FORM_ID} onSubmit={submit} noValidate>
          <Stack gap="md">
            {bookable.length === 0 && (
              <Alert color="yellow" icon={<IconCalendar size={18} />} title={t('booking.new.no_lines')} data-test-subj="booking-new-no-lines" />
            )}
            <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
              <NativeSelect
                label={t('booking.fields.line')}
                value={lineId}
                onChange={(event) => { setLineId(event.currentTarget.value); setStartsAt('') }}
                data={bookable.map((line) => ({ value: String(line.id), label: `${line.code} - ${line.name}` }))}
                data-test-subj="booking-new-line"
              />
              <DateField label={t('booking.fields.day')} value={day} onChange={(value) => { setDay(value); setStartsAt('') }} data-test-subj="booking-new-day" />
            </SimpleGrid>
            <NativeSelect
              label={t('booking.fields.slot')}
              description={slots.length ? undefined : t('booking.new.no_slots')}
              value={startsAt}
              data={slotOptions}
              onChange={(event) => setStartsAt(event.currentTarget.value)}
              data-test-subj="booking-new-slot"
            />
            <DecimalInput
              label={t('booking.fields.estimated_kg')}
              unit="kg"
              value={kg}
              onChange={setKg}
              error={kg !== '' && !kgValid ? t('booking.new.kg_invalid') : undefined}
              data-test-subj="booking-new-kg"
            />
            <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
              <Switch label={t('booking.fields.organic')} checked={organic} onChange={(event) => setOrganic(event.currentTarget.checked)} data-test-subj="booking-new-organic" mt="lg" />
              <NativeSelect
                label={t('booking.fields.certification')}
                value={certification}
                onChange={(event) => setCertification(event.currentTarget.value)}
                data={CERTIFICATIONS.map((value) => ({ value, label: t(`booking.certification.${value || 'none'}`) }))}
                data-test-subj="booking-new-certification"
              />
              <NativeSelect
                label={t('booking.fields.oil_destination')}
                value={destination}
                onChange={(event) => setDestination(event.currentTarget.value)}
                data={DESTINATIONS.map((value) => ({ value, label: t(`booking.destination.${value || 'unknown'}`) }))}
                data-test-subj="booking-new-destination"
              />
            </SimpleGrid>
            {destination === 'sale' && <Alert color="blue" icon={<IconInfoCircle size={18} />} title={t('booking.warnings.fascicolo_may_be_required')} data-test-subj="booking-new-fascicolo" />}
            <CustomerPicker
              label={t('booking.fields.customer')}
              description={t('booking.new.customer_help')}
              value={customerId}
              onChange={setCustomerId}
              data-test-subj="booking-new-customer"
            />
            <TextInput label={t('booking.fields.contact_name')} maxLength={120} value={name} onChange={(event) => setName(event.currentTarget.value)} data-test-subj="booking-new-name" />
            <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
              <TextInput type="tel" label={t('booking.fields.contact_phone')} value={phone} onChange={(event) => setPhone(event.currentTarget.value)} data-test-subj="booking-new-phone" />
              <TextInput type="email" label={t('booking.fields.contact_email')} value={email} onChange={(event) => setEmail(event.currentTarget.value)} data-test-subj="booking-new-email" />
              <NativeSelect
                label={t('booking.fields.language')}
                value={language}
                onChange={(event) => setLanguage(event.currentTarget.value)}
                data={[{ value: 'it', label: t('booking.language.it') }, { value: 'en', label: t('booking.language.en') }]}
                data-test-subj="booking-new-language"
              />
            </SimpleGrid>
            <Checkbox label={t('booking.new.confirm_now')} checked={confirm} onChange={(event) => { setConfirm(event.currentTarget.checked); setOverbook(null) }}
              wrapperProps={{ 'data-test-subj': 'booking-new-confirm-now' }} />
            {overbook && (
              <Alert color="yellow" icon={<IconAlertTriangle size={18} />} data-test-subj="booking-new-overbook"
                title={t('booking.flyout.overbook_title', { limit: formatKg(overbook.capacity_kg, 0), confirmed: formatKg(overbook.confirmed_kg, 0) })}>
                <TextInput label={t('booking.flyout.overbook_reason')} maxLength={REASON_MAX} value={overbookReason} onChange={(event) => setOverbookReason(event.currentTarget.value)}
                  data-test-subj="booking-new-overbook-reason" />
              </Alert>
            )}
            <ErrorAlert error={error} data-test-subj="booking-new-error" />
          </Stack>
        </form>
      )}
    </FormDrawer>
  )
}
