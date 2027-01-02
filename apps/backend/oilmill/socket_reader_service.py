"""
Scale reader service for EGT weighing devices.

Supports three connection modes (configured via backend API or env vars):

  tcp_listen  — Opens a TCP server. The scale connects to this software.
                (SCALE_TRANSPORT=tcp_listen, SCALE_PORT=9001; in a container SCALE_LISTEN_PORT,
                the port published by docker-compose.prod.yml, wins over the settings page)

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
import json
import logging
import os
import re
import signal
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


def scale_ref(parsed: Dict[str, str], occurred_at: str) -> str:
    """Reference of a captured weight for the backend (unique per source): scale number and
    capture time. Fixed when the weight is captured and stored with it in the spool, so every
    resend of the same weighing carries it.

    Not the alibi number: in the RALL frames the indicator reports the id of the *last*
    record stored in its alibi memory, which changes only on a PID/print, so consecutive loads
    would share it and the second one would be refused as a conflict. The alibi stays in raw.
    """
    scale = parsed.get("ScaleNumber", "").strip() or "0"
    return f"scale:{scale}:{occurred_at}"


# Only these mean "this record is wrong": anything else (401/403 token rotated or switched
# off, 404 wrong BACKEND_URL, 5xx, timeouts) is a configuration or availability problem and
# the weighings must wait in the spool, not be set aside.
BAD_RECORD_STATUSES = {400, 422}
SEND_CHUNK = 50

# Liveness: the sender thread touches this file at every round (30 s) and after every chunk it
# delivers, also while the backend is down. health_check(), the healthcheck of
# docker-compose.prod.yml and the probe of the Helm chart, fails when it is older than 5 minutes:
# a sender stuck on the spool's volume or on a request. The reading thread needs no check: when
# it ends, the process ends.
HEALTH_FILE = "/tmp/scale-reader.alive"  # noqa: S108 (the container's own /tmp, an emptyDir in the chart)
HEALTH_MAX_AGE_SECONDS = 300.0


# worker_liveness.is_alive, copied: dev/simulators/tests loads this file alone, without the oilmill package
def is_alive(path: str, max_age_seconds: float = HEALTH_MAX_AGE_SECONDS, now: Optional[float] = None) -> bool:
    try:
        touched = os.path.getmtime(path)
    except OSError:
        return False
    return (time.time() if now is None else now) - touched < max_age_seconds


def health_check() -> None:
    """Exit 0 when the reader is alive: the command of the healthchecks."""
    raise SystemExit(0 if is_alive(HEALTH_FILE) else 1)


class Spool:
    """Captured weights the backend has not acknowledged yet (JSON lines on disk), so a
    backend restart, a network outage or a wrong configuration never loses a weighing;
    resent in order, and the backend's (source, source_ref) deduplication makes resending
    safe. Appends and rewrites are fsync'ed; unreadable lines are moved to ``.corrupt``."""

    def __init__(self, path: str):
        self.path = path
        self.lock = threading.Lock()

    def _ensure_dir(self):
        os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)

    def load(self) -> list:
        records, corrupt = [], []
        try:
            with open(self.path, encoding="utf-8", errors="replace") as handle:
                for line in handle:
                    if not line.strip():
                        continue
                    try:
                        records.append(json.loads(line))
                    except ValueError:
                        corrupt.append(line)
        except FileNotFoundError:
            return []
        if corrupt:  # e.g. a power cut while writing: keep the rest flowing
            with open(f"{self.path}.corrupt", "a", encoding="utf-8") as handle:
                handle.writelines(corrupt)
            logger.error(f"{len(corrupt)} unreadable spool line(s) moved to {self.path}.corrupt")
            self.save(records)
        return records

    def save(self, records: list) -> None:
        self._ensure_dir()
        tmp = f"{self.path}.tmp"
        with open(tmp, "w", encoding="utf-8") as handle:
            for record in records:
                handle.write(json.dumps(record) + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp, self.path)  # atomic: a crash never leaves half a file

    def append(self, record: dict) -> None:
        self._ensure_dir()
        with open(self.path, "a+", encoding="utf-8") as handle:
            # after a power cut the file can end in half a line: start a new one, or this
            # record would be glued to it and set aside with it
            if handle.tell() > 0:
                handle.seek(handle.tell() - 1)
                if handle.read(1) != "\n":
                    handle.write("\n")
            handle.write(json.dumps(record) + "\n")
            handle.flush()
            os.fsync(handle.fileno())

    def clear(self) -> None:
        self.save([])


