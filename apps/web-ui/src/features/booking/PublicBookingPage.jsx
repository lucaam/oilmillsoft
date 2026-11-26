import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import {
  EuiButton,
  EuiCallOut,
  EuiCheckbox,
  EuiFieldNumber,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiPanel,
  EuiSelect,
  EuiSkeletonText,
  EuiSpacer,
  EuiSwitch,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { ApiError } from '../../lib/api'
import { millToday } from '../../lib/format'
import {
  AVAILABILITY_COLORS,
  CERTIFICATIONS,
  DESTINATIONS,
  addDays,
  decimalInput,
  errorText,
  loadAvailability,
  loadPublicInfo,
  requestBooking,
  slotLabel,
} from './bookingApi'

// The public booking page (WH-B §3.2 point 7), route /public/booking, without login and only while
// the booking is on (404 `booking_disabled`: `public-booking-disabled`). The visitor picks a line, a
// day within the window and a slot (`public-booking-slot-<HH:MM>`: only its state, available,
// limited or full, never anybody's kilos), says the kilos of olives, organic and DOP/IGP, what the
// oil is for (`sale`: the fascicolo may be asked), the name and a phone or an e-mail, and reads the
// privacy information (`public-booking-privacy`: presa visione, not a consent). The answer is the
// same whether the contact is known or not; then the page opens the booking's own page
// (/public/booking/manage?t=<token>), where the contact's code is typed. Nothing is kept on the
// device. No tax code, VAT number or CUAA here: the office asks them at the arrival.
export default function PublicBookingPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const language = i18n.language?.startsWith('en') ? 'en' : 'it'
  const [info, setInfo] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [lineId, setLineId] = useState('')
  const [day, setDay] = useState('')
  const [slots, setSlots] = useState(null)
  const [startsAt, setStartsAt] = useState('')
  const [kg, setKg] = useState('')
  const [organic, setOrganic] = useState(false)
  const [certification, setCertification] = useState('')
  const [destination, setDestination] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [read, setRead] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    loadPublicInfo(language, { signal: controller.signal })
      .then((data) => {
        setInfo(data)
        setLineId((current) => current || String(data.lines?.[0]?.id ?? ''))
      })
      .catch((failure) => {
        if (failure.name === 'AbortError') return
        setLoadError(failure instanceof ApiError && failure.code === 'booking_disabled' ? 'disabled' : errorText(failure, 'booking.public.load_failed'))
      })
    return () => controller.abort()
  }, [language])

  const firstDay = millToday()
  const lastDay = info ? addDays(firstDay, info.window_days) : firstDay

  useEffect(() => {
    if (!lineId || !day) {
      setSlots(null)
      return undefined
    }
    const controller = new AbortController()
    setSlots(null)
    loadAvailability({ line: lineId, from: day, to: day }, { signal: controller.signal })
      .then((data) => setSlots(data?.slots || []))
      .catch((failure) => { if (failure.name !== 'AbortError') setSlots([]) })
    return () => controller.abort()
  }, [lineId, day])

  const line = useMemo(() => info?.lines?.find((item) => String(item.id) === lineId), [info, lineId])
  const kgValue = decimalInput(kg)
  const kgValid = /^\d+(\.\d{1,3})?$/.test(kgValue) && Number(kgValue) > 0
  const ready = Boolean(line && startsAt && kgValid && name.trim() && (phone.trim() || email.trim()) && read)

  if (loadError === 'disabled') {
    return (
      <EuiPageTemplate.Section restrictWidth={760}>
        <EuiCallOut iconType="calendar" title={t('booking.public.disabled')} data-test-subj="public-booking-disabled" />
      </EuiPageTemplate.Section>
    )
  }
  if (loadError) {
    return (
      <EuiPageTemplate.Section restrictWidth={760}>
        <EuiCallOut color="danger" iconType="error" title={loadError} data-test-subj="public-booking-error" />
      </EuiPageTemplate.Section>
    )
  }

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      const created = await requestBooking({
        line_id: Number(lineId), starts_at: startsAt, estimated_kg: kgValue, is_organic: organic, certification,
        oil_destination: destination, contact_name: name.trim(), contact_phone: phone.trim(), contact_email: email.trim(),
        language, privacy_notice_version: info.privacy_notice?.version, privacy_acknowledged: read,
      })
      navigate(`/public/booking/manage?t=${encodeURIComponent(created.token)}`)
    } catch (failure) {
      setError(errorText(failure, 'booking.public.failed'))
      setBusy(false)
    }
  }

  const branding = info?.branding || {}
  return (
    <div data-test-subj="public-booking-page">
      <EuiPageTemplate.Header restrictWidth={960} pageTitle={branding.mill_name || t('brand')} iconType={branding.mill_logo_url || 'calendar'}
        description={t('booking.public.subtitle')} />
      <EuiPageTemplate.Section restrictWidth={960}>
        <EuiSkeletonText lines={6} isLoading={!info}>
          {info && info.lines.length === 0 && <EuiCallOut iconType="calendar" title={t('booking.public.no_lines')} data-test-subj="public-booking-no-lines" />}
          {info && info.lines.length > 0 && (
            <EuiForm component="form" onSubmit={submit}>
              <EuiPanel hasBorder paddingSize="l">
                <EuiTitle size="s"><h2>{t('booking.public.when')}</h2></EuiTitle>
                <EuiSpacer size="m" />
                <EuiFlexGroup gutterSize="m" wrap>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.line')}>
                      <EuiSelect value={lineId} onChange={(event) => { setLineId(event.target.value); setStartsAt('') }} data-test-subj="public-booking-line"
                        options={info.lines.map((item) => ({ value: String(item.id), text: item.name }))} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.day')} helpText={t('booking.public.window', { days: info.window_days, hours: info.cutoff_hours })}>
                      <EuiFieldText type="date" min={firstDay} max={lastDay} value={day} onChange={(event) => { setDay(event.target.value); setStartsAt('') }}
                        data-test-subj="public-booking-day" />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGroup>
                {day && slots === null && <EuiSkeletonText lines={2} />}
                {day && slots?.length === 0 && <EuiText size="s" color="subdued" data-test-subj="public-booking-no-slots"><p>{t('booking.public.no_slots')}</p></EuiText>}
                {slots?.length > 0 && (
                  <EuiFormRow label={t('booking.fields.slot')} fullWidth>
                    <EuiFlexGroup gutterSize="s" wrap responsive={false}>
                      {slots.map((slot) => {
                        const label = slotLabel(slot)
                        return (
                          <EuiFlexItem grow={false} key={slot.starts_at}>
                            <EuiButton size="m" css={{ minHeight: 48 }} fill={startsAt === slot.starts_at} color={AVAILABILITY_COLORS[slot.availability]}
                              isDisabled={slot.availability === 'full'} onClick={() => setStartsAt(slot.starts_at)}
                              aria-pressed={startsAt === slot.starts_at} data-test-subj={`public-booking-slot-${label.slice(0, 5)}`} data-availability={slot.availability}>
                              {`${label} · ${t(`booking.availability.${slot.availability}`)}`}
                            </EuiButton>
                          </EuiFlexItem>
                        )
                      })}
                    </EuiFlexGroup>
                  </EuiFormRow>
                )}
              </EuiPanel>
              <EuiSpacer size="m" />
              <EuiPanel hasBorder paddingSize="l">
                <EuiTitle size="s"><h2>{t('booking.public.what')}</h2></EuiTitle>
                <EuiSpacer size="m" />
                <EuiFormRow label={t('booking.fields.estimated_kg')} helpText={line?.min_kg || line?.max_kg
                  ? t('booking.public.kg_limits', { min: line.min_kg ?? '—', max: line.max_kg ?? '—' }) : undefined}
                isInvalid={kg !== '' && !kgValid} error={kg !== '' && !kgValid ? t('booking.new.kg_invalid') : undefined}>
                  <EuiFieldNumber min={1} step={1} value={kg} onChange={(event) => setKg(event.target.value)} data-test-subj="public-booking-kg" />
                </EuiFormRow>
                <EuiFlexGroup gutterSize="m" wrap>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.provenance')}>
                      <EuiSwitch label={t('booking.fields.organic')} checked={organic} onChange={(event) => setOrganic(event.target.checked)} data-test-subj="public-booking-organic" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.certification')}>
                      <EuiSelect value={certification} onChange={(event) => setCertification(event.target.value)} data-test-subj="public-booking-certification"
                        options={CERTIFICATIONS.map((value) => ({ value, text: t(`booking.certification.${value || 'none'}`) }))} />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.oil_destination')}>
                      <EuiSelect value={destination} onChange={(event) => setDestination(event.target.value)} data-test-subj="public-booking-destination"
                        options={DESTINATIONS.map((value) => ({ value, text: t(`booking.destination.${value || 'unknown'}`) }))} />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGroup>
                {destination === 'sale' && <EuiCallOut size="s" iconType="iInCircle" title={t('booking.public.fascicolo')} data-test-subj="public-booking-fascicolo" />}
              </EuiPanel>
              <EuiSpacer size="m" />
              <EuiPanel hasBorder paddingSize="l">
                <EuiTitle size="s"><h2>{t('booking.public.who')}</h2></EuiTitle>
                <EuiText size="xs" color="subdued"><p>{t('booking.public.who_help')}</p></EuiText>
                <EuiSpacer size="m" />
                <EuiFormRow label={t('booking.fields.contact_name')} fullWidth>
                  <EuiFieldText fullWidth maxLength={120} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} data-test-subj="public-booking-name" />
                </EuiFormRow>
                <EuiFlexGroup gutterSize="m" wrap>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.contact_phone')}>
                      <EuiFieldText type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} data-test-subj="public-booking-phone" />
                    </EuiFormRow>
                  </EuiFlexItem>
                  <EuiFlexItem>
                    <EuiFormRow label={t('booking.fields.contact_email')}>
                      <EuiFieldText type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} data-test-subj="public-booking-email" />
                    </EuiFormRow>
                  </EuiFlexItem>
                </EuiFlexGroup>
                <EuiText size="xs" color="subdued">
                  <p>{info.channels?.sms || info.channels?.email ? t('booking.public.code_will_come') : t('booking.public.office_will_confirm')}</p>
                </EuiText>
              </EuiPanel>
              <EuiSpacer size="m" />
              <EuiPanel hasBorder paddingSize="l" data-test-subj="public-booking-notice">
                <EuiTitle size="s"><h2>{info.privacy_notice?.title || t('booking.public.privacy')}</h2></EuiTitle>
                <EuiSpacer size="s" />
                <EuiPanel color="subdued" paddingSize="m" css={{ maxHeight: 240, overflowY: 'auto' }}>
                  <EuiText size="s"><p style={{ whiteSpace: 'pre-wrap' }}>{info.privacy_notice?.body}</p></EuiText>
                </EuiPanel>
                <EuiSpacer size="m" />
                <EuiCheckbox id="public-booking-privacy" checked={read} onChange={(event) => setRead(event.target.checked)}
                  label={t('booking.public.privacy_read', { version: info.privacy_notice?.version ?? '' })} data-test-subj="public-booking-privacy" />
              </EuiPanel>
              {error && <><EuiSpacer size="m" /><EuiCallOut color="danger" iconType="error" title={error} data-test-subj="public-booking-submit-error" /></>}
              <EuiSpacer size="m" />
              <EuiButton type="submit" fill size="m" css={{ minHeight: 48 }} isDisabled={!ready} isLoading={busy} data-test-subj="public-booking-submit">
                {t('booking.public.submit')}
              </EuiButton>
            </EuiForm>
          )}
        </EuiSkeletonText>
      </EuiPageTemplate.Section>
    </div>
  )
}
