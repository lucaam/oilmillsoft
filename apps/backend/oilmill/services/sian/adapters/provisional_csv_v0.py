"""``provisional_csv_v0``: the provisional, **unofficial** export of the SIAN register
(docs/specs/amministrazione-parere-ondata-f.md §2, "Export provisional_csv_v0", which prevails on
amministrazione-sian-pacchetti.md §9.3). It is not the S-AGE-ABAA-C3-11002 layout: it serves the
review and the manual entry on the portal, with more columns than needed so that the mapping to
OPERREGI will be one to one.

A ZIP named ``sian-<establishment code or "stabilimento">-<YYYYMMDD-HHMM>-<id>.zip`` (never a
customer's identifier) with:
- ``LEGGIMI.txt``: what the format is, the establishment, the generation time, the sha256 of the
  files;
- ``operazioni.csv``: one row per line in the order (date, ``registration_seq``), UTF-8, ``;``,
  decimal point, dates ``YYYY-MM-DD``, flags ``S``/``N``; columns ``OPERATION_COLUMNS``;
- ``soggetti.csv`` (ANAGFCTO, provisional): ``SUBJECT_COLUMNS``;
- ``recipienti.csv`` (ANAGSILO, provisional): ``TANK_COLUMNS``, the capacity in kg.

The outcome is ``esiti.csv`` with ``id_riga;revisione;esito;numero_operazione_sian;messaggio``,
``esito`` one of ``ACQUISITA``, ``ACQUISITA_CON_ERRORI``, ``RESPINTA``, ``IN_LAVORAZIONE``.
"""

import csv
import hashlib
import io
import re
import zipfile

from django.utils import timezone

from ... import compliance
from .. import CHANGE_CODES, LOAD_CODES, TRANSFER_CODES, UNLOAD_CODES, text
from .base import Adapter, OutcomeFileInvalid, OutcomeLine

README = (
    "Formato provvisorio OilMillSoft provisional_csv_v0. Non è il tracciato S-AGE-ABAA-C3-11002: serve alla "
    "revisione e all'inserimento manuale sul portale."
)
OPERATION_COLUMNS = (
    "id_riga", "revisione", "numero_registrazione_interno", "azione", "id_riga_originale", "numero_operazione_sian_originale",
    "data_operazione", "codice_operazione", "campagna", "conto_terzi",
    "cuaa_soggetto", "codice_soggetto_sian", "denominazione_soggetto", "committente",
    "codice_recipiente", "codice_recipiente_destinazione", "lotto",
    "kg_olive", "kg_olio_carico", "kg_olio_scarico", "litri_carico", "litri_scarico", "kg_perdite_cali",
    "categoria_inizio", "categoria_fine", "origine_macroarea", "origine_specifica", "biologico_in_conversione",
    "estratto_a_freddo", "prima_spremitura_a_freddo", "dop_igp",
    "tipo_documento", "numero_documento", "data_documento", "note", "motivo_rettifica",
)
SUBJECT_COLUMNS = ("cuaa", "codice_soggetto_sian", "denominazione", "comune_istat", "tipo_soggetto", "provincia")
TANK_COLUMNS = ("codice_recipiente", "descrizione", "capacita_kg", "tipo")
OUTCOME_COLUMNS = ("id_riga", "revisione", "esito", "numero_operazione_sian", "messaggio")
ACTIONS = {"insert": "I", "update": "M", "cancel": "C"}
OUTCOMES = {"ACQUISITA": "accepted", "ACQUISITA_CON_ERRORI": "accepted_with_errors", "RESPINTA": "rejected",
            "IN_LAVORAZIONE": "processing"}
LOSS_CODES = frozenset({"SP", "TP1"})
PRODUCTION_CODES = frozenset({"T0A", "T0B"})
SAFE_NAME = re.compile(r"[^A-Za-z0-9_-]+")


def _flag(value) -> str:
    return "S" if value else "N"


def _date(value) -> str:
    return value.isoformat() if value else ""


