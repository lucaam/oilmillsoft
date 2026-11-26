import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiBasicTable,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiCopy,
  EuiDescriptionList,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiFlyout,
  EuiFlyoutBody,
  EuiFlyoutFooter,
  EuiFlyoutHeader,
  EuiForm,
  EuiFormRow,
  EuiLoadingSpinner,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
  EuiSpacer,
  EuiText,
  EuiTextArea,
  EuiTitle,
} from '@elastic/eui'
import { can } from '../../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../../hooks/useLayoutMode'
import { ApiError } from '../../lib/api'
import { formatDateTime, formatKg } from '../../lib/format'
import OnlineOnly from '../../offline/OnlineOnly'
import CheckInModal from './CheckInModal'
import {
  REASON_MAX,
  STATUS_COLORS,
  cancelBooking,
  confirmBooking,
  errorText,
  loadBooking,
  millDate,
  reissueLink,
  slotLabel,
} from './bookingApi'

// A booking for the office (WH-B §3.2): its slot, kilos, provenance and destination, the contact
// (phone and e-mail for the STAFF only), the customer and the partita once linked, the warnings of
// §3.4, its notices (event, channel, state: never the recipient or the text) and its actions:
//   confirm (booking.manage; 409 `slot_full` asks for the reason to go beyond the capacity,
//   `slot_overbooked`), cancel with a reason (booking.manage), check-in (booking.checkin: the tablet
//   too), a new management link given once (booking.manage).
// `onChanged()` after a change the server accepted. Subjects `booking-flyout*`.
export default function BookingFlyout({ bookingId, user, onClose, onChanged }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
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
  const target = touch ? TOUCH_TARGET : undefined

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

  return (
    <EuiFlyout onClose={onClose} size="m" ownFocus aria-labelledby="booking-flyout-title" data-test-subj="booking-flyout">
      <EuiFlyoutHeader hasBorder>
        <EuiTitle size="m"><h2 id="booking-flyout-title">{booking ? booking.code : t('booking.flyout.title')}</h2></EuiTitle>
        {booking && (
          <>
            <EuiSpacer size="s" />
            <EuiBadge color={STATUS_COLORS[booking.status] || 'default'} data-test-subj="booking-flyout-status" data-status={booking.status}>
              {t(`booking.status.${booking.status}`)}
            </EuiBadge>
          </>
        )}
      </EuiFlyoutHeader>
      <EuiFlyoutBody>
        {error && <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="booking-flyout-error" />}
        {!booking && !error && <EuiLoadingSpinner size="l" />}
        {booking && (
          <>
            {(booking.warnings || []).map((warning) => (
              <div key={warning.code}>
                <EuiCallOut size="s" color="warning" iconType="warning" data-test-subj={`booking-warning-${warning.code}`}
                  title={t(`booking.warnings.${warning.code}`, { count: warning.count ?? 0 })} />
                <EuiSpacer size="s" />
              </div>
            ))}
            <EuiDescriptionList type="responsiveColumn" compressed listItems={details} data-test-subj="booking-flyout-details" />
            {link && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut size="s" color="success" iconType="link" title={t('booking.flyout.link_ready')} data-test-subj="booking-flyout-link">
                  <EuiText size="xs"><p>{link}</p></EuiText>
                  <EuiCopy textToCopy={link}>
                    {(copy) => <EuiButtonEmpty size="xs" iconType="copy" onClick={copy} data-test-subj="booking-flyout-link-copy">{t('booking.copy')}</EuiButtonEmpty>}
                  </EuiCopy>
                </EuiCallOut>
              </>
            )}
            {overbook && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut color="warning" iconType="warning" data-test-subj="booking-flyout-overbook"
                  title={t('booking.flyout.overbook_title', { limit: formatKg(overbook.capacity_kg, 0), confirmed: formatKg(overbook.confirmed_kg, 0) })}>
                  <EuiFormRow label={t('booking.flyout.overbook_reason')} fullWidth>
                    <EuiFieldText fullWidth maxLength={REASON_MAX} value={overbookReason} onChange={(event) => setOverbookReason(event.target.value)}
                      data-test-subj="booking-flyout-overbook-reason" />
                  </EuiFormRow>
                  <EuiSpacer size="s" />
                  <OnlineOnly>
                    <EuiButton size="s" color="warning" isDisabled={!overbookReason.trim()} isLoading={busy === 'confirm'}
                      onClick={() => confirm(overbookReason.trim())} data-test-subj="booking-flyout-overbook-confirm">
                      {t('booking.flyout.overbook_confirm')}
                    </EuiButton>
                  </OnlineOnly>
                </EuiCallOut>
              </>
            )}
            {actionError && (
              <>
                <EuiSpacer size="m" />
                <EuiCallOut size="s" color="danger" iconType="error" title={actionError} data-test-subj="booking-flyout-action-error" />
              </>
            )}
            {manage && booking.notifications?.length > 0 && (
              <>
                <EuiSpacer size="l" />
                <EuiTitle size="xs"><h3>{t('booking.flyout.notifications')}</h3></EuiTitle>
                <EuiBasicTable
                  items={booking.notifications}
                  rowProps={(row) => ({ 'data-test-subj': `booking-notification-${row.event}` })}
                  columns={[
                    { field: 'event', name: t('booking.flyout.notification_event'), render: (value) => t(`notices.event.${value}`, { defaultValue: value }) },
                    { field: 'channel', name: t('booking.flyout.notification_channel'), render: (value) => t(`notices.channel.${value}`, { defaultValue: value }) },
                    { field: 'status', name: t('booking.flyout.notification_status'), render: (value, row) => `${t(`booking.notification_status.${value}`, { defaultValue: value })}${row.error_code ? ` (${row.error_code})` : ''}` },
                    { field: 'created_at', name: t('booking.flyout.notification_at'), render: (value) => formatDateTime(value) },
                  ]}
                />
              </>
            )}
          </>
        )}
      </EuiFlyoutBody>
      {booking && (
        <EuiFlyoutFooter>
          <EuiFlexGroup gutterSize="s" wrap responsive={false} justifyContent="flexEnd">
            {actions.includes('check_in') && can(user, 'booking.checkin') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton fill css={target} onClick={() => setCheckingIn(true)} data-test-subj="booking-flyout-checkin">{t('booking.actions.check_in')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {manage && actions.includes('confirm') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton fill css={target} isLoading={busy === 'confirm'} onClick={() => confirm()} data-test-subj="booking-flyout-confirm">{t('booking.actions.confirm')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {manage && actions.includes('cancel') && (
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButton color="danger" css={target} onClick={() => setCancelling(true)} data-test-subj="booking-flyout-cancel">{t('booking.actions.cancel')}</EuiButton>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            {manage && !booking.anonymized_at && (
              <EuiFlexItem grow={false}>
                <OnlineOnly>
                  <EuiButtonEmpty css={target} iconType="link" isLoading={busy === 'link'} onClick={newLink} data-test-subj="booking-flyout-reissue">{t('booking.actions.reissue_link')}</EuiButtonEmpty>
                </OnlineOnly>
              </EuiFlexItem>
            )}
            <EuiFlexItem grow={false}>
              <EuiButtonEmpty css={target} onClick={onClose} data-test-subj="booking-flyout-close">{t('booking.close')}</EuiButtonEmpty>
            </EuiFlexItem>
          </EuiFlexGroup>
        </EuiFlyoutFooter>
      )}
      {cancelling && (
        <CancelModal booking={booking} onClose={() => setCancelling(false)} onDone={async () => { setCancelling(false); await changed() }} />
      )}
      {checkingIn && (
        <CheckInModal booking={booking} user={user} onClose={() => setCheckingIn(false)} onDone={async () => { setCheckingIn(false); await changed() }} />
      )}
    </EuiFlyout>
  )
}

// The office cancels with its reason (it stays on the booking, never in the audit).
function CancelModal({ booking, onClose, onDone }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const valid = reason.trim().length > 0 && reason.trim().length <= REASON_MAX

  const submit = async (event) => {
    event?.preventDefault?.()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      await cancelBooking(booking.id, reason.trim())
      await onDone()
    } catch (failure) {
      setError(errorText(failure, 'booking.flyout.cancel_failed'))
      setBusy(false)
    }
  }

  return (
    <EuiModal onClose={onClose} aria-labelledby="booking-cancel-title" data-test-subj="booking-cancel-modal">
      <EuiModalHeader><EuiModalHeaderTitle id="booking-cancel-title">{t('booking.flyout.cancel_title', { code: booking.code })}</EuiModalHeaderTitle></EuiModalHeader>
      <EuiModalBody>
        <EuiForm component="form" id="booking-cancel-form" onSubmit={submit}>
          <EuiFormRow label={t('booking.flyout.cancel_reason')} helpText={t('booking.flyout.cancel_help')} fullWidth>
            <EuiTextArea fullWidth rows={3} maxLength={REASON_MAX} value={reason} onChange={(event) => setReason(event.target.value)}
              data-test-subj="booking-cancel-reason" />
          </EuiFormRow>
        </EuiForm>
        {error && <><EuiSpacer size="s" /><EuiCallOut size="s" color="danger" iconType="error" title={error} data-test-subj="booking-cancel-error" /></>}
      </EuiModalBody>
      <EuiModalFooter>
        <EuiButtonEmpty onClick={onClose} isDisabled={busy} data-test-subj="booking-cancel-close">{t('booking.close')}</EuiButtonEmpty>
        <OnlineOnly>
          <EuiButton type="submit" form="booking-cancel-form" fill color="danger" isDisabled={!valid} isLoading={busy} data-test-subj="booking-cancel-confirm">
            {t('booking.flyout.cancel_confirm')}
          </EuiButton>
        </OnlineOnly>
      </EuiModalFooter>
    </EuiModal>
  )
}
