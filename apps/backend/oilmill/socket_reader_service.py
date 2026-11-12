"""
Scale reader service for EGT weighing devices.

Supports three connection modes (configured via backend API or env vars):

  tcp_listen  — Opens a TCP server. The scale connects to this software.
                (SCALE_TRANSPORT=tcp_listen, SCALE_PORT=9001)

  tcp_connect — Connects to the scale's IP address.
                (SCALE_TRANSPORT=tcp_connect, SCALE_HOST=<ip>, SCALE_PORT=5000)

  serial      — Reads from a serial/RS-232 port.
                (SCALE_TRANSPORT=serial, SCALE_SERIAL_PORT=/dev/ttyUSB0)

Frame formats supported (EGT / Extrim family):
  RALL — 83 chars, includes Gross, Tare, Stability, Alibi
  READ — 17 chars, includes Weight and Stability
  PID  — 48 chars, includes Gross and Tare

Configuration is fetched from GET /api/v1/admin/scale-config/ at startup.
Environment variables are used as fallback defaults.
"""

import datetime
import logging
import os
import re
import socket
import threading
import time
from typing import Dict, Optional

import requests

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(name)s %(levelname)s %(message)s",
)
logger = logging.getLogger("scale-reader")


# ─── Embedded EGT frame parser ────────────────────────────────────────────────

_PROFILES: Dict[str, dict] = {
    "RALL": {
        "length": 83,
        "fields": [
            ("Stability",       0,  2),
            ("ScaleNumber",     3,  1),
            ("Gross",           5, 10),
            ("Gross_UM",       15,  2),
            ("Tare",           18, 12),
            ("Tare_UM",        30,  2),
            ("TotalPlatform",  33,  1),
            ("LastTotNet",     35,  7),
            ("LastTotNet_UM",  42,  2),
            ("LastTotGross",   45,  7),
            ("LastTotGross_UM",52,  2),
            ("State",          55,  3),
            ("KeyCounter",     59,  3),
            ("LastKeyCode",    63,  3),
            ("TotalCounter",   67,  3),
            ("Alibi",          71, 12),
        ],
    },
    "READ": {
        "length": 17,
        "fields": [
            ("Stability",   0,  2),
            ("Weight_Type", 3,  2),
            ("Weight",      6,  8),
            ("Weight_UM",  15,  2),
        ],
    },
    "PID": {
        "length": 48,
        "fields": [
            ("PIDResult",    0,  5),
            ("TotalPlatform",6,  1),
            ("Gross",        8, 10),
            ("Gross_UM",    18,  2),
            ("Tare",        21, 12),
            ("Tare_UM",     33,  2),
            ("Alibi",       36, 12),
        ],
    },
}


def _parse_frame(raw: str) -> Optional[Dict[str, str]]:
    cleaned = raw.strip()
    for name, profile in _PROFILES.items():
        if len(cleaned) == profile["length"]:
            result: Dict[str, str] = {"command": name}
            for field, start, length in profile["fields"]:
                if start + length <= len(cleaned):
                    result[field] = cleaned[start:start + length]
            return result
    return None


def _gross_kg(parsed: Dict[str, str]) -> Optional[float]:
    raw = (parsed.get("Gross") or parsed.get("Weight") or "").strip()
    try:
        return float(raw) if raw else None
    except ValueError:
        return None


def _tare_kg(parsed: Dict[str, str]) -> Optional[float]:
    raw = (parsed.get("Tare") or "").strip()
    try:
        val = float(raw)
        return val if val > 0 else None
    except ValueError:
        return None


def _is_stable(parsed: Dict[str, str]) -> bool:
    return parsed.get("Stability", "").strip() == "ST"


# ─── Weight capture state machine ────────────────────────────────────────────

