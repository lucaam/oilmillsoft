import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  EuiBadge,
  EuiButton,
  EuiButtonEmpty,
  EuiButtonIcon,
  EuiCard,
  EuiCopy,
  EuiDescriptionList,
  EuiEmptyPrompt,
  EuiFieldNumber,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiForm,
  EuiFormRow,
  EuiHealth,
  EuiImage,
  EuiListGroup,
  EuiModal,
  EuiModalBody,
  EuiModalFooter,
  EuiModalHeader,
  EuiModalHeaderTitle,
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
import { getApiConfig, getJsonHeaders } from '../config'

function maskCustomerName(customer) {
  const raw = customer?.full_name || customer?.customer_number || 'Cliente'
  const parts = raw.split(' ').filter(Boolean)
  if (parts.length === 0) return 'Cliente'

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

const STATUS = {
  milling: { label: 'In molitura', health: 'warning' },
  queued: { label: 'In attesa', health: 'subdued' },
  completed: { label: 'Pronto', health: 'success' },
}

// EuiFlexGrid supports at most 4 columns.
const MAX_COLUMNS = 4

const formatTime = (date) => date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
const displayNameOf = (ticket) => ticket.customer?.full_name || ticket.customer?.masked || maskCustomerName(ticket.customer)

function TicketCard({ ticket, position, pred, qrUrl, qrSize, showActions, onUnlock }) {
  const status = STATUS[ticket.status] || STATUS.queued
  const startAt = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
  const endAt = pred?.estimated_end_at ? new Date(pred.estimated_end_at) : null
  const completedAt = ticket.completed_at ? new Date(ticket.completed_at) : null
  const displayCode = ticket.customer?.customer_number || ''
  const timeLabel = ticket.status === 'queued' ? 'Inizio stimato' : ticket.status === 'completed' ? 'Terminato alle' : 'Fine prevista'
  const timeValue = ticket.status === 'queued' ? startAt : ticket.status === 'completed' ? completedAt : endAt
  const unlockUrl = `${window.location.origin}/public/unlock?ticket_id=${ticket.id}`
  const details = [
    { title: 'Cliente', description: displayNameOf(ticket) },
    ...(displayCode ? [{ title: 'Codice cliente', description: displayCode }] : []),
    { title: 'Olive', description: `${ticket.olives_kg} kg` },
    ...(ticket.status === 'queued' ? [{ title: 'Posizione in coda', description: String(position) }] : []),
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
          <EuiFlexItem grow={false}><EuiHealth color={status.health}>{status.label}</EuiHealth></EuiFlexItem>
        </EuiFlexGroup>
      )}
      description={(
        <EuiFlexGroup gutterSize="m" responsive={false} alignItems="flexStart">
          <EuiFlexItem>
            <EuiDescriptionList type="column" compressed listItems={details} />
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            {ticket.weighing_id
              ? <EuiImage src={qrUrl} alt={`QR ticket ${ticket.queue_number}`} size={qrSize} />
              : <EuiSkeletonRectangle width={qrSize} height={qrSize} borderRadius="m" />}
          </EuiFlexItem>
        </EuiFlexGroup>
      )}
      footer={showActions ? (
        <EuiFlexGroup gutterSize="xs" responsive={false} wrap>
          <EuiFlexItem grow={false}><EuiButton size="s" onClick={() => onUnlock(ticket.id)}>Sblocca nome</EuiButton></EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiCopy textToCopy={unlockUrl} afterMessage="Link copiato">
              {(copy) => <EuiButtonEmpty size="s" iconType="copy" onClick={copy}>Copia link</EuiButtonEmpty>}
            </EuiCopy>
          </EuiFlexItem>
          <EuiFlexItem grow={false}>
            <EuiButtonEmpty size="s" iconType="external" href={unlockUrl} target="_blank">Apri sblocco</EuiButtonEmpty>
          </EuiFlexItem>
        </EuiFlexGroup>
      ) : undefined}
    />
  )
}

