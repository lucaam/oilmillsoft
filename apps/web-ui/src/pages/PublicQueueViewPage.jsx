import React, { useEffect, useMemo, useState } from "react"
import { getApiConfig, getJsonHeaders } from "../config"

function toQrDataUrl(value) {
  if (!value) return ''
  return `https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=1&data=${encodeURIComponent(value)}`
}

function maskCustomerName(customer) {
  const raw = customer?.full_name || customer?.customer_number || 'Cliente'
  const parts = raw.split(' ').filter(Boolean)
  if (parts.length === 0) return 'Cliente'
  const visible = (s, n = 3) => (s ? s.slice(0, Math.min(n, s.length)) : '')
  if (parts.length === 1) {
    const v = visible(parts[0], 3)
    return v + '***'
  }
  const first = visible(parts[0], 3)
  const last = visible(parts[parts.length - 1], 3)
  return first + '*** ' + last + '***'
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
  const [tickets, setTickets]   = useState([])
  const [insights, setInsights] = useState(null)
  const [branding, setBranding] = useState({ mill_name: 'OilMill', mill_logo_url: '' })
  const [qrMap, setQrMap] = useState({})
  const [loading, setLoading]   = useState(true)
  const [now, setNow]           = useState(new Date())
  const [lastUpdated, setLastUpdated] = useState(null)

  const loadQueue = async () => {
    try {
      const config = getApiConfig()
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

  useEffect(() => {
    let cancelled = false
    const loadQr = async () => {
      const nextEntries = await Promise.all(
        visible.map(async (ticket) => {
          const url = ticket.public_weighing_url || ticket.public_unlock_url || `${window.location.origin}/public/unlock?ticket_id=${ticket.id}`
          const qr = toQrDataUrl(url)
          return [ticket.id, qr]
        })
      )
      if (!cancelled) {
        setQrMap(Object.fromEntries(nextEntries))
      }
    }
    if (visible.length > 0) {
      loadQr()
    } else {
      setQrMap({})
    }
    return () => {
      cancelled = true
    }
  }, [visible])

  const millingNow  = visible.filter((t) => t.status === "milling")
  const readyNow    = visible.filter((t) => t.status === "completed")
  const avgMilling  = insights?.kpis?.avg_milling_minutes || 50
  const nextMinutes = Number(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0)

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
    <div style={{ maxWidth: "1320px", margin: "0 auto", padding: "1.5rem 1rem", display: "flex", flexDirection: 'column', gap: "1.2rem", height: '100vh', minHeight: 0, boxSizing: 'border-box' }}>
      <style>{`
        .press-plate { animation: press 1.2s infinite ease-in-out; transform-origin: center; }
        .olive-drop { animation: drop 1.2s infinite ease-in-out; }
        .can-bounce { animation: bounce 1.6s infinite ease-in-out; transform-origin: center; }
        .checkmark { position: absolute; right: -6px; top: -6px; width: 22px; height: 22px; opacity: 0; transform-origin: center; animation: checkFade 2.2s ease-in-out infinite; }
        .public-stage-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
        .public-ticket-card { display: grid; grid-template-columns: 4.2rem minmax(0, 1fr) auto auto; gap: 0.75rem 1rem; align-items: center; }
        .public-ticket-actions { margin-top: 0.4rem; display: flex; gap: 0.5rem; flex-wrap: wrap; }
        @keyframes press { 0%{ transform: translateY(-6px) } 50%{ transform: translateY(0) } 100%{ transform: translateY(-6px) } }
        @keyframes drop { 0%{ opacity: 0; transform: translateY(-6px) } 40%{ opacity: 1 } 100%{ opacity: 1; transform: translateY(10px) } }
        @keyframes bounce { 0%{ transform: translateY(0) } 50%{ transform: translateY(-6px) } 100%{ transform: translateY(0) } }
        @keyframes checkFade { 0% { opacity: 0; transform: scale(0.6) } 30% { opacity: 1; transform: scale(1.05) } 70% { opacity: 1; transform: scale(1) } 100% { opacity: 0 } }
        @media (max-width: 720px) {
          .public-stage-grid { grid-template-columns: 1fr; }
          .public-ticket-card { grid-template-columns: 1fr; }
          .public-ticket-card .public-ticket-number,
          .public-ticket-card .public-ticket-meta { text-align: left !important; }
        }
      `}</style>
      <div style={{ textAlign: "center" }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.8rem', marginBottom: '0.2rem' }}>
          {branding.mill_logo_url ? (
            <img src={branding.mill_logo_url} alt={branding.mill_name} style={{ width: '52px', height: '52px', borderRadius: '10px', objectFit: 'cover', border: '1px solid var(--border-soft)', backgroundColor: '#fff' }} />
          ) : null}
          <h1 style={{ fontSize: "2.25rem", fontWeight: 900, color: "var(--color-marrone)", marginBottom: "0.25rem" }}>{branding.mill_name || 'OilMill'}</h1>
        </div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>Avanzamento molitura</h2>
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "0.8rem", flexWrap: "wrap" }}>
          <p style={{ color: "var(--text-secondary)", fontSize: "0.95rem", margin: 0 }}>
            Ultimo aggiornamento: {lastUpdated ? lastUpdated.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : '---'}
          </p>
          <button type="button" onClick={() => { setLoading(true); loadQueue() }} disabled={loading}
            style={{ backgroundColor: "var(--surface-bg)", color: "var(--text-primary)", padding: "0.55rem 0.85rem", borderRadius: "8px", border: "1px solid var(--border-soft)", cursor: loading ? 'wait' : 'pointer' }}>
            Aggiorna
          </button>
        </div>
      </div>

      {( (millingNow && millingNow.length > 0) || (readyNow && readyNow.length > 0) ) && (
        <div className='public-stage-grid'>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
              <svg width='36' height='36' viewBox='0 0 24 24' fill='none' xmlns='http://www.w3.org/2000/svg' className='press-plate'>
                <rect x='3' y='3' width='18' height='6' rx='1.5' fill='#f97316' />
                <rect x='7' y='10' width='10' height='2' rx='1' fill='#a16207' />
                <circle cx='12' cy='17' r='3' fill='#10b981' />
                <g className='olive-drop' fill='#065f46'>
                  <path d='M12 13c.8 0 1.5.7 1.5 1.5S12.8 16 12 16s-1.5-.7-1.5-1.5S11.2 13 12 13z' />
                </g>
              </svg>
              <div style={{ fontSize: '0.9rem', fontWeight: 800 }}>In molitura</div>
            </div>
            <div style={{ display: 'grid', gap: '0.75rem' }}>
              {millingNow.map((m) => {
                const pred  = predMap.get(m.queue_number)
                const start = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
                const elapsed  = start ? Math.max(0, (now - start) / 60000) : 0
                const pct      = avgMilling > 0 ? Math.min(100, (elapsed / avgMilling) * 100) : 0
                const displayName = m.customer?.full_name || m.customer?.masked || maskCustomerName(m.customer)
                const displayCode = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                return (
                  <div key={`m-${m.id}`} style={{ backgroundColor: '#fff8eb', border: '1px solid #fcd9bc', borderRadius: '12px', padding: '0.9rem' }}>
                    <div style={{ fontWeight: 800, fontSize: '1rem' }}>#{m.queue_number} — {displayName}{displayCode}</div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{m.olives_kg} kg</div>
                    <ProgressBar pct={pct} />
                  </div>
                )
              })}
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem', justifyContent: 'flex-end' }}>
              <div style={{ fontSize: '0.9rem', fontWeight: 800 }}>Pronto</div>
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
            <div style={{ display: 'grid', gap: '0.75rem' }}>
              {readyNow.map((m) => {
                const displayName = m.customer?.full_name || m.customer?.masked || maskCustomerName(m.customer)
                const displayCode = m.customer?.customer_number ? ` • ${m.customer.customer_number}` : ''
                return (
                  <div key={`r-${m.id}`} style={{ backgroundColor: '#ecfdf5', border: '1px solid #bbf7d0', borderRadius: '12px', padding: '0.9rem' }}>
                    <div style={{ fontWeight: 800, fontSize: '1rem' }}>#{m.queue_number} — {displayName}{displayCode}</div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{m.olives_kg} kg</div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <div style={{ backgroundColor: "var(--surface-panel)", border: "1px solid var(--border-soft)", borderRadius: "12px", padding: "0.85rem 1rem" }}>
        <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>
          {nextMinutes > 0
            ? 'Prossimo avvio molitura stimato tra ' + nextMinutes.toFixed(0) + ' minuti'
            : "Nessun ticket in coda"}
        </div>
        {visible.length > 0 && (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
            {visible.filter((t) => t.status === 'queued').length} in attesa • {millingNow.length} in molitura
          </div>
        )}
      </div>

      <div style={{ flex: '1 1 0', minHeight: 0, overflow: 'auto' }}>
        {loading && (
          <div style={{ textAlign: "center", paddingTop: "2rem" }}>Caricamento...</div>
        )}
        {!loading && visible.length === 0 && (
          <div style={{ textAlign: "center", padding: "2.5rem", backgroundColor: "var(--surface-panel)", borderRadius: "16px", border: "1px solid var(--border-soft)", color: "var(--text-secondary)", fontSize: "1.1rem" }}>
            Nessun cliente in coda al momento.
          </div>
        )}
        {!loading && visible.length > 0 && (
          <div style={{ display: "grid", gap: "0.85rem" }}>
            {visible.map((ticket, idx) => {
              const pred    = predMap.get(ticket.queue_number)
              const sc      = STATUS_COLOR[ticket.status] || STATUS_COLOR.queued
              const startAt = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
              const endAt   = pred?.estimated_end_at   ? new Date(pred.estimated_end_at)   : null
              const displayName = ticket.customer?.full_name || ticket.customer?.masked || maskCustomerName(ticket.customer)
              const displayCode = ticket.customer?.customer_number || ''
              return (
                <div key={ticket.id} className='public-ticket-card' style={{
                  backgroundColor: "var(--surface-panel)",
                  border: '1.5px solid ' + sc.border,
                  borderRadius: "14px",
                  padding: "1rem 1.25rem",
                }}>
                  <div className='public-ticket-number' style={{ textAlign: "center" }}>
                    <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--color-marrone)", lineHeight: 1 }}>{ticket.queue_number}</div>
                    <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>N. coda</div>
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "1.05rem", color: "var(--color-marrone)" }}>{displayName}</div>
                    {displayCode && <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '0.05rem' }}>Codice cliente: {displayCode}</div>}
                    <div style={{ fontSize: "1.12rem", color: "var(--text-primary)", fontWeight: 800 }}>{ticket.olives_kg} kg olive</div>
                    {ticket.status === "queued" && (
                      <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                        Posizione in coda: {idx + 1}
                      </div>
                    )}
                    <div className='public-ticket-actions'>
                      <button type="button" onClick={() => unlockTicket(ticket.id)} style={{ marginRight: '0.5rem', padding: '0.35rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff' }}>Sblocca nome</button>
                      <button type="button" onClick={() => { const url = window.location.origin + '/public/unlock?ticket_id=' + ticket.id; navigator.clipboard?.writeText(url); alert('Link copiato negli appunti'); }} style={{ padding: '0.35rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff' }}>Copia link</button>
                      <button type="button" onClick={() => { const url = window.location.origin + '/public/unlock?ticket_id=' + ticket.id; window.open(url, '_blank') }} style={{ marginLeft: '0.5rem', padding: '0.35rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-soft)', background: '#fff' }}>Apri sblocco</button>
                    </div>
                  </div>
                  <div className='public-ticket-meta' style={{ textAlign: "right" }}>
                    <span style={{ backgroundColor: sc.bg, color: sc.text, borderRadius: "999px", padding: "0.25rem 0.75rem", fontWeight: 700, fontSize: "0.82rem", display: "block", marginBottom: "0.4rem" }}>
                      {STATUS_LABEL[ticket.status] || ticket.status}
                    </span>
                    {startAt && (
                      <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
                        {ticket.status === "queued" ? "Inizio stimato:" : "Fine prevista:"}
                      </div>
                    )}
                    {(ticket.status === "queued" ? startAt : endAt) && (
                      <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--color-terracotta)" }}>
                        {(ticket.status === "queued" ? startAt : endAt).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    {qrMap[ticket.id] ? (
                      <img src={qrMap[ticket.id]} alt={`QR ticket ${ticket.queue_number}`} style={{ width: '82px', height: '82px', borderRadius: '8px', border: '1px solid var(--border-soft)', backgroundColor: '#fff' }} />
                    ) : (
                      <div style={{ width: '82px', height: '82px', borderRadius: '8px', border: '1px dashed var(--border-soft)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.72rem', color: 'var(--text-secondary)' }}>QR</div>
                    )}
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>Scansione dettaglio</div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
