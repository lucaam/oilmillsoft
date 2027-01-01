import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ActionIcon, Box, Flex, Group, Image, List, Paper, Progress, SimpleGrid, Skeleton, Stack, Text, Title } from '@mantine/core'
import { IconCircleCheckFilled, IconChevronLeft, IconChevronRight, IconClock, IconAlertTriangle, IconRefresh } from '@tabler/icons-react'
import { EmptyState, ErrorAlert, StatusBadge } from '../ui'
import { apiFetch } from '../lib/api'
import { formatDateTime, formatKg, formatLiters, formatMinutes, formatTime, toNumber } from '../lib/format'
import useLayoutMode from '../hooks/useLayoutMode'
import { loadSnapshot, saveSnapshot } from '../offline/readCache'

// Anonymous websockets are refused by design: the TV polls, and says when its data is old.
const POLL_MS = 30000
// "Dati non aggiornati": data from the cache, a refresh that failed, or (a refresh that hangs)
// a last good refresh older than two polls
const STALE_AFTER_MS = 2 * POLL_MS
// the read cache's name for the public payload
const SNAPSHOT = 'public:queue'
// `account`: "own" for a partita of the mill (no customer), when the payload names it
const SNAPSHOT_TICKET_FIELDS = ['id', 'queue_number', 'position', 'status', 'account', 'olives_kg', 'oil_liters', 'started_at', 'completed_at', 'public_qr_url']

// What the TV keeps on this device to start again without the network: a closed list of the
// fields it shows, from a payload the server already masked (never a name in clear, even if
// one came).
function publicSnapshotOf(payload) {
  return {
    queue: (Array.isArray(payload?.queue) ? payload.queue : []).map((ticket) => ({
      ...Object.fromEntries(SNAPSHOT_TICKET_FIELDS.map((field) => [field, ticket[field] ?? null])),
      customer: { masked: ticket.customer?.masked ?? null, customer_number: ticket.customer?.customer_number ?? null },
    })),
    insights: payload?.insights ?? null,
    branding: payload?.branding ?? null,
    public_queue: payload?.public_queue ?? null,
  }
}

function maskCustomerName(customer, fallback) {
  const raw = customer?.full_name || customer?.customer_number || fallback
  const parts = raw.split(' ').filter(Boolean)
  if (parts.length === 0) return fallback

  const maskToken = (token) => {
    if (!token) return ''
    if (token.length <= 2) return token[0] + '*'

    const visibleChars = Math.min(Math.max(2, Math.ceil(token.length * 0.45)), token.length - 1)
    const maskedChars = Math.max(1, token.length - visibleChars)
    return token.slice(0, visibleChars) + '*'.repeat(maskedChars)
  }

  if (parts.length === 1) return maskToken(parts[0])

  return maskToken(parts[0]) + ' ' + maskToken(parts[parts.length - 1])
}

const STATUS_TONE = { milling: 'info', queued: 'neutral', completed: 'success' }

const MAX_COLUMNS = 4

// an own partita is the mill's: "Conto proprio", never a customer's (masked) name
const displayNameOf = (ticket, fallback, ownLabel = fallback) => (ticket.account === 'own'
  ? ownLabel
  : ticket.customer?.full_name || ticket.customer?.masked || maskCustomerName(ticket.customer, fallback))

