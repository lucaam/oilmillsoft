import { StrictMode } from "react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState("connecting");

  useEffect(() => {
    const socket = new WebSocket("ws://localhost:8010/ws/customers/");

    socket.onopen = () => setStatus("connected");
    socket.onclose = () => setStatus("disconnected");
    socket.onerror = () => setStatus("error");

    socket.onmessage = (message) => {
      const payload = JSON.parse(message.data);
      setEvents((prev) => [payload, ...prev].slice(0, 30));
    };

    return () => socket.close();
  }, []);

  return (
    <main style={{ fontFamily: "sans-serif", padding: 24 }}>
      <h1>Tablet View</h1>
      <p>Realtime list for newly registered customers.</p>
      <p>Socket status: {status}</p>
      <ul>
        {events.map((event) => (
          <li key={event.id}>
            {event.customer_number} - {event.full_name}
          </li>
        ))}
      </ul>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
