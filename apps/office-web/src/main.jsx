import { StrictMode } from "react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [customerNumber, setCustomerNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [message, setMessage] = useState("Ready");

  async function submitCustomer(event) {
    event.preventDefault();

    const payload = {
      customer_number: customerNumber,
      full_name: fullName,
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

    setMessage("Customer registered and broadcasted to tablet");
    setCustomerNumber("");
    setFullName("");
  }

  return (
    <main style={{ fontFamily: "sans-serif", padding: 24 }}>
      <h1>Office Console</h1>
      <p>Register a customer and publish it to the realtime tablet queue.</p>
      <form onSubmit={submitCustomer} style={{ display: "grid", gap: 10, maxWidth: 360 }}>
        <input
          placeholder="Customer number"
          value={customerNumber}
          onChange={(e) => setCustomerNumber(e.target.value)}
          required
        />
        <input
          placeholder="Full name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
        />
        <button type="submit">Register</button>
      </form>
      <p>{message}</p>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
