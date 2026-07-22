import React, { useEffect, useMemo, useRef, useState } from "react"
import { getApiConfig, getJsonHeaders } from "../config"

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

  const first = maskToken(parts[0])
  const last = maskToken(parts[parts.length - 1])
  return first + ' ' + last
}

const STATUS_LABEL = {
  milling: "In molitura",
  queued:  "In attesa",
  completed: "Pronto",
}
const STATUS_COLOR = {
  milling: { bg: "#fed7aa", text: "#92400e", border: "#f97316" },
  queued:  { bg: "#fef9c3", text: "#713f12", border: "#e0b873" },
  completed: { bg: "#dcfce7", text: "#15803d", border: "#10b981" },
}

function ProgressBar({ pct }) {
  return (
    <div style={{ height: "8px", borderRadius: "999px", backgroundColor: "#ead7b4", overflow: "hidden", margin: "0.45rem 0" }}>
      <div style={{ width: Math.min(100, pct) + '%', height: "100%", background: "linear-gradient(90deg, var(--color-pesca) 0%, var(--color-terracotta) 100%)", transition: "width 0.4s ease" }} />
    </div>
  )
}

export default function PublicQueueViewPage() {
  const config = getApiConfig()
  const DEFAULT_CAROUSEL = {
    carousel_enabled: true,
    max_cards_per_page: 12,
    carousel_seconds: 15,
  }
  const [tickets, setTickets]   = useState([])
  const [insights, setInsights] = useState(null)
  const [branding, setBranding] = useState({ mill_name: 'OilMill', mill_logo_url: '' })
  const [carouselConfig, setCarouselConfig] = useState(DEFAULT_CAROUSEL)
  const [carouselPage, setCarouselPage] = useState(0)
  const [carouselProgress, setCarouselProgress] = useState(0)
  const [readyGrid, setReadyGrid] = useState({ cols: 1, rows: 1, slots: 1, width: 0, height: 0 })
  const [loading, setLoading]   = useState(true)
  const [now, setNow]           = useState(new Date())
  const [lastUpdated, setLastUpdated] = useState(null)
  const readyGridRef = useRef(null)

  const QR_MIN_PX = 156
  const READY_CARD_MIN_WIDTH = 280
  const READY_CARD_MIN_HEIGHT = 198

  const loadQueue = async () => {
    try {
      const [queueRes, insightsRes] = await Promise.all([
        fetch(config.api.base + '/public-queue/', { credentials: "include" }),
        fetch(config.api.base + '/operations/insights/', { credentials: "include" }),
      ])
      if (queueRes.ok) {
        const d = await queueRes.json().catch(() => null)
        setTickets(Array.isArray(d?.queue) ? d.queue : d?.results || [])
        if (d?.branding) {
          setBranding({
            mill_name: d.branding.mill_name || 'OilMill',
            mill_logo_url: d.branding.mill_logo_url || '',
          })
        }
        if (d?.public_queue) {
          setCarouselConfig({
            carousel_enabled: d.public_queue.carousel_enabled !== false,
            max_cards_per_page: Math.max(1, Number(d.public_queue.max_cards_per_page || DEFAULT_CAROUSEL.max_cards_per_page)),
            carousel_seconds: Math.max(1, Number(d.public_queue.carousel_seconds || DEFAULT_CAROUSEL.carousel_seconds)),
          })
        }
      }
      if (insightsRes.ok) { const d = await insightsRes.json(); setInsights(d) }
      setLastUpdated(new Date())
    } catch (e) { console.error(e) } finally { setLoading(false) }
  }

  useEffect(() => {
    loadQueue()
    const interval = setInterval(() => { loadQueue(); setNow(new Date()) }, 30000)
    return () => clearInterval(interval)
  }, [])

  const visible = useMemo(() =>
    tickets.filter((t) => ["queued", "milling", "completed"].includes(t.status))
      .sort((a, b) => a.queue_number - b.queue_number),
    [tickets]
  )

  const predMap = useMemo(() => {
    const m = new Map()
    ;(insights?.predictions || []).forEach((item) => m.set(item.queue_number, item))
    return m
  }, [insights])

  const millingNow  = visible.filter((t) => t.status === "milling")
  const queuedNow   = visible.filter((t) => t.status === "queued")
  const readyNow    = visible.filter((t) => t.status === "completed")
  const densityMode = visible.length > 14 ? 'compact' : visible.length > 8 ? 'balanced' : 'cozy'
  const showTicketActions = visible.length <= 5
  const avgMilling  = insights?.kpis?.avg_milling_minutes || 50
  const nextMinutes = Number(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0)
  const maxCardsPerPage = Math.max(1, Number(carouselConfig.max_cards_per_page || 12))
  const carouselSeconds = Math.max(1, Number(carouselConfig.carousel_seconds || 15))
  const carouselEnabled = Boolean(carouselConfig.carousel_enabled)
  const effectivePageSize = Math.max(1, Math.min(maxCardsPerPage, readyGrid.slots || maxCardsPerPage))
  const readyPagesCount = Math.max(1, Math.ceil(readyNow.length / effectivePageSize))
  const safeCarouselPage = carouselPage % readyPagesCount
  const readyTicketsPage = readyNow.slice(safeCarouselPage * effectivePageSize, (safeCarouselPage + 1) * effectivePageSize)
  const readyLayout = useMemo(() => {
    const cardCount = Math.max(1, readyTicketsPage.length)
    const maxCols = Math.max(1, readyGrid.cols || 1)
    const maxRows = Math.max(1, readyGrid.rows || 1)
    let best = { cols: 1, rows: Math.min(cardCount, maxRows), score: -Infinity }

    for (let cols = 1; cols <= maxCols; cols += 1) {
      const rows = Math.ceil(cardCount / cols)
      if (rows > maxRows) continue
      const usedSlots = cols * rows
      const fillRatio = cardCount / usedSlots
      const cardArea = (readyGrid.width / cols) * (readyGrid.height / rows)
      const score = fillRatio * 100000 + cardArea
      if (score > best.score) {
        best = { cols, rows, score }
      }
    }

    return { cols: best.cols, rows: best.rows }
  }, [readyGrid, readyTicketsPage.length])
  const carouselCountdown = carouselEnabled && readyPagesCount > 1
    ? Math.max(0, Math.ceil((1 - carouselProgress) * carouselSeconds))
    : null

  useEffect(() => {
    setCarouselPage(0)
  }, [readyNow.length, effectivePageSize])

  useEffect(() => {
    const element = readyGridRef.current
    if (!element) return undefined

    const recompute = () => {
      const rect = element.getBoundingClientRect()
      const cols = Math.max(1, Math.floor(rect.width / READY_CARD_MIN_WIDTH))
      const rows = Math.max(1, Math.floor(rect.height / READY_CARD_MIN_HEIGHT))
      setReadyGrid({ cols, rows, slots: cols * rows, width: rect.width, height: rect.height })
    }

    recompute()
    const observer = new ResizeObserver(recompute)
    observer.observe(element)
    window.addEventListener('resize', recompute)

    return () => {
      observer.disconnect()
      window.removeEventListener('resize', recompute)
    }
  }, [loading])

  useEffect(() => {
    if (!carouselEnabled || readyPagesCount <= 1) {
      setCarouselProgress(0)
      return undefined
    }
    let startedAt = Date.now()
    const interval = window.setInterval(() => {
      const elapsedSeconds = (Date.now() - startedAt) / 1000
      const ratio = Math.min(1, elapsedSeconds / carouselSeconds)
      setCarouselProgress(ratio)
      if (ratio >= 1) {
        setCarouselPage((prev) => (prev + 1) % readyPagesCount)
        startedAt = Date.now()
        setCarouselProgress(0)
      }
    }, 200)
    return () => window.clearInterval(interval)
  }, [carouselEnabled, carouselSeconds, readyPagesCount])

  const goToCarouselPage = (direction) => {
    if (readyPagesCount <= 1) return
    setCarouselPage((prev) => (prev + direction + readyPagesCount) % readyPagesCount)
    setCarouselProgress(0)
  }

  useEffect(() => {
    if (readyPagesCount <= 1) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'ArrowLeft') {
        goToCarouselPage(-1)
      }
      if (event.key === 'ArrowRight') {
        goToCarouselPage(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [readyPagesCount])

  const unlockTicket = async (ticketId) => {
    const year = window.prompt('Inserisci l\'anno di nascita del cliente (AAAA) per sbloccare il nome:')
    if (!year) return
    try {
      const config = getApiConfig()
      const res = await fetch(config.api.base + '/public-queue/unlock/', {
        method: 'POST',
        credentials: 'include',
        headers: getJsonHeaders({ includeCsrf: true }),
        body: JSON.stringify({ ticket_id: ticketId, birth_year: Number(year) }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        window.alert(data.detail || 'Anno non corretto')
        return
      }
      const data = await res.json()
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? { ...t, customer: { ...t.customer, full_name: data.unlocked_name } } : t)))
    } catch (e) {
      console.error(e)
      window.alert('Errore durante lo sblocco')
    }
  }

  return (
    <div style={{ width: "100%", margin: "0", padding: "clamp(0.7rem, 1.6vw, 1.3rem)", display: "flex", flexDirection: 'column', gap: "0.95rem", height: '100vh', minHeight: 0, boxSizing: 'border-box', overflow: 'hidden' }}>
      <style>{`
        .press-plate { animation: press 1.2s infinite ease-in-out; transform-origin: center; }
        .olive-drop { animation: drop 1.2s infinite ease-in-out; }
        .can-bounce { animation: bounce 1.6s infinite ease-in-out; transform-origin: center; }
        .checkmark { position: absolute; right: -6px; top: -6px; width: 22px; height: 22px; opacity: 0; transform-origin: center; animation: checkFade 2.2s ease-in-out infinite; }
        .public-dashboard-shell {
          display: grid;
          grid-template-rows: auto auto minmax(0, 1fr);
          gap: 0.95rem;
          min-height: 0;
          height: 100%;
          background:
            linear-gradient(160deg, rgba(255, 255, 255, 0.38), rgba(255, 244, 225, 0.18)),
            radial-gradient(circle at 4% 0%, rgba(169, 90, 24, 0.16), transparent 32%),
            radial-gradient(circle at 98% 18%, rgba(158, 156, 92, 0.18), transparent 30%);
          border: 1px solid var(--border-soft);
          border-radius: 16px;
          padding: clamp(0.75rem, 1.2vw, 1.15rem);
          box-shadow: 0 10px 24px rgba(54, 37, 24, 0.14);
        }
        .public-header {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 0.8rem;
          align-items: center;
        }
        .public-header-brand {
          display: flex;
          align-items: center;
          gap: clamp(0.55rem, 1vw, 0.9rem);
          min-width: 0;
        }
        .public-header-title {
          font-size: clamp(1.45rem, 2.65vw, 2.4rem);
          font-weight: 900;
          color: var(--color-marrone);
          line-height: 1.05;
          margin: 0;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .public-header-subtitle {
          margin-top: 0.15rem;
          color: var(--text-secondary);
          font-size: clamp(0.84rem, 1.3vw, 1.04rem);
          font-weight: 650;
        }
        .public-header-clock {
          display: inline-flex;
          align-items: center;
          gap: 0.55rem;
          border: 1px solid var(--border-soft);
          border-radius: 12px;
          padding: 0.45rem 0.7rem;
          background: rgba(255, 255, 255, 0.75);
          color: var(--text-primary);
          font-weight: 700;
          font-size: clamp(0.78rem, 1.1vw, 0.92rem);
        }
        .public-kpi-grid {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 0.65rem;
        }
        .public-kpi-card {
          background: rgba(255, 250, 240, 0.88);
          border: 1px solid var(--border-soft);
          border-radius: 12px;
          padding: 0.66rem 0.76rem;
          min-height: 4.6rem;
          display: flex;
          flex-direction: column;
          justify-content: center;
        }
        .public-kpi-label {
          font-size: 0.74rem;
          letter-spacing: 0.05em;
          text-transform: uppercase;
          color: var(--text-secondary);
          font-weight: 700;
          margin-bottom: 0.2rem;
        }
        .public-kpi-value {
          font-size: clamp(1.18rem, 2.25vw, 1.74rem);
          font-weight: 850;
          color: var(--color-marrone);
          line-height: 1.1;
        }
        .public-kpi-foot {
          margin-top: 0.16rem;
          font-size: 0.77rem;
          color: var(--text-secondary);
        }
        .public-main-grid {
          display: grid;
          grid-template-columns: minmax(0, 2.15fr) minmax(320px, 0.85fr);
          gap: 0.95rem;
          min-height: 0;
          align-items: stretch;
        }
        .public-main-panel {
          border: 1px solid var(--border-soft);
          border-radius: 12px;
          background: rgba(255, 250, 240, 0.92);
          min-height: 0;
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        .public-main-panel-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.65rem;
          padding: 0.65rem 0.85rem;
          border-bottom: 1px solid var(--border-soft);
          background: linear-gradient(180deg, rgba(242, 225, 195, 0.82) 0%, rgba(255, 250, 240, 0.45) 100%);
        }
        .public-main-title {
          margin: 0;
          font-size: clamp(1.02rem, 1.42vw, 1.35rem);
          font-weight: 850;
          color: var(--color-marrone);
        }
        .public-main-badge {
          border: 1px solid var(--border-soft);
          border-radius: 999px;
          padding: 0.2rem 0.55rem;
          background: #fff;
          color: var(--text-secondary);
          font-size: 0.82rem;
          font-weight: 700;
          white-space: nowrap;
        }
        .public-main-head-right {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          flex-wrap: wrap;
          justify-content: flex-end;
        }
        .public-carousel-btn {
          border: 1px solid var(--border-soft);
          background: #fff;
          color: var(--text-primary);
          border-radius: 999px;
          width: 31px;
          height: 31px;
          cursor: pointer;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
        }
        .public-carousel-btn:disabled {
          cursor: not-allowed;
          opacity: 0.45;
        }
        .public-stage-grid { display: grid; grid-template-columns: 1fr; gap: 0.7rem; padding: 0.65rem; min-height: 0; overflow: hidden; }
        .public-stage-column {
          min-height: 0;
          display: grid;
          grid-template-rows: auto minmax(0, 1fr);
          gap: 0.25rem;
        }
        .public-stage-list-scroll {
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          padding-right: 0.2rem;
        }
        .public-ticket-list {
          flex: 1 1 auto;
          min-height: 0;
          overflow-x: hidden;
          overflow-y: hidden;
          padding: 0.55rem;
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
          gap: 0.62rem;
          align-content: center;
          justify-content: center;
          grid-auto-rows: minmax(0, 1fr);
        }
        .public-milling-strip {
          margin: 0.42rem 0.55rem 0;
          border: 1px solid var(--border-soft);
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.5);
          padding: 0.45rem;
          display: grid;
          gap: 0.35rem;
          flex: 0 0 auto;
        }
        .public-milling-strip-head {
          font-size: 0.8rem;
          font-weight: 800;
          color: var(--color-marrone);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 0.4rem;
        }
        .public-milling-cards {
          display: grid;
          grid-auto-flow: column;
          grid-auto-columns: minmax(220px, 1fr);
          gap: 0.45rem;
          overflow-x: auto;
          overflow-y: hidden;
          padding-bottom: 0.12rem;
        }
        .public-milling-card {
          border: 1px solid #fcd9bc;
          border-radius: 9px;
          background: #fff8eb;
          padding: 0.42rem 0.5rem;
          min-height: 66px;
          display: grid;
          gap: 0.14rem;
          align-content: start;
        }
        .public-milling-card-title {
          font-size: 0.86rem;
          font-weight: 800;
          color: var(--color-marrone);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .public-milling-card-meta {
          font-size: 0.76rem;
          color: var(--text-secondary);
        }
        .public-milling-card-eta {
          font-size: 0.78rem;
          font-weight: 700;
          color: var(--color-terracotta);
        }
        .public-ticket-card {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          grid-template-areas:
            "main qr"
            "meta qr";
          grid-template-rows: minmax(0, 1fr) auto;
          gap: 0.38rem 0.82rem;
          align-items: stretch;
          min-height: 0;
          height: 100%;
        }
        .public-ticket-main {
          grid-area: main;
          display: grid;
          gap: 0.28rem;
          align-content: start;
          min-width: 0;
        }
        .public-ticket-topline {
          display: flex;
          align-items: baseline;
          gap: 0.5rem;
          flex-wrap: wrap;
        }
        .public-ticket-queue {
          font-size: 1.78rem;
          font-weight: 850;
          color: var(--color-marrone);
          line-height: 1;
        }
        .public-ticket-status-pill {
          border-radius: 999px;
          padding: 0.25rem 0.74rem;
          font-weight: 800;
          font-size: 0.82rem;
          display: inline-flex;
          width: fit-content;
        }
        .public-ticket-name {
          font-weight: 780;
          font-size: 1.03rem;
          color: var(--color-marrone);
          line-height: 1.15;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .public-ticket-code {
          font-size: 0.82rem;
          color: var(--text-secondary);
        }
        .public-ticket-weight {
          font-size: 1.14rem;
          color: var(--text-primary);
          font-weight: 820;
          line-height: 1.1;
        }
        .public-ticket-meta {
          grid-area: meta;
          align-self: end;
        }
        .public-ticket-meta:empty {
          display: none;
        }
        .public-ticket-actions { margin-top: 0.4rem; display: flex; gap: 0.5rem; flex-wrap: wrap; }
        .public-qr-wrap {
          grid-area: qr;
          text-align: center;
          align-self: stretch;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 0;
          min-width: ${QR_MIN_PX + 4}px;
        }
        .public-qr-img {
          width: ${QR_MIN_PX}px;
          height: ${QR_MIN_PX}px;
          border-radius: 10px;
          border: 1px solid var(--border-soft);
          background-color: #fff;
          box-shadow: 0 6px 14px rgba(54, 37, 24, 0.12);
        }
        .public-qr-placeholder {
          width: ${QR_MIN_PX}px;
          height: ${QR_MIN_PX}px;
          border-radius: 10px;
          border: 1px dashed var(--border-soft);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 0.78rem;
          color: var(--text-secondary);
          background: rgba(255, 255, 255, 0.65);
        }
        .public-carousel-progress {
          margin: 0.35rem 0.85rem 0;
          height: 9px;
          border-radius: 999px;
          background: #ead7b4;
          border: 1px solid var(--border-soft);
          overflow: hidden;
        }
        .public-carousel-progress-bar {
          height: 100%;
          background: linear-gradient(90deg, #10b981 0%, #f59e0b 48%, #f97316 100%);
          transition: width 0.2s linear;
        }
        .public-dashboard-shell.cozy .public-ticket-list {
          grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
        }
        .public-dashboard-shell.balanced .public-ticket-list,
        .public-dashboard-shell.compact .public-ticket-list {
          grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
        }
        .public-dashboard-shell.balanced .public-kpi-card {
          min-height: 3.85rem;
          padding: 0.5rem 0.58rem;
        }
        .public-dashboard-shell.balanced .public-kpi-value {
          font-size: clamp(1rem, 1.7vw, 1.35rem);
        }
        .public-dashboard-shell.balanced .public-header-title {
          font-size: clamp(1.2rem, 2.1vw, 1.8rem);
        }
        .public-dashboard-shell.balanced .public-ticket-card {
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 0.4rem 0.5rem;
          padding: 0.56rem 0.62rem !important;
        }
        .public-dashboard-shell.balanced .public-qr-img,
        .public-dashboard-shell.balanced .public-qr-placeholder {
          width: clamp(132px, 10.2vw, 156px);
          height: clamp(132px, 10.2vw, 156px);
        }
        .public-dashboard-shell.balanced .public-main-panel-head {
          padding: 0.5rem 0.65rem;
        }
        .public-dashboard-shell.balanced .public-main-title {
          font-size: clamp(0.86rem, 1.15vw, 1.02rem);
        }
        .public-dashboard-shell.balanced .public-main-badge {
          font-size: 0.69rem;
          padding: 0.14rem 0.43rem;
        }
        .public-dashboard-shell.compact {
          gap: 0.6rem;
          padding: 0.65rem;
        }
        .public-dashboard-shell.compact .public-header-title {
          font-size: clamp(1.02rem, 1.72vw, 1.42rem);
        }
        .public-dashboard-shell.compact .public-header-subtitle,
        .public-dashboard-shell.compact .public-header-clock {
          font-size: 0.72rem;
        }
        .public-dashboard-shell.compact .public-kpi-grid {
          gap: 0.45rem;
        }
        .public-dashboard-shell.compact .public-kpi-card {
          min-height: 3.32rem;
          padding: 0.38rem 0.48rem;
        }
        .public-dashboard-shell.compact .public-kpi-label {
          font-size: 0.62rem;
          margin-bottom: 0.08rem;
        }
        .public-dashboard-shell.compact .public-kpi-value {
          font-size: clamp(0.88rem, 1.3vw, 1.1rem);
        }
        .public-dashboard-shell.compact .public-kpi-foot {
          font-size: 0.61rem;
        }
        .public-dashboard-shell.compact .public-main-grid {
          gap: 0.55rem;
          grid-template-columns: minmax(0, 1.95fr) minmax(0, 1fr);
        }
        .public-dashboard-shell.compact .public-main-panel-head {
          padding: 0.42rem 0.55rem;
        }
        .public-dashboard-shell.compact .public-main-title {
          font-size: clamp(0.78rem, 0.92vw, 0.92rem);
        }
        .public-dashboard-shell.compact .public-main-badge {
          font-size: 0.62rem;
          padding: 0.1rem 0.36rem;
        }
        .public-dashboard-shell.compact .public-ticket-list {
          grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
          gap: 0.4rem;
          padding: 0.45rem;
        }
        .public-dashboard-shell.compact .public-ticket-card {
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 0.28rem 0.38rem;
          padding: 0.4rem 0.48rem !important;
          border-radius: 10px;
        }
        .public-dashboard-shell.compact .public-ticket-main {
          gap: 0.24rem;
        }
        .public-dashboard-shell.compact .public-ticket-queue {
          font-size: 1.52rem;
        }
        .public-dashboard-shell.compact .public-ticket-name {
          font-size: 0.9rem;
        }
        .public-dashboard-shell.compact .public-ticket-code {
          font-size: 0.72rem;
        }
        .public-dashboard-shell.compact .public-ticket-weight {
          font-size: 0.94rem;
        }
        .public-dashboard-shell.compact .public-ticket-meta {
          text-align: right !important;
          margin-top: 0;
        }
        .public-dashboard-shell.compact .public-qr-img,
        .public-dashboard-shell.compact .public-qr-placeholder {
          width: ${Math.round(QR_MIN_PX * 0.9)}px;
          height: ${Math.round(QR_MIN_PX * 0.9)}px;
          border-radius: 7px;
        }
        .public-dashboard-shell.compact .public-stage-grid {
          gap: 0.48rem;
          padding: 0.46rem;
        }
        .public-dashboard-shell.compact .public-milling-strip {
          margin: 0.35rem 0.45rem 0;
          padding: 0.34rem;
          gap: 0.3rem;
        }
        .public-dashboard-shell.compact .public-milling-strip-head {
          font-size: 0.7rem;
        }
        .public-dashboard-shell.compact .public-milling-cards {
          grid-auto-columns: minmax(180px, 1fr);
          gap: 0.34rem;
        }
        .public-dashboard-shell.compact .public-milling-card {
          min-height: 56px;
          padding: 0.3rem 0.38rem;
        }
        .public-dashboard-shell.compact .public-milling-card-title {
          font-size: 0.74rem;
        }
        .public-dashboard-shell.compact .public-milling-card-meta,
        .public-dashboard-shell.compact .public-milling-card-eta {
          font-size: 0.66rem;
        }
        .public-dashboard-shell.compact .public-stage-grid > div > div:first-child > div {
          font-size: 0.75rem !important;
        }
        .public-dashboard-shell.compact .public-stage-grid > div > div:nth-child(2) {
          gap: 0.38rem !important;
        }
        .public-dashboard-shell.compact .public-stage-grid > div > div:nth-child(2) > div {
          padding: 0.5rem !important;
        }
        @keyframes press { 0%{ transform: translateY(-6px) } 50%{ transform: translateY(0) } 100%{ transform: translateY(-6px) } }
        @keyframes drop { 0%{ opacity: 0; transform: translateY(-6px) } 40%{ opacity: 1 } 100%{ opacity: 1; transform: translateY(10px) } }
        @keyframes bounce { 0%{ transform: translateY(0) } 50%{ transform: translateY(-6px) } 100%{ transform: translateY(0) } }
        @keyframes checkFade { 0% { opacity: 0; transform: scale(0.6) } 30% { opacity: 1; transform: scale(1.05) } 70% { opacity: 1; transform: scale(1) } 100% { opacity: 0 } }
        @media (max-width: 1380px) {
          .public-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
          .public-main-grid { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
        }
        @media (max-width: 1080px) {
          .public-dashboard-shell { border-radius: 12px; }
          .public-header { grid-template-columns: 1fr; }
          .public-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .public-main-grid { grid-template-columns: 1fr; }
          .public-stage-grid { grid-template-columns: 1fr 1fr; }
        }
        @media (max-width: 720px) {
          .public-kpi-grid { grid-template-columns: 1fr; }
          .public-stage-grid { grid-template-columns: 1fr; }
          .public-ticket-list,
          .public-dashboard-shell.balanced .public-ticket-list,
          .public-dashboard-shell.compact .public-ticket-list { grid-template-columns: 1fr; }
          .public-ticket-card,
          .public-dashboard-shell.balanced .public-ticket-card,
          .public-dashboard-shell.compact .public-ticket-card { grid-template-columns: 1fr; }
          .public-ticket-card .public-ticket-number,
          .public-ticket-card .public-ticket-meta,
          .public-qr-wrap { text-align: left !important; align-items: flex-start; }
          .public-qr-img,
          .public-qr-placeholder { width: 132px; height: 132px; }
        }
      `}</style>
      <div className={`public-dashboard-shell ${densityMode}`}>
        <div className='public-header'>
          <div className='public-header-brand'>
            {branding.mill_logo_url ? (
              <img src={branding.mill_logo_url} alt={branding.mill_name} style={{ width: '62px', height: '62px', borderRadius: '12px', objectFit: 'cover', border: '1px solid var(--border-soft)', backgroundColor: '#fff', flexShrink: 0 }} />
            ) : (
              <div style={{ width: '62px', height: '62px', borderRadius: '12px', border: '1px solid var(--border-soft)', background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 900, color: 'var(--color-terracotta)', flexShrink: 0 }}>OM</div>
            )}
            <div style={{ minWidth: 0 }}>
              <h1 className='public-header-title'>{branding.mill_name || 'OilMill'}</h1>
              <div className='public-header-subtitle'>Dashboard pubblica in tempo reale</div>
            </div>
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
            <div className='public-header-clock'>
              <span>{now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span style={{ opacity: 0.6 }}>•</span>
              <span>{now.toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: 'short' })}</span>
            </div>
            <button
              type='button'
              onClick={() => { setLoading(true); loadQueue() }}
              disabled={loading}
              style={{ backgroundColor: 'var(--surface-bg)', color: 'var(--text-primary)', padding: '0.55rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-soft)', cursor: loading ? 'wait' : 'pointer', fontWeight: 700 }}
            >
              Aggiorna
            </button>
          </div>
        </div>

        <div className='public-kpi-grid'>
          <div className='public-kpi-card'>
            <div className='public-kpi-label'>Ticket totali</div>
            <div className='public-kpi-value'>{visible.length}</div>
            <div className='public-kpi-foot'>In monitoraggio</div>
          </div>
          <div className='public-kpi-card'>
            <div className='public-kpi-label'>In attesa</div>
            <div className='public-kpi-value'>{queuedNow.length}</div>
            <div className='public-kpi-foot'>Coda attiva</div>
          </div>
          <div className='public-kpi-card'>
            <div className='public-kpi-label'>In molitura</div>
            <div className='public-kpi-value'>{millingNow.length}</div>
            <div className='public-kpi-foot'>Linea in lavorazione</div>
          </div>
          <div className='public-kpi-card'>
            <div className='public-kpi-label'>Pronti al ritiro</div>
            <div className='public-kpi-value'>{readyNow.length}</div>
            <div className='public-kpi-foot'>Confezione completata</div>
          </div>
          <div className='public-kpi-card'>
            <div className='public-kpi-label'>Prossimo avvio</div>
            <div className='public-kpi-value'>{nextMinutes > 0 ? `${nextMinutes.toFixed(0)} min` : '--'}</div>
            <div className='public-kpi-foot'>{nextMinutes > 0 ? 'Stima in tempo reale' : 'Nessuna coda'} </div>
          </div>
        </div>

        <div className='public-main-grid'>
          <section className='public-main-panel'>
            <div className='public-main-panel-head'>
              <h2 className='public-main-title'>Pronti al ritiro</h2>
              <div className='public-main-head-right'>
                <button
                  type='button'
                  className='public-carousel-btn'
                  onClick={() => goToCarouselPage(-1)}
                  disabled={readyPagesCount <= 1}
                  aria-label='Pagina precedente'
                  title='Pagina precedente'
                >
                  ‹
                </button>
                <button
                  type='button'
                  className='public-carousel-btn'
                  onClick={() => goToCarouselPage(1)}
                  disabled={readyPagesCount <= 1}
                  aria-label='Pagina successiva'
                  title='Pagina successiva'
                >
                  ›
                </button>
                <span className='public-main-badge'>
                  Pagina {readyNow.length > 0 ? safeCarouselPage + 1 : 1}/{readyPagesCount}
                  {carouselEnabled && readyPagesCount > 1 ? ` • cambio tra ${carouselCountdown}s` : ''}
                </span>
              </div>
            </div>

            <div style={{ padding: '0.35rem 0.85rem 0', color: 'var(--text-secondary)', fontSize: '0.76rem', fontWeight: 700 }}>
              {carouselEnabled && readyPagesCount > 1
                ? 'La schermata ruota automaticamente: usa anche i pulsanti o le frecce tastiera per avanzare manualmente.'
                : `Ultimo aggiornamento: ${lastUpdated ? lastUpdated.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--:--:--'}`}
            </div>
            {carouselEnabled && readyPagesCount > 1 && (
              <div className='public-carousel-progress' aria-label='Avanzamento rotazione pagina'>
                <div className='public-carousel-progress-bar' style={{ width: `${Math.max(3, carouselProgress * 100)}%` }} />
              </div>
            )}

            <div className='public-milling-strip'>
              <div className='public-milling-strip-head'>
                <span>In molitura ora</span>
                <span>{millingNow.length} in lavorazione</span>
              </div>
              <div className='public-milling-cards'>
                {millingNow.length === 0 && (
                  <div className='public-milling-card'>
                    <div className='public-milling-card-title'>Nessuna molitura attiva</div>
                    <div className='public-milling-card-meta'>La linea e libera in questo momento.</div>
                  </div>
                )}
                {millingNow.map((m) => {
                  const pred = predMap.get(m.queue_number)
                  const endAt = pred?.estimated_end_at ? new Date(pred.estimated_end_at) : null
                  const remainingMin = endAt ? Math.max(0, Math.ceil((endAt.getTime() - now.getTime()) / 60000)) : null
                  const displayName = m.customer?.full_name || m.customer?.masked || maskCustomerName(m.customer)
                  return (
                    <div key={`mm-${m.id}`} className='public-milling-card'>
                      <div className='public-milling-card-title'>#{m.queue_number} • {displayName}</div>
                      <div className='public-milling-card-meta'>{m.olives_kg} kg olive</div>
                      <div className='public-milling-card-eta'>
                        {endAt
                          ? `Fine stimata ${endAt.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} (${remainingMin} min)`
                          : 'Fine stimata in aggiornamento'}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <div
              ref={readyGridRef}
              className='public-ticket-list'
              style={{
                gridTemplateColumns: `repeat(${readyLayout.cols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${readyLayout.rows}, minmax(0, 1fr))`,
              }}
            >
              {loading && (
                <div style={{ textAlign: 'center', paddingTop: '2rem' }}>Caricamento...</div>
              )}
              {!loading && readyNow.length === 0 && (
                <div style={{ textAlign: 'center', padding: '2.5rem', backgroundColor: 'var(--surface-panel)', borderRadius: '16px', border: '1px solid var(--border-soft)', color: 'var(--text-secondary)', fontSize: '1.1rem' }}>
                  Nessun ordine pronto al ritiro al momento.
                </div>
              )}
              {!loading && readyNow.length > 0 && readyTicketsPage.map((ticket, idx) => {
                const pred = predMap.get(ticket.queue_number)
                const sc = STATUS_COLOR[ticket.status] || STATUS_COLOR.queued
                const startAt = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
                const endAt = pred?.estimated_end_at ? new Date(pred.estimated_end_at) : null
                const displayName = ticket.customer?.full_name || ticket.customer?.masked || maskCustomerName(ticket.customer)
                const displayCode = ticket.customer?.customer_number || ''
                return (
                  <div key={ticket.id} className='public-ticket-card' style={{
                    backgroundColor: 'var(--surface-panel)',
                    border: '1.5px solid ' + sc.border,
                    borderRadius: '14px',
                    padding: '0.82rem 0.95rem',
                  }}>
                    <div className='public-ticket-main'>
                      <div className='public-ticket-topline'>
                        <div className='public-ticket-queue'>#{ticket.queue_number}</div>
                        <span className='public-ticket-status-pill' style={{ backgroundColor: sc.bg, color: sc.text }}>
                          {STATUS_LABEL[ticket.status] || ticket.status}
                        </span>
                      </div>
                      <div className='public-ticket-name'>{displayName}</div>
                      {displayCode && <div className='public-ticket-code'>Codice cliente: {displayCode}</div>}
                      <div className='public-ticket-weight'>{ticket.olives_kg} kg olive</div>
                      {ticket.status === 'queued' && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                          Posizione in coda: {idx + 1}
                        </div>
                      )}
                      {showTicketActions && (
                        <div className='public-ticket-actions'>
                          <button type='button' onClick={() => unlockTicket(ticket.id)} style={{ marginRight: '0.5rem', padding: '0.35rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff' }}>Sblocca nome</button>
                          <button type='button' onClick={() => { const url = window.location.origin + '/public/unlock?ticket_id=' + ticket.id; navigator.clipboard?.writeText(url); alert('Link copiato negli appunti'); }} style={{ padding: '0.35rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff' }}>Copia link</button>
                          <button type='button' onClick={() => { const url = window.location.origin + '/public/unlock?ticket_id=' + ticket.id; window.open(url, '_blank') }} style={{ marginLeft: '0.5rem', padding: '0.35rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff' }}>Apri sblocco</button>
                        </div>
                      )}
                    </div>
                    <div className='public-ticket-meta' style={{ textAlign: 'right' }}>
                      {startAt && (
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          {ticket.status === 'queued' ? 'Inizio stimato:' : 'Fine prevista:'}
                        </div>
                      )}
                      {(ticket.status === 'queued' ? startAt : endAt) && (
                        <div style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--color-terracotta)' }}>
                          {(ticket.status === 'queued' ? startAt : endAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      )}
                    </div>
                    <div className='public-qr-wrap'>
                      {ticket.weighing_id ? (
                        <img className='public-qr-img' src={`${config.api.base}/public-weighings/${ticket.weighing_id}/qr/`} alt={`QR ticket ${ticket.queue_number}`} />
                      ) : (
                        <div className='public-qr-placeholder'>QR</div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className='public-main-panel'>
            <div className='public-main-panel-head'>
              <h2 className='public-main-title'>Stato lavorazione</h2>
              <span className='public-main-badge'>{queuedNow.length} in attesa • {millingNow.length} in molitura</span>
            </div>

            <div className='public-stage-grid'>
              <div className='public-stage-column'>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
                  <svg width='36' height='36' viewBox='0 0 24 24' fill='none' xmlns='http://www.w3.org/2000/svg' className='press-plate'>
                    <rect x='3' y='3' width='18' height='6' rx='1.5' fill='#f97316' />
                    <rect x='7' y='10' width='10' height='2' rx='1' fill='#a16207' />
                    <circle cx='12' cy='17' r='3' fill='#10b981' />
                    <g className='olive-drop' fill='#065f46'>
                      <path d='M12 13c.8 0 1.5.7 1.5 1.5S12.8 16 12 16s-1.5-.7-1.5-1.5S11.2 13 12 13z' />
                    </g>
                  </svg>
                  <div style={{ fontSize: '0.9rem', fontWeight: 820 }}>In molitura</div>
                </div>
                <div style={{ display: 'grid', gap: '0.62rem' }}>
                  {millingNow.length === 0 && (
                    <div style={{ backgroundColor: '#fff8eb', border: '1px dashed #fcd9bc', borderRadius: '10px', padding: '0.8rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nessuna partita in lavorazione</div>
                  )}
                  {millingNow.map((m) => {
                    const pred = predMap.get(m.queue_number)
                    const start = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
                    const elapsed = start ? Math.max(0, (now - start) / 60000) : 0
                    const pct = avgMilling > 0 ? Math.min(100, (elapsed / avgMilling) * 100) : 0
                    const displayName = m.customer?.full_name || m.customer?.masked || maskCustomerName(m.customer)
                    const displayCode = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                    return (
                      <div key={`m-${m.id}`} style={{ backgroundColor: '#fff8eb', border: '1px solid #fcd9bc', borderRadius: '10px', padding: '0.72rem' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>#{m.queue_number} - {displayName}{displayCode}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{m.olives_kg} kg</div>
                        <ProgressBar pct={pct} />
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className='public-stage-column'>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
                  <div style={{ fontSize: '0.9rem', fontWeight: 820 }}>Pronto</div>
                  <div style={{ position: 'relative', width: 36, height: 36 }}>
                    <svg width='36' height='36' viewBox='0 0 24 24' fill='none' xmlns='http://www.w3.org/2000/svg' className='can-bounce'>
                      <rect x='4' y='6' width='12' height='12' rx='1.5' fill='#10b981' />
                      <rect x='16' y='8' width='3' height='6' rx='0.5' fill='#065f46' />
                      <circle cx='7.5' cy='9.5' r='1.2' fill='#ecfdf5' />
                    </svg>
                    <svg className='checkmark' viewBox='0 0 24 24' xmlns='http://www.w3.org/2000/svg' aria-hidden='true'>
                      <circle cx='12' cy='12' r='10' fill='#10b981' />
                      <path d='M7 13l3 3 7-7' stroke='#ecfdf5' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' fill='none' />
                    </svg>
                  </div>
                </div>
                <div className='public-stage-list-scroll'>
                  <div style={{ display: 'grid', gap: '0.62rem' }}>
                  {readyNow.length === 0 && (
                    <div style={{ backgroundColor: '#ecfdf5', border: '1px dashed #bbf7d0', borderRadius: '10px', padding: '0.8rem', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Nessun ordine pronto</div>
                  )}
                  {readyNow.map((m) => {
                    const displayName = m.customer?.full_name || m.customer?.masked || maskCustomerName(m.customer)
                    const displayCode = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                    return (
                      <div key={`r-${m.id}`} style={{ backgroundColor: '#ecfdf5', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '0.72rem' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.93rem' }}>#{m.queue_number} - {displayName}{displayCode}</div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{m.olives_kg} kg</div>
                      </div>
                    )
                  })}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