def _parse_allowed_ips(value: str) -> set:
    return {item.strip() for item in (value or "").split(",") if item.strip()}


def _debug_enabled() -> bool:
    # same reading as config.settings.env_bool("OILMILL_DEBUG")
    return os.getenv("OILMILL_DEBUG", "").strip().lower() in {"1", "true", "yes", "on"}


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
    allowed_ips = _parse_allowed_ips(os.getenv("SCALE_ALLOWED_IPS", ""))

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
        # tcp_listen: the port this reader listens on. In a container it is fixed by the port
        # mapping (docker-compose.prod.yml publishes OILMILL_SCALE_PORT on 9001): SCALE_LISTEN_PORT
        # wins over the settings page, which a compose file cannot follow.
        "listen_port":              int(os.getenv("SCALE_LISTEN_PORT") or _get("scale_port", "SCALE_PORT", 9001)),
        "listen_host":              _get("listen_host",              "SCALE_LISTEN_HOST",  "0.0.0.0"),  # noqa: S104
        "serial_port":              _get("serial_port",              "SCALE_SERIAL_PORT",  ""),
        "baudrate":                 int(_get("baudrate",             "SCALE_BAUDRATE",     9600)),
        "parity":                   _get("parity",                   "SCALE_PARITY",       "N"),
        "data_bits":                int(_get("data_bits",            "SCALE_DATA_BITS",    8)),
        "stop_bits":                float(_get("stop_bits",          "SCALE_STOP_BITS",    1)),
        "only_stable":              bool(remote.get("only_stable", True)),
        # Readings below this band mean "platform empty" and re-arm the capture.
        "zero_band_kg":             float(os.getenv("SCALE_ZERO_BAND_KG", "2.0")),
        # tcp_listen: comma-separated IPs allowed to connect, "*" = any host. Empty means any
        # host only in development (OILMILL_DEBUG); in production every connection is refused:
        # the port is published and anyone on the network could send weights as the scale.
        "allowed_ips":              allowed_ips - {"*"},
        "allow_any_peer":           "*" in allowed_ips or (not allowed_ips and _debug_enabled()),
        # tcp_listen: connections open at once, one thread each; one more is closed at the accept.
        # An indicator keeps one open: the rest are reconnections that never closed, or a flood.
        "max_connections":          max(1, int(os.getenv("SCALE_MAX_CONNECTIONS") or 4)),
        # a connection with no data for this long is closed (0: never). The indicator streams frames
        # while it is on, so only a dead or silent peer reaches it, which would keep its place forever.
        "idle_timeout_seconds":     max(0.0, float(os.getenv("SCALE_IDLE_TIMEOUT_SECONDS") or 300)),
    }


# ─── Core reader ──────────────────────────────────────────────────────────────

WARNING_SECONDS = 60.0
# The longest frame of the EGT family is 83 characters (RALL): a longer run without a line end is not
# a scale's, and is dropped up to its line end instead of growing in memory.
MAX_FRAME = 4096
_LINE_END = re.compile(r"[\r\n]+")
# the orchestrator's stop (a rollout, docker stop) and Ctrl+C
STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT)
# a scale's connection that sends nothing is read again this often, a pause looks at a stop this often
READ_TIMEOUT_SECONDS = 2.0
STOP_CHECK_SECONDS = 0.5
# the sender's delivery in progress (one request, 10 s at most) before the process ends
SENDER_STOP_SECONDS = 12.0


class StopFlag:
    """``set``/``is_set`` without the lock of threading.Event: the signal handler sets it, and a lock
    held by the code the signal interrupted (or by a first handler, at a second Ctrl+C) would hang it."""

    def __init__(self):
        self._set = False

    def set(self) -> None:
        self._set = True

    def is_set(self) -> bool:
        return self._set


class FrameSplitter:
    """The frames of a stream read in pieces. Only the new piece is split, and the frame still open is
    kept up to MAX_FRAME characters: beyond, it is dropped up to its line end and ``on_dropped`` is called."""

    def __init__(self, on_dropped):
        self.pending = ""
        self._dropping = False
        self._on_dropped = on_dropped

    def feed(self, chunk: str) -> list:
        *ended, tail = _LINE_END.split(chunk)
        if ended:
            ended[0] = "" if self._dropping else self.pending + ended[0]
            self.pending, self._dropping = tail, False
        elif not self._dropping:
            self.pending += tail
        frames = []
        for part in ended:
            frame = part.strip()
            if len(frame) > MAX_FRAME:  # completed by this piece beyond the limit
                self._on_dropped()
            elif frame:
                frames.append(frame)
        if len(self.pending) > MAX_FRAME:
            self._on_dropped()
            self.pending, self._dropping = "", True
        return frames


