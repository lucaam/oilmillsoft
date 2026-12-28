"""``provisional_csv_v0``: the provisional, **unofficial** export of the SIAN register
(docs/specs/amministrazione-parere-ondata-f.md §2, "Export provisional_csv_v0", which prevails on
amministrazione-sian-pacchetti.md §9.3). It is not the S-AGE-ABAA-C3-11002 layout: it serves the
review and the manual entry on the portal, with more columns than needed so that the mapping to
OPERREGI will be one to one.

A ZIP named ``sian-<establishment code or "stabilimento">-<YYYYMMDD-HHMM>-<id>.zip`` (never a
customer's identifier) with:
- ``LEGGIMI.txt``: what the format is, the establishment, the generation time, the sha256 of the
  files;
- ``operazioni.csv``: one row per line in the order (date, ``registration_seq``), UTF-8 with a
  BOM (a spreadsheet then reads the accents right), ``;``, decimal point, dates ``YYYY-MM-DD``,
  times ``HH:MM``, flags ``S``/``N``; columns ``OPERATION_COLUMNS``: the values at the start and
  at the end of a transfer or a change (``*_fine``), no origin for the lampante (guida v6 §7.6
  p. 55), the fields of the DOP/IGP oil (§11.2 pp. 105-106);
- ``soggetti.csv`` (ANAGFCTO, provisional): ``SUBJECT_COLUMNS``;
- ``recipienti.csv`` (ANAGSILO, provisional): ``TANK_COLUMNS``, the capacity in kg.

The free texts (names, document numbers, notes, reasons, descriptions, specific origins) go
through ``spreadsheet.text_cell``: a cell starting with ``=``, ``+``, ``-``, ``@`` gets an
apostrophe, so a spreadsheet never runs it as a formula (CSV injection).

The outcome is ``esiti.csv`` with ``id_riga;revisione;esito;numero_operazione_sian;messaggio``,
``esito`` one of ``ACQUISITA``, ``ACQUISITA_CON_ERRORI``, ``RESPINTA``, ``IN_LAVORAZIONE``.
"""

import csv
import hashlib
import io
import re
import zipfile

from django.utils import timezone

from .... import oil_categories
from ....spreadsheet import text_cell
from ... import compliance
from ...common import text
from .. import (
    CHANGE_CODES,
    END_CODES,
    LOAD_CODES,
    POMACE_CODES,
    POMACE_LOAD_CODES,
    TRANSFER_CODES,
    UNLOAD_CODES,
    names_subject,
)
from .base import Adapter, OutcomeFileInvalid, OutcomeLine

