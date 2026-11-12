"""Scale frames go through the socket reader's parser and WeightCapture: one reading per load."""

import socket
import threading
import time
from decimal import Decimal
from random import Random

import pytest

from oilmill_sim import egt
from oilmill_sim.runtime import Runtime
from oilmill_sim.scale import Indicator, TcpLink


def _stream(rng, loads, hz, idle_frames=6):
    """Everything the indicator sends for ``loads``: empty platform, load, empty platform..."""
    state = egt.IndicatorState()
    frames = list(egt.zero_frames(state, idle_frames))
    for load in loads:
        frames.extend(frame for _phase, frame in egt.load_frames(rng, state, load, hz=hz))
        frames.extend(egt.zero_frames(state, idle_frames))
    return frames


def _captured(socket_reader, frames, **capture_options):
    capture = socket_reader.WeightCapture(**capture_options)
    readings = []
    for frame in frames:
        parsed = socket_reader._parse_frame(frame)
        assert parsed is not None and parsed["command"] == "RALL", frame
        reading = capture.feed(socket_reader._gross_kg(parsed), socket_reader._is_stable(parsed))
        if reading is not None:
            readings.append((reading, socket_reader._tare_kg(parsed)))
    return readings


def test_a_frame_is_a_rall_frame_with_gross_tare_stability_and_alibi(socket_reader):
    state = egt.IndicatorState(scale_number=2)
    parsed = socket_reader._parse_frame(egt.rall_frame(state, stable=True, gross_kg=Decimal("412.5"), tare_kg=Decimal("25.0")))
    assert parsed["command"] == "RALL"
    assert (socket_reader._gross_kg(parsed), socket_reader._tare_kg(parsed), socket_reader._is_stable(parsed)) == (412.5, 25.0, True)
    assert (parsed["ScaleNumber"], parsed["Gross_UM"], parsed["Tare_UM"], parsed["Alibi"]) == ("2", "kg", "kg", "000000004711")
    unstable = socket_reader._parse_frame(egt.rall_frame(state, stable=False, gross_kg=Decimal("0.0")))
    assert socket_reader._is_stable(unstable) is False
    assert socket_reader._tare_kg(unstable) is None  # no tare on the indicator: the backend counts the crates


@pytest.mark.parametrize("seed", range(25))
@pytest.mark.parametrize("hz", [1.0, 2.0, 5.0])
def test_every_load_gives_exactly_one_reading_with_its_weight(socket_reader, seed, hz):
    rng = Random(seed)
    loads = [egt.random_load(rng) for _ in range(6)]
    readings = _captured(socket_reader, _stream(rng, loads, hz))
    assert readings == [(float(load.gross_kg), float(load.tare_kg) or None) for load in loads]


def test_the_reader_needs_the_platform_empty_again_for_the_next_load(socket_reader):
    rng = Random(7)
    load = egt.Load(Decimal("300.0"))
    state = egt.IndicatorState()
    frames = [frame for phase, frame in egt.load_frames(rng, state, load, hz=2) if phase != egt.PHASE_EMPTY]
    # the same load put down twice without a stable zero in between: still one weighing
    frames += [frame for _phase, frame in egt.load_frames(rng, state, load, hz=2)]
    assert len(_captured(socket_reader, frames)) == 1


def test_loads_are_plausible_and_on_the_display_step():
    rng = Random(11)
    loads = [egt.random_load(rng) for _ in range(400)]
    assert all(Decimal("30") <= load.gross_kg <= Decimal("950") and load.gross_kg % egt.DIVISION == 0 for load in loads)
    assert any(load.tare_kg > 0 for load in loads) and any(load.tare_kg == 0 for load in loads)
    assert all(load.gross_kg - load.tare_kg > 2 for load in loads)  # above the reader's zero band


def test_a_reader_that_drops_the_connection_gets_a_growing_backoff():
    """The reader accepts and closes at once (this host not in SCALE_ALLOWED_IPS): the indicator
    must back off, not reconnect in a loop."""
    server = socket.create_server(("127.0.0.1", 0))
    port = server.getsockname()[1]

    def drop():
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            conn.close()

    threading.Thread(target=drop, daemon=True).start()
    waits = []
    stop = threading.Event()

    def sleep(seconds):
        waits.append(seconds)
        if seconds < 1:
            time.sleep(0.01)  # frame periods: give the peer's reset time to arrive
        elif len([w for w in waits if w >= 1]) >= 4:
            stop.set()
        return True

    runtime = Runtime(stop=stop, sleep=sleep)
    link = TcpLink(runtime, "127.0.0.1", port)
    assert link.connect()
    assert Indicator(runtime, Random(1), link, hz=2).idle(600) is False  # stopped while backing off
    server.close()
    assert [w for w in waits if w >= 1] == [1.0, 2.0, 4.0, 8.0]


def test_the_frame_stream_reaches_the_reader_over_tcp(socket_reader):
    """The indicator connects to a listening socket (as to the reader in tcp_listen mode) and the
    reader's line splitting gets whole frames: one weighing per load."""
    server = socket.create_server(("127.0.0.1", 0))
    port = server.getsockname()[1]
    received = bytearray()

    def accept():
        conn, _ = server.accept()
        with conn:
            while chunk := conn.recv(4096):
                received.extend(chunk)

    reader = threading.Thread(target=accept, daemon=True)
    reader.start()
    runtime = Runtime(sleep=lambda _seconds: True)  # no pacing in the test
    link = TcpLink(runtime, "127.0.0.1", port)
    rng = Random(5)
    indicator = Indicator(runtime, rng, link, hz=2)
    assert link.connect()
    loads = [egt.random_load(rng) for _ in range(3)]
    for load in loads:
        assert indicator.idle(2)
        assert indicator.weigh(load)
    link.close()
    reader.join(timeout=5)
    server.close()

    frames = [line for line in received.decode("ascii").split("\r\n") if line]
    assert len({len(frame) for frame in frames}) == 1 and len(frames[0]) == egt.RALL_LENGTH
    assert [gross for gross, _tare in _captured(socket_reader, frames)] == [float(load.gross_kg) for load in loads]
    assert indicator.loads == 3