class ScaleReader:
    def __init__(self, cfg: dict, backend_url: str, spool_path: Optional[str] = None, health_path: str = HEALTH_FILE):
        self._cfg = cfg
        self._health_path = health_path
        self._backend_url = backend_url
        self._stop = StopFlag()
        self._spool = Spool(spool_path or os.getenv("SCALE_SPOOL_PATH", "/var/lib/oilmill/scale-spool.jsonl"))
        self._wake = threading.Event()
        self._dead_letter_path = os.getenv("SCALE_DEAD_LETTER_PATH", os.path.join(os.path.dirname(self._spool.path) or ".", "scale-rejected.jsonl"))
        # One capture state per scale number, shared by connection threads.
        self._captures: Dict[str, WeightCapture] = {}
        self._lock = threading.Lock()
        # per kind of warning: the events since the last one and when it was written
        self._since_warning: Dict[str, int] = {}
        self._warned_at: Dict[str, float] = {}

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
        if self._cfg.get("allow_any_peer"):
            return True
        return ip in (self._cfg.get("allowed_ips") or set())

    def stop(self, *_signal) -> None:
        """Stop reading and accepting; also the handler of STOP_SIGNALS."""
        self._stop.set()

    def _pause(self, seconds: float) -> None:
        deadline = time.monotonic() + seconds
        while not self._stop.is_set() and (left := deadline - time.monotonic()) > 0:
            time.sleep(min(left, STOP_CHECK_SECONDS))

    def run(self) -> None:
        mode = self._cfg["transport_mode"]
        logger.info(f"Starting in mode={mode!r}")
        sender = threading.Thread(target=self._send_forever, daemon=True)
        sender.start()
        try:
            if mode == "tcp_listen":
                self._tcp_listen()
            elif mode == "tcp_connect":
                self._tcp_connect()
            elif mode == "serial":
                self._serial()
            else:
                logger.error(f"Unknown transport_mode: {mode!r}")
        finally:
            # also when the transport ended on its own: the process ends with it
            self._stop.set()
            self._wake.set()
            sender.join(timeout=SENDER_STOP_SECONDS)
            logger.info("Stopped: the weighings not delivered yet wait in the spool for the next start")

    def _tcp_listen(self) -> None:
        # Every interface of the container, where the published port arrives: the reader accepts
        # only the peers of SCALE_ALLOWED_IPS (below).
        host = self._cfg.get("listen_host", "0.0.0.0")  # noqa: S104
        port = self._cfg.get("listen_port") or self._cfg["scale_port"]
        if port != self._cfg["scale_port"]:
            logger.warning(
                f"Listening on port {port} (SCALE_LISTEN_PORT), not on the settings page's {self._cfg['scale_port']}: "
                "the indicator connects to the server's port published for the reader (OILMILL_SCALE_PORT)"
            )
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind((host, port))
        srv.listen(5)
        srv.settimeout(1.0)
        logger.info(f"Listening on {host}:{port} — waiting for scale to connect")
        if self._cfg.get("allow_any_peer"):
            logger.warning("SCALE_ALLOWED_IPS empty or '*': any host on the network can send weights")
        elif not self._cfg.get("allowed_ips"):
            logger.error(
                "SCALE_ALLOWED_IPS not set: every connection is refused. Set it to the scale "
                "indicator's IP (comma-separated list, or '*' to accept any host)."
            )
        connections = []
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
                connections = [thread for thread in connections if thread.is_alive()]
                if len(connections) >= self._cfg["max_connections"]:
                    conn.close()
                    if (count := self._due_warning("busy")) is not None:
                        logger.warning(
                            f"Connection from {addr[0]} closed: {len(connections)} already open "
                            f"(SCALE_MAX_CONNECTIONS; {count} closed since the last warning)"
                        )
                    continue
                logger.info(f"Scale connected from {addr}")
                conn.settimeout(READ_TIMEOUT_SECONDS)  # its thread sees a stop also while the scale is silent
                t = threading.Thread(target=self._handle_conn, args=(conn,), daemon=True)
                t.start()
                connections.append(t)
        finally:
            srv.close()
            # the frame being read reaches the spool before the process ends
            for thread in connections:
                thread.join(timeout=READ_TIMEOUT_SECONDS + 1)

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
            self._pause(5)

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
                # a wrong baud rate reads noise, maybe without a line end: bounded as a connection
                frames = FrameSplitter(self._warn_dropped)
                while not self._stop.is_set():
                    for frame in frames.feed(ser.read(256).decode("latin-1", errors="ignore")):
                        self._on_frame(frame)
            except Exception as exc:
                logger.error(f"Serial error: {exc} — retrying in 5s")
                self._pause(5)

    def _handle_conn(self, conn: socket.socket) -> None:
        frames = FrameSplitter(self._warn_dropped)
        idle_timeout = self._cfg["idle_timeout_seconds"]
        last_data = time.monotonic()
        try:
            while not self._stop.is_set():
                try:
                    data = conn.recv(4096)
                except socket.timeout:
                    if idle_timeout and time.monotonic() - last_data >= idle_timeout:
                        logger.warning(f"No data for {idle_timeout:g} s (SCALE_IDLE_TIMEOUT_SECONDS): connection closed")
                        break
                    continue
                except OSError:
                    break
                if not data:
                    break
                last_data = time.monotonic()
                for frame in frames.feed(data.decode("latin-1", errors="ignore")):
                    self._on_frame(frame)
        finally:
            try:
                conn.close()
            except OSError:
                pass
            logger.info("Connection closed")

    def _due_warning(self, kind: str) -> Optional[int]:
        """The ``kind`` events since the last warning when one is due, at most every WARNING_SECONDS;
        None otherwise. A stream repeats its events continuously: one line each would flood the log."""
        now = time.monotonic()
        with self._lock:
            count = self._since_warning[kind] = self._since_warning.get(kind, 0) + 1
            last = self._warned_at.get(kind)
            if last is not None and now - last < WARNING_SECONDS:
                return None
            self._since_warning[kind], self._warned_at[kind] = 0, now
        return count

    def _warn_unrecognized(self, raw: str) -> None:
        # an indicator set to another output format captures nothing: the warning says why
        count = self._due_warning("unrecognized")
        if count is None:
            logger.debug(f"Unrecognized frame (len={len(raw)}): {raw!r}")
            return
        logger.warning(
            f"Unrecognized frame (len={len(raw)}, {count} since the last warning): {raw[:100]!r}. "
            "Set the indicator's output to a RALL, READ or PID frame"
        )

    def _warn_dropped(self) -> None:
        # never its data: it is not a frame, and could be anything a host of the network sends
        count = self._due_warning("too_long")
        if count is not None:
            logger.warning(f"Line over {MAX_FRAME} characters dropped ({count} since the last warning): not a scale frame")

    def _on_frame(self, raw: str) -> None:
        parsed = _parse_frame(raw)
        if parsed is None:
            self._warn_unrecognized(raw)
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
        self._ingest(captured, tare, occurred_at, scale_ref(parsed, occurred_at), raw, parsed)

    def _ingest(self, gross_kg: float, tare_kg: Optional[float],
                occurred_at: str, source_ref: str,
                raw_frame: str, parsed: dict) -> None:
        record = {
            "source": "scale_device",
            "source_ref": source_ref,
            "occurred_at": occurred_at,
            # ingest contract v2: the scale sends the gross weight and, when it has one,
            # the tare; without it the backend computes the crates' tare
            "gross_kg": f"{gross_kg:.3f}",
            "tare_kg": f"{tare_kg:.3f}" if tare_kg is not None else None,
            "movement_type": 1,
            "raw": {
                "frame": raw_frame,
                "command": parsed.get("command"),
                "stability": parsed.get("Stability", "").strip(),
                "alibi": parsed.get("Alibi", "").strip(),
                "scale_number": parsed.get("ScaleNumber", "").strip(),
            },
        }
        # The frame-reading thread only appends (fsync'ed) and wakes the sender: a slow or
        # unreachable backend never blocks the serial/TCP reading.
        with self._spool.lock:
            self._spool.append(record)
        self._wake.set()

    # ── delivery from the spool (sender thread) ───────────────────────────────
    def _post(self, records: list):
        url = f"{self._backend_url}/weighings/ingest/"
        return requests.post(url, json={"records": records}, timeout=10, headers=_device_headers())

    def _drop_sent(self, count: int) -> None:
        # appends only add at the end: the first ``count`` records are the ones just sent
        with self._spool.lock:
            self._spool.save(self._spool.load()[count:])

    def deliver_pending(self) -> None:
        """Send the spool in chunks, in order, until it is empty or the backend is not
        available (then the rest waits for the next attempt), or the reader stops."""
        while not self._stop.is_set():
            with self._spool.lock:
                chunk = self._spool.load()[:SEND_CHUNK]
            if not chunk:
                return
            try:
                response = self._post(chunk)
            except requests.RequestException as exc:
                logger.error(f"Backend unreachable ({exc}): {len(chunk)}+ weighing(s) wait in the spool")
                return
            if response.status_code in BAD_RECORD_STATUSES:
                if not self._isolate(chunk):
                    return
                continue
            if not response.ok:
                logger.error(f"Ingest refused with {response.status_code} (configuration?): weighings kept in the spool")
                return
            self._set_aside_invalid(chunk, response)
            self._drop_sent(len(chunk))
            self._mark_alive()  # a long backlog is progress too
            data = response.json()
            logger.info(f"Ingest OK — created={data.get('created')} duplicates={data.get('duplicates')} conflicts={data.get('conflicts')}")

    def _set_aside_invalid(self, chunk: list, response) -> None:
        for item in (response.json() or {}).get("results", []):
            if item.get("status") == "invalid" and 0 <= item.get("index", -1) < len(chunk):
                self._dead_letter(chunk[item["index"]], item.get("detail", "invalid"))

    def _isolate(self, chunk: list) -> bool:
        """One by one after a 400/422: bad records to the dead-letter file, good ones sent.
        False when the backend became unavailable meanwhile (stop, retry later)."""
        for record in chunk:
            try:
                response = self._post([record])
            except requests.RequestException:
                return False
            if response.status_code in BAD_RECORD_STATUSES:
                self._dead_letter(record, f"HTTP {response.status_code}: {response.text[:300]}")
            elif not response.ok:
                return False
            else:
                self._set_aside_invalid([record], response)
            self._drop_sent(1)
        return True

    def _dead_letter(self, record: dict, reason: str) -> None:
        os.makedirs(os.path.dirname(self._dead_letter_path) or ".", exist_ok=True)
        with open(self._dead_letter_path, "a", encoding="utf-8") as handle:
            handle.write(json.dumps({**record, "reason": reason}) + "\n")
        logger.error(f"Weighing {record.get('source_ref')} refused by the backend: {reason}")

    HEARTBEAT_SECONDS = 300

    def _heartbeat(self) -> None:
        """Tell the backend this reader is alive even without weighings (dashboard)."""
        try:
            requests.post(f"{self._backend_url}/devices/heartbeat/", timeout=5, headers=_device_headers())
        except requests.RequestException:
            pass  # the backend may be down: the spool takes care of the weighings

    def _mark_alive(self) -> None:
        # a file that cannot be written fails the healthcheck, never the reader
        try:
            with open(self._health_path, "a"):
                os.utime(self._health_path)
        except OSError:
            pass

    def _send_forever(self, every_seconds: float = 30.0) -> None:
        last_heartbeat = 0.0
        while not self._stop.is_set():
            self._mark_alive()
            self._wake.wait(every_seconds)
            self._wake.clear()
            if self._stop.is_set():
                break
            try:
                self.deliver_pending()
            except Exception:
                logger.exception("Spool delivery failed")
            if time.monotonic() - last_heartbeat >= self.HEARTBEAT_SECONDS:
                self._heartbeat()
                last_heartbeat = time.monotonic()


