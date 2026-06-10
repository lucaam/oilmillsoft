import { StrictMode } from "react";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

const API_BASE = "http://localhost:8010/api/v1";

function App() {
  const [customers, setCustomers] = useState([]);
  const [status, setStatus] = useState("connecting");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("number");

  async function loadCustomers() {
    const response = await fetch(`${API_BASE}/customers/`);
    if (!response.ok) {
      return;
    }
    const data = await response.json();
    setCustomers(data.results ?? data);
  }

  useEffect(() => {
    loadCustomers();

    const socket = new WebSocket("ws://localhost:8010/ws/customers/");

    socket.onopen = () => setStatus("connected");
    socket.onclose = () => setStatus("disconnected");
    socket.onerror = () => setStatus("error");

    socket.onmessage = (message) => {
      const payload = JSON.parse(message.data);
      if (!payload.id) {
        return;
      }

      setCustomers((prev) => {
        const idx = prev.findIndex((c) => c.id === payload.id);
        if (idx === -1) {
          const next = [payload, ...prev];
          return next;
        }
        const next = [...prev];
        next[idx] = { ...next[idx], ...payload };
        return next;
      });
    };

    return () => socket.close();
  }, []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    let data = customers;

    if (normalized) {
      data = data.filter((c) => {
        const haystack = [c.customer_number, c.full_name, c.phone, c.tax_code, c.vat_number]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalized);
      });
    }

    const sorted = [...data];
    if (order === "name") {
      sorted.sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "", "it"));
    } else {
      sorted.sort((a, b) => (a.customer_number || "").localeCompare(b.customer_number || "", "it"));
    }
    return sorted;
  }, [customers, query, order]);

  return (
    <main style={{ fontFamily: "sans-serif", padding: 24, display: "grid", gap: 12 }}>
      <h1>Tablet View</h1>
      <p>Elenco completo clienti con aggiornamento realtime.</p>
      <p>Socket status: {status}</p>

      <div style={{ display: "flex", gap: 8 }}>
        <input
          placeholder="Cerca per codice, nome, telefono..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ flex: 1 }}
        />
        <select value={order} onChange={(e) => setOrder(e.target.value)}>
          <option value="number">Ordina per codice</option>
          <option value="name">Ordina per nome</option>
        </select>
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left" }}>Codice</th>
            <th style={{ textAlign: "left" }}>Cliente</th>
            <th style={{ textAlign: "left" }}>Telefono</th>
            <th style={{ textAlign: "left" }}>CF / P.IVA</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((customer) => (
            <tr key={customer.id}>
              <td>{customer.customer_number}</td>
              <td>{customer.full_name}</td>
              <td>{customer.phone || "-"}</td>
              <td>{customer.tax_code || customer.vat_number || "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {filtered.length === 0 && <p>Nessun cliente trovato.</p>}
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
