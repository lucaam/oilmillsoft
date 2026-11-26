import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { EuiButton, EuiCallOut, EuiLoadingSpinner, EuiPageTemplate, EuiSpacer } from '@elastic/eui'
import { can } from '../capabilities'
import useLayoutMode, { TOUCH_TARGET } from '../hooks/useLayoutMode'
import BookingDayTab from '../features/booking/BookingDayTab'
import BookingListTab from '../features/booking/BookingListTab'
import CalendarsTab from '../features/booking/CalendarsTab'
import PrivacyNoticesTab from '../features/booking/PrivacyNoticesTab'
import { errorText, loadOverview } from '../features/booking/bookingApi'

const STAFF_TABS = Object.freeze(['day', 'list', 'calendars', 'privacy'])
const READER_TABS = Object.freeze(['day', 'list'])

// The online booking (docs/specs/parere-ondata-h.md §3, decisions at the top: off by default), route
// /bookings for the STAFF and the tablet, one tab each (`bookings-tab-<id>`, `?tab=`):
//   "Giorno" (`bookings-tab-day`): the day's slots per line (capacity, kilos confirmed and waiting)
//     and the bookings of the day with the check-in (can(user, 'booking.checkin'): STAFF and tablet,
//     48 px targets on the tablet, no autoFocus): the check-in links the customer and the partita;
//   "Elenco" (`bookings-tab-list`): every booking with its filters, opening its flyout (confirm,
//     cancel with a reason, check-in, a new management link);
//   "Calendari" (`bookings-tab-calendars`) and "Informativa" (`bookings-tab-privacy`): the lines'
//     calendars, the closures and the privacy information (can(user, 'booking.manage'), STAFF).
// The tablet reads (booking.read) and checks in, never confirms or cancels. While the online booking
// is off (the default) the page says so (`bookings-off`): the office still books by phone. The
// policy is in "Regole amministrative" (features/booking BookingPolicyPanel, booking.policy); the
// public pages are /public/booking and /public/booking/manage, outside this route.
export default function BookingsPage({ user }) {
  const { t } = useTranslation()
  const { touch } = useLayoutMode()
  const [params, setParams] = useSearchParams()
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  const tabs = can(user, 'booking.manage') ? STAFF_TABS : READER_TABS
  const tab = tabs.includes(params.get('tab')) ? params.get('tab') : tabs[0]

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await loadOverview()
      if (mounted.current) setOverview(data)
    } catch (failure) {
      if (mounted.current) setError(errorText(failure, 'booking.page.load_failed'))
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    load()
    return () => { mounted.current = false }
  }, [load])

  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    updated.delete('status')
    return updated
  }, { replace: true })

  return (
    <div data-test-subj="bookings-page">
      <EuiPageTemplate.Header
        pageTitle={t('nav.bookings')}
        description={t('booking.page.description')}
        tabs={tabs.map((id) => ({
          label: t(`booking.page.tab_${id}`),
          isSelected: id === tab,
          onClick: () => selectTab(id),
          'data-test-subj': `bookings-tab-${id}`,
          css: touch ? TOUCH_TARGET : undefined,
        }))}
      />
      <EuiPageTemplate.Section>
        {error && (
          <>
            <EuiCallOut color="danger" iconType="error" title={error} data-test-subj="bookings-error">
              <EuiButton size="s" onClick={load} data-test-subj="bookings-retry">{t('booking.retry')}</EuiButton>
            </EuiCallOut>
            <EuiSpacer size="m" />
          </>
        )}
        {!overview && !error && <EuiLoadingSpinner size="l" data-test-subj="bookings-loading" />}
        {overview && (
          <>
            {!overview.enabled ? (
              <EuiCallOut size="s" iconType="calendar" title={t('booking.page.off')} data-test-subj="bookings-off">
                <p>{t('booking.page.off_help')}</p>
              </EuiCallOut>
            ) : (
              <EuiCallOut size="s" color="success" iconType="globe" data-test-subj="bookings-on"
                title={t('booking.page.on', { mode: t(`booking.mode.${overview.effective_confirmation}`) })}>
                {overview.pending_count > 0 && <p>{t('booking.page.pending', { count: overview.pending_count })}</p>}
              </EuiCallOut>
            )}
            <EuiSpacer size="m" />
            {tab === 'day' && <BookingDayTab user={user} overview={overview} onOverviewChanged={load} />}
            {tab === 'list' && <BookingListTab user={user} overview={overview} />}
            {tab === 'calendars' && <CalendarsTab overview={overview} onChanged={load} />}
            {tab === 'privacy' && <PrivacyNoticesTab onChanged={load} />}
          </>
        )}
      </EuiPageTemplate.Section>
    </div>
  )
}
