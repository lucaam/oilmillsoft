import { StrictMode } from "react";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

const API_BASE = "http://localhost:8010/api/v1";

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

  async function loadQueue() {
    const response = await fetch(`${API_BASE}/queue-tickets/`);
    if (!response.ok) {
      return;
    }
    const data = await response.json();
    setTickets(data.results ?? data);
  }

  useEffect(() => {
    loadQueue();
    const socket = new WebSocket("ws://localhost:8010/ws/operations/");
    socket.onmessage = () => loadQueue();
    return () => socket.close();
  }, []);

  const visible = useMemo(
    () => tickets.filter((t) => ["queued", "milling"].includes(t.status)).sort((a, b) => a.queue_number - b.queue_number),
    [tickets],
  );

  return (
    <main className="app-shell">
      <header className="page-header">
        <h1>Frantoio - Coda Pubblica</h1>
        <p>Vista pubblica con dati anonimizzati dei ticket in attesa o in molitura.</p>
      </header>

      <section className="panel">
        <h2>Coda Attiva ({visible.length})</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>N. coda</th>
                <th>Cliente</th>
                <th>Stato</th>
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
