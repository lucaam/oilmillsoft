import { StrictMode } from "react";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { getApiConfig } from "./config.js";

const config = getApiConfig();
const API_BASE = config.api.base;
const WS_URL = config.websocket.operations;

function maskCustomerName(customer) {
  const raw = customer?.full_name || customer?.customer_number || "Cliente";
  const parts = raw.split(" ").filter(Boolean);
  if (parts.length === 0) {
    return "Cliente";
  }
  if (parts.length === 1) {
    return `${parts[0][0]}***`;
  }
  return `${parts[0][0]}*** ${parts[parts.length - 1][0]}***`;
}

function App() {
  const [tickets, setTickets] = useState([]);
  const [insights, setInsights] = useState(null);

  async function loadQueue() {
    const [queueRes, insightsRes] = await Promise.all([
      fetch(`${API_BASE}/queue-tickets/`),
      fetch(`${API_BASE}/operations/insights/`),
    ]);

    if (queueRes.ok) {
      const queueData = await queueRes.json();
      setTickets(queueData.results ?? queueData);
    }

    if (insightsRes.ok) {
      const insightsData = await insightsRes.json();
      setInsights(insightsData);
    }
  }

  useEffect(() => {
    loadQueue();
    const socket = new WebSocket(WS_URL);
    socket.onmessage = () => loadQueue();
    return () => socket.close();
  }, []);

  const visible = useMemo(
    () => tickets.filter((t) => ["queued", "milling"].includes(t.status)).sort((a, b) => a.queue_number - b.queue_number),
    [tickets],
  );

  const predictionByQueueNumber = useMemo(() => {
    const map = new Map();
    (insights?.predictions || []).forEach((item) => {
      map.set(item.queue_number, item);
    });
    return map;
  }, [insights]);

  return (
    <main className="app-shell">
      <header className="page-header">
        <h1>Frantoio - Coda Pubblica</h1>
        <p>Vista pubblica con dati anonimizzati dei ticket in attesa o in molitura.</p>
      </header>

      <section className="panel">
        <h2>Coda Attiva ({visible.length})</h2>
        <p className="message" style={{ marginBottom: 12 }}>
          Prossimo avvio molitura stimato tra {Number(insights?.queue_snapshot?.predicted_next_start_in_minutes || 0).toFixed(1)} minuti
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>N. coda</th>
                <th>Cliente</th>
                <th>Stato</th>
                <th>ETA inizio</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((ticket) => (
                <tr key={ticket.id}>
                  <td>#{ticket.queue_number}</td>
                  <td>{maskCustomerName(ticket.customer)}</td>
                  <td>
                    <span className={`badge ${ticket.status}`}>{ticket.status}</span>
                  </td>
                  <td>
                    {predictionByQueueNumber.get(ticket.queue_number)
                      ? new Date(predictionByQueueNumber.get(ticket.queue_number).estimated_start_at).toLocaleTimeString("it-IT", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                      : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
