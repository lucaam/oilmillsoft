import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Button, Center, Group, Loader, Tooltip } from '@mantine/core'
import { IconRefresh } from '@tabler/icons-react'
import { can } from '../capabilities'
import { ErrorAlert, Page, StatusBadge } from '../ui'
import BookingDayTab from '../features/booking/BookingDayTab'
import BookingListTab from '../features/booking/BookingListTab'
import CalendarsTab from '../features/booking/CalendarsTab'
import PrivacyNoticesTab from '../features/booking/PrivacyNoticesTab'
import { errorText, loadOverview } from '../features/booking/bookingApi'

const STAFF_TABS = Object.freeze(['day', 'list', 'calendars', 'privacy'])
const READER_TABS = Object.freeze(['day', 'list'])

// The online booking, for the STAFF and the tablet (`?tab=`): the day's slots and bookings with
// the check-in, the list, and for the STAFF the calendars, the closures and the privacy
// information. The tablet reads and checks in, never confirms or cancels. While the online
// booking is off (the default) the page says so: the office still books by phone. Its rules are
// in "Regole amministrative" (BookingPolicyPanel).
export default function BookingsPage({ user }) {
  const { t } = useTranslation()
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

  // the state of the online booking, next to the title: off (the office still books by phone) or
  // on with its confirmation and the requests waiting for the office
  let state = null
  if (overview && !overview.enabled) {
    state = (
      <Tooltip label={t('booking.page.off_help')}>
        <StatusBadge size="lg" tabIndex={0} data-test-subj="bookings-off">{t('booking.page.off')}</StatusBadge>
      </Tooltip>
    )
  } else if (overview) {
    state = (
      <Group gap="xs" wrap="wrap">
        <StatusBadge size="lg" tone="success" data-test-subj="bookings-on">{t('booking.page.on', { mode: t(`booking.mode.${overview.effective_confirmation}`) })}</StatusBadge>
        {overview.pending_count > 0 && <StatusBadge size="lg" tone="warning" data-test-subj="bookings-pending">{t('booking.page.pending', { count: overview.pending_count })}</StatusBadge>}
      </Group>
    )
  }

  const selectTab = (next) => setParams((previous) => {
    const updated = new URLSearchParams(previous)
    updated.set('tab', next)
    updated.delete('status')
    return updated
  }, { replace: true })

  return (
    <Page
      title={t('nav.bookings')}
      description={t('booking.page.description')}
      badge={state}
      tabs={tabs.map((id) => ({ value: id, label: t(`booking.page.tab_${id}`), 'data-test-subj': `bookings-tab-${id}` }))}
      tab={tab}
      onTabChange={selectTab}
      help="bookings"
      data-test-subj="bookings-page"
    >
      {error && (
        <ErrorAlert error={error} data-test-subj="bookings-error">
          <Button mt="xs" variant="default" leftSection={<IconRefresh size={16} />} onClick={load} data-test-subj="bookings-retry">{t('booking.retry')}</Button>
        </ErrorAlert>
      )}
      {!overview && !error && <Center py="xl"><Loader data-test-subj="bookings-loading" /></Center>}
      {overview && (
        <>
          {tab === 'day' && <BookingDayTab user={user} overview={overview} onOverviewChanged={load} />}
          {tab === 'list' && <BookingListTab user={user} overview={overview} />}
          {tab === 'calendars' && <CalendarsTab overview={overview} onChanged={load} />}
          {tab === 'privacy' && <PrivacyNoticesTab onChanged={load} />}
        </>
      )}
    </Page>
  )
}
