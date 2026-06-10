import { StrictMode } from "react";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { getApiConfig } from "./config.js";

const config = getApiConfig();
const API_BASE = config.api.base;
const WS_URL = config.websocket.customers;

function normalizeText(value) {
  return (value || "")
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function scoreField(fieldValue, token, { exact = 0, starts = 0, includes = 0 } = {}) {
  const field = normalizeText(fieldValue);
  if (!field || !token) return 0;
  if (field === token) return exact;
  if (field.startsWith(token)) return starts;
  if (field.includes(token)) return includes;
  return 0;
}

function scoreCustomer(customer, tokens) {
  if (tokens.length === 0) return 0;

  let score = 0;
  for (const token of tokens) {
    score += scoreField(customer.customer_number, token, { exact: 140, starts: 110, includes: 85 });
    score += scoreField(customer.full_name, token, { exact: 120, starts: 95, includes: 70 });
    score += scoreField(customer.tax_code, token, { exact: 100, starts: 85, includes: 60 });
    score += scoreField(customer.vat_number, token, { exact: 100, starts: 85, includes: 60 });
    score += scoreField(customer.phone, token, { exact: 70, starts: 60, includes: 40 });
    score += scoreField(customer.mobile, token, { exact: 70, starts: 60, includes: 40 });
    score += scoreField(customer.city, token, { exact: 55, starts: 45, includes: 30 });
    score += scoreField(customer.province, token, { exact: 45, starts: 40, includes: 25 });
  }

  return score;
}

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

    const socket = new WebSocket(WS_URL);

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
          return [payload, ...prev];
        }
        const next = [...prev];
        next[idx] = { ...next[idx], ...payload };
        return next;
      });
    };

    return () => socket.close();
  }, []);

  const filtered = useMemo(() => {
    const normalized = normalizeText(query);
    const tokens = normalized.split(/\s+/).filter(Boolean);
    let data = customers;

    if (normalized) {
      data = data
        .map((customer) => ({ customer, score: scoreCustomer(customer, tokens) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((item) => item.customer);
    }

    const sorted = [...data];
    if (!normalized && order === "name") {
      sorted.sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "", "it"));
    } else if (!normalized) {
      sorted.sort((a, b) => (a.customer_number || "").localeCompare(b.customer_number || "", "it"));
    }
    return sorted;
  }, [customers, query, order]);

  return (
    <main className="app-shell">
      <header className="page-header">
        <h1>Frantoio - Tablet Sala Attesa</h1>
        <p>Anagrafica clienti sincronizzata in tempo reale con la console ufficio.</p>
      </header>

      <section className="panel grid">
        <p className="message">Stato websocket: {status}</p>

        <div className="grid two">
          <label>
            Cerca cliente
            <input
              placeholder="Codice, nome, telefono, CF, P.IVA"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            Ordinamento
            <select value={order} onChange={(e) => setOrder(e.target.value)}>
              <option value="number">Per codice cliente</option>
              <option value="name">Per nome</option>
            </select>
          </label>
        </div>

        {query.trim() && <p className="message">Ricerca intelligente attiva: risultati ordinati per rilevanza.</p>}

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Codice</th>
                <th>Cliente</th>
                <th>Contatti</th>
                <th>Dati fiscali</th>
                <th>Area</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((customer) => (
                <tr key={customer.id}>
                  <td>{customer.customer_number}</td>
                  <td>{customer.full_name}</td>
                  <td>{customer.phone || customer.mobile || "-"}</td>
                  <td>{customer.tax_code || customer.vat_number || "-"}</td>
                  <td>{[customer.city, customer.province].filter(Boolean).join(" ") || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filtered.length === 0 && <p>Nessun cliente trovato.</p>}
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