// No unlock actions here: the TV is public. Customers unlock their own name on their phone
// through the QR code (token link), never on the shared screen.
function TicketCard({ ticket, position, pred, qrSize, now }) {
  const { t } = useTranslation()
  const statusKey = STATUS_TONE[ticket.status] ? ticket.status : 'queued'
  const startAt = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
  const endAt = pred?.estimated_end_at ? new Date(pred.estimated_end_at) : null
  const completedAt = ticket.completed_at ? new Date(ticket.completed_at) : null
  const displayCode = ticket.customer?.customer_number || ''
  const timeLabel = ticket.status === 'queued' ? t('public_queue.estimated_start') : ticket.status === 'completed' ? t('public_queue.finished_at') : t('public_queue.expected_end')
  const timeValue = ticket.status === 'queued' ? startAt : ticket.status === 'completed' ? completedAt : endAt
  const details = [
    { title: t('public_queue.customer'), description: displayNameOf(ticket, t('public_queue.customer'), t('purchases.account.own')) },
    ...(displayCode ? [{ title: t('public_queue.customer_code'), description: displayCode }] : []),
    { title: t('public_queue.olives'), description: formatKg(ticket.olives_kg) },
    ...(ticket.status === 'queued' ? [{ title: t('public_queue.position'), description: String(position) }] : []),
    // a milling longer than the estimate ends "a momenti", never at a time already past
    ...(timeValue ? [{ title: timeLabel, description: ticket.status === 'milling' && timeValue <= now ? t('public_queue.ending_soon') : formatTime(timeValue) }] : []),
  ]

  return (
    <Paper withBorder shadow="xs" p="md" data-test-subj="public-ticket-card">
      <Stack gap="sm">
        <Group gap="sm" align="center" justify="space-between" wrap="nowrap">
          <Text fz={40} fw={800} lh={1}>#{ticket.queue_number}</Text>
          <StatusBadge variant="filled" size="xl" tone={STATUS_TONE[statusKey]}>{t(`public_queue.status_${statusKey}`)}</StatusBadge>
        </Group>
        <Group gap="md" align="flex-start" wrap="nowrap">
          <Box component="dl" m={0} flex={1} miw={0}>
            {details.map((item) => (
              <Fragment key={item.title}>
                <Text component="dt" size="sm">{item.title}</Text>
                <Text component="dd" fz="lg" fw={700} m={0} mb={6}>{item.description}</Text>
              </Fragment>
            ))}
          </Box>
          {/* an own partita has no customer to follow it on a phone: no QR at all (not a placeholder
              waiting for one), even if an older payload still carried the link of a delivery */}
          {ticket.account !== 'own' && (
            ticket.public_qr_url
              ? <Image src={ticket.public_qr_url} alt={t('public_queue.qr_alt', { number: ticket.queue_number })} w={qrSize} h={qrSize} fit="contain" data-test-subj="public-ticket-qr" />
              : <Skeleton width={qrSize} height={qrSize} radius="md" data-test-subj="public-ticket-qr-pending" />
          )}
        </Group>
      </Stack>
    </Paper>
  )
}

const DEFAULT_CAROUSEL = { carousel_enabled: true, max_cards_per_page: 12, carousel_seconds: 15 }