# ─── Entry point ──────────────────────────────────────────────────────────────

def _exit_while_booting(_signum, _frame) -> None:
    raise SystemExit(0)  # nothing read yet, nothing to save


def main() -> None:
    for signum in STOP_SIGNALS:
        signal.signal(signum, _exit_while_booting)
    backend_url = os.getenv("BACKEND_URL", "http://backend:8010/api/v1")
    logger.info(f"Booting — backend={backend_url}")

    remote = _fetch_remote_config(backend_url)
    cfg = _build_config(remote)

    mode = cfg["transport_mode"]
    if mode == "tcp_listen":
        logger.info(f"Mode: listen on {cfg['listen_host']}:{cfg['listen_port']}")
    elif mode == "tcp_connect":
        logger.info(f"Mode: connect to scale at {cfg['scale_host']}:{cfg['scale_port']}")
    elif mode == "serial":
        logger.info(f"Mode: serial {cfg['serial_port']} @ {cfg['baudrate']} baud")

    logger.info(
        f"Parser: only_stable={cfg['only_stable']}  "
        f"zero_band={cfg['zero_band_kg']}kg (one weighing per load)"
    )

    reader = ScaleReader(cfg=cfg, backend_url=backend_url)
    for signum in STOP_SIGNALS:
        signal.signal(signum, reader.stop)
    reader.run()  # returns after a stop: the process exits with 0


if __name__ == "__main__":
    main()
