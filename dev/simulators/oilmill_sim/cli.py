"""python -m oilmill_sim <forklift|scale|customers|office> [options]

Every option has an environment variable (SIM_*), which is how the compose override
(dev/simulators/compose.yml) sets them; the command line wins.
"""

from __future__ import annotations

import argparse
import logging
import os
import random
import secrets
from pathlib import Path

from . import customers, forklift, k54, office, scale
from .api import Backend
from .runtime import Runtime

log = logging.getLogger("sim")

# seconds between two events when neither the options nor SIM_MIN/MAX_INTERVAL say otherwise
DEFAULT_INTERVALS = {"forklift": (60.0, 240.0), "scale": (120.0, 360.0), "customers": (120.0, 300.0), "office": (60.0, 180.0)}


def _env(name: str, default: str | None = None) -> str | None:
    value = os.getenv(name)
    return default if value is None or not value.strip() else value.strip()


def _env_bool(name: str) -> bool:
    return (_env(name, "") or "").lower() in {"1", "true", "yes", "on"}


def _share(text) -> float:
    value = float(text)
    if not 0.0 <= value <= 1.0:
        raise argparse.ArgumentTypeError("deve essere tra 0 e 1")
    return value


def _seconds(text) -> float:
    value = float(text)
    if value < 0:
        raise argparse.ArgumentTypeError("deve essere >= 0")
    return value


def _rate(text) -> float:
    value = float(text)
    if not 0 < value <= 50:
        raise argparse.ArgumentTypeError("deve essere tra 0 (escluso) e 50")
    return value


def _count(text) -> int:
    value = int(text)
    if value < 0:
        raise argparse.ArgumentTypeError("deve essere >= 0 (0 = senza limite)")
    return value


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m oilmill_sim", description="Simulatori di sviluppo di OilMillSoft.")
    commands = parser.add_subparsers(dest="command", required=True, metavar="{forklift,scale,customers,office}")

    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--min-interval", type=_seconds, help="secondi minimi tra due eventi (SIM_MIN_INTERVAL)")
    common.add_argument("--max-interval", type=_seconds, help="secondi massimi tra due eventi (SIM_MAX_INTERVAL)")
    common.add_argument("--count", type=_count, default=_count(_env("SIM_COUNT", "0")),
                        help="eventi da generare, 0 = senza limite (SIM_COUNT)")
    common.add_argument("--seed", default=_env("SIM_SEED"),
                        help="seme: stesso seme, stessa sequenza di dati (SIM_SEED; vuoto = casuale, stampato all'avvio)")
    common.add_argument("--dry-run", action="store_true", default=_env_bool("SIM_DRY_RUN"),
                        help="mostra cosa farebbe senza scrivere, inviare o modificare nulla (SIM_DRY_RUN)")
    common.add_argument("--tz", default=_env("SIM_TZ", "Europe/Rome"), help="fuso orario delle righe del muletto (SIM_TZ)")
    common.add_argument("--verbose", action="store_true", default=_env_bool("SIM_VERBOSE"), help="log di debug (SIM_VERBOSE)")

    api = argparse.ArgumentParser(add_help=False)
    api.add_argument("--backend-url", default=_env("SIM_BACKEND_URL", "http://localhost:8010"),
                     help="indirizzo del backend (SIM_BACKEND_URL)")
    api.add_argument("--username", default=_env("SIM_USERNAME", "simulatore"), help="utente di ruolo ufficio (SIM_USERNAME)")
    api.add_argument("--password", default=_env("SIM_PASSWORD"), help="password (SIM_PASSWORD)")
    api.add_argument("--password-file", type=Path, default=Path(_env("SIM_PASSWORD_FILE", "/run/oilmill-sim/password")),
                     help="file con la password, se --password manca: quella generata da sim-account (SIM_PASSWORD_FILE)")

    fork = commands.add_parser("forklift", parents=[common, api], help="muletto Extrim K54: righe nel log letto dal daemon")
    fork.add_argument("--log", type=Path, default=Path(_env("SIM_FORKLIFT_LOG", "/data/forklift/extrim.log")),
                      help="log del K54 seguito dal daemon di ingestion (SIM_FORKLIFT_LOG)")
    fork.add_argument("--unknown-share", type=_share, default=_share(_env("SIM_UNKNOWN_SHARE", "0.15")),
                      help="quota di codici cliente sconosciuti, pesate da assegnare (SIM_UNKNOWN_SHARE)")
    fork.add_argument("--codes", default=_env("SIM_CODES"),
                      help="codici cliente fissi, separati da virgole: nessuna chiamata al backend (SIM_CODES)")
    fork.add_argument("--codes-refresh", type=_seconds, default=_seconds(_env("SIM_CODES_REFRESH", "300")),
                      help="ogni quanti secondi rileggere i codici dei clienti (SIM_CODES_REFRESH)")

    sc = commands.add_parser("scale", parents=[common], help="bilancia EGT: frame RALL in TCP verso il socket reader")
    sc.add_argument("--host", default=_env("SIM_SCALE_HOST", "localhost"), help="host del socket reader (SIM_SCALE_HOST)")
    sc.add_argument("--port", type=int, default=int(_env("SIM_SCALE_PORT", "9001")), help="porta (SIM_SCALE_PORT)")
    sc.add_argument("--frame-hz", type=_rate, default=_rate(_env("SIM_FRAME_HZ", "2")), help="frame al secondo (SIM_FRAME_HZ)")
    sc.add_argument("--scale-number", type=int, choices=range(10), default=int(_env("SIM_SCALE_NUMBER", "1")),
                    help="numero della bilancia nei frame (SIM_SCALE_NUMBER)")

    cu = commands.add_parser("customers", parents=[common, api], help="nuovi clienti tramite l'API")
    cu.add_argument("--company-share", type=_share, default=_share(_env("SIM_COMPANY_SHARE", "0.2")),
                    help="quota di aziende (SIM_COMPANY_SHARE)")
    cu.add_argument("--member-share", type=_share, default=_share(_env("SIM_MEMBER_SHARE", "0.4")),
                    help="quota di soci (SIM_MEMBER_SHARE)")
    cu.add_argument("--incomplete-share", type=_share, default=_share(_env("SIM_INCOMPLETE_SHARE", "0.25")),
                    help="quota di clienti con dati incompleti, da correggere (SIM_INCOMPLETE_SHARE)")

    of = commands.add_parser("office", parents=[common, api], help="ufficio e tablet: validazioni, coda, moliture, ritiri")
    of.add_argument("--min-milling", type=_seconds, default=_seconds(_env("SIM_MIN_MILLING", "300")),
                    help="secondi minimi di una molitura prima di completarla (SIM_MIN_MILLING)")
    of.add_argument("--collect-after", type=_seconds, default=_seconds(_env("SIM_COLLECT_AFTER", "600")),
                    help="secondi tra completamento e ritiro (SIM_COLLECT_AFTER)")
    of.add_argument("--assign-after", type=_seconds, default=_seconds(_env("SIM_ASSIGN_AFTER", "900")),
                    help="secondi prima di assegnare un cliente a una pesata da assegnare (SIM_ASSIGN_AFTER)")
    return parser