export default function PublicQueueViewPage() {
  const { t } = useTranslation()
  // A TV screen fits the viewport and never scrolls (kiosk); on a phone (xs/s) the columns
  // go one under the other and the page scrolls down to the ready list.
  const kiosk = useLayoutMode().layout !== 'phone'
  const [tickets, setTickets] = useState([])
  const [insights, setInsights] = useState(null)
  const [branding, setBranding] = useState({ mill_name: 'OilMill', mill_logo_url: '' })
  const [carouselConfig, setCarouselConfig] = useState(DEFAULT_CAROUSEL)
  const [carouselPage, setCarouselPage] = useState(0)
  const [carouselProgress, setCarouselProgress] = useState(0)
  const [readyGrid, setReadyGrid] = useState({ cols: 1, slots: 1 })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [now, setNow] = useState(() => new Date())
  // the time of the data on screen: the last successful refresh, or the cached copy's
  const [lastUpdated, setLastUpdated] = useState(null)
  const [fromCache, setFromCache] = useState(false)
  const readyGridRef = useRef(null)
  const startedAtRef = useRef(Date.now())
  const refreshRef = useRef(null)

  useEffect(() => {
    let disposed = false
    let controller = null
    let shown = false // data on screen, fresh or cached

    const show = (payload, time, { cached = false } = {}) => {
      shown = true
      setFromCache(cached)
      setTickets(Array.isArray(payload?.queue) ? payload.queue : payload?.results || [])
      setInsights(payload?.insights || null)
      if (payload?.branding) {
        setBranding({ mill_name: payload.branding.mill_name || 'OilMill', mill_logo_url: payload.branding.mill_logo_url || '' })
      }
      if (payload?.public_queue) {
        setCarouselConfig({
          carousel_enabled: payload.public_queue.carousel_enabled !== false,
          max_cards_per_page: Math.max(1, Number(payload.public_queue.max_cards_per_page || DEFAULT_CAROUSEL.max_cards_per_page)),
          carousel_seconds: Math.max(1, Number(payload.public_queue.carousel_seconds || DEFAULT_CAROUSEL.carousel_seconds)),
        })
      }
      setLastUpdated(time)
    }

    const load = async () => {
      controller?.abort() // a refresh still waiting is replaced, never doubled
      const mine = new AbortController()
      controller = mine
      try {
        const payload = await apiFetch('/public-queue/', { signal: mine.signal })
        if (disposed) return
        // only after a successful refresh (a failed one used to look fresh on the TV)
        show(payload, new Date())
        setLoadFailed(false)
        saveSnapshot(SNAPSHOT, publicSnapshotOf(payload)).catch((error) => console.warn('public queue: copy for offline not saved', error))
      } catch (error) {
        if (disposed || error?.name === 'AbortError') return
        setLoadFailed(true)
        // nothing on screen yet (start without the network): the copy of the last payload
        if (!shown) {
          const cached = await loadSnapshot(SNAPSHOT).catch((cacheError) => {
            console.warn('public queue: no copy for offline', cacheError)
            return null
          })
          if (!disposed && cached?.data && !shown) show(cached.data, new Date(cached.savedAt), { cached: true })
        }
      } finally {
        // a replaced request leaves the spinner to the one that replaced it
        if (!disposed && controller === mine) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    }

    refreshRef.current = load
    load()
    const poll = setInterval(load, POLL_MS)
    const clock = setInterval(() => setNow(new Date()), 1000)
    return () => {
      disposed = true
      refreshRef.current = null
      controller?.abort()
      clearInterval(poll)
      clearInterval(clock)
    }
  }, [])

  const hasData = lastUpdated !== null
  const dataAgeMs = hasData ? now - lastUpdated : 0
  const stale = hasData && (fromCache || loadFailed || dataAgeMs > STALE_AFTER_MS)
  const staleMinutes = Math.floor(dataAgeMs / 60000)

  const visible = useMemo(() =>
    tickets.filter((t) => ['queued', 'milling', 'completed'].includes(t.status))
      // queue order is the server-side position (a requeued ticket keeps its number)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
  [tickets])

  const predMap = useMemo(() => {
    const m = new Map()
    ;(insights?.predictions || []).forEach((item) => m.set(item.ticket_id, item))
    return m
  }, [insights])

  const millingNow = visible.filter((t) => t.status === 'milling')
  const queuedNow = visible.filter((t) => t.status === 'queued')
  const readyNow = visible.filter((t) => t.status === 'completed')
  const spotlightNow = [...millingNow, ...readyNow]
  // the QR codes are for the customers in front of the TV; a phone gets smaller ones
  const qrSize = !kiosk ? 96 : visible.length > 14 ? 120 : visible.length > 8 ? 140 : 156
  const cardMinWidth = qrSize + 220
  const cardMinHeight = qrSize + 150
  // a number or a decimal string ("48.25"): never arithmetic on the raw value
  const avgMilling = toNumber(insights?.kpis?.avg_milling_minutes) || 50
  const nextMinutes = toNumber(insights?.queue_snapshot?.predicted_next_start_in_minutes) ?? 0
  const maxCardsPerPage = Math.max(1, Number(carouselConfig.max_cards_per_page || 12))
  const carouselSeconds = Math.max(1, Number(carouselConfig.carousel_seconds || 15))
  const carouselEnabled = Boolean(carouselConfig.carousel_enabled)
  // the kiosk shows what fits on the screen; a phone scrolls, so it gets the whole page
  const effectivePageSize = kiosk ? Math.max(1, Math.min(maxCardsPerPage, readyGrid.slots || maxCardsPerPage)) : maxCardsPerPage
  // another number of cards, or of cards a page: the carousel starts again from its first page
  const paging = `${spotlightNow.length}:${effectivePageSize}`
  const [pagedFor, setPagedFor] = useState(paging)
  if (pagedFor !== paging) {
    setPagedFor(paging)
    setCarouselPage(0)
  }
  const readyPagesCount = Math.max(1, Math.ceil(spotlightNow.length / effectivePageSize))
  const safeCarouselPage = carouselPage % readyPagesCount
  const readyTicketsPage = spotlightNow.slice(safeCarouselPage * effectivePageSize, (safeCarouselPage + 1) * effectivePageSize)
  const gridColumns = Math.max(1, Math.min(readyGrid.cols, readyTicketsPage.length || readyGrid.cols))

  const carouselCountdown = carouselEnabled && readyPagesCount > 1
    ? Math.max(0, Math.ceil((1 - carouselProgress) * carouselSeconds))
    : null

  // Kiosk: keep the TV screen on (Screen Wake Lock API, where available), and take the lock
  // again when the page becomes visible (browsers release it when the tab is hidden).
  useEffect(() => {
    let lock = null
    const acquire = async () => {
      try {
        if (document.visibilityState === 'visible' && navigator.wakeLock?.request) lock = await navigator.wakeLock.request('screen')
      } catch (error) {
        console.warn('Wake lock not available', error)
      }
    }
    acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      document.removeEventListener('visibilitychange', acquire)
      lock?.release?.().catch(() => {})
    }
  }, [])

  // Fit as many cards as the viewport allows below the grid's top edge, so the TV never scrolls.
  useEffect(() => {
    const element = readyGridRef.current
    if (!element) return undefined
    const recompute = () => {
      const rect = element.getBoundingClientRect()
      const cols = Math.max(1, Math.min(MAX_COLUMNS, Math.floor(rect.width / cardMinWidth)))
      const rows = Math.max(1, Math.floor((window.innerHeight - rect.top - 32) / cardMinHeight))
      setReadyGrid({ cols, slots: cols * rows })
    }
    recompute()
    const observer = new ResizeObserver(recompute)
    observer.observe(element)
    window.addEventListener('resize', recompute)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', recompute)
    }
  }, [loading, hasData, cardMinWidth, cardMinHeight])

  useEffect(() => {
    if (!carouselEnabled || readyPagesCount <= 1) {
      setCarouselProgress(0)
      return undefined
    }
    startedAtRef.current = Date.now()
    const interval = window.setInterval(() => {
      const ratio = Math.min(1, (Date.now() - startedAtRef.current) / 1000 / carouselSeconds)
      setCarouselProgress(ratio)
      if (ratio >= 1) {
        setCarouselPage((prev) => (prev + 1) % readyPagesCount)
        startedAtRef.current = Date.now()
        setCarouselProgress(0)
      }
    }, 200)
    return () => window.clearInterval(interval)
  }, [carouselEnabled, carouselSeconds, readyPagesCount])

  const goToCarouselPage = useCallback((direction) => {
    if (readyPagesCount <= 1) return
    setCarouselPage((prev) => (prev + direction + readyPagesCount) % readyPagesCount)
    startedAtRef.current = Date.now()
    setCarouselProgress(0)
  }, [readyPagesCount])

  useEffect(() => {
    if (readyPagesCount <= 1) return undefined
    const onKeyDown = (event) => {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return
      if (event.key === 'ArrowLeft') goToCarouselPage(-1)
      if (event.key === 'ArrowRight') goToCarouselPage(1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [readyPagesCount, goToCarouselPage])

  const kpis = [
    { key: 'total', title: visible.length, description: t('public_queue.kpi_total') },
    { key: 'queued', title: queuedNow.length, description: t('public_queue.status_queued') },
    { key: 'milling', title: millingNow.length, description: t('public_queue.status_milling') },
    { key: 'ready', title: readyNow.length, description: t('public_queue.kpi_ready') },
    { key: 'next', title: nextMinutes > 0 ? formatMinutes(nextMinutes, 0) : '--', description: t('public_queue.kpi_next_start') },
  ]
  const nameOf = (item) => displayNameOf(item, t('public_queue.customer'), t('purchases.account.own'))
  const rotating = carouselEnabled && readyPagesCount > 1

  // Readable from a few metres: large type in the text colour (no dimmed greys), states as filled
  // badges, no controls but the pages of the carousel (the keyboard's arrows move it too).
  return (
    <Box
      p={{ base: 'md', md: 'lg' }}
      bg="var(--mantine-color-body)"
      style={kiosk ? { minHeight: '100vh', maxHeight: '100vh', overflow: 'hidden' } : { minHeight: '100vh' }}
      data-test-subj="public-kiosk"
      data-layout={kiosk ? 'kiosk' : 'scroll'}
    >
      <Stack gap="md">
        <Group justify="space-between" align="center" wrap="wrap" gap="md">
          <Group gap="md" align="center" wrap="nowrap">
            {branding.mill_logo_url && <Image src={branding.mill_logo_url} alt="" h={56} w="auto" fit="contain" />}
            <Title order={1} fz={{ base: 28, md: 40 }} lh={1.1}>{branding.mill_name || t('brand')}</Title>
          </Group>
          <Group gap="md" align="center" wrap="wrap">
            {/* the screen keeps the last data it had: it says how old they are, never shows them as current */}
            {stale && (
              <StatusBadge tone="warning" variant="filled" size="xl" leftSection={<IconAlertTriangle size={18} />} data-test-subj="public-stale">
                {staleMinutes >= 1 ? t('public_queue.stale', { minutes: staleMinutes }) : t('public_queue.stale_now')}
              </StatusBadge>
            )}
            <Group gap="xs" align="center" wrap="nowrap" data-test-subj="public-clock">
              <IconClock size={28} />
              <Text fz={{ base: 24, md: 36 }} fw={700} style={{ fontVariantNumeric: 'tabular-nums' }}>{formatTime(now, { seconds: true })}</Text>
              <Text fz={{ base: 'md', md: 'xl' }}>{formatDateTime(now, { weekday: 'short', day: '2-digit', month: 'short' })}</Text>
            </Group>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              aria-label={t('public_queue.refresh')}
              loading={loading || refreshing}
              data-test-subj="public-refresh"
              onClick={() => {
                setRefreshing(true)
                refreshRef.current?.()
              }}
            >
              <IconRefresh size={20} />
            </ActionIcon>
          </Group>
        </Group>

        {/* a failure with nothing to show is an error, never an empty queue */}
        {!loading && !hasData && loadFailed && (
          <ErrorAlert error={t('public_queue.load_error_title')} data-test-subj="public-error">
            {t('public_queue.load_error_text', { seconds: POLL_MS / 1000 })}
          </ErrorAlert>
        )}
        {(loading || hasData) && (
          <>
            <SimpleGrid cols={{ base: 2, sm: 5 }} spacing="md">
              {kpis.map((kpi) => (
                <Paper key={kpi.key} withBorder shadow="xs" p="md">
                  {loading ? <Skeleton height={44} width="40%" /> : <Text fz={{ base: 32, md: 48 }} fw={800} lh={1}>{kpi.title}</Text>}
                  <Text fz={{ base: 'sm', md: 'lg' }} fw={600} mt={4}>{kpi.description}</Text>
                </Paper>
              ))}
            </SimpleGrid>

            {/* side by side on the TV; one column on a phone, where a flex basis of 0 squeezed the status beside the cards */}
            <Flex gap="md" direction={kiosk ? 'row' : 'column'} align={kiosk ? 'flex-start' : 'stretch'} wrap="nowrap">
              <Stack gap="sm" flex={kiosk ? 3 : undefined} miw={0}>
                <Group align="center" justify="space-between" gap="sm" wrap="wrap">
                  <Title order={2} fz={{ base: 22, md: 28 }}>{t('public_queue.spotlight_title')}</Title>
                  {readyPagesCount > 1 && (
                    <Group align="center" gap="xs" wrap="nowrap">
                      <ActionIcon variant="default" size="lg" aria-label={t('public_queue.previous_page')} data-test-subj="public-carousel-previous" onClick={() => goToCarouselPage(-1)}>
                        <IconChevronLeft size={20} />
                      </ActionIcon>
                      <Text fz="lg" fw={700} data-test-subj="public-carousel-page">
                        {t('public_queue.page', { page: safeCarouselPage + 1, pages: readyPagesCount })}
                        {carouselCountdown !== null ? ` • ${t('public_queue.next_in', { seconds: carouselCountdown })}` : ''}
                      </Text>
                      <ActionIcon variant="default" size="lg" aria-label={t('public_queue.next_page')} data-test-subj="public-carousel-next" onClick={() => goToCarouselPage(1)}>
                        <IconChevronRight size={20} />
                      </ActionIcon>
                    </Group>
                  )}
                </Group>
                {rotating && (
                  <Progress value={Math.max(3, carouselProgress * 100)} size="sm" color="var(--app-progress-secondary)" aria-label={t('public_queue.rotation_progress')} />
                )}
                <div ref={readyGridRef} data-test-subj="public-ticket-list">
                  {!loading && spotlightNow.length === 0 ? (
                    <EmptyState title={t('public_queue.no_tickets')} />
                  ) : (
                    <SimpleGrid cols={gridColumns} spacing="md">
                      {loading && Array.from({ length: gridColumns }, (_, index) => (
                        <Paper key={index} withBorder p="md">
                          <Stack gap="sm">
                            <Skeleton height={36} width="30%" />
                            <Group gap="md" wrap="nowrap" align="flex-start">
                              <Stack gap={8} flex={1}><Skeleton height={16} /><Skeleton height={16} /><Skeleton height={16} /></Stack>
                              <Skeleton width={qrSize} height={qrSize} radius="md" />
                            </Group>
                          </Stack>
                        </Paper>
                      ))}
                      {!loading && readyTicketsPage.map((ticket, idx) => (
                        <TicketCard key={ticket.id} ticket={ticket} position={idx + 1} pred={predMap.get(ticket.id)} qrSize={qrSize} now={now} />
                      ))}
                    </SimpleGrid>
                  )}
                </div>
              </Stack>

              {/* kiosk: the status column fits the screen and scrolls inside (the ready list
                  overflowed the TV); phone: it is part of the page, which scrolls */}
              <Paper
                withBorder
                shadow="xs"
                p="md"
                flex={kiosk ? 1 : undefined}
                miw={kiosk ? 300 : 0}
                style={kiosk ? { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto' } : undefined}
                data-test-subj="public-status-panel"
              >
                <Stack gap="md">
                  <Title order={2} fz={{ base: 22, md: 28 }}>{t('public_queue.status_title')}</Title>
                  <Stack gap="xs">
                    <Group gap="xs" align="center">
                      <StatusBadge variant="filled" size="xl" tone="info">{t('public_queue.status_milling')}</StatusBadge>
                      <Text fz="xl" fw={800}>{millingNow.length}</Text>
                    </Group>
                    {millingNow.length === 0 && <Text fz="lg">{t('public_queue.none_milling')}</Text>}
                    {millingNow.map((m) => {
                      const start = m.started_at ? new Date(m.started_at) : null
                      const end = predMap.get(m.id)?.estimated_end_at ? new Date(predMap.get(m.id).estimated_end_at) : null
                      const elapsed = start ? Math.max(0, (now - start) / 60000) : 0
                      const pct = avgMilling > 0 ? Math.min(100, (elapsed / avgMilling) * 100) : 0
                      const code = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                      return (
                        <Stack key={`m-${m.id}`} gap={4} data-test-subj="public-milling-item">
                          <Text fz="lg" fw={700}>{`#${m.queue_number} - ${nameOf(m)}${code}`}</Text>
                          <Group justify="space-between" gap="xs">
                            <Text size="md">{t('public_queue.olives_kg', { kg: formatKg(m.olives_kg) })}</Text>
                            <Text size="md">{start ? t('public_queue.started_at', { time: formatTime(start) }) : t('public_queue.starting')}</Text>
                          </Group>
                          {end && (
                            <Text size="md" fw={700} data-test-subj="public-milling-end">
                              {end > now ? t('public_queue.expected_end_at', { time: formatTime(end) }) : t('public_queue.expected_end_soon')}
                            </Text>
                          )}
                          <Progress value={pct} size="lg" color="blue" aria-label={t('public_queue.status_milling')} />
                        </Stack>
                      )
                    })}
                  </Stack>
                  <Stack gap="xs">
                    <Group gap="xs" align="center">
                      <StatusBadge variant="filled" size="xl" tone="success">{t('public_queue.status_completed')}</StatusBadge>
                      <Text fz="xl" fw={800}>{readyNow.length}</Text>
                    </Group>
                    {readyNow.length === 0 ? (
                      <Text fz="lg">{t('public_queue.none_ready')}</Text>
                    ) : (
                      // the scheme's readable green: a fixed shade 7 read 2.45:1 on the dark TV's cards
                      <List spacing="sm" fz="lg" icon={<IconCircleCheckFilled size={24} color="var(--mantine-color-green-light-color)" />}>
                        {/* who can pick up what, and since when: the first to finish at the top */}
                        {[...readyNow]
                          .sort((a, b) => String(a.completed_at || '').localeCompare(String(b.completed_at || '')))
                          .map((m) => (
                            <List.Item key={`r-${m.id}`} data-test-subj="public-ready-item">
                              <Text span fz="lg" fw={700}>{`#${m.queue_number} - ${nameOf(m)}${m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''}`}</Text>
                              <Text fz="md">
                                {toNumber(m.oil_liters) > 0 ? `${formatKg(m.olives_kg)} • ${formatLiters(m.oil_liters)}` : formatKg(m.olives_kg)}
                                {m.completed_at ? ` — ${t('public_queue.ready_since', { time: formatTime(m.completed_at) })}` : ''}
                              </Text>
                            </List.Item>
                          ))}
                      </List>
                    )}
                  </Stack>
                </Stack>
              </Paper>
            </Flex>
          </>
        )}
      </Stack>
    </Box>
  )
}
