import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonIcon,
  EuiCallOut,
  EuiCard,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiHealth,
  EuiImage,
  EuiListGroup,
  EuiPageTemplate,
  EuiPanel,
  EuiProgress,
  EuiSkeletonRectangle,
  EuiSkeletonText,
  EuiSkeletonTitle,
  EuiSpacer,
  EuiStat,
  EuiText,
  EuiTitle,
} from '@elastic/eui'
import { apiFetch } from '../lib/api'
import { formatDateTime, formatKg, formatLiters, formatMinutes, formatTime, toNumber } from '../lib/format'
import useLayoutMode from '../hooks/useLayoutMode'
import { loadSnapshot, saveSnapshot } from '../offline/readCache'

// Anonymous websockets are refused by design: the TV polls, and says when its data is old.
const POLL_MS = 30000
// "Dati non aggiornati": data from the cache, a refresh that failed, or (a refresh that hangs)
// a last good refresh older than two polls
const STALE_AFTER_MS = 2 * POLL_MS
// the read cache's name for the public payload (docs/specs/fase-2-ux-offline.md §3.8)
const SNAPSHOT = 'public:queue'
// `account`: "own" for a partita of the mill (WH-P, no customer), when the payload names it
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

const STATUS_HEALTH = { milling: 'warning', queued: 'subdued', completed: 'success' }

// EuiFlexGrid supports at most 4 columns.
const MAX_COLUMNS = 4

// an own partita (WH-P) is the mill's: "Conto proprio", never a customer's (masked) name
const displayNameOf = (ticket, fallback, ownLabel = fallback) => (ticket.account === 'own'
  ? ownLabel
  : ticket.customer?.full_name || ticket.customer?.masked || maskCustomerName(ticket.customer, fallback))