README = (
    "Formato provvisorio OilMillSoft provisional_csv_v0. Non è il tracciato S-AGE-ABAA-C3-11002: serve alla "
    "revisione e all'inserimento manuale sul portale."
)
README_SPREADSHEET = (
    "I file CSV sono in UTF-8 con BOM, separatore «;», punto decimale. Le celle di testo che inizierebbero con "
    "=, +, - o @ hanno un apostrofo davanti, perché il foglio di calcolo non le esegua come formule."
)
BOM = "\ufeff"
OPERATION_COLUMNS = (
    "id_riga", "revisione", "numero_registrazione_interno", "azione", "id_riga_originale", "numero_operazione_sian_originale",
    "data_operazione", "codice_operazione", "campagna", "conto_terzi",
    "cuaa_soggetto", "codice_soggetto_sian", "denominazione_soggetto", "committente",
    "codice_recipiente", "codice_recipiente_destinazione", "lotto",
    "kg_olive", "kg_olio_carico", "kg_olio_scarico", "litri_carico", "litri_scarico", "kg_perdite_cali",
    "categoria_inizio", "categoria_fine", "origine_macroarea", "origine_specifica", "origine_macroarea_fine",
    "origine_specifica_fine", "biologico", "biologico_fine", "in_conversione",
    "estratto_a_freddo", "prima_spremitura_a_freddo", "dop_igp",
    "data_raccolta", "ora_raccolta", "data_molitura", "ora_molitura", "annata", "serie_collarini_dal", "serie_collarini_al",
    "capacita_confezione", "data_certificato", "numero_certificato",
    "tipo_documento", "numero_documento", "data_documento", "note", "motivo_rettifica",
    # wave G (WG-S): the pomace of the G*/TG* lines, in kg (guida v6 §9.5.3)
    "kg_sansa_carico", "kg_sansa_scarico",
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


def _free(value) -> str:
    """A free text cell: on one line, safe for a spreadsheet."""
    return text_cell(_one_line(value))


def _time(value) -> str:
    return value.strftime("%H:%M") if value else ""


def quantities(operation) -> dict:
    """The quantity columns of a line by what its code does (carico, scarico). A loss (SP, TP1)
    is an unload of the oil: ``kg_olio_scarico`` (M8; ``kg_perdite_cali`` stays for the official
    layout's own column)."""
    code = operation.code.code if operation.code_id else ""
    kg, liters = text(operation.oil_kg) or "", text(operation.oil_liters) or ""
    columns = {"kg_olio_carico": "", "kg_olio_scarico": "", "litri_carico": "", "litri_scarico": "", "kg_perdite_cali": "",
               "kg_sansa_carico": "", "kg_sansa_scarico": ""}
    if code in POMACE_CODES:
        columns["kg_sansa_carico" if code in POMACE_LOAD_CODES else "kg_sansa_scarico"] = text(operation.pomace_kg) or ""
    elif code in LOSS_CODES:
        columns["kg_olio_scarico"] = kg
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


def _origin(category, code, specific):
    """The origin columns: none for a category without an origin (the lampante, guida v6 p. 55)."""
    if category not in oil_categories.WITH_ORIGIN:
        return "", ""
    return code or "", text_cell(specific or "")


def operation_row(operation) -> dict:
    customer = operation.customer if operation.customer_id and names_subject(operation) else None
    principal = operation.principal_customer if operation.principal_customer_id else None
    third = bool(operation.is_third_party)
    certification = (operation.certification or "").upper()
    code = operation.code.code if operation.code_id else ""
    has_end = code in END_CODES
    end_category = operation.category_end or operation.category
    origin, specific = _origin(operation.category, operation.origin_code, operation.origin_specific)
    origin_end, specific_end = _origin(end_category, operation.origin_code_end, operation.origin_specific_end) if has_end \
        else ("", "")
    organic_end = operation.is_organic if operation.is_organic_end is None else operation.is_organic_end
    dop = bool(operation.certification)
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
        "cuaa_soggetto": compliance.effective_cuaa(customer) if customer is not None else "",
        "codice_soggetto_sian": customer.sian_subject_code if customer is not None else "",
        "denominazione_soggetto": _free(customer.full_name) if customer is not None else "",
        # the buyer of a triangulation (guida v6 p. 83), by its code in soggetti.csv
        "committente": (principal.sian_subject_code or compliance.effective_cuaa(principal)) if principal is not None else "",
        "codice_recipiente": operation.tank.sian_code if operation.tank_id else "",
        "codice_recipiente_destinazione": operation.tank_to.sian_code if operation.tank_to_id else "",
        "lotto": operation.bottling_run.lot_code if operation.bottling_run_id else "",
        "kg_olive": text(operation.olives_kg) or "",
        **quantities(operation),
        "categoria_inizio": operation.category,
        "categoria_fine": operation.category_end if has_end else "",
        "origine_macroarea": origin,
        "origine_specifica": specific,
        "origine_macroarea_fine": origin_end,
        "origine_specifica_fine": specific_end,
        "biologico": _flag(operation.is_organic),
        "biologico_fine": _flag(organic_end) if has_end else "",
        # the system records no "in conversione" qualification: the organic oil is organic
        "in_conversione": _flag(False),
        "estratto_a_freddo": _flag(operation.cold_extraction),
        "prima_spremitura_a_freddo": _flag(operation.first_cold_pressing),
        "dop_igp": certification,
        "data_raccolta": _date(operation.harvest_date) if dop else "",
        "ora_raccolta": _time(operation.harvest_time) if dop else "",
        "data_molitura": _date(operation.milling_date) if dop else "",
        "ora_molitura": _time(operation.milling_time) if dop else "",
        "annata": (operation.vintage or "") if dop else "",
        "serie_collarini_dal": _free(operation.collar_series_from) if dop else "",
        "serie_collarini_al": _free(operation.collar_series_to) if dop else "",
        "capacita_confezione": str(operation.package_capacity_liters) if dop and operation.package_capacity_liters else "",
        "data_certificato": _date(operation.certificate_date) if dop else "",
        "numero_certificato": _free(operation.certificate_number) if dop else "",
        "tipo_documento": operation.document_type,
        "numero_documento": "vedasi note" if operation.document_type == "see_notes" else _free(operation.document_number),
        "data_documento": _date(operation.document_date),
        "note": _free(operation.notes),
        "motivo_rettifica": _free(operation.correction_reason),
    }


def _csv(columns, rows) -> bytes:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=columns, delimiter=";", lineterminator="\n", extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow(row)
    return (BOM + buffer.getvalue()).encode("utf-8")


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
             "denominazione": _free(customer.full_name), "comune_istat": customer.comune_code,
             "tipo_soggetto": subject_type(customer), "provincia": customer.province}
            for customer in subjects
        ])
        tanks_csv = _csv(TANK_COLUMNS, [
            {"codice_recipiente": tank.sian_code, "descrizione": _free(tank.name), "capacita_kg": text(tank.capacity_kg) or "",
             "tipo": text_cell(tank.material or "serbatoio")}
            for tank in tanks
        ])
        files = {"operazioni.csv": operations_csv, "soggetti.csv": subjects_csv, "recipienti.csv": tanks_csv}
        readme = "\n".join([
            README,
            README_SPREADSHEET,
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
        if "\x00" in decoded:  # a NUL never reaches Postgres (it refuses it in a text: a 500)
            raise OutcomeFileInvalid("Il file degli esiti contiene caratteri non validi.")
        try:
            return self._outcome_lines(decoded)
        except csv.Error as exc:  # a field over the csv module's limit, a malformed quote...
            raise OutcomeFileInvalid(f"Il file degli esiti non è un CSV leggibile: {exc}"[:200]) from None

    def _outcome_lines(self, decoded) -> list:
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
