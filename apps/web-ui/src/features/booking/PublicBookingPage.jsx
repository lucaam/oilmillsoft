import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Box, Button, Checkbox, Container, Group, Image, Input, NativeSelect, Paper, ScrollArea, SimpleGrid, Skeleton, Stack, Switch, Text, TextInput, Title } from '@mantine/core'
import { IconCalendar } from '@tabler/icons-react'
import { ApiError } from '../../lib/api'
import { addDays, apiDecimal, formatNumber, millToday } from '../../lib/format'
import { DateField, DecimalInput, ErrorAlert, Notice } from '../../ui'
import {
  CERTIFICATIONS,
  DESTINATIONS,
  errorText,
  loadAvailability,
  loadPublicInfo,
  requestBooking,
  slotLabel,
} from './bookingApi'

const SLOT_COLORS = { available: 'green', limited: 'yellow', full: 'red' }
// the fields a request needs, in the page's order: the first one missing takes the focus
const REQUIRED = ['day', 'slot', 'kg', 'name', 'contact', 'privacy']
// the kilos a line takes, as people write them («Fino a 5000 kg.», never the API's «5000.000»); no limit, no text
function kgLimits(t, line) {
  const min = line?.min_kg ? formatNumber(line.min_kg, { maximumFractionDigits: 3 }) : null
  const max = line?.max_kg ? formatNumber(line.max_kg, { maximumFractionDigits: 3 }) : null
  if (min && max) return t('booking.public.kg_limits_range', { min, max })
  if (max) return t('booking.public.kg_limits_max', { max })
  if (min) return t('booking.public.kg_limits_min', { min })
  return undefined
}