def _intervals(parser: argparse.ArgumentParser, args) -> tuple[float, float]:
    default_min, default_max = DEFAULT_INTERVALS[args.command]
    low = args.min_interval if args.min_interval is not None else _seconds(_env("SIM_MIN_INTERVAL", str(default_min)))
    high = args.max_interval if args.max_interval is not None else _seconds(_env("SIM_MAX_INTERVAL", str(default_max)))
    if high < low:
        parser.error(f"intervallo non valido: minimo {low} s, massimo {high} s")
    return low, high


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    low, high = _intervals(parser, args)
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(name)s %(levelname)s %(message)s", datefmt="%Y-%m-%d %H:%M:%S")
    for noisy in ("urllib3", "requests"):
        logging.getLogger(noisy).setLevel(logging.WARNING)

    needs_api = args.command == "office" or (args.command == "forklift" and not args.codes) or (
        args.command == "customers" and not args.dry_run)
    if needs_api and not args.password:
        try:
            args.password = args.password_file.read_text().strip()
        except OSError:
            pass
    if needs_api and not args.password:
        parser.error(f"serve la password dell'utente simulatore: --password, SIM_PASSWORD o {args.password_file}")

    seed = args.seed or str(secrets.randbelow(1_000_000))
    log.info("%s: seme %s, intervallo %.0f-%.0f s, eventi %s", args.command, seed, low, high, args.count or "senza limite")
    rng = random.Random(f"{seed}:{args.command}")  # str seeds are stable across runs and Python versions
    runtime = Runtime(tz=args.tz)
    runtime.install_signal_handlers()
    backend = Backend(args.backend_url, args.username, args.password) if needs_api else None
    paced = {"min_interval": low, "max_interval": high, "count": args.count, "dry_run": args.dry_run}

    if args.command == "forklift":
        static = [code.strip() for code in args.codes.split(",") if code.strip()] if args.codes else None
        unusable = [code for code in static or [] if not k54.usable_code(code)]
        if unusable:
            parser.error(f"codici non leggibili dal parser del K54 (solo cifre, non di 6 cifre): {', '.join(unusable)}")
        codebook = forklift.CodeBook(backend, refresh_seconds=args.codes_refresh, static=static)
        forklift.run(runtime, rng, codebook, log_path=args.log, unknown_share=args.unknown_share, **paced)
    elif args.command == "scale":
        scale.run(runtime, rng, host=args.host, port=args.port, hz=args.frame_hz, scale_number=args.scale_number, **paced)
    elif args.command == "customers":
        customers.run(runtime, rng, backend, company_share=args.company_share, member_share=args.member_share,
                      incomplete_share=args.incomplete_share, **paced)
    else:
        office.run(runtime, rng, backend, min_milling=args.min_milling, collect_after=args.collect_after,
                   assign_after=args.assign_after, **paced)
    log.info("%s: terminato", args.command)
    return 0