// No unlock actions here: the TV is public. Customers unlock their own name on their phone
// through the QR code (token link), never on the shared screen.
function TicketCard({ ticket, position, pred, qrSize }) {
  const { t } = useTranslation()
  const statusKey = STATUS_HEALTH[ticket.status] ? ticket.status : 'queued'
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
    ...(timeValue ? [{ title: timeLabel, description: formatTime(timeValue) }] : []),
  ]

  return (
    <EuiCard
      data-test-subj="public-ticket-card"
      display="plain"
      hasBorder
      textAlign="left"
      paddingSize="m"
      titleSize="s"
      titleElement="h3"
      title={(
        <EuiFlexGroup gutterSize="s" alignItems="center" justifyContent="spaceBetween" responsive={false}>
          <EuiFlexItem grow={false}>#{ticket.queue_number}</EuiFlexItem>
          <EuiFlexItem grow={false}><EuiHealth color={STATUS_HEALTH[statusKey]}>{t(`public_queue.status_${statusKey}`)}</EuiHealth></EuiFlexItem>
        </EuiFlexGroup>
      )}
      description={(
        <EuiFlexGroup gutterSize="m" responsive={false} alignItems="flexStart">
          <EuiFlexItem>
            <EuiDescriptionList type="column" compressed listItems={details} />
          </EuiFlexItem>
          {/* an own partita has no customer to follow it on a phone: no QR at all (not a placeholder
              waiting for one), even if an older payload still carried the link of a delivery */}
          {ticket.account !== 'own' && (
            <EuiFlexItem grow={false}>
              {ticket.public_qr_url
                ? <EuiImage src={ticket.public_qr_url} alt={t('public_queue.qr_alt', { number: ticket.queue_number })} size={qrSize} data-test-subj="public-ticket-qr" />
                : <EuiSkeletonRectangle width={qrSize} height={qrSize} borderRadius="m" data-test-subj="public-ticket-qr-pending" />}
            </EuiFlexItem>
          )}
        </EuiFlexGroup>
      )}
    />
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
  const cardMinWidth = qrSize + 200
  const cardMinHeight = qrSize + 120
  // a number or a decimal string ("48.25"): never arithmetic on the raw value
  const avgMilling = toNumber(insights?.kpis?.avg_milling_minutes) || 50
  const nextMinutes = toNumber(insights?.queue_snapshot?.predicted_next_start_in_minutes) ?? 0
  const maxCardsPerPage = Math.max(1, Number(carouselConfig.max_cards_per_page || 12))
  const carouselSeconds = Math.max(1, Number(carouselConfig.carousel_seconds || 15))
  const carouselEnabled = Boolean(carouselConfig.carousel_enabled)
  // the kiosk shows what fits on the screen; a phone scrolls, so it gets the whole page
  const effectivePageSize = kiosk ? Math.max(1, Math.min(maxCardsPerPage, readyGrid.slots || maxCardsPerPage)) : maxCardsPerPage
  const readyPagesCount = Math.max(1, Math.ceil(spotlightNow.length / effectivePageSize))
  const safeCarouselPage = carouselPage % readyPagesCount
  const readyTicketsPage = spotlightNow.slice(safeCarouselPage * effectivePageSize, (safeCarouselPage + 1) * effectivePageSize)
  const gridColumns = Math.max(1, Math.min(readyGrid.cols, readyTicketsPage.length || readyGrid.cols))

  const carouselCountdown = carouselEnabled && readyPagesCount > 1
    ? Math.max(0, Math.ceil((1 - carouselProgress) * carouselSeconds))
    : null

  useEffect(() => { setCarouselPage(0) }, [spotlightNow.length, effectivePageSize])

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

  return (
    <div
      css={kiosk ? { minHeight: '100vh', maxHeight: '100vh', overflow: 'hidden' } : { minHeight: '100vh' }}
      data-test-subj="public-kiosk"
      data-layout={kiosk ? 'kiosk' : 'scroll'}
    >
      <EuiPageTemplate.Header
        pageTitle={branding.mill_name || t('brand')}
        iconType={branding.mill_logo_url || 'logoElastic'}
        description={t('public_queue.subtitle')}
        rightSideItems={[
          <EuiButton
            key="refresh"
            iconType="refresh"
            isLoading={loading || refreshing}
            data-test-subj="public-refresh"
            onClick={() => {
              setRefreshing(true)
              refreshRef.current?.()
            }}
          >
            {t('public_queue.refresh')}
          </EuiButton>,
          <EuiBadge key="clock" color="hollow" iconType="clock" data-test-subj="public-clock">
            {formatTime(now, { seconds: true })}
            {' • '}
            {formatDateTime(now, { weekday: 'short', day: '2-digit', month: 'short' })}
          </EuiBadge>,
          // the screen keeps the last data it had: it says how old they are, never shows them as current
          ...(stale ? [
            <EuiBadge key="stale" color="warning" iconType="warning" data-test-subj="public-stale">
              {staleMinutes >= 1 ? t('public_queue.stale', { minutes: staleMinutes }) : t('public_queue.stale_now')}
            </EuiBadge>,
          ] : []),
        ]}
      />
      <EuiPageTemplate.Section>
        {/* a failure with nothing to show is an error, never an empty queue */}
        {!loading && !hasData && loadFailed && (
          <EuiCallOut color="danger" iconType="error" title={t('public_queue.load_error_title')} data-test-subj="public-error">
            <p>{t('public_queue.load_error_text', { seconds: POLL_MS / 1000 })}</p>
          </EuiCallOut>
        )}
        {(loading || hasData) && (
          <>
            <EuiFlexGroup gutterSize="m" wrap>
              {kpis.map((kpi) => (
                <EuiFlexItem key={kpi.key}>
                  <EuiPanel hasBorder paddingSize="s">
                    <EuiStat title={kpi.title} description={kpi.description} titleSize="m" isLoading={loading} />
                  </EuiPanel>
                </EuiFlexItem>
              ))}
            </EuiFlexGroup>

            <EuiSpacer size="m" />

            <EuiFlexGroup gutterSize="m" alignItems="flexStart">
              <EuiFlexItem grow={3}>
                <EuiPanel hasBorder paddingSize="m">
                  <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" gutterSize="s" responsive={false} wrap>
                    <EuiFlexItem grow={false}><EuiTitle size="s"><h2>{t('public_queue.spotlight_title')}</h2></EuiTitle></EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <EuiFlexGroup alignItems="center" gutterSize="s" responsive={false}>
                        <EuiFlexItem grow={false}>
                          <EuiButtonIcon iconType="chevronSingleLeft" display="base" aria-label={t('public_queue.previous_page')} data-test-subj="public-carousel-previous" isDisabled={readyPagesCount <= 1} onClick={() => goToCarouselPage(-1)} />
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiButtonIcon iconType="chevronSingleRight" display="base" aria-label={t('public_queue.next_page')} data-test-subj="public-carousel-next" isDisabled={readyPagesCount <= 1} onClick={() => goToCarouselPage(1)} />
                        </EuiFlexItem>
                        <EuiFlexItem grow={false}>
                          <EuiBadge color="hollow" data-test-subj="public-carousel-page">
                            {t('public_queue.page', { page: spotlightNow.length > 0 ? safeCarouselPage + 1 : 1, pages: readyPagesCount })}
                            {carouselCountdown !== null ? ` • ${t('public_queue.next_in', { seconds: carouselCountdown })}` : ''}
                          </EuiBadge>
                        </EuiFlexItem>
                      </EuiFlexGroup>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                  <EuiText size="xs" color="subdued">
                    <p>
                      {carouselEnabled && readyPagesCount > 1
                        ? t('public_queue.rotation_hint')
                        : t('public_queue.last_update', { time: lastUpdated ? formatTime(lastUpdated, { seconds: true }) : '--:--:--' })}
                    </p>
                  </EuiText>
                  {carouselEnabled && readyPagesCount > 1 && (
                    <EuiProgress value={Math.max(3, carouselProgress * 100)} max={100} size="xs" color="accent" aria-label={t('public_queue.rotation_progress')} />
                  )}
                  <EuiSpacer size="m" />
                  <div ref={readyGridRef} data-test-subj="public-ticket-list">
                    {!loading && spotlightNow.length === 0 ? (
                      <EuiEmptyPrompt iconType="package" titleSize="xs" title={<h3>{t('public_queue.no_tickets')}</h3>} />
                    ) : (
                      <EuiFlexGrid columns={gridColumns} gutterSize="m">
                        {loading && Array.from({ length: gridColumns }, (_, index) => (
                          <EuiFlexItem key={index}>
                            <EuiPanel hasBorder paddingSize="m">
                              <EuiSkeletonTitle size="s" />
                              <EuiSpacer size="s" />
                              <EuiFlexGroup gutterSize="m" responsive={false}>
                                <EuiFlexItem><EuiSkeletonText lines={4} size="s" /></EuiFlexItem>
                                <EuiFlexItem grow={false}><EuiSkeletonRectangle width={qrSize} height={qrSize} borderRadius="m" /></EuiFlexItem>
                              </EuiFlexGroup>
                            </EuiPanel>
                          </EuiFlexItem>
                        ))}
                        {!loading && readyTicketsPage.map((ticket, idx) => (
                          <EuiFlexItem key={ticket.id}>
                            <TicketCard
                              ticket={ticket}
                              position={idx + 1}
                              pred={predMap.get(ticket.id)}
                              qrSize={qrSize}
                            />
                          </EuiFlexItem>
                        ))}
                      </EuiFlexGrid>
                    )}
                  </div>
                </EuiPanel>
              </EuiFlexItem>

              <EuiFlexItem grow={1}>
                {/* kiosk: the status column fits the screen and scrolls inside (the "Pronto" list overflowed the TV);
                    phone: it is part of the page, which scrolls */}
                <EuiPanel hasBorder paddingSize="m" css={kiosk ? { maxHeight: 'calc(100vh - 160px)', overflowY: 'auto' } : undefined} data-test-subj="public-status-panel">
                  <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" gutterSize="s" responsive={false} wrap>
                    <EuiFlexItem grow={false}><EuiTitle size="s"><h2>{t('public_queue.status_title')}</h2></EuiTitle></EuiFlexItem>
                    <EuiFlexItem grow={false}><EuiBadge color="hollow">{t('public_queue.status_counts', { queued: queuedNow.length, milling: millingNow.length })}</EuiBadge></EuiFlexItem>
                  </EuiFlexGroup>
                  <EuiSpacer size="m" />

                  <EuiTitle size="xs"><h3><EuiHealth color="warning">{t('public_queue.status_milling')}</EuiHealth></h3></EuiTitle>
                  <EuiSpacer size="s" />
                  {millingNow.length === 0 && <EuiText size="s" color="subdued"><p>{t('public_queue.none_milling')}</p></EuiText>}
                  {millingNow.map((m) => {
                    const start = m.started_at ? new Date(m.started_at) : null
                    const elapsed = start ? Math.max(0, (now - start) / 60000) : 0
                    const pct = avgMilling > 0 ? Math.min(100, (elapsed / avgMilling) * 100) : 0
                    const code = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                    return (
                      <React.Fragment key={`m-${m.id}`}>
                        <EuiPanel hasBorder paddingSize="s">
                          <EuiTitle size="xxs"><h4>{`#${m.queue_number} - ${displayNameOf(m, t('public_queue.customer'), t('purchases.account.own'))}${code}`}</h4></EuiTitle>
                          <EuiSpacer size="xs" />
                          <EuiProgress
                            value={pct}
                            max={100}
                            size="s"
                            color="warning"
                            label={t('public_queue.olives_kg', { kg: formatKg(m.olives_kg) })}
                            valueText={start ? t('public_queue.started_at', { time: formatTime(start) }) : t('public_queue.starting')}
                          />
                        </EuiPanel>
                        <EuiSpacer size="s" />
                      </React.Fragment>
                    )
                  })}

                  <EuiSpacer size="m" />
                  <EuiTitle size="xs"><h3><EuiHealth color="success">{t('public_queue.status_completed')}</EuiHealth></h3></EuiTitle>
                  <EuiSpacer size="s" />
                  {readyNow.length === 0 ? (
                    <EuiText size="s" color="subdued"><p>{t('public_queue.none_ready')}</p></EuiText>
                  ) : (
                    <EuiListGroup
                      bordered
                      // who can pick up what, and since when: the first to finish at the top
                      listItems={[...readyNow]
                        .sort((a, b) => String(a.completed_at || '').localeCompare(String(b.completed_at || '')))
                        .map((m) => ({
                          key: `r-${m.id}`,
                          label: `#${m.queue_number} - ${displayNameOf(m, t('public_queue.customer'), t('purchases.account.own'))}${m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''} — ${toNumber(m.oil_liters) > 0 ? `${formatKg(m.olives_kg)} • ${formatLiters(m.oil_liters)}` : formatKg(m.olives_kg)}${m.completed_at ? ` — ${t('public_queue.ready_since', { time: formatTime(m.completed_at) })}` : ''}`,
                          iconType: 'checkCircleFill',
                          wrapText: true,
                          'data-test-subj': 'public-ready-item',
                        }))}
                    />
                  )}
                </EuiPanel>
              </EuiFlexItem>
            </EuiFlexGroup>
          </>
        )}
      </EuiPageTemplate.Section>
    </div>
  )
}
