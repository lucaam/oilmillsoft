import React, { useEffect, useMemo, useState } from "react"
import { getApiConfig } from "../config"

function maskCustomerName(customer) {
  const raw = customer?.full_name || customer?.customer_number || "Cliente"
  const parts = raw.split(" ").filter(Boolean)
  if (parts.length === 0) return "Cliente"
  if (parts.length === 1) return `${parts[0][0]}***`
  return `${parts[0][0]}*** ${parts[parts.length - 1][0]}***`
}

const STATUS_LABEL = {
  milling: "In molitura",
  queued:  "In attesa",
}
const STATUS_COLOR = {
  milling: { bg: "#fed7aa", text: "#92400e", border: "#f97316" },
  queued:  { bg: "#fef9c3", text: "#713f12", border: "#e0b873" },
}

function ProgressBar({ pct }) {
  return (
    <div style={{ height: "8px", borderRadius: "999px", backgroundColor: "#ead7b4", overflow: "hidden", margin: "0.45rem 0" }}>
      <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: "linear-gradient(90deg, var(--color-pesca) 0%, var(--color-terracotta) 100%)", transition: "width 0.4s ease" }} />
    </div>
  )
}

export default function PublicQueueViewPage() {
  const [tickets, setTickets]   = useState([])
  const [insights, setInsights] = useState(null)
  const [loading, setLoading]   = useState(true)
  const [now, setNow]           = useState(new Date())
  const [lastUpdated, setLastUpdated] = useState(null)

  const loadQueue = async () => {
    try {
      const config = getApiConfig()
      const [queueRes, insightsRes] = await Promise.all([
        fetch(`${config.api.base}/queue-tickets/`, { credentials: "include" }),
        fetch(`${config.api.base}/operations/insights/`, { credentials: "include" }),
      ])
      if (queueRes.ok)    { const d = await queueRes.json();    setTickets(Array.isArray(d) ? d : d.results || []) }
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
    tickets.filter((t) => ["queued", "milling"].includes(t.status))
      .sort((a, b) => a.queue_number - b.queue_number),
    [tickets]
  )

  const predMap = useMemo(() => {
    const m = new Map()
    ;(insights?.predictions || []).forEach((item) => m.set(item.queue_number, item))
    return m
  }, [insights])

  const millingNow  = visible.find((t) => t.status === "milling")
  const avgMilling  = insights?.kpis?.avg_milling_minutes || 50
  const nextMinutes = Number(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0)

  return (
    <div style={{ maxWidth: "900px", margin: "0 auto", padding: "1.5rem 1rem", display: "grid", gap: "1.5rem" }}>
      <div style={{ textAlign: "center" }}>
        <h1 style={{ fontSize: "2rem", fontWeight: 800, color: "var(--color-marrone)", marginBottom: "0.25rem" }}>Coda Frantoio</h1>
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

      {millingNow && (() => {
        const pred  = predMap.get(millingNow.queue_number)
        const start = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
        const end   = pred?.estimated_end_at   ? new Date(pred.estimated_end_at)   : null
        const elapsed  = start ? Math.max(0, (now - start) / 60000) : 0
        const pct      = avgMilling > 0 ? Math.min(100, (elapsed / avgMilling) * 100) : 0
        return (
          <div style={{ backgroundColor: "#fff8eb", border: "2px solid var(--color-pesca)", borderRadius: "16px", padding: "1.25rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
              <div>
                <span style={{ fontSize: "0.75rem", fontWeight: 700, textTransform: "uppercase", color: "#b45309", letterSpacing: "0.06em" }}>In molitura ora</span>
                <div style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--color-marrone)" }}>#{millingNow.queue_number} &mdash; {maskCustomerName(millingNow.customer)}</div>
                <div style={{ color: "var(--text-secondary)", fontSize: "0.9rem" }}>{millingNow.olives_kg} kg olive</div>
              </div>
              <div style={{ textAlign: "right", fontSize: "0.9rem" }}>
                {end && <div style={{ fontWeight: 700, color: "var(--color-terracotta)" }}>Fine prevista: {end.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</div>}
                <div style={{ color: "var(--text-secondary)" }}>{Math.round(elapsed)} / {Math.round(avgMilling)} min</div>
              </div>
            </div>
            <ProgressBar pct={pct} />
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
              <span>Avvio</span><span>Fine prevista</span>
            </div>
          </div>
        )
      })()}

      <div style={{ backgroundColor: "var(--surface-panel)", border: "1px solid var(--border-soft)", borderRadius: "12px", padding: "0.85rem 1rem" }}>
        <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>
          {nextMinutes > 0
            ? `Prossimo avvio molitura stimato tra ${nextMinutes.toFixed(0)} minuti`
            : "Nessun ticket in coda"}
        </div>
        {visible.length > 0 && (
          <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
            {visible.filter((t) => t.status === "queued").length} in attesa &bull; 1 in molitura
          </div>
        )}
      </div>

      {loading ? (
        <div style={{ textAlign: "center", paddingTop: "2rem" }}>Caricamento...</div>
      ) : visible.length === 0 ? (
        <div style={{ textAlign: "center", padding: "2.5rem", backgroundColor: "var(--surface-panel)", borderRadius: "16px", border: "1px solid var(--border-soft)", color: "var(--text-secondary)", fontSize: "1.1rem" }}>
          Nessun cliente in coda al momento.
        </div>
      ) : (
        <div style={{ display: "grid", gap: "0.85rem" }}>
          {visible.map((ticket, idx) => {
            const pred    = predMap.get(ticket.queue_number)
            const sc      = STATUS_COLOR[ticket.status] || STATUS_COLOR.queued
            const startAt = pred?.estimated_start_at ? new Date(pred.estimated_start_at) : null
            const endAt   = pred?.estimated_end_at   ? new Date(pred.estimated_end_at)   : null
            return (
              <div key={ticket.id} style={{
                backgroundColor: "var(--surface-panel)",
                border: `1.5px solid ${sc.border}`,
                borderRadius: "14px",
                padding: "1rem 1.25rem",
                display: "grid",
                gridTemplateColumns: "3.5rem 1fr auto",
                gap: "0.75rem 1rem",
                alignItems: "center",
              }}>
                <div style={{ textAlign: "center" }}>
                  <div style={{ fontSize: "1.8rem", fontWeight: 800, color: "var(--color-marrone)", lineHeight: 1 }}>{ticket.queue_number}</div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>N. coda</div>
                </div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "1.05rem", color: "var(--color-marrone)" }}>{maskCustomerName(ticket.customer)}</div>
                  <div style={{ fontSize: "0.88rem", color: "var(--text-secondary)" }}>{ticket.olives_kg} kg olive</div>
                  {ticket.status === "queued" && (
                    <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.2rem" }}>
                      Posizione in coda: {idx + 1}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: "right" }}>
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
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