class WeightCapture:
    """Turns the continuous frame stream of a scale into one reading per load.

    The scale keeps streaming the same stable weight while a pallet sits on the
    platform. A load is captured on the first (stable) frame at or above
    ``zero_band_kg``; the reader re-arms only after a (stable) frame below the band,
    i.e. once the platform has been emptied. Same weight twice in a row without
    unloading is therefore never ingested twice.
    """

    def __init__(self, zero_band_kg: float = 2.0, only_stable: bool = True):
        self.zero_band_kg = zero_band_kg
        self.only_stable = only_stable
        self.armed = True

    def feed(self, gross_kg: Optional[float], stable: bool) -> Optional[float]:
        if gross_kg is None:
            return None
        if self.only_stable and not stable:
            return None
        if gross_kg < self.zero_band_kg:
            self.armed = True  # platform empty again
            return None
        if self.armed:
            self.armed = False
            return gross_kg
        return None


def _parse_allowed_ips(value: str) -> set:
    return {item.strip() for item in (value or "").split(",") if item.strip()}


# ─── Config fetcher ───────────────────────────────────────────────────────────

def _device_headers() -> dict:
    """Authorization of this reader towards the backend (OILMILL device token)."""
    token = os.getenv("SCALE_DEVICE_TOKEN", "").strip()
    if not token:
        logger.warning("SCALE_DEVICE_TOKEN not set: the backend will reject config reads and ingests")
        return {}
    return {"Authorization": f"Device {token}"}


def _fetch_remote_config(backend_url: str, max_attempts: int = 15, delay: float = 4.0) -> dict:
    url = f"{backend_url}/admin/scale-config/"
    for attempt in range(1, max_attempts + 1):
        try:
            resp = requests.get(url, timeout=5, headers=_device_headers())
            if resp.status_code == 200:
                logger.info("[config] Fetched scale config from backend")
                return resp.json()
            logger.warning(f"[config] Backend returned {resp.status_code}, attempt {attempt}/{max_attempts}")
        except Exception as exc:
            logger.warning(f"[config] Attempt {attempt}/{max_attempts} failed: {exc}")
        time.sleep(delay)
    logger.warning("[config] Using environment variable defaults")
    return {}


def _build_config(remote: dict) -> dict:
    def _get(key: str, env_key: str, default):
        val = remote.get(key)
        if val is not None and val != "":
            return val
        env = os.getenv(env_key)
        if env is not None and env != "":
            return env
        return default

    return {
        "transport_mode":           _get("transport_mode",           "SCALE_TRANSPORT",    "tcp_listen"),
        "scale_host":               _get("scale_host",               "SCALE_HOST",         ""),
        "scale_port":               int(_get("scale_port",           "SCALE_PORT",         9001)),
        "listen_host":              _get("listen_host",              "SCALE_LISTEN_HOST",  "0.0.0.0"),
        "serial_port":              _get("serial_port",              "SCALE_SERIAL_PORT",  ""),
        "baudrate":                 int(_get("baudrate",             "SCALE_BAUDRATE",     9600)),
        "parity":                   _get("parity",                   "SCALE_PARITY",       "N"),
        "data_bits":                int(_get("data_bits",            "SCALE_DATA_BITS",    8)),
        "stop_bits":                float(_get("stop_bits",          "SCALE_STOP_BITS",    1)),
        "only_stable":              bool(remote.get("only_stable", True)),
        "duplicate_window_seconds": int(_get("duplicate_window_seconds", "SCALE_DEDUP_SECONDS", 3)),
        # Readings below this band mean "platform empty" and re-arm the capture.
        "zero_band_kg":             float(os.getenv("SCALE_ZERO_BAND_KG", "2.0")),
        # tcp_listen: comma-separated IPs allowed to connect (empty = any, logged as a warning).
        "allowed_ips":              _parse_allowed_ips(os.getenv("SCALE_ALLOWED_IPS", "")),
    }


# ─── Core reader ──────────────────────────────────────────────────────────────

