"""Platform scale: an EGT indicator streaming RALL frames to the socket reader over TCP.

The socket reader in ``tcp_listen`` mode (port 9001, apps/backend/oilmill/socket_reader_service.py)
waits for the indicator to connect, as the real one does. Frames flow all the time: zero while
the platform is empty, then each load rising and unstable, stable for a few seconds, and back
to zero (oilmill_sim.egt). The reader turns each load into one weighing "scale_device" through
its spool and the ingest API with the scale's device key.
"""

from __future__ import annotations

import logging
import socket
from random import Random

from . import egt
from .runtime import Backoff, Runtime

log = logging.getLogger("sim.scale")

TERMINATOR = "\r\n"


class LinkDown(Exception):
    pass


class TcpLink:
    # a connection that carried this many frames was a real one: only then the backoff resets
    HEALTHY_FRAMES = 10

    def __init__(self, runtime: Runtime, host: str, port: int):
        self.runtime = runtime
        self.host = host
        self.port = port
        self.sock: socket.socket | None = None
        self.backoff = Backoff(first=1.0, maximum=30.0)
        self.connections = 0
        self.frames_sent = 0

    def connect(self) -> bool:
        """Connect, retrying with backoff; False when stopped first. A reader that accepts and
        drops the connection at once (e.g. this host not in SCALE_ALLOWED_IPS) gets the same
        backoff as one that refuses it, never a reconnect loop."""
        if self.connections and self.frames_sent < self.HEALTHY_FRAMES:
            delay = self.backoff.next()
            log.warning("il lettore %s:%s ha chiuso subito il collegamento (SCALE_ALLOWED_IPS?): nuovo tentativo tra %.0f s",
                        self.host, self.port, delay)
            if not self.runtime.wait(delay):
                return False
        while not self.runtime.stopping:
            try:
                self.sock = socket.create_connection((self.host, self.port), timeout=5)
                self.sock.settimeout(5)
                self.connections += 1
                self.frames_sent = 0
                log.info("collegata al lettore della bilancia %s:%s", self.host, self.port)
                return True
            except OSError as exc:
                delay = self.backoff.next()
                log.warning("lettore %s:%s non raggiungibile (%s): nuovo tentativo tra %.0f s",
                            self.host, self.port, exc.strerror or exc.__class__.__name__, delay)
                if not self.runtime.wait(delay):
                    return False
        return False

    def send(self, frame: str) -> None:
        if self.sock is None:
            raise LinkDown("non collegata")
        try:
            self.sock.sendall((frame + TERMINATOR).encode("ascii"))
        except OSError as exc:
            self.close()
            raise LinkDown(exc.strerror or exc.__class__.__name__) from exc
        self.frames_sent += 1
        if self.frames_sent == self.HEALTHY_FRAMES:
            self.backoff.reset()

    def close(self) -> None:
        if self.sock is not None:
            try:
                self.sock.close()
            except OSError:
                pass
            self.sock = None


class PrintLink:
    """Dry run: the frames on stdout, a run of identical frames on one line."""

    def __init__(self):
        self.last: str | None = None
        self.repeat = 0

    def connect(self) -> bool:
        return True

    def send(self, frame: str) -> None:
        if frame == self.last:
            self.repeat += 1
            return
        self.flush()
        self.last, self.repeat = frame, 1

    def flush(self) -> None:
        if self.last is not None:
            print(self.last + (f"  (x{self.repeat})" if self.repeat > 1 else ""), flush=True)

    def close(self) -> None:
        self.flush()
        self.last, self.repeat = None, 0


class Indicator:
    def __init__(self, runtime: Runtime, rng: Random, link, *, hz: float, scale_number: int = 1):
        self.runtime = runtime
        self.rng = rng
        self.link = link
        self.period = 1.0 / hz
        self.hz = hz
        self.state = egt.IndicatorState(scale_number=scale_number)
        self.loads = 0

    def _send(self, frame: str) -> bool:
        """Send one frame and wait a frame period; False when stopped. LinkDown propagates."""
        self.link.send(frame)
        return self.runtime.wait(self.period)

    def _reconnect(self, reason: str) -> bool:
        log.warning("collegamento perso (%s): riconnessione", reason)
        self.link.close()
        return self.link.connect()

    def idle(self, seconds: float) -> bool:
        """Empty platform for ``seconds``; False when stopped."""
        remaining = max(1, round(seconds * self.hz))
        while remaining > 0:
            try:
                for frame in egt.zero_frames(self.state, remaining):
                    if not self._send(frame):
                        return False
                    remaining -= 1
            except LinkDown as exc:
                if not self._reconnect(str(exc)):
                    return False
        return True

    def weigh(self, load: egt.Load) -> bool:
        """Stream one load; True once the reader has had its stable frames. A connection lost
        before that starts the load again from the empty platform."""
        while not self.runtime.stopping:
            stable_sent = False
            try:
                for phase, frame in egt.load_frames(self.rng, self.state, load, hz=self.hz):
                    self.link.send(frame)
                    if phase == egt.PHASE_STABLE and not stable_sent:
                        stable_sent = True
                        self.loads += 1
                        log.info("carico #%d stabile: lordo %s kg, tara %s kg", self.loads, load.gross_kg, load.tare_kg)
                    if not self.runtime.wait(self.period):
                        return stable_sent
                return True
            except LinkDown as exc:
                if not self._reconnect(str(exc)):
                    return stable_sent
                if stable_sent:
                    return True
        return False


def run(runtime: Runtime, rng: Random, *, host: str, port: int, hz: float, scale_number: int,
        min_interval: float, max_interval: float, count: int, dry_run: bool) -> int:
    link = PrintLink() if dry_run else TcpLink(runtime, host, port)
    log.info("bilancia EGT (RALL, %.1f frame/s) verso %s:%s%s", hz, host, port, " (dry run: frame su stdout)" if dry_run else "")
    indicator = Indicator(runtime, rng, link, hz=hz, scale_number=scale_number)
    if not link.connect():
        return 0
    try:
        idle_seconds = 2.0  # a moment at zero first: the reader arms on an empty platform
        while not runtime.stopping:
            if not indicator.idle(idle_seconds) or not indicator.weigh(egt.random_load(rng)):
                break
            if count and indicator.loads >= count:
                indicator.idle(2.0)  # leave the platform empty, then stop
                log.info("%d carichi: fine", indicator.loads)
                break
            idle_seconds = rng.uniform(min_interval, max_interval)
    finally:
        link.close()
    return indicator.loads
