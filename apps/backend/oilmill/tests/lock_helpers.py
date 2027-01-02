"""Deterministic interleavings of two services under their row locks (the lock order of
docs/specs/amministrazione-sian-pacchetti.md §1.4), for the ``transaction=True`` tests.

``interleave`` runs a *leader* and a *follower* in two threads, each with its own connection. The
leader runs until its first lock (the first of its ``points`` that returns: a lock function of a
service module), then waits until the follower has taken its own first lock as well or is waiting
for a lock the leader holds (``pg_blocking_pids``, the lock manager read live); only then both go
on. Two services that take their rows in opposite orders both get their first row and then wait
for each other: Postgres detects the deadlock and aborts one of them (an error the caller asserts
against). Two services in the same order meet at their first lock: the follower waits there, and
the result says so (``overlap == "follower_waiting"``). No sleeps decide anything: the polling
only waits for the state it names.

``run_concurrently`` starts N calls at once (a barrier), for the races where no order is forced."""

import threading
import time

from django.db import close_old_connections, connection

TIMEOUT = 15


def backend_pid():
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_backend_pid()")
        return cursor.fetchone()[0]


def is_blocked(pid) -> bool:
    """Whether the backend ``pid`` is waiting for a lock now (not a per-transaction snapshot)."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT cardinality(pg_blocking_pids(%s)) > 0", [pid])
        return cursor.fetchone()[0]


def run_concurrently(n, fn, *, timeout=TIMEOUT):
    """Run ``fn(index)`` for every ``index`` in ``range(n)``, each in its own thread and connection,
    all released at once by a barrier. Returns ``(answers, errors)``: ``answers[index]`` is what
    ``fn`` returned (None if it raised), ``errors`` the ``(index, exception)`` pairs it raised, in
    the order they happened."""
    barrier = threading.Barrier(n)
    answers, errors = [None] * n, []

    def run(index):
        close_old_connections()
        try:
            barrier.wait(timeout=timeout)
            answers[index] = fn(index)
        except Exception as exc:  # reported to the test
            errors.append((index, exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(index,)) for index in range(n)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=timeout * 2)
    assert not any(thread.is_alive() for thread in threads), "a thread is still running"
    return answers, errors


def interleave(monkeypatch, leader, follower, *, refusals=(), timeout=TIMEOUT):
    """Run ``leader`` and ``follower``, each ``(name, call, points)`` with ``points`` the
    ``(module, attribute)`` lock functions after which the thread has its first lock. Returns
    ``{"outcomes": {name: "ok" | code}, "errors": [(name, exception)], "overlap": ...}``:
    ``refusals`` are the exception classes with a ``code`` that count as an outcome (a 409),
    anything else is an error (a deadlock among them); ``overlap`` is ``"both_locked"`` (the two
    held their first locks together) or ``"follower_waiting"`` (the follower waited at its first
    lock for the leader)."""
    local = threading.local()
    leader_locked, follower_locked, follower_ready = threading.Event(), threading.Event(), threading.Event()
    state = {"overlap": None, "follower_pid": None}

    def after(point):
        if getattr(local, "passed", True) or point not in local.points:
            return  # another thread (the test's), or the first lock already passed
        local.passed = True
        if local.role == "follower":
            follower_locked.set()
            return
        leader_locked.set()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            blocked = is_blocked(state["follower_pid"])
            # read after the lock manager: a follower past its first lock may already wait at its next one
            if follower_locked.is_set():
                state["overlap"] = "both_locked"
                return
            if blocked:
                state["overlap"] = "follower_waiting"
                return
            time.sleep(0.005)
        raise AssertionError("the follower neither took its first lock nor waited for one")

    def wrap(point, original):
        def wrapper(*args, **kwargs):
            result = original(*args, **kwargs)
            after(point)
            return result

        return wrapper

    for point in {point for _name, _call, points in (leader, follower) for point in points}:
        module, attribute = point
        monkeypatch.setattr(module, attribute, wrap(point, getattr(module, attribute)))

    outcomes, errors = {}, []

    def run(role, name, call, points):
        close_old_connections()
        local.role, local.points, local.passed = role, set(points), False
        try:
            if role == "follower":
                state["follower_pid"] = backend_pid()
                follower_ready.set()
                assert leader_locked.wait(timeout), "the leader never took its first lock"
            else:
                assert follower_ready.wait(timeout), "the follower never started"
            call()
            outcomes[name] = "ok"
        except refusals as exc:
            outcomes[name] = exc.code
        except Exception as exc:  # a deadlock, or an assertion of the interleaving
            errors.append((name, exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(role, *spec)) for role, spec in (("leader", leader), ("follower", follower))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=timeout * 2)
    assert not any(thread.is_alive() for thread in threads), "a thread is still running"
    return {"outcomes": outcomes, "errors": errors, "overlap": state["overlap"]}
