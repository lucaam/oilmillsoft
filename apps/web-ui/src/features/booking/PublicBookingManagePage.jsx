import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Button, Container, Group, Paper, SimpleGrid, Skeleton, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconCheck, IconClock } from '@tabler/icons-react'
import { ApiError } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import { ConfirmModal, DetailList, ErrorAlert, Notice, StatusBadge, notify } from '../../ui'
import {
  STATUS_TONES,
  cancelPublicBooking,
  errorText,
  loadPublicBooking,
  millDate,
  resendCode,
  slotLabel,
  verifyBooking,
} from './bookingApi'

const REFRESH_MS = 60_000
const CODE = /^\d{6}$/

// A booking's own page, without login: the management token of the link is the credential. It
// shows the code to give at the arrival, the state, the slot, the line, the kilos, the name and
// the contact masked and, once the booking became a partita, its number and state. While the
// booking waits for the contact's code: the code, its check and a new code; while it waits for
// the office, it says so. The cancellation from the link until the notice of the policy. Reloads
// every minute, until a link without a token or of no booking.
export default function PublicBookingManagePage() {
  const { t } = useTranslation()
  const token = useMemo(() => new URLSearchParams(window.location.search).get('t'), [])
  const [booking, setBooking] = useState(null)
  const [error, setError] = useState('')
  // a link without a token or of no booking stays as it is; anything else may pass with a retry
  const [final, setFinal] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    if (!token) {
      setError(t('booking.manage.missing_token'))
      setFinal(true)
      return
    }
    try {
      const data = await loadPublicBooking(token)
      if (!mounted.current) return
      setBooking(data)
      setError('')
    } catch (failure) {
      if (!mounted.current) return
      // «non trovata» only for a link of no booking: a read failed on the way says so, with a retry
      const gone = failure instanceof ApiError && failure.status === 404
      setError(gone ? t('booking.manage.not_found') : errorText(failure, 'booking.manage.load_failed'))
      setFinal(gone)
    }
  }, [token, t])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])
  useEffect(() => {
    if (final) return undefined
    const timer = window.setInterval(load, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load, final])

  const act = async (name, call, success) => {
    setBusy(name)
    setActionError('')
    try {
      const data = await call()
      if (!mounted.current) return
      setBooking(data)
      if (success) notify.success(success, null, { 'data-test-subj': 'public-manage-notice' })
    } catch (failure) {
      if (mounted.current) setActionError(errorText(failure, `booking.manage.${name}_failed`))
    } finally {
      if (mounted.current) setBusy('')
    }
  }

  if (error) {
    return (
      <Container size={760} py="xl">
        <ErrorAlert error={error} onRetry={final ? undefined : load} data-test-subj="public-manage-error" />
      </Container>
    )
  }

  const details = booking ? [
    { title: t('booking.fields.slot'), description: `${millDate(booking.slot.starts_at)} ${slotLabel(booking.slot)}` },
    { title: t('booking.fields.line'), description: booking.slot.line_name },
    { title: t('booking.fields.estimated_kg'), description: formatKg(booking.estimated_kg, 0) },
    { title: t('booking.fields.contact_name'), description: booking.name_masked || '—' },
    { title: t('booking.manage.contact'), description: booking.contact_masked || '—' },
    ...(booking.cancellable && booking.cancel_until ? [{ title: t('booking.manage.cancel_until'), description: formatDateTime(booking.cancel_until) }] : []),
  ] : []

  return (
    <Container size={760} py="lg" data-test-subj="public-manage-page">
      <Stack gap="md">
        <Box>
          <Title order={1} size="h2">{t('booking.manage.title')}</Title>
          <Text size="sm" c="dimmed">{t('booking.manage.subtitle')}</Text>
        </Box>
        {!booking && <Stack gap="xs">{[1, 2, 3, 4, 5].map((key) => <Skeleton key={key} height={14} />)}</Stack>}
        {booking && (
          <>
            <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="md">
              <Paper withBorder p="md" data-test-subj="public-manage-code">
                <Text fz={32} fw={700} lh={1.1}>{booking.code}</Text>
                <Text size="sm" c="dimmed">{t('booking.manage.code')}</Text>
              </Paper>
              <Paper withBorder p="md">
                <Text size="xs" c="dimmed" mb={4}>{t('booking.fields.status')}</Text>
                <StatusBadge size="lg" tone={STATUS_TONES[booking.status] || 'neutral'} data-test-subj="public-manage-status" data-status={booking.status}>
                  {t(`booking.status.${booking.status}`)}
                </StatusBadge>
              </Paper>
            </SimpleGrid>
            {booking.partita && (
              <Notice tone="success" icon={<IconCheck size={18} />} data-test-subj="public-manage-partita"
                title={t('booking.manage.partita', { number: booking.partita.queue_number, status: t(`booking.queue_status.${booking.partita.status}`, { defaultValue: booking.partita.status }) })} />
            )}
            {booking.awaiting === 'office' && (
              <Notice tone="info" icon={<IconClock size={18} />} title={t('booking.manage.awaiting_office')} data-test-subj="public-manage-awaiting-office" />
            )}
            {booking.notices?.includes('fascicolo_may_be_required') && (
              <Notice tone="info" title={t('booking.public.fascicolo')} data-test-subj="public-manage-fascicolo" />
            )}
            {booking.awaiting === 'code' && (
              <Paper withBorder p="lg" data-test-subj="public-manage-verify">
                <Stack gap="sm">
                  <Text size="sm">{t('booking.manage.code_sent', { contact: booking.contact_masked })}</Text>
                  <form onSubmit={(event) => { event.preventDefault(); if (CODE.test(code)) act('verify', () => verifyBooking(token, code)) }} noValidate>
                    <Group gap="sm" align="flex-end" wrap="wrap">
                      <TextInput
                        label={t('booking.manage.code_label')}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={code}
                        onChange={(event) => setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 6))}
                        data-test-subj="public-booking-code"
                      />
                      <Button variant="filled" type="submit" disabled={!CODE.test(code)} loading={busy === 'verify'} data-test-subj="public-booking-verify">{t('booking.manage.verify')}</Button>
                      <Button variant="subtle" loading={busy === 'resend'} onClick={() => act('resend', () => resendCode(token), t('booking.manage.resent'))}
                        data-test-subj="public-booking-resend">{t('booking.manage.resend')}</Button>
                    </Group>
                  </form>
                </Stack>
              </Paper>
            )}
            <ErrorAlert error={actionError} data-test-subj="public-manage-action-error" />
            <Paper withBorder p="md">
              <DetailList items={details} data-test-subj="public-manage-details" />
            </Paper>
            {booking.cancellable && (
              <Group>
                <Button color="red" variant="light" loading={busy === 'cancel'} onClick={() => setConfirmCancel(true)} data-test-subj="public-booking-cancel">
                  {t('booking.manage.cancel')}
                </Button>
              </Group>
            )}
          </>
        )}
      </Stack>
      {confirmCancel && (
        <ConfirmModal
          title={t('booking.manage.cancel_title', { code: booking.code })}
          cancelLabel={t('booking.close')}
          confirmLabel={t('booking.manage.cancel_confirm')}
          danger
          onConfirm={() => {
            setConfirmCancel(false)
            act('cancel', () => cancelPublicBooking(token), t('booking.manage.cancelled'))
          }}
          onClose={() => setConfirmCancel(false)}
          data-test-subj="public-booking-cancel-modal"
        >
          {t('booking.manage.cancel_text')}
        </ConfirmModal>
      )}
    </Container>
  )
}