// The public booking page, without login and only while the booking is on. The visitor picks a
// line, a day within the window and a slot (only its state, never anybody's kilos), says the kilos
// of olives, organic and DOP/IGP, what the oil is for, the name and a phone or an e-mail, and
// reads the privacy information (presa visione, not a consent). The submit is always active: what
// is missing shows under its field, and the first one takes the focus. A failed read offers a
// retry, except the booking switched off. The answer is the same whether the contact is known or
// not; then the page opens the booking's own page, where the contact's code is typed. Nothing is
// kept on the device; no tax code, VAT number or CUAA here.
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
  const [tried, setTried] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [slotsError, setSlotsError] = useState('')
  const [slotsAttempt, setSlotsAttempt] = useState(0)
  const fields = { day: useRef(null), slots: useRef(null), kg: useRef(null), name: useRef(null), phone: useRef(null), privacy: useRef(null) }
  const slotLabelId = useId()
  const contactLabelId = useId()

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
  }, [language, loadAttempt])

  const firstDay = millToday()
  const lastDay = info ? addDays(firstDay, info.window_days) : firstDay

  useEffect(() => {
    setSlotsError('')
    if (!lineId || !day) {
      setSlots(null)
      return undefined
    }
    const controller = new AbortController()
    setSlots(null)
    loadAvailability({ line: lineId, from: day, to: day }, { signal: controller.signal })
      .then((data) => setSlots(data?.slots || []))
      // a failed read is an error with its retry, never "no slot on this day"
      .catch((failure) => { if (failure.name !== 'AbortError') setSlotsError(errorText(failure, 'booking.public.slots_failed')) })
    return () => controller.abort()
  }, [lineId, day, slotsAttempt])

  const line = useMemo(() => info?.lines?.find((item) => String(item.id) === lineId), [info, lineId])
  const kgValue = apiDecimal(kg)
  const kgValid = /^\d+(\.\d{1,3})?$/.test(kgValue) && Number(kgValue) > 0
  const noFreeSlot = Boolean(day) && (slots?.length === 0 || Boolean(slotsError))
  const missing = {
    day: !day ? t('booking.public.required_day') : (noFreeSlot ? t('booking.public.required_other_day') : ''),
    slot: day && !noFreeSlot && !startsAt ? t('booking.public.required_slot') : '',
    kg: kgValid ? '' : t(kg === '' ? 'booking.public.required_kg' : 'booking.new.kg_invalid'),
    name: name.trim() ? '' : t('booking.public.required_name'),
    contact: phone.trim() || email.trim() ? '' : t('booking.public.required_contact'),
    privacy: read ? '' : t('booking.public.required_privacy'),
  }
  // the errors show once a request was tried, then follow the fields
  const shown = (key) => (tried ? missing[key] || undefined : undefined)
  const kgError = shown('kg') ?? (kg !== '' && !kgValid ? t('booking.new.kg_invalid') : undefined)
  const focusFirst = (key) => {
    // a missing slot focuses the first free one, or the day to change when none is free
    const target = key === 'slot'
      ? fields.slots.current?.querySelector('button:not(:disabled)') ?? fields.day.current
      : { day: fields.day, kg: fields.kg, name: fields.name, contact: fields.phone, privacy: fields.privacy }[key]?.current
    target?.focus()
  }

  if (loadError === 'disabled') {
    return (
      <Container size={760} py="xl">
        <Notice tone="info" icon={<IconCalendar size={18} />} title={t('booking.public.disabled')} data-test-subj="public-booking-disabled" />
      </Container>
    )
  }
  if (loadError) {
    return (
      <Container size={760} py="xl">
        <ErrorAlert error={loadError} onRetry={() => { setLoadError(null); setLoadAttempt((attempt) => attempt + 1) }} data-test-subj="public-booking-error" />
      </Container>
    )
  }

  const submit = async (event) => {
    event?.preventDefault?.()
    if (busy) return
    const first = REQUIRED.find((key) => missing[key])
    if (first || !line) {
      setTried(true)
      focusFirst(first)
      return
    }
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
    <Container size={960} py="lg" data-test-subj="public-booking-page">
      <Stack gap="md">
        <Group gap="sm" align="center" wrap="nowrap">
          {branding.mill_logo_url && <Image src={branding.mill_logo_url} alt="" h={48} w="auto" fit="contain" />}
          <Box>
            <Title order={1} size="h2">{branding.mill_name || t('brand')}</Title>
            <Text size="sm" c="dimmed">{t('booking.public.subtitle')}</Text>
          </Box>
        </Group>
        {!info && <Stack gap="xs">{[1, 2, 3, 4, 5, 6].map((key) => <Skeleton key={key} height={14} />)}</Stack>}
        {info && info.lines.length === 0 && <Notice tone="info" icon={<IconCalendar size={18} />} title={t('booking.public.no_lines')} data-test-subj="public-booking-no-lines" />}
        {info && info.lines.length > 0 && (
          <form onSubmit={submit} noValidate>
            <Stack gap="md">
              <Paper withBorder p="lg">
                <Stack gap="md">
                  <Title order={2} size="h4">{t('booking.public.when')}</Title>
                  <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
                    <NativeSelect
                      label={t('booking.fields.line')}
                      value={lineId}
                      onChange={(event) => { setLineId(event.currentTarget.value); setStartsAt('') }}
                      data={info.lines.map((item) => ({ value: String(item.id), label: item.name }))}
                      data-test-subj="public-booking-line"
                    />
                    <DateField
                      ref={fields.day}
                      label={t('booking.fields.day')}
                      description={t('booking.public.window', { days: info.window_days, hours: info.cutoff_hours })}
                      required
                      min={firstDay}
                      max={lastDay}
                      value={day}
                      onChange={(value) => { setDay(value); setStartsAt('') }}
                      error={shown('day')}
                      errorProps={{ 'data-test-subj': 'public-booking-day-error' }}
                      data-test-subj="public-booking-day"
                    />
                  </SimpleGrid>
                  {day && slots === null && !slotsError && <Stack gap="xs"><Skeleton height={14} /><Skeleton height={14} /></Stack>}
                  <ErrorAlert error={slotsError} onRetry={() => setSlotsAttempt((attempt) => attempt + 1)} data-test-subj="public-booking-slots-error" />
                  {day && slots?.length === 0 && <Text size="sm" c="dimmed" data-test-subj="public-booking-no-slots">{t('booking.public.no_slots')}</Text>}
                  {slots?.length > 0 && (
                    <Input.Wrapper
                      label={t('booking.fields.slot')}
                      labelElement="div"
                      labelProps={{ id: slotLabelId }}
                      required
                      error={shown('slot')}
                      errorProps={{ 'data-test-subj': 'public-booking-slot-error' }}
                      role="group"
                      aria-labelledby={slotLabelId}
                    >
                      <Group ref={fields.slots} gap="xs" wrap="wrap" mt={4}>
                        {slots.map((slot) => {
                          const label = slotLabel(slot)
                          const chosen = startsAt === slot.starts_at
                          return (
                            <Button
                              key={slot.starts_at}
                              variant={chosen ? 'filled' : 'light'}
                              color={SLOT_COLORS[slot.availability]}
                              disabled={slot.availability === 'full'}
                              onClick={() => setStartsAt(slot.starts_at)}
                              aria-pressed={chosen}
                              data-test-subj={`public-booking-slot-${label.slice(0, 5)}`}
                              data-availability={slot.availability}
                            >
                              {`${label} · ${t(`booking.availability.${slot.availability}`)}`}
                            </Button>
                          )
                        })}
                      </Group>
                    </Input.Wrapper>
                  )}
                </Stack>
              </Paper>
              <Paper withBorder p="lg">
                <Stack gap="md">
                  <Title order={2} size="h4">{t('booking.public.what')}</Title>
                  <DecimalInput
                    ref={fields.kg}
                    label={t('booking.fields.estimated_kg')}
                    description={kgLimits(t, line)}
                    required
                    unit="kg"
                    maw={320}
                    value={kg}
                    onChange={setKg}
                    error={kgError}
                    errorProps={{ 'data-test-subj': 'public-booking-kg-error' }}
                    data-test-subj="public-booking-kg"
                  />
                  <SimpleGrid cols={{ base: 1, xs: 3 }} spacing="md">
                    <Switch label={t('booking.fields.organic')} checked={organic} onChange={(event) => setOrganic(event.currentTarget.checked)} data-test-subj="public-booking-organic" mt="lg" />
                    <NativeSelect
                      label={t('booking.fields.certification')}
                      value={certification}
                      onChange={(event) => setCertification(event.currentTarget.value)}
                      data={CERTIFICATIONS.map((value) => ({ value, label: t(`booking.certification.${value || 'none'}`) }))}
                      data-test-subj="public-booking-certification"
                    />
                    <NativeSelect
                      label={t('booking.fields.oil_destination')}
                      value={destination}
                      onChange={(event) => setDestination(event.currentTarget.value)}
                      data={DESTINATIONS.map((value) => ({ value, label: t(`booking.destination.${value || 'unknown'}`) }))}
                      data-test-subj="public-booking-destination"
                    />
                  </SimpleGrid>
                  {destination === 'sale' && <Notice tone="info" title={t('booking.public.fascicolo')} data-test-subj="public-booking-fascicolo" />}
                </Stack>
              </Paper>
              <Paper withBorder p="lg">
                <Stack gap="md">
                  <div>
                    <Title order={2} size="h4">{t('booking.public.who')}</Title>
                    <Text size="xs" c="dimmed">{t('booking.public.who_help')}</Text>
                  </div>
                  <TextInput ref={fields.name} label={t('booking.fields.contact_name')} required maxLength={120} autoComplete="name" value={name}
                    onChange={(event) => setName(event.currentTarget.value)} error={shown('name')} errorProps={{ 'data-test-subj': 'public-booking-name-error' }}
                    data-test-subj="public-booking-name" />
                  {/* one of the two: the group is what is required, each field alone is not */}
                  <Input.Wrapper
                    label={t('booking.public.contact')}
                    labelElement="div"
                    labelProps={{ id: contactLabelId }}
                    required
                    error={shown('contact')}
                    errorProps={{ 'data-test-subj': 'public-booking-contact-error' }}
                    role="group"
                    aria-labelledby={contactLabelId}
                  >
                    <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md" mt={4}>
                      <TextInput ref={fields.phone} type="tel" label={t('booking.fields.contact_phone')} autoComplete="tel" value={phone} error={Boolean(shown('contact'))}
                        onChange={(event) => setPhone(event.currentTarget.value)} data-test-subj="public-booking-phone" />
                      <TextInput type="email" label={t('booking.fields.contact_email')} autoComplete="email" value={email} error={Boolean(shown('contact'))}
                        onChange={(event) => setEmail(event.currentTarget.value)} data-test-subj="public-booking-email" />
                    </SimpleGrid>
                  </Input.Wrapper>
                  <Text size="xs" c="dimmed">{info.channels?.sms || info.channels?.email ? t('booking.public.code_will_come') : t('booking.public.office_will_confirm')}</Text>
                </Stack>
              </Paper>
              <Paper withBorder p="lg" data-test-subj="public-booking-notice">
                <Stack gap="md">
                  <Title order={2} size="h4">{info.privacy_notice?.title || t('booking.public.privacy')}</Title>
                  <ScrollArea.Autosize mah={240} type="auto">
                    <Paper bg="var(--app-page)" p="md">
                      <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>{info.privacy_notice?.body}</Text>
                    </Paper>
                  </ScrollArea.Autosize>
                  <Checkbox
                    ref={fields.privacy}
                    checked={read}
                    onChange={(event) => setRead(event.currentTarget.checked)}
                    required
                    label={<>{t('booking.public.privacy_read', { version: info.privacy_notice?.version ?? '' })}<Text span c="var(--mantine-color-error)" aria-hidden>{'\u00a0*'}</Text></>}
                    error={shown('privacy')}
                    attributes={{ error: { 'data-test-subj': 'public-booking-privacy-error' } }}
                    wrapperProps={{ 'data-test-subj': 'public-booking-privacy' }}
                  />
                </Stack>
              </Paper>
              <ErrorAlert error={error} data-test-subj="public-booking-submit-error" />
              <Group>
                <Button variant="filled" type="submit" loading={busy} data-test-subj="public-booking-submit">
                  {t('booking.public.submit')}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Stack>
    </Container>
  )
}
