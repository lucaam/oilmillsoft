import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiCallOut,
  EuiConfirmModal,
  EuiDescriptionList,
  EuiFieldText,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiPageTemplate,
  EuiPanel,
  EuiSkeletonText,
  EuiSpacer,
  EuiStat,
  EuiText,
} from '@elastic/eui'
import { formatDateTime, formatKg } from '../../lib/format'
import {
  STATUS_COLORS,
  cancelPublicBooking,
  errorText,
  loadPublicBooking,
  millDate,
  resendCode,
  slotLabel,
  verifyBooking,
} from './bookingApi'

const REFRESH_MS = 60_000

// A booking's own page (WH-B §3.2 point 7), route /public/booking/manage?t=<token>, without login:
// the management token is the credential (the server keeps only its SHA-256). It shows the code to
// give at the arrival, the state, the slot, the line, the kilos, the name and the contact masked
// and, once the booking became a partita, its number and state as on the public screen. While the
// booking waits for the contact's code: the code (`public-booking-code`, 6 digits valid 10 minutes,
// 5 attempts), `public-booking-verify` and a new code (`public-booking-resend`); while it waits for
// the office, it says so. The cancellation from the link until the notice of the policy
// (`public-booking-cancel`; later: 409 `booking_cancel_cutoff`). Reloads every minute.
export default function PublicBookingManagePage() {
  const { t } = useTranslation()
  const token = useMemo(() => new URLSearchParams(window.location.search).get('t'), [])
  const [booking, setBooking] = useState(null)
  const [error, setError] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const mounted = useRef(true)

  const load = useCallback(async () => {
    if (!token) {
      setError(t('booking.manage.missing_token'))
      return
    }
    try {
      const data = await loadPublicBooking(token)
      if (mounted.current) setBooking(data)
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.manage.load_failed'))
    }
  }, [token, t])

  useEffect(() => {
    mounted.current = true
    load()
    const timer = window.setInterval(load, REFRESH_MS)
    return () => {
      mounted.current = false
      window.clearInterval(timer)
    }
  }, [load])

  const act = async (name, call, success) => {
    setBusy(name)
    setActionError('')
    setNotice('')
    try {
      const data = await call()
      if (!mounted.current) return
      setBooking(data)
      if (success) setNotice(success)
    } catch (failure) {
      if (mounted.current) setActionError(errorText(failure, `booking.manage.${name}_failed`))
    } finally {
      if (mounted.current) setBusy('')
    }
  }

  if (error) {
    return (
      <EuiPageTemplate.Section restrictWidth={760}>
        <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="public-manage-error" />
      </EuiPageTemplate.Section>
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
    <div data-test-subj="public-manage-page">
      <EuiPageTemplate.Header restrictWidth={760} pageTitle={t('booking.manage.title')} iconType="calendar" description={t('booking.manage.subtitle')} />
      <EuiPageTemplate.Section restrictWidth={760}>
        <EuiSkeletonText lines={5} isLoading={!booking}>
          {booking && (
            <>
              <EuiFlexGroup gutterSize="m" wrap>
                <EuiFlexItem>
                  <EuiPanel hasBorder paddingSize="m">
                    <EuiStat title={booking.code} description={t('booking.manage.code')} titleSize="l" data-test-subj="public-manage-code" />
                  </EuiPanel>
                </EuiFlexItem>
                <EuiFlexItem>
                  <EuiPanel hasBorder paddingSize="m">
                    <EuiText size="xs" color="subdued"><p>{t('booking.fields.status')}</p></EuiText>
                    <EuiSpacer size="xs" />
                    <EuiBadge color={STATUS_COLORS[booking.status] || 'default'} data-test-subj="public-manage-status" data-status={booking.status}>
                      {t(`booking.status.${booking.status}`)}
                    </EuiBadge>
                  </EuiPanel>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiSpacer size="m" />
              {booking.partita && (
                <>
                  <EuiCallOut color="success" iconType="check" data-test-subj="public-manage-partita"
                    title={t('booking.manage.partita', { number: booking.partita.queue_number, status: t(`booking.queue_status.${booking.partita.status}`, { defaultValue: booking.partita.status }) })} />
                  <EuiSpacer size="m" />
                </>
              )}
              {booking.awaiting === 'office' && (
                <><EuiCallOut iconType="clock" title={t('booking.manage.awaiting_office')} data-test-subj="public-manage-awaiting-office" /><EuiSpacer size="m" /></>
              )}
              {booking.notices?.includes('fascicolo_may_be_required') && (
                <><EuiCallOut size="s" iconType="iInCircle" title={t('booking.public.fascicolo')} data-test-subj="public-manage-fascicolo" /><EuiSpacer size="m" /></>
              )}
              {booking.awaiting === 'code' && (
                <>
                  <EuiPanel hasBorder paddingSize="l" data-test-subj="public-manage-verify">
                    <EuiText size="s"><p>{t('booking.manage.code_sent', { contact: booking.contact_masked })}</p></EuiText>
                    <EuiSpacer size="s" />
                    <EuiForm component="form" onSubmit={(event) => { event.preventDefault(); if (/^\d{6}$/.test(code)) act('verify', () => verifyBooking(token, code)) }}>
                      <EuiFlexGroup gutterSize="s" alignItems="flexEnd" wrap responsive={false}>
                        <EuiFlexItem grow={false}>
                          <EuiFormRow label={t('booking.manage.code_label')}>
                            <EuiFieldText inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} css={{ minHeight: 48 }}
                              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} data-test-subj="public-booking-code" />
                          </EuiFormRow>
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButton type="submit" fill css={{ minHeight: 48 }} isDisabled={!/^\d{6}$/.test(code)} isLoading={busy === 'verify'}
                            data-test-subj="public-booking-verify">{t('booking.manage.verify')}</EuiButton>
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButtonEmpty css={{ minHeight: 48 }} isLoading={busy === 'resend'} onClick={() => act('resend', () => resendCode(token), t('booking.manage.resent'))}
                            data-test-subj="public-booking-resend">{t('booking.manage.resend')}</EuiButtonEmpty>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </EuiForm>
                  </EuiPanel>
                  <EuiSpacer size="m" />
                </>
              )}
              {notice && <><EuiCallOut size="s" color="success" iconType="check" title={notice} data-test-subj="public-manage-notice" /><EuiSpacer size="m" /></>}
              {actionError && <><EuiCallOut size="s" color="danger" iconType="error" title={actionError} data-test-subj="public-manage-action-error" /><EuiSpacer size="m" /></>}
              <EuiPanel hasBorder paddingSize="m">
                <EuiDescriptionList type="responsiveColumn" compressed listItems={details} data-test-subj="public-manage-details" />
              </EuiPanel>
              {booking.cancellable && (
                <>
                  <EuiSpacer size="m" />
                  <EuiButton color="danger" css={{ minHeight: 48 }} isLoading={busy === 'cancel'} onClick={() => setConfirmCancel(true)} data-test-subj="public-booking-cancel">
                    {t('booking.manage.cancel')}
                  </EuiButton>
                </>
              )}
            </>
          )}
        </EuiSkeletonText>
      </EuiPageTemplate.Section>
      {confirmCancel && (
        <EuiConfirmModal title={t('booking.manage.cancel_title', { code: booking.code })} onCancel={() => setConfirmCancel(false)}
          onConfirm={() => { setConfirmCancel(false); act('cancel', () => cancelPublicBooking(token), t('booking.manage.cancelled')) }}
          cancelButtonText={t('booking.close')} confirmButtonText={t('booking.manage.cancel_confirm')} buttonColor="danger"
          data-test-subj="public-booking-cancel-modal">
          <p>{t('booking.manage.cancel_text')}</p>
        </EuiConfirmModal>
      )}
    </div>
  )
}