def _one_line(value) -> str:
    return " ".join((value or "").split())


def quantities(operation) -> dict:
    """The quantity columns of a line by what its code does (carico, scarico, perdite e cali)."""
    code = operation.code.code if operation.code_id else ""
    kg, liters = text(operation.oil_kg) or "", text(operation.oil_liters) or ""
    columns = {"kg_olio_carico": "", "kg_olio_scarico": "", "litri_carico": "", "litri_scarico": "", "kg_perdite_cali": ""}
    if code in LOSS_CODES:
        columns["kg_perdite_cali"] = kg
    elif code in PRODUCTION_CODES or code in LOAD_CODES:
        columns["kg_olio_carico"] = kg
    elif code in ("TL", "TL1", "L", "L1"):
        columns["kg_olio_scarico"] = kg
        columns["litri_carico"] = liters
    elif code in UNLOAD_CODES:
        columns["kg_olio_scarico"] = kg
    elif code in TRANSFER_CODES or code in CHANGE_CODES:
        columns["kg_olio_scarico"] = kg
        columns["kg_olio_carico"] = kg
    elif code in ("T9", "TL2", "L2"):
        columns["litri_scarico"] = liters
    else:
        columns["kg_olio_carico"] = kg
        columns["litri_carico"] = liters
    return columns


def subject_type(customer) -> str:
    """``PF`` (a person: a 16-character tax code) or ``PG`` (an entity with a VAT number)."""
    if len((customer.tax_code or "").strip()) == 16:
        return "PF"
    if (customer.vat_number or "").strip():
        return "PG"
    return ""


def operation_row(operation) -> dict:
    customer = operation.customer if operation.customer_id else None
    third = bool(operation.is_third_party)
    certification = (operation.certification or "").upper()
    return {
        "id_riga": operation.id,
        "revisione": operation.revision,
        "numero_registrazione_interno": operation.registration_seq or "",
        "azione": ACTIONS.get(operation.action, "I"),
        "id_riga_originale": operation.corrects_id or "",
        "numero_operazione_sian_originale": getattr(operation, "original_sian_number", "") or "",
        "data_operazione": _date(operation.operation_date),
        "codice_operazione": operation.code.code if operation.code_id else "",
        "campagna": operation.campaign.label,
        "conto_terzi": _flag(third),
        "cuaa_soggetto": compliance.effective_cuaa(customer) if customer is not None and third else "",
        "codice_soggetto_sian": customer.sian_subject_code if customer is not None and third else "",
        "denominazione_soggetto": customer.full_name if customer is not None and third else "",
        "committente": "",
        "codice_recipiente": operation.tank.sian_code if operation.tank_id else "",
        "codice_recipiente_destinazione": operation.tank_to.sian_code if operation.tank_to_id else "",
        "lotto": operation.bottling_run.lot_code if operation.bottling_run_id else "",
        "kg_olive": text(operation.olives_kg) or "",
        **quantities(operation),
        "categoria_inizio": operation.category,
        "categoria_fine": operation.category_end,
        "origine_macroarea": operation.origin_code,
        "origine_specifica": operation.origin_specific,
        "biologico_in_conversione": _flag(operation.is_organic),
        "estratto_a_freddo": _flag(operation.cold_extraction),
        "prima_spremitura_a_freddo": _flag(operation.first_cold_pressing),
        "dop_igp": certification,
        "tipo_documento": operation.document_type,
        "numero_documento": "vedasi note" if operation.document_type == "see_notes" else operation.document_number,
        "data_documento": _date(operation.document_date),
        "note": _one_line(operation.notes),
        "motivo_rettifica": _one_line(operation.correction_reason),
    }


def _csv(columns, rows) -> bytes:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=columns, delimiter=";", lineterminator="\n", extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow(row)
    return buffer.getvalue().encode("utf-8")


