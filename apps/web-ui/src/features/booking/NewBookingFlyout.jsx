import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCopy,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiSelect,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import CustomerComboBox from '../../components/CustomerComboBox'
import { ApiError } from '../../lib/api'
import { formatKg, millToday } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { CERTIFICATIONS, DESTINATIONS, REASON_MAX, createBooking, decimalInput, errorText, loadSlots, slotLabel } from './bookingApi'

// A booking typed by the office (booking.manage; WH-B §3.2): the line and the slot of a day (with
// the kilos still free), the estimated kilos, organic and DOP/IGP (a partita does not mix them), the
// destination of the oil (`sale`: the fascicolo may be needed), the customer or the contact of who
// books (name, phone, e-mail), the language of the messages; confirmed at once unless switched off.
// Beyond the slot's capacity the server answers 409 `slot_full` with its kilos: the office goes on
// only with a reason (`slot_overbooked`). The management link is shown once, to give it to the
// customer. `onCreated(booking)`. Subjects `booking-new-*`.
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
    { value: '', text: t('booking.new.pick_slot') },
    ...slots.map((slot) => ({ value: slot.starts_at, text: `${slotLabel(slot)} · ${t('booking.new.free', { kg: formatKg(slot.remaining_kg, 0) })}` })),
  ], [slots, t])
  const kgValue = decimalInput(kg)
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

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="booking-new-title" data-test-subj="booking-new-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="booking-new-title">{t('booking.new.title')}</h2></EuiTitle>
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {created ? (
          <EuiCallOut color="success" iconType="check" data-test-subj="booking-new-created"
            title={t('booking.new.created', { code: created.code })}>
            <EuiText size="s"><p>{t('booking.new.link_help')}</p><p data-test-subj="booking-new-link">{created.manage_url}</p></EuiText>
            <EuiCopy textToCopy={created.manage_url}>
              {(copy) => <EuiButtonEmpty size="xs" iconType="copy" onClick={copy} data-test-subj="booking-new-link-copy">{t('booking.copy')}</EuiButtonEmpty>}
            </EuiCopy>
          </EuiCallOut>
        ) : (
          <EuiForm component="form" id="booking-new-form" onSubmit={submit}>
            {bookable.length === 0 && (
              <><EuiCallOut size="s" color="warning" iconType="calendar" title={t('booking.new.no_lines')} data-test-subj="booking-new-no-lines" /><EuiSpacer size="m" /></>
            )}
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.line')}>
                  <EuiSelect value={lineId} onChange={(event) => { setLineId(event.target.value); setStartsAt('') }}
                    options={bookable.map((line) => ({ value: String(line.id), text: `${line.code} - ${line.name}` }))} data-test-subj="booking-new-line" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.day')}>
                  <EuiFieldText type="date" value={day} onChange={(event) => { setDay(event.target.value); setStartsAt('') }} data-test-subj="booking-new-day" />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFormRow label={t('booking.fields.slot')} fullWidth helpText={slots.length ? undefined : t('booking.new.no_slots')}>
              <EuiSelect fullWidth value={startsAt} options={slotOptions} onChange={(event) => setStartsAt(event.target.value)} data-test-subj="booking-new-slot" />
            </EuiFormRow>
            <EuiFormRow label={t('booking.fields.estimated_kg')} isInvalid={kg !== '' && !kgValid} error={kg !== '' && !kgValid ? t('booking.new.kg_invalid') : undefined}>
              <EuiFieldNumber min={1} step={1} value={kg} onChange={(event) => setKg(event.target.value)} data-test-subj="booking-new-kg" />
            </EuiFormRow>
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.provenance')}>
                  <EuiSwitch label={t('booking.fields.organic')} checked={organic} onChange={(event) => setOrganic(event.target.checked)} data-test-subj="booking-new-organic" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.certification')}>
                  <EuiSelect value={certification} onChange={(event) => setCertification(event.target.value)} data-test-subj="booking-new-certification"
                    options={CERTIFICATIONS.map((value) => ({ value, text: t(`booking.certification.${value || 'none'}`) }))} />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.oil_destination')}>
                  <EuiSelect value={destination} onChange={(event) => setDestination(event.target.value)} data-test-subj="booking-new-destination"
                    options={DESTINATIONS.map((value) => ({ value, text: t(`booking.destination.${value || 'unknown'}`) }))} />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            {destination === 'sale' && <EuiCallOut size="s" iconType="iInCircle" title={t('booking.warnings.fascicolo_may_be_required')} data-test-subj="booking-new-fascicolo" />}
            <EuiSpacer size="m" />
            <EuiFormRow label={t('booking.fields.customer')} helpText={t('booking.new.customer_help')} fullWidth>
              <CustomerComboBox value={customerId} onChange={setCustomerId} data-test-subj="booking-new-customer" />
            </EuiFormRow>
            <EuiFormRow label={t('booking.fields.contact_name')} fullWidth>
              <EuiFieldText fullWidth maxLength={120} value={name} onChange={(event) => setName(event.target.value)} data-test-subj="booking-new-name" />
            </EuiFormRow>
            <EuiFlexGroup gutterSize="m" wrap>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.contact_phone')}>
                  <EuiFieldText type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} data-test-subj="booking-new-phone" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem>
                <EuiFormRow label={t('booking.fields.contact_email')}>
                  <EuiFieldText type="email" value={email} onChange={(event) => setEmail(event.target.value)} data-test-subj="booking-new-email" />
                </EuiFormRow>
              </EuiFlexItem>
              <EuiFlexItem grow={false}>
                <EuiFormRow label={t('booking.fields.language')}>
                  <EuiSelect value={language} onChange={(event) => setLanguage(event.target.value)} data-test-subj="booking-new-language"
                    options={[{ value: 'it', text: t('booking.language.it') }, { value: 'en', text: t('booking.language.en') }]} />
                </EuiFormRow>
              </EuiFlexItem>
            </EuiFlexGroup>
            <EuiFormRow>
              <EuiSwitch label={t('booking.new.confirm_now')} checked={confirm} onChange={(event) => { setConfirm(event.target.checked); setOverbook(null) }}
                data-test-subj="booking-new-confirm-now" />
            </EuiFormRow>
            {overbook && (
              <EuiCallOut color="warning" iconType="warning" data-test-subj="booking-new-overbook"
                title={t('booking.flyout.overbook_title', { limit: formatKg(overbook.capacity_kg, 0), confirmed: formatKg(overbook.confirmed_kg, 0) })}>
                <EuiFormRow label={t('booking.flyout.overbook_reason')} fullWidth>
                  <EuiFieldText fullWidth maxLength={REASON_MAX} value={overbookReason} onChange={(event) => setOverbookReason(event.target.value)}
                    data-test-subj="booking-new-overbook-reason" />
                </EuiFormRow>
              </EuiCallOut>
            )}
            {error && <><EuiSpacer size="m" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="booking-new-error" /></>}
          </EuiForm>
        )}
      </EuiFlyoutBody>
      <EuiFlyoutFooter>
        <EuiFlexGroup justifyContent="flexEnd" gutterSize="s" responsive={false}>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty onClick={onClose} data-test-subj="booking-new-close">{t('booking.close')}</EuiButtonEmpty>
          </EuiFlexItem>
          {!created && (
            <EuiFlexItem grow={false}>
              <OnlineOnly>
                <EuiButton type="submit" form="booking-new-form" fill isLoading={busy}
                  isDisabled={!ready || (overbook && !overbookReason.trim())} data-test-subj="booking-new-save">
                  {overbook ? t('booking.flyout.overbook_confirm') : t('booking.new.save')}
                </EuiButton>
              </OnlineOnly>
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      </EuiFlyoutFooter>
    </EuiFlyout>
  )
}
