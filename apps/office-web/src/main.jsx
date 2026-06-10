import { StrictMode } from "react";
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

const API_BASE = "http://localhost:8010/api/v1";

function App() {
  const [customerForm, setCustomerForm] = useState({
    customer_number: "",
    full_name: "",
    tax_code: "",
    vat_number: "",
    phone: "",
    address: "",
  });
  const [message, setMessage] = useState("Ready");
  const [customers, setCustomers] = useState([]);
  const [weighings, setWeighings] = useState([]);
  const [queueTickets, setQueueTickets] = useState([]);
  const [loadingOps, setLoadingOps] = useState(false);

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

    const socket = new WebSocket("ws://localhost:8010/ws/operations/");
    socket.onmessage = () => {
      fetchCustomers();
      fetchOperations();
    };

    return () => socket.close();
  }, []);

  async function submitCustomer(event) {
    event.preventDefault();

    const response = await fetch("http://localhost:8010/api/v1/customers/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(customerForm),
    });

    if (!response.ok) {
      setMessage("Failed to register customer");
      return;
    }

    setMessage("Customer saved to full registry");
    setCustomerForm({
      customer_number: "",
      full_name: "",
      tax_code: "",
      vat_number: "",
      phone: "",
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
    <main style={{ fontFamily: "sans-serif", padding: 24, display: "grid", gap: 22 }}>
      <h1>Office Console</h1>
      <p>Anagrafica completa clienti, pesate giornaliere e avanzamento coda-molitura.</p>

      <section>
        <h2>Nuovo Cliente</h2>
        <form onSubmit={submitCustomer} style={{ display: "grid", gap: 8, maxWidth: 460 }}>
          <input
            placeholder="Codice cliente"
            value={customerForm.customer_number}
            onChange={(e) => updateForm("customer_number", e.target.value)}
            required
          />
          <input
            placeholder="Ragione sociale / nome completo"
            value={customerForm.full_name}
            onChange={(e) => updateForm("full_name", e.target.value)}
            required
          />
          <input
            placeholder="Codice fiscale"
            value={customerForm.tax_code}
            onChange={(e) => updateForm("tax_code", e.target.value)}
          />
          <input
            placeholder="Partita IVA"
            value={customerForm.vat_number}
            onChange={(e) => updateForm("vat_number", e.target.value)}
          />
          <input
            placeholder="Telefono"
            value={customerForm.phone}
            onChange={(e) => updateForm("phone", e.target.value)}
          />
          <input
            placeholder="Indirizzo"
            value={customerForm.address}
            onChange={(e) => updateForm("address", e.target.value)}
          />
          <button type="submit">Salva cliente</button>
        </form>
      </section>

      <section>
        <h2>Archivio Clienti ({customers.length})</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Codice</th>
              <th style={{ textAlign: "left" }}>Nome</th>
              <th style={{ textAlign: "left" }}>CF</th>
              <th style={{ textAlign: "left" }}>P.IVA</th>
              <th style={{ textAlign: "left" }}>Telefono</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <td>{customer.customer_number}</td>
                <td>{customer.full_name}</td>
                <td>{customer.tax_code || "-"}</td>
                <td>{customer.vat_number || "-"}</td>
                <td>{customer.phone || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>Pesate di Oggi ({dailyWeighings.length})</h2>
        {loadingOps && <p>Aggiornamento in corso...</p>}
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left" }}>Ora</th>
              <th style={{ textAlign: "left" }}>Cliente</th>
              <th style={{ textAlign: "left" }}>Kg netti</th>
              <th style={{ textAlign: "left" }}>Stato</th>
              <th style={{ textAlign: "left" }}>Azione</th>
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
                  <td>{ticket ? ticket.status : "non in coda"}</td>
                  <td>
                    {ticket ? (
                      ticket.status === "queued" ? (
                        <button type="button" onClick={() => startMilling(ticket.id)}>
                          Avvia molitura
                        </button>
                      ) : (
                        "-"
                      )
                    ) : (
                      <button type="button" onClick={() => enqueueWeighing(weighing.id)}>
                        Metti in coda
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section>
        <h2>Coda Attiva ({activeQueue.length})</h2>
        <ul>
          {activeQueue.map((ticket) => (
            <li key={ticket.id}>
              #{ticket.queue_number} - {ticket.customer?.full_name || ticket.customer?.customer_number} - {ticket.status}
            </li>
          ))}
        </ul>
      </section>

      <p>{message}</p>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