def file_name(submission, policy) -> str:
    """``sian-<establishment or "stabilimento">-<YYYYMMDD-HHMM>-<id>.zip``: the mill's code only."""
    establishment = SAFE_NAME.sub("", policy.sian_establishment_code or "") or "stabilimento"
    moment = timezone.localtime(submission.created_at or timezone.now())
    return f"sian-{establishment}-{moment:%Y%m%d-%H%M}-{submission.id}.zip"


class ProvisionalCsvV0(Adapter):
    code = "provisional_csv_v0"
    version = "0"
    official = False
    description = "Formato provvisorio OilMillSoft (non ufficiale): CSV per la revisione e l'inserimento manuale."

    def render(self, submission, operations, subjects, tanks, *, policy):
        moment = timezone.localtime(submission.created_at or timezone.now())
        operations_csv = _csv(OPERATION_COLUMNS, [operation_row(operation) for operation in operations])
        subjects_csv = _csv(SUBJECT_COLUMNS, [
            {"cuaa": compliance.effective_cuaa(customer), "codice_soggetto_sian": customer.sian_subject_code,
             "denominazione": customer.full_name, "comune_istat": customer.comune_code, "tipo_soggetto": subject_type(customer),
             "provincia": customer.province}
            for customer in subjects
        ])
        tanks_csv = _csv(TANK_COLUMNS, [
            {"codice_recipiente": tank.sian_code, "descrizione": _one_line(tank.name), "capacita_kg": text(tank.capacity_kg) or "",
             "tipo": tank.material or "serbatoio"}
            for tank in tanks
        ])
        files = {"operazioni.csv": operations_csv, "soggetti.csv": subjects_csv, "recipienti.csv": tanks_csv}
        readme = "\n".join([
            README,
            "",
            f"Stabilimento: {policy.sian_establishment_code or '(codice non impostato)'}",
            f"Generato il: {moment.isoformat(timespec='seconds')}",
            f"Invio: {submission.id}, righe: {len(operations)}",
            "",
            "sha256 dei file:",
            *(f"{name}: {hashlib.sha256(data).hexdigest()}" for name, data in files.items()),
            "",
        ]).encode("utf-8")
        buffer = io.BytesIO()
        stamp = (moment.year, moment.month, moment.day, moment.hour, moment.minute, moment.second)
        with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, data in (("LEGGIMI.txt", readme), *files.items()):
                info = zipfile.ZipInfo(name, date_time=stamp)
                info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(info, data)
        return file_name(submission, policy), buffer.getvalue(), "application/zip"

    def parse_outcome(self, data: bytes) -> list:
        try:
            decoded = data.decode("utf-8-sig")
        except (UnicodeDecodeError, AttributeError):
            raise OutcomeFileInvalid("Il file degli esiti non è in UTF-8.") from None
        reader = csv.DictReader(io.StringIO(decoded), delimiter=";")
        if not reader.fieldnames or [name.strip() for name in reader.fieldnames][:len(OUTCOME_COLUMNS)] != list(OUTCOME_COLUMNS):
            raise OutcomeFileInvalid(f"Intestazione attesa: {';'.join(OUTCOME_COLUMNS)}.")
        lines = []
        for number, row in enumerate(reader, start=2):
            row = {key.strip(): (value or "").strip() for key, value in row.items() if key}
            outcome = OUTCOMES.get(row.get("esito", "").upper())
            try:
                operation_id = int(row.get("id_riga", ""))
                revision = int(row["revisione"]) if row.get("revisione") else None
            except ValueError:
                raise OutcomeFileInvalid(f"Riga {number}: id_riga o revisione non validi.") from None
            if outcome is None:
                raise OutcomeFileInvalid(f"Riga {number}: esito non valido (ammessi: {', '.join(OUTCOMES)}).")
            lines.append(OutcomeLine(operation_id=operation_id, revision=revision, outcome=outcome,
                                     sian_operation_number=row.get("numero_operazione_sian", "")[:40],
                                     message=row.get("messaggio", "")[:500]))
        if not lines:
            raise OutcomeFileInvalid("Il file degli esiti non ha righe.")
        return lines
