import { StrictMode } from "react";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { getApiConfig } from "./config.js";
import { fetchProvinces, fetchCountries } from "./istat.js";

const config = getApiConfig();
const API_BASE = config.api.base;
const WS_URL = config.websocket.operations;

function App() {
  const [customerForm, setCustomerForm] = useState({
    customer_number: "",
    legacy_id: "",
    legacy_code: "",
    full_name: "",
    tax_code: "",
    vat_number: "",
    phone: "",
    mobile: "",
    residence: "",
    city: "",
    province: "",
    comune_code: "",
    country_code: "IT",
    birth_date: "",
    customer_type: "",
    customer_flag: "",
    is_member: false,
    conferitore: "",
    badge: "",
    address: "",
  });
  const [message, setMessage] = useState("Ready");
  const [customers, setCustomers] = useState([]);
  const [weighings, setWeighings] = useState([]);
  const [queueTickets, setQueueTickets] = useState([]);
  const [loadingOps, setLoadingOps] = useState(false);
  const [provinces, setProvinces] = useState([]);
  const [countries, setCountries] = useState([]);

  async function loadISTATData() {
    const [provs, ctries] = await Promise.all([
      fetchProvinces(),
      fetchCountries(),
    ]);
    setProvinces(provs);
    setCountries(ctries);
  }

  async function fetchCustomers() {
    const response = await fetch(`${API_BASE}/customers/`);
    if (!response.ok) {
      return;
    }
    const data = await response.json();
    setCustomers(data.results ?? data);
  }

  async function fetchOperations() {
    setLoadingOps(true);
    try {
      const [weighingsRes, queueRes] = await Promise.all([
        fetch(`${API_BASE}/weighings/`),
        fetch(`${API_BASE}/queue-tickets/`),
      ]);

      if (weighingsRes.ok) {
        const weighingsData = await weighingsRes.json();
        setWeighings(weighingsData.results ?? weighingsData);
      }

      if (queueRes.ok) {
        const queueData = await queueRes.json();
        setQueueTickets(queueData.results ?? queueData);
      }
    } finally {
      setLoadingOps(false);
    }
  }

  useEffect(() => {
    fetchCustomers();
    fetchOperations();
    loadISTATData();

    const socket = new WebSocket(WS_URL);
    socket.onmessage = () => {
      fetchCustomers();
      fetchOperations();
    };

    return () => socket.close();
  }, []);

  async function submitCustomer(event) {
    event.preventDefault();

    if (customerForm.tax_code && customerForm.tax_code.length !== 16) {
      setMessage("Codice fiscale non valido (16 caratteri)");
      return;
    }

    if (customerForm.vat_number && !/^\d{11}$/.test(customerForm.vat_number)) {
      setMessage("Partita IVA non valida (11 cifre)");
      return;
    }

    if (customerForm.conferitore && !["S", "N", "Y"].includes(customerForm.conferitore.toUpperCase())) {
      setMessage("Conferitore deve essere S, N o Y");
      return;
    }

    const payload = {
      ...customerForm,
      legacy_id: customerForm.legacy_id ? Number(customerForm.legacy_id) : null,
      legacy_code: customerForm.legacy_code ? Number(customerForm.legacy_code) : null,
      customer_type: customerForm.customer_type ? Number(customerForm.customer_type) : null,
      customer_flag: customerForm.customer_flag ? Number(customerForm.customer_flag) : null,
      conferitore: customerForm.conferitore ? customerForm.conferitore.toUpperCase() : "",
      tax_code: customerForm.tax_code ? customerForm.tax_code.toUpperCase() : "",
      province: customerForm.province ? customerForm.province.toUpperCase() : "",
      country_code: customerForm.country_code ? customerForm.country_code.toUpperCase() : "IT",
    };

    const response = await fetch("http://localhost:8010/api/v1/customers/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      setMessage("Failed to register customer");
      return;
    }

    setMessage("Customer saved to full registry");
    setCustomerForm({
      customer_number: "",
      legacy_id: "",
      legacy_code: "",
      full_name: "",
      tax_code: "",
      vat_number: "",
      phone: "",
      mobile: "",
      residence: "",
      city: "",
      province: "",
      comune_code: "",
      country_code: "IT",
      birth_date: "",
      customer_type: "",
      customer_flag: "",
      is_member: false,
      conferitore: "",
      badge: "",
      address: "",
    });
    fetchCustomers();
  }

  async function enqueueWeighing(weighingId) {
    const response = await fetch(`${API_BASE}/weighings/${weighingId}/enqueue/`, { method: "POST" });
    if (!response.ok) {
      setMessage("Unable to send weighing to queue");
      return;
    }
    setMessage(`Weighing ${weighingId} moved to queue`);
    fetchOperations();
  }

  async function startMilling(queueTicketId) {
    const response = await fetch(`${API_BASE}/queue-tickets/${queueTicketId}/start-milling/`, { method: "POST" });
    if (!response.ok) {
      setMessage("Unable to start milling");
      return;
    }
    setMessage(`Queue ticket ${queueTicketId} moved to milling`);
    fetchOperations();
  }

  const today = new Date().toISOString().slice(0, 10);
  const dailyWeighings = useMemo(
    () => weighings.filter((w) => (w.occurred_at ?? "").slice(0, 10) === today),
    [weighings, today],
  );
  const queueByWeighing = useMemo(() => {
    const map = new Map();
    for (const ticket of queueTickets) {
      if (ticket.weighing) {
        map.set(ticket.weighing, ticket);
      }
    }
    return map;
  }, [queueTickets]);
  const activeQueue = useMemo(
    () => queueTickets.filter((t) => t.status === "queued" || t.status === "milling"),
    [queueTickets],
  );

  function updateForm(field, value) {
    setCustomerForm((prev) => ({ ...prev, [field]: value }));
  }

  return (
    <main className="app-shell">
      <header className="page-header">
        <h1>Frantoio - Console Ufficio</h1>
        <p>Anagrafica conferitori, pesate giornaliere e avanzamento coda-molitura.</p>
      </header>

      <section className="panel">
        <h2>Nuovo Cliente</h2>
        <form className="grid" onSubmit={submitCustomer}>
          <div className="grid two">
            <label>
              Codice cliente *
              <input
                placeholder="es. C1023"
                value={customerForm.customer_number}
                onChange={(e) => updateForm("customer_number", e.target.value)}
                required
              />
            </label>
            <label>
              Nome / Ragione sociale *
              <input
                placeholder="Nome cliente"
                value={customerForm.full_name}
                onChange={(e) => updateForm("full_name", e.target.value)}
                required
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              ID legacy TB1
              <input
                type="number"
                placeholder="ID"
                value={customerForm.legacy_id}
                onChange={(e) => updateForm("legacy_id", e.target.value)}
              />
            </label>
            <label>
              Codice legacy TB1
              <input
                type="number"
                placeholder="CODICE"
                value={customerForm.legacy_code}
                onChange={(e) => updateForm("legacy_code", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Codice fiscale
              <input
                maxLength={16}
                placeholder="16 caratteri"
                value={customerForm.tax_code}
                onChange={(e) => updateForm("tax_code", e.target.value)}
              />
            </label>
            <label>
              Partita IVA
              <input
                maxLength={11}
                placeholder="11 cifre"
                value={customerForm.vat_number}
                onChange={(e) => updateForm("vat_number", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Telefono
              <input
                placeholder="Telefono fisso"
                value={customerForm.phone}
                onChange={(e) => updateForm("phone", e.target.value)}
              />
            </label>
            <label>
              Cellulare
              <input
                placeholder="Cellulare"
                value={customerForm.mobile}
                onChange={(e) => updateForm("mobile", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Residenza
              <input
                placeholder="Via/Piazza"
                value={customerForm.residence}
                onChange={(e) => updateForm("residence", e.target.value)}
              />
            </label>
            <label>
              Citta
              <input
                placeholder="Comune"
                value={customerForm.city}
                onChange={(e) => updateForm("city", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Provincia
              <input
                maxLength={3}
                placeholder="es. BR"
                list="province-list"
                value={customerForm.province}
                onChange={(e) => updateForm("province", e.target.value)}
              />
              <datalist id="province-list">
                {provinces.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}
                  </option>
                ))}
              </datalist>
            </label>
            <label>
              Codice comune ISTAT
              <input
                maxLength={3}
                placeholder="es. 123"
                value={customerForm.comune_code}
                onChange={(e) => updateForm("comune_code", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Stato
              <input
                maxLength={2}
                list="country-list"
                value={customerForm.country_code}
                onChange={(e) => updateForm("country_code", e.target.value)}
              />
              <datalist id="country-list">
                {countries.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </datalist>
            </label>
            <label>
              Data nascita
              <input
                type="date"
                value={customerForm.birth_date}
                onChange={(e) => updateForm("birth_date", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Tipologia (TB1.TIPOLOGIA)
              <input
                type="number"
                value={customerForm.customer_type}
                onChange={(e) => updateForm("customer_type", e.target.value)}
              />
            </label>
            <label>
              Flag (TB1.FLAG)
              <input
                type="number"
                value={customerForm.customer_flag}
                onChange={(e) => updateForm("customer_flag", e.target.value)}
              />
            </label>
          </div>

          <div className="grid two">
            <label>
              Conferitore (S/N/Y)
              <input
                maxLength={1}
                placeholder="S"
                value={customerForm.conferitore}
                onChange={(e) => updateForm("conferitore", e.target.value)}
              />
            </label>
            <label>
              Badge
              <input
                value={customerForm.badge}
                onChange={(e) => updateForm("badge", e.target.value)}
              />
            </label>
          </div>

          <label>
            Indirizzo esteso / note recapito
            <textarea
              rows={2}
              value={customerForm.address}
              onChange={(e) => updateForm("address", e.target.value)}
            />
          </label>

          <label>
            <input
              type="checkbox"
              checked={customerForm.is_member}
              onChange={(e) => updateForm("is_member", e.target.checked)}
            />
            Cliente socio frantoio
          </label>

          <div className="btn-row">
            <button type="submit" className="primary">Salva cliente</button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h2>Archivio Clienti ({customers.length})</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Codice</th>
                <th>Cliente</th>
                <th>CF / P.IVA</th>
                <th>Contatti</th>
                <th>Area</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => (
                <tr key={customer.id}>
                  <td>{customer.customer_number}</td>
                  <td>{customer.full_name}</td>
                  <td>{customer.tax_code || customer.vat_number || "-"}</td>
                  <td>{customer.phone || customer.mobile || "-"}</td>
                  <td>{[customer.city, customer.province].filter(Boolean).join(" ") || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Pesate di Oggi ({dailyWeighings.length})</h2>
        {loadingOps && <p>Aggiornamento in corso...</p>}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Ora</th>
                <th>Cliente</th>
                <th>Kg netti</th>
                <th>Stato</th>
                <th>Azione</th>
              </tr>
            </thead>
            <tbody>
              {dailyWeighings.map((weighing) => {
                const ticket = queueByWeighing.get(weighing.id);
                return (
                  <tr key={weighing.id}>
                    <td>{new Date(weighing.occurred_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</td>
                    <td>{weighing.customer?.full_name || weighing.customer?.customer_number || "Cliente non associato"}</td>
                    <td>{weighing.net_kg}</td>
                    <td>
                      <span className={`badge ${ticket?.status || "registered"}`}>{ticket ? ticket.status : "non in coda"}</span>
                    </td>
                    <td>
                      {ticket ? (
                        ticket.status === "queued" ? (
                          <button type="button" className="warning" onClick={() => startMilling(ticket.id)}>
                            Avvia molitura
                          </button>
                        ) : (
                          "-"
                        )
                      ) : (
                        <button type="button" className="primary" onClick={() => enqueueWeighing(weighing.id)}>
                          Metti in coda
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <h2>Coda Attiva ({activeQueue.length})</h2>
        <ul className="grid" style={{ margin: 0, paddingLeft: 18 }}>
          {activeQueue.map((ticket) => (
            <li key={ticket.id}>
              #{ticket.queue_number} - {ticket.customer?.full_name || ticket.customer?.customer_number} - <span className={`badge ${ticket.status}`}>{ticket.status}</span>
            </li>
          ))}
        </ul>
      </section>

      <p className="message">{message}</p>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