class ScaleReader:
    def __init__(self, cfg: dict, backend_url: str):
        self._cfg = cfg
        self._backend_url = backend_url
        self._stop = threading.Event()
        # One capture state per scale number, shared by connection threads.
        self._captures: Dict[str, WeightCapture] = {}
        self._lock = threading.Lock()

    def _capture_for(self, scale_number: str) -> WeightCapture:
        key = scale_number or "default"
        capture = self._captures.get(key)
        if capture is None:
            capture = WeightCapture(
                zero_band_kg=float(self._cfg.get("zero_band_kg", 2.0)),
                only_stable=bool(self._cfg.get("only_stable", True)),
            )
            self._captures[key] = capture
        return capture

    def is_allowed_peer(self, ip: str) -> bool:
        allowed = self._cfg.get("allowed_ips") or set()
        return not allowed or ip in allowed

    def run(self) -> None:
        mode = self._cfg["transport_mode"]
        logger.info(f"Starting in mode={mode!r}")
        if mode == "tcp_listen":
            self._tcp_listen()
        elif mode == "tcp_connect":
            self._tcp_connect()
        elif mode == "serial":
            self._serial()
        else:
            logger.error(f"Unknown transport_mode: {mode!r}")

    def _tcp_listen(self) -> None:
        host = self._cfg.get("listen_host", "0.0.0.0")
        port = self._cfg["scale_port"]
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind((host, port))
        srv.listen(5)
        srv.settimeout(1.0)
        logger.info(f"Listening on {host}:{port} — waiting for scale to connect")
        if not self._cfg.get("allowed_ips"):
            logger.warning("SCALE_ALLOWED_IPS not set: any host on the network can send weights")
        try:
            while not self._stop.is_set():
                try:
                    conn, addr = srv.accept()
                except socket.timeout:
                    continue
                if not self.is_allowed_peer(addr[0]):
                    logger.warning(f"Rejected connection from {addr[0]} (not in SCALE_ALLOWED_IPS)")
                    conn.close()
                    continue
                logger.info(f"Scale connected from {addr}")
                t = threading.Thread(target=self._handle_conn, args=(conn,), daemon=True)
                t.start()
        finally:
            srv.close()

    def _tcp_connect(self) -> None:
        host = self._cfg.get("scale_host", "")
        port = self._cfg["scale_port"]
        if not host:
            logger.error("scale_host not configured for tcp_connect mode — set it in the admin panel or via SCALE_HOST env var")
            return
        while not self._stop.is_set():
            logger.info(f"Connecting to scale at {host}:{port}")
            try:
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                sock.settimeout(10)
                sock.connect((host, port))
                sock.settimeout(2)
                logger.info(f"Connected to scale at {host}:{port}")
                self._handle_conn(sock)
            except Exception as exc:
                logger.error(f"Connection failed: {exc} — retrying in 5s")
            time.sleep(5)

    def _serial(self) -> None:
        try:
            import serial as _serial
        except ImportError:
            logger.error("pyserial not installed — serial mode unavailable")
            return

        port = self._cfg.get("serial_port", "")
        if not port:
            logger.error("serial_port not configured")
            return

        while not self._stop.is_set():
            try:
                ser = _serial.Serial(
                    port=port,
                    baudrate=self._cfg.get("baudrate", 9600),
                    bytesize=self._cfg.get("data_bits", 8),
                    parity=str(self._cfg.get("parity", "N"))[0].upper(),
                    stopbits=float(self._cfg.get("stop_bits", 1)),
                    timeout=2,
                )
                logger.info(f"Serial port {port} opened")
                buf = ""
                while not self._stop.is_set():
                    chunk = ser.read(256).decode("latin-1", errors="ignore")
                    if not chunk:
                        continue
                    buf += chunk
                    lines = re.split(r"[\r\n]+", buf)
                    buf = lines[-1]
                    for line in lines[:-1]:
                        line = line.strip()
                        if line:
                            self._on_frame(line)
            except Exception as exc:
                logger.error(f"Serial error: {exc} — retrying in 5s")
                time.sleep(5)

    def _handle_conn(self, conn: socket.socket) -> None:
        buf = ""
        try:
            while not self._stop.is_set():
                try:
                    data = conn.recv(4096)
                except socket.timeout:
                    continue
                except OSError:
                    break
                if not data:
                    break
                buf += data.decode("latin-1", errors="ignore")
                lines = re.split(r"[\r\n]+", buf)
                buf = lines[-1]
                for line in lines[:-1]:
                    line = line.strip()
                    if line:
                        self._on_frame(line)
        finally:
            try:
                conn.close()
            except OSError:
                pass
            logger.info("Connection closed")

    def _on_frame(self, raw: str) -> None:
        parsed = _parse_frame(raw)
        if parsed is None:
            logger.debug(f"Unrecognized frame (len={len(raw)}): {raw!r}")
            return

        cmd = parsed.get("command", "?")
        logger.debug(f"Frame {cmd}: {raw!r}")

        gross = _gross_kg(parsed)
        with self._lock:
            captured = self._capture_for(parsed.get("ScaleNumber", "").strip()).feed(gross, _is_stable(parsed))
        if captured is None:
            return

        tare = _tare_kg(parsed)
        occurred_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
        source_ref = f"scale:{occurred_at}:{captured}"
        self._ingest(captured, tare, occurred_at, source_ref, raw, parsed)

    def _ingest(self, gross_kg: float, tare_kg: Optional[float],
                occurred_at: str, source_ref: str,
                raw_frame: str, parsed: dict) -> None:
        payload = {
            "records": [
                {
                    "source": "scale_device",
                    "source_ref": source_ref,
                    "occurred_at": occurred_at,
                    # The backend ingest API receives "net_kg" as the gross weight
                    # and subtracts tare_kg internally to compute the true net weight.
                    "net_kg": gross_kg,
                    "tare_kg": tare_kg,
                    "movement_type": 1,
                    "raw": {
                        "frame": raw_frame,
                        "command": parsed.get("command"),
                        "stability": parsed.get("Stability", "").strip(),
                        "alibi": parsed.get("Alibi", "").strip(),
                        "scale_number": parsed.get("ScaleNumber", "").strip(),
                    },
                }
            ]
        }
        try:
            url = f"{self._backend_url}/weighings/ingest/"
            resp = requests.post(url, json=payload, timeout=5, headers=_device_headers())
            if resp.ok:
                d = resp.json()
                logger.info(
                    f"Ingest OK — gross={gross_kg}kg tare={tare_kg}kg "
                    f"created={d.get('created')} ignored={d.get('ignored')}"
                )
            else:
                logger.warning(f"Ingest failed {resp.status_code}: {resp.text[:200]}")
        except Exception as exc:
            logger.error(f"Ingest error: {exc}")


# ─── Entry point ──────────────────────────────────────────────────────────────

def main() -> None:
    backend_url = os.getenv("BACKEND_URL", "http://backend:8000/api/v1")
    logger.info(f"Booting — backend={backend_url}")

    remote = _fetch_remote_config(backend_url)
    cfg = _build_config(remote)

    mode = cfg["transport_mode"]
    if mode == "tcp_listen":
        logger.info(f"Mode: listen on {cfg['listen_host']}:{cfg['scale_port']}")
    elif mode == "tcp_connect":
        logger.info(f"Mode: connect to scale at {cfg['scale_host']}:{cfg['scale_port']}")
    elif mode == "serial":
        logger.info(f"Mode: serial {cfg['serial_port']} @ {cfg['baudrate']} baud")

    logger.info(
        f"Parser: only_stable={cfg['only_stable']}  "
        f"dedup_window={cfg['duplicate_window_seconds']}s"
    )

    ScaleReader(cfg=cfg, backend_url=backend_url).run()


if __name__ == "__main__":
    main()
