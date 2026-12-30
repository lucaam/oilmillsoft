import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Center, CopyButton, Group, Loader, Paper, Stack, Text, TextInput, Title } from '@mantine/core'
import { IconCopy, IconLink } from '@tabler/icons-react'
import { can } from '../../capabilities'
import { ApiError } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import { DataTable, DetailList, ErrorAlert, FormDrawer, Notice, ReasonModal, StatusBadge } from '../../ui'
import CheckInModal from './CheckInModal'
import {
  REASON_MAX,
  STATUS_TONES,
  cancelBooking,
  confirmBooking,
  errorText,
  loadBooking,
  millDate,
  reissueLink,
  slotLabel,
} from './bookingApi'

// A booking for the office: its slot, kilos, provenance and destination, the contact (phone and
// e-mail for the STAFF only), the customer and the partita once linked, its warnings, its
// messages (event, channel, state: never the recipient or the text) and its actions: confirm
// (a 409 `slot_full` asks for the reason to go beyond the capacity), cancel with a reason,
// check-in (the tablet too), a new management link given once. `onChanged()` after a change.
export default function BookingFlyout({ bookingId, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const [booking, setBooking] = useState(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState('')
  const [overbook, setOverbook] = useState(null) // the 409 slot_full of a confirmation, with its kilos
  const [overbookReason, setOverbookReason] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)
  const [link, setLink] = useState('')
  const mounted = useRef(true)
  const manage = can(user, 'booking.manage')

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await loadBooking(bookingId)
      if (mounted.current) setBooking(data)
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.flyout.load_failed'))
    }
  }, [bookingId])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  const changed = async () => {
    await load()
    onChanged?.()
  }

  const confirm = async (reason = '') => {
    setBusy('confirm')
    setActionError('')
    try {
      await confirmBooking(booking.id, reason)
      setOverbook(null)
      setOverbookReason('')
      await changed()
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'slot_full' && failure.data?.overbookable) setOverbook(failure.data)
      else setActionError(errorText(failure, 'booking.flyout.confirm_failed'))
    } finally {
      if (mounted.current) setBusy('')
    }
  }

  const newLink = async () => {
    setBusy('link')
    setActionError('')
    try {
      const data = await reissueLink(booking.id)
      setLink(data.manage_url)
    } catch (failure) {
      setActionError(errorText(failure, 'booking.flyout.link_failed'))
    } finally {
      if (mounted.current) setBusy('')
    }
  }

  const notificationColumns = useMemo(() => [
    { field: 'event', name: t('booking.flyout.notification_event'), sortable: false, render: (value) => t(`notices.event.${value}`, { defaultValue: value }) },
    { field: 'channel', name: t('booking.flyout.notification_channel'), sortable: false, render: (value) => t(`notices.channel.${value}`, { defaultValue: value }) },
    { field: 'status', name: t('booking.flyout.notification_status'), sortable: false, render: (value, row) => `${t(`booking.notification_status.${value}`, { defaultValue: value })}${row.error_code ? ` (${row.error_code})` : ''}` },
    { field: 'created_at', name: t('booking.flyout.notification_at'), sortable: false, render: (value) => formatDateTime(value) },
  ], [t])

  const actions = booking?.allowed_actions || []
  const details = booking ? [
    { title: t('booking.fields.slot'), description: `${millDate(booking.slot.starts_at)} ${slotLabel(booking.slot)} · ${booking.slot.line_name}` },
    { title: t('booking.fields.estimated_kg'), description: formatKg(booking.estimated_kg, 0) },
    { title: t('booking.fields.provenance'), description: [booking.is_organic ? t('booking.fields.organic') : t('booking.fields.conventional'),
      booking.certification ? t(`booking.certification.${booking.certification}`) : null].filter(Boolean).join(' · ') },
    { title: t('booking.fields.oil_destination'), description: t(`booking.destination.${booking.oil_destination || 'unknown'}`) },
    { title: t('booking.fields.contact_name'), description: booking.contact_name || '—' },
    ...(manage ? [
      { title: t('booking.fields.contact_phone'), description: booking.contact_phone || '—' },
      { title: t('booking.fields.contact_email'), description: booking.contact_email || '—' },
    ] : []),
    { title: t('booking.fields.customer'), description: booking.customer ? `${booking.customer.customer_number} - ${booking.customer.full_name}` : '—' },
    { title: t('booking.fields.partita'), description: booking.queue_ticket
      ? t('booking.fields.partita_value', { number: booking.queue_ticket.queue_number, status: t(`booking.queue_status.${booking.queue_ticket.status}`, { defaultValue: booking.queue_ticket.status }) })
      : '—' },
    { title: t('booking.fields.source'), description: `${t(`booking.source.${booking.source}`)} · ${t(`booking.mode.${booking.confirmation_mode}`)}` },
    { title: t('booking.fields.created_at'), description: formatDateTime(booking.created_at) },
    ...(booking.cancel_reason ? [{ title: t('booking.fields.cancel_reason'), description: booking.cancel_reason }] : []),
    ...(booking.overbooked_reason ? [{ title: t('booking.fields.overbooked_reason'), description: booking.overbooked_reason }] : []),
  ] : []

  // a held booking offers both: the confirmation is its primary action
  const confirmable = manage && actions.includes('confirm')
  const footer = booking ? (
    <Group gap="sm" justify="flex-end" wrap="wrap">
      <Button variant="default" onClick={onClose} data-test-subj="booking-flyout-close">{t('booking.close')}</Button>
      {manage && !booking.anonymized_at && (
        <OnlineOnly>
          <Button variant="subtle" leftSection={<IconLink size={16} />} loading={busy === 'link'} onClick={newLink} data-test-subj="booking-flyout-reissue">{t('booking.actions.reissue_link')}</Button>
        </OnlineOnly>
      )}
      {manage && actions.includes('cancel') && (
        <OnlineOnly>
          <Button variant="light" color="red" onClick={() => setCancelling(true)} data-test-subj="booking-flyout-cancel">{t('booking.actions.cancel')}</Button>
        </OnlineOnly>
      )}
      {confirmable && (
        <OnlineOnly>
          <Button variant="filled" loading={busy === 'confirm'} onClick={() => confirm()} data-test-subj="booking-flyout-confirm">{t('booking.actions.confirm')}</Button>
        </OnlineOnly>
      )}
      {actions.includes('check_in') && can(user, 'booking.checkin') && (
        <OnlineOnly>
          <Button variant={confirmable ? 'default' : 'filled'} onClick={() => setCheckingIn(true)} data-test-subj="booking-flyout-checkin">{t('booking.actions.check_in')}</Button>
        </OnlineOnly>
      )}
    </Group>
  ) : null

  return (
    <FormDrawer
      title={booking ? booking.code : t('booking.flyout.title')}
      subtitle={booking && (
        <StatusBadge component="span" tone={STATUS_TONES[booking.status] || 'neutral'} data-test-subj="booking-flyout-status" data-status={booking.status}>
          {t(`booking.status.${booking.status}`)}
        </StatusBadge>
      )}
      onClose={onClose}
      footer={footer}
      data-test-subj="booking-flyout"
    >
      <ErrorAlert error={error} data-test-subj="booking-flyout-error" />
      {!booking && !error && <Center py="xl"><Loader /></Center>}
      {booking && (
        <Stack gap="md">
          {(booking.warnings || []).map((warning) => (
            <Notice key={warning.code} tone="warning" data-test-subj={`booking-warning-${warning.code}`}
              title={t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })} />
          ))}
          <DetailList items={details} data-test-subj="booking-flyout-details" />
          {link && (
            <Notice tone="success" icon={<IconLink size={18} />} title={t('booking.flyout.link_ready')} data-test-subj="booking-flyout-link">
              <Text size="xs" style={{ overflowWrap: 'anywhere' }}>{link}</Text>
              <CopyButton value={link}>
                {({ copy }) => <Button mt="xs" variant="subtle" leftSection={<IconCopy size={14} />} onClick={copy} data-test-subj="booking-flyout-link-copy">{t('booking.copy')}</Button>}
              </CopyButton>
            </Notice>
          )}
          {overbook && (
            <Paper withBorder p="sm" bg="var(--mantine-color-yellow-light)" data-test-subj="booking-flyout-overbook">
              <Stack gap="sm">
                <Text size="sm" fw={600}>{t('booking.flyout.overbook_title', { limit: formatKg(overbook.capacity_kg, 0), confirmed: formatKg(overbook.confirmed_kg, 0) })}</Text>
                <TextInput label={t('booking.flyout.overbook_reason')} maxLength={REASON_MAX} value={overbookReason} onChange={(event) => setOverbookReason(event.currentTarget.value)}
                  data-test-subj="booking-flyout-overbook-reason" />
                <Group>
                  <OnlineOnly>
                    <Button color="yellow" disabled={!overbookReason.trim()} loading={busy === 'confirm'}
                      onClick={() => confirm(overbookReason.trim())} data-test-subj="booking-flyout-overbook-confirm">
                      {t('booking.flyout.overbook_confirm')}
                    </Button>
                  </OnlineOnly>
                </Group>
              </Stack>
            </Paper>
          )}
          <ErrorAlert error={actionError} data-test-subj="booking-flyout-action-error" />
          {manage && booking.notifications?.length > 0 && (
            <Stack gap="xs">
              <Title order={3} size="h5">{t('booking.flyout.notifications')}</Title>
              <DataTable
                items={booking.notifications}
                columns={notificationColumns}
                searchable={false}
                rowProps={(row) => ({ 'data-test-subj': `booking-notification-${row.event}` })}
              />
            </Stack>
          )}
        </Stack>
      )}
      {/* subjects 'booking-cancel-modal', 'booking-cancel-reason', 'booking-cancel-confirm', from testSubj */}
      {cancelling && (
        <ReasonModal
          title={t('booking.flyout.cancel_title', { code: booking.code })}
          description={t('booking.flyout.cancel_help')}
          label={t('booking.flyout.cancel_reason')}
          confirmLabel={t('booking.flyout.cancel_confirm')}
          minLength={1}
          maxLength={REASON_MAX}
          testSubj="booking-cancel"
          onConfirm={async (reason) => {
            try {
              await cancelBooking(booking.id, reason)
            } catch (failure) {
              // the modal shows a text as it is: the booking's own translation of the refusal
              throw errorText(failure, 'booking.flyout.cancel_failed')
            }
            setCancelling(false)
            await changed()
          }}
          onClose={() => setCancelling(false)}
        />
      )}
      {checkingIn && (
        <CheckInModal booking={booking} user={user} onClose={() => setCheckingIn(false)} onDone={async () => { setCheckingIn(false); await changed() }} />
      )}
    </FormDrawer>
  )
}
