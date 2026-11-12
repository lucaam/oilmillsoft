import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  EuiBadge,
  EuiButton,
  EuiButtonIcon,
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
import { formatDateTime, formatKg, formatLiters, formatTime, toNumber } from '../lib/format'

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

const displayNameOf = (ticket, fallback) => ticket.customer?.full_name || ticket.customer?.masked || maskCustomerName(ticket.customer, fallback)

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
    { title: t('public_queue.customer'), description: displayNameOf(ticket, t('public_queue.customer')) },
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
          <EuiFlexItem grow={false}>
            {ticket.public_qr_url
              ? <EuiImage src={ticket.public_qr_url} alt={t('public_queue.qr_alt', { number: ticket.queue_number })} size={qrSize} />
              : <EuiSkeletonRectangle width={qrSize} height={qrSize} borderRadius="m" />}
          </EuiFlexItem>
        </EuiFlexGroup>
      )}
    />
  )
}

export default function PublicQueueViewPage() {
  const { t } = useTranslation()
  const DEFAULT_CAROUSEL = { carousel_enabled: true, max_cards_per_page: 12, carousel_seconds: 15 }
  const [tickets, setTickets] = useState([])
  const [insights, setInsights] = useState(null)
  const [branding, setBranding] = useState({ mill_name: 'OilMill', mill_logo_url: '' })
  const [carouselConfig, setCarouselConfig] = useState(DEFAULT_CAROUSEL)
  const [carouselPage, setCarouselPage] = useState(0)
  const [carouselProgress, setCarouselProgress] = useState(0)
  const [readyGrid, setReadyGrid] = useState({ cols: 1, slots: 1 })
  const [loading, setLoading] = useState(true)
  const [now, setNow] = useState(new Date())
  const [lastUpdated, setLastUpdated] = useState(null)
  const readyGridRef = useRef(null)
  const startedAtRef = useRef(Date.now())

  const loadQueue = async () => {
    try {
      const d = await apiFetch('/public-queue/')
      setTickets(Array.isArray(d?.queue) ? d.queue : d?.results || [])
      setInsights(d?.insights || null)
      if (d?.branding) {
        setBranding({ mill_name: d.branding.mill_name || 'OilMill', mill_logo_url: d.branding.mill_logo_url || '' })
      }
      if (d?.public_queue) {
        setCarouselConfig({
          carousel_enabled: d.public_queue.carousel_enabled !== false,
          max_cards_per_page: Math.max(1, Number(d.public_queue.max_cards_per_page || DEFAULT_CAROUSEL.max_cards_per_page)),
          carousel_seconds: Math.max(1, Number(d.public_queue.carousel_seconds || DEFAULT_CAROUSEL.carousel_seconds)),
        })
      }
      // only after a successful refresh (a failed one used to look fresh on the TV)
      setLastUpdated(new Date())
    } catch (e) { console.error(e) } finally { setLoading(false) }
  }

  useEffect(() => {
    loadQueue()
    const interval = setInterval(() => { loadQueue(); setNow(new Date()) }, 30000)
    const clock = setInterval(() => setNow(new Date()), 1000)
    return () => { clearInterval(interval); clearInterval(clock) }
  }, [])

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
  const qrSize = visible.length > 14 ? 120 : visible.length > 8 ? 140 : 156
  const cardMinWidth = qrSize + 200
  const cardMinHeight = qrSize + 120
  const avgMilling = insights?.kpis?.avg_milling_minutes || 50
  const nextMinutes = Number(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0)
  const maxCardsPerPage = Math.max(1, Number(carouselConfig.max_cards_per_page || 12))
  const carouselSeconds = Math.max(1, Number(carouselConfig.carousel_seconds || 15))
  const carouselEnabled = Boolean(carouselConfig.carousel_enabled)
  const effectivePageSize = Math.max(1, Math.min(maxCardsPerPage, readyGrid.slots || maxCardsPerPage))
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
  }, [loading, cardMinWidth, cardMinHeight])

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

  const goToCarouselPage = (direction) => {
    if (readyPagesCount <= 1) return
    setCarouselPage((prev) => (prev + direction + readyPagesCount) % readyPagesCount)
    startedAtRef.current = Date.now()
    setCarouselProgress(0)
  }

  useEffect(() => {
    if (readyPagesCount <= 1) return undefined
    const onKeyDown = (event) => {
      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return
      if (event.key === 'ArrowLeft') goToCarouselPage(-1)
      if (event.key === 'ArrowRight') goToCarouselPage(1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [readyPagesCount])

  const kpis = [
    { key: 'total', title: visible.length, description: t('public_queue.kpi_total') },
    { key: 'queued', title: queuedNow.length, description: t('public_queue.status_queued') },
    { key: 'milling', title: millingNow.length, description: t('public_queue.status_milling') },
    { key: 'ready', title: readyNow.length, description: t('public_queue.kpi_ready') },
    { key: 'next', title: nextMinutes > 0 ? `${nextMinutes.toFixed(0)} min` : '--', description: t('public_queue.kpi_next_start') },
  ]

  return (
    <div css={{ minHeight: '100vh', maxHeight: '100vh', overflow: 'hidden' }} data-test-subj="public-kiosk">
      <EuiPageTemplate.Header
        pageTitle={branding.mill_name || t('brand')}
        iconType={branding.mill_logo_url || 'logoElastic'}
        description={t('public_queue.subtitle')}
        rightSideItems={[
          <EuiButton key="refresh" iconType="refresh" isLoading={loading} data-test-subj="public-refresh" onClick={() => { setLoading(true); loadQueue() }}>{t('public_queue.refresh')}</EuiButton>,
          <EuiBadge key="clock" color="hollow" iconType="clock" data-test-subj="public-clock">
            {formatTime(now, { seconds: true })}
            {' • '}
            {formatDateTime(now, { weekday: 'short', day: '2-digit', month: 'short' })}
          </EuiBadge>,
        ]}
      />
      <EuiPageTemplate.Section>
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
            {/* kiosk: the status column fits the screen and scrolls inside (the "Pronto" list overflowed the TV) */}
            <EuiPanel hasBorder paddingSize="m" css={{ maxHeight: 'calc(100vh - 160px)', overflowY: 'auto' }} data-test-subj="public-status-panel">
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
                      <EuiTitle size="xxs"><h4>{`#${m.queue_number} - ${displayNameOf(m, t('public_queue.customer'))}${code}`}</h4></EuiTitle>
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
                  flush
                  size="s"
                  // who can pick up what, and since when: the first to finish at the top
                  listItems={[...readyNow]
                    .sort((a, b) => String(a.completed_at || '').localeCompare(String(b.completed_at || '')))
                    .map((m) => ({
                      key: `r-${m.id}`,
                      label: `#${m.queue_number} - ${displayNameOf(m, t('public_queue.customer'))}${m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''} — ${toNumber(m.oil_liters) > 0 ? `${formatKg(m.olives_kg)} • ${formatLiters(m.oil_liters)}` : formatKg(m.olives_kg)}${m.completed_at ? ` — ${t('public_queue.ready_since', { time: formatTime(m.completed_at) })}` : ''}`,
                      iconType: 'checkCircleFill',
                      wrapText: true,
                      'data-test-subj': 'public-ready-item',
                    }))}
                />
              )}
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPageTemplate.Section>
    </div>
  )
}