export default function PublicQueueViewPage() {
  const config = getApiConfig()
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
  const [unlockTicketId, setUnlockTicketId] = useState(null)
  const [unlockYear, setUnlockYear] = useState('')
  const [unlockError, setUnlockError] = useState('')
  const readyGridRef = useRef(null)
  const startedAtRef = useRef(Date.now())

  const loadQueue = async () => {
    try {
      const queueRes = await fetch(config.api.base + '/public-queue/', { credentials: 'include' })
      if (queueRes.ok) {
        const d = await queueRes.json().catch(() => null)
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
      }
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
      .sort((a, b) => a.queue_number - b.queue_number),
  [tickets])

  const predMap = useMemo(() => {
    const m = new Map()
    ;(insights?.predictions || []).forEach((item) => m.set(item.queue_number, item))
    return m
  }, [insights])

  const millingNow = visible.filter((t) => t.status === 'milling')
  const queuedNow = visible.filter((t) => t.status === 'queued')
  const readyNow = visible.filter((t) => t.status === 'completed')
  const spotlightNow = [...millingNow, ...readyNow]
  const qrSize = visible.length > 14 ? 120 : visible.length > 8 ? 140 : 156
  const cardMinWidth = qrSize + 200
  const cardMinHeight = qrSize + 120
  const showTicketActions = visible.length <= 5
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

  const closeUnlock = () => { setUnlockTicketId(null); setUnlockYear(''); setUnlockError('') }

  const submitUnlock = async (event) => {
    event.preventDefault()
    if (!unlockYear) return
    try {
      const res = await fetch(config.api.base + '/public-queue/unlock/', {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ ticket_id: unlockTicketId, birth_year: Number(unlockYear) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setUnlockError(data.detail || 'Anno non corretto')
        return
      }
      setTickets((prev) => prev.map((t) => (t.id === unlockTicketId ? { ...t, customer: { ...t.customer, full_name: data.unlocked_name } } : t)))
      closeUnlock()
    } catch (e) {
      console.error(e)
      setUnlockError('Errore durante lo sblocco')
    }
  }

  const kpis = [
    { title: visible.length, description: 'Ticket totali' },
    { title: queuedNow.length, description: 'In attesa' },
    { title: millingNow.length, description: 'In molitura' },
    { title: readyNow.length, description: 'Pronti al ritiro' },
    { title: nextMinutes > 0 ? `${nextMinutes.toFixed(0)} min` : '--', description: 'Prossimo avvio' },
  ]

  return (
    <>
      <EuiPageTemplate.Header
        pageTitle={branding.mill_name || 'OilMill'}
        iconType={branding.mill_logo_url || 'logoElastic'}
        description="Dashboard pubblica in tempo reale"
        rightSideItems={[
          <EuiButton key="refresh" iconType="refresh" isLoading={loading} onClick={() => { setLoading(true); loadQueue() }}>Aggiorna</EuiButton>,
          <EuiBadge key="clock" color="hollow" iconType="clock">
            {now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            {' • '}
            {now.toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: 'short' })}
          </EuiBadge>,
        ]}
      />
      <EuiPageTemplate.Section>
        <EuiFlexGroup gutterSize="m" wrap>
          {kpis.map((kpi) => (
            <EuiFlexItem key={kpi.description}>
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
                <EuiFlexItem grow={false}><EuiTitle size="s"><h2>Molitura e ritiro</h2></EuiTitle></EuiFlexItem>
                <EuiFlexItem grow={false}>
                  <EuiFlexGroup alignItems="center" gutterSize="s" responsive={false}>
                    <EuiFlexItem grow={false}>
                      <EuiButtonIcon iconType="chevronSingleLeft" display="base" aria-label="Pagina precedente" isDisabled={readyPagesCount <= 1} onClick={() => goToCarouselPage(-1)} />
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <EuiButtonIcon iconType="chevronSingleRight" display="base" aria-label="Pagina successiva" isDisabled={readyPagesCount <= 1} onClick={() => goToCarouselPage(1)} />
                    </EuiFlexItem>
                    <EuiFlexItem grow={false}>
                      <EuiBadge color="hollow" data-test-subj="public-carousel-page">
                        Pagina {spotlightNow.length > 0 ? safeCarouselPage + 1 : 1}/{readyPagesCount}
                        {carouselCountdown !== null ? ` • cambio tra ${carouselCountdown}s` : ''}
                      </EuiBadge>
                    </EuiFlexItem>
                  </EuiFlexGroup>
                </EuiFlexItem>
              </EuiFlexGroup>
              <EuiText size="xs" color="subdued">
                <p>
                  {carouselEnabled && readyPagesCount > 1
                    ? 'La schermata ruota automaticamente: usa anche i pulsanti o le frecce tastiera per avanzare manualmente.'
                    : `Ultimo aggiornamento: ${lastUpdated ? lastUpdated.toLocaleTimeString('it-IT') : '--:--:--'}`}
                </p>
              </EuiText>
              {carouselEnabled && readyPagesCount > 1 && (
                <EuiProgress value={Math.max(3, carouselProgress * 100)} max={100} size="xs" color="accent" aria-label="Avanzamento rotazione pagina" />
              )}
              <EuiSpacer size="m" />
              <div ref={readyGridRef} data-test-subj="public-ticket-list">
                {!loading && spotlightNow.length === 0 ? (
                  <EuiEmptyPrompt iconType="package" titleSize="xs" title={<h3>Nessun ticket con QR attivo al momento</h3>} />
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
                          pred={predMap.get(ticket.queue_number)}
                          qrUrl={`${config.api.base}/public-weighings/${ticket.weighing_id}/qr/`}
                          qrSize={qrSize}
                          showActions={showTicketActions}
                          onUnlock={setUnlockTicketId}
                        />
                      </EuiFlexItem>
                    ))}
                  </EuiFlexGrid>
                )}
              </div>
            </EuiPanel>
          </EuiFlexItem>

          <EuiFlexItem grow={1}>
            <EuiPanel hasBorder paddingSize="m">
              <EuiFlexGroup alignItems="center" justifyContent="spaceBetween" gutterSize="s" responsive={false} wrap>
                <EuiFlexItem grow={false}><EuiTitle size="s"><h2>Stato lavorazione</h2></EuiTitle></EuiFlexItem>
                <EuiFlexItem grow={false}><EuiBadge color="hollow">{queuedNow.length} in attesa • {millingNow.length} in molitura</EuiBadge></EuiFlexItem>
              </EuiFlexGroup>
              <EuiSpacer size="m" />

              <EuiTitle size="xs"><h3><EuiHealth color="warning">In molitura</EuiHealth></h3></EuiTitle>
              <EuiSpacer size="s" />
              {millingNow.length === 0 && <EuiText size="s" color="subdued"><p>Nessuna partita in lavorazione</p></EuiText>}
              {millingNow.map((m) => {
                const start = m.started_at ? new Date(m.started_at) : null
                const elapsed = start ? Math.max(0, (now - start) / 60000) : 0
                const pct = avgMilling > 0 ? Math.min(100, (elapsed / avgMilling) * 100) : 0
                const code = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                return (
                  <React.Fragment key={`m-${m.id}`}>
                    <EuiPanel hasBorder paddingSize="s">
                      <EuiTitle size="xxs"><h4>{`#${m.queue_number} - ${displayNameOf(m)}${code}`}</h4></EuiTitle>
                      <EuiSpacer size="xs" />
                      <EuiProgress
                        value={pct}
                        max={100}
                        size="s"
                        color="warning"
                        label={`${m.olives_kg} kg olive`}
                        valueText={start ? `Avviata alle ${formatTime(start)}` : 'Avvio in corso'}
                      />
                    </EuiPanel>
                    <EuiSpacer size="s" />
                  </React.Fragment>
                )
              })}

              <EuiSpacer size="m" />
              <EuiTitle size="xs"><h3><EuiHealth color="success">Pronto</EuiHealth></h3></EuiTitle>
              <EuiSpacer size="s" />
              {readyNow.length === 0 ? (
                <EuiText size="s" color="subdued"><p>Nessun ordine pronto</p></EuiText>
              ) : (
                <EuiListGroup
                  bordered
                  flush
                  size="s"
                  listItems={readyNow.map((m) => ({
                    key: `r-${m.id}`,
                    label: `#${m.queue_number} - ${displayNameOf(m)}${m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''} — ${m.oil_liters > 0 ? `${m.olives_kg} kg • ${m.oil_liters} L` : `${m.olives_kg} kg`}`,
                    iconType: 'checkCircleFill',
                    wrapText: true,
                  }))}
                />
              )}
            </EuiPanel>
          </EuiFlexItem>
        </EuiFlexGroup>
      </EuiPageTemplate.Section>

      {unlockTicketId !== null && (
        <EuiModal onClose={closeUnlock} maxWidth={420}>
          <EuiModalHeader><EuiModalHeaderTitle>Sblocca nome cliente</EuiModalHeaderTitle></EuiModalHeader>
          <EuiModalBody>
            <EuiForm component="form" id="unlock-form" onSubmit={submitUnlock} isInvalid={Boolean(unlockError)} error={unlockError}>
              <EuiFormRow label="Anno di nascita del cliente (AAAA)" isInvalid={Boolean(unlockError)}>
                <EuiFieldNumber autoFocus min={1900} max={new Date().getFullYear()} value={unlockYear} onChange={(e) => { setUnlockYear(e.target.value); setUnlockError('') }} />
              </EuiFormRow>
            </EuiForm>
          </EuiModalBody>
          <EuiModalFooter>
            <EuiButtonEmpty onClick={closeUnlock}>Annulla</EuiButtonEmpty>
            <EuiButton type="submit" form="unlock-form" fill isDisabled={!unlockYear}>Sblocca</EuiButton>
          </EuiModalFooter>
        </EuiModal>
      )}
    </>
  )
}
