"""The customers of the legacy registry (``customers.jsonl``) turned into the payloads of
``POST /api/v1/customers/`` by ingestion.legacy_customers (scripts/migrate_customers.py)."""

import json
import logging
import sys
from types import SimpleNamespace

import pytest

from ingestion import legacy_customers as lc

ROSSI = {
    "CODICE": "1042", "COGNOME": "Rossi Mario", "RESIDENZA": "C/DA Maiorana 12", "CITTA": "70043 Monopoli (BA)",
    "SIGLA": "BA", "TELEFONO": "080 1234567", "CELLULARE": "333 1234567", "DATANASCITA": "07/03/1961 00:00:00",
    "CODFISCALE": "RSSMRA61C07F376A", "PARTITAIVA": "", "SOCIO": "1", "CONFERITORE": "S", "COMUNE": "", "STATO": "IT",
}


def _process(records, dry_run, force_phone=False, force_fiscal=False):
    """(errors, warnings) of ``records`` (raw rows of TB1) through process_single_record."""
    args = SimpleNamespace(dry_run=dry_run, force_invalid_phone=force_phone, force_invalid_fiscal=force_fiscal,
                           session=None, backend_url="http://backend.invalid/api/v1")
    errors, warnings, seen = [], [], {}
    for line, raw in enumerate(records, start=1):
        lc.process_single_record({"raw": raw}, raw["CODICE"], line, seen, args, logging.getLogger("test"), errors, warnings)
    return errors, warnings


def _dry_run(capsys, *records, force_phone=False, force_fiscal=False):
    """(printed payloads, errors, warnings) of a dry run over ``records``."""
    errors, warnings = _process(records, True, force_phone, force_fiscal)
    printed = capsys.readouterr().out
    decoder, payloads, index = json.JSONDecoder(), [], 0
    while index < len(printed):
        if printed[index].isspace():
            index += 1
            continue
        payload, index = decoder.raw_decode(printed, index)
        payloads.append(payload)
    return payloads, errors, warnings


def _sent(monkeypatch, *records):
    """(payloads sent to the backend, errors, warnings) of an import of ``records``."""
    sent = []
    monkeypatch.setattr(lc, "create_customer", lambda session, backend_url, payload: sent.append(payload) or ({}, None))
    errors, warnings = _process(records, False)
    return sent, errors, warnings


def test_a_person_of_the_registry_becomes_a_payload(monkeypatch):
    (payload,), errors, warnings = _sent(monkeypatch, ROSSI)
    assert (errors, warnings) == ([], [])
    assert payload == {
        "customer_number": "1042", "full_name": "Mario Rossi", "first_name": "Mario", "middle_name": "",
        "last_name": "Rossi", "street_type": "CONTRADA", "street_name": "Maiorana", "street_number": "12",
        "address": "Contrada Maiorana 12", "residence": "Monopoli", "city": "Monopoli", "province": "BA",
        "comune_code": "", "country_code": "IT", "birth_date": "1961-03-07", "customer_type": None,
        "customer_flag": None, "is_member": True, "conferitore": "S", "badge": "", "email": "",
        "tax_code": "RSSMRA61C07F376A", "vat_number": "", "phone": "0801234567", "mobile": "3331234567",
    }


def test_the_dry_run_prints_only_the_code_and_the_name_in_clear(capsys):
    _process([ROSSI], True)
    printed = capsys.readouterr().out
    for personal in ("Maiorana", "Monopoli", "1961-03-07", "07/03/1961", "RSSMRA61C07F376A", "0801234567", "3331234567"):
        assert personal not in printed
    assert json.loads(printed) == {
        "customer_number": "1042", "full_name": "Mario Rossi", "first_name": "Mario", "middle_name": "",
        "last_name": "Rossi",
        # the rest as in errors.json: the last two characters at most
        "street_type": "******DA", "street_name": "******na", "street_number": "**",
        "address": "******************12", "residence": "******li", "city": "******li", "province": "**",
        "comune_code": "", "country_code": "**", "birth_date": "********07", "customer_type": "",
        "customer_flag": "", "is_member": "****", "conferitore": "*", "badge": "", "email": "",
        "tax_code": "**************6A", "vat_number": "", "phone": "********67", "mobile": "********67",
    }


def test_a_company_keeps_its_name_as_written(capsys):
    company = {**ROSSI, "CODICE": "7", "COGNOME": "Oleificio Verdi SRL", "CODFISCALE": "", "PARTITAIVA": "01234567897"}
    (payload,), errors, _ = _dry_run(capsys, company)
    assert errors == []
    assert (payload["full_name"], payload["first_name"], payload["last_name"]) == (
        "Oleificio Verdi SRL", "", "Oleificio Verdi SRL")
    assert payload["vat_number"] == "*********97"


def test_an_invalid_phone_refuses_the_customer_unless_forced(capsys):
    wrong = {**ROSSI, "TELEFONO": "080 12", "CELLULARE": ""}
    payloads, errors, _ = _dry_run(capsys, wrong)
    assert payloads == [] and errors[0]["validation_errors"] == ["Telefono non valido: '***12'"]
    (payload,), errors, warnings = _dry_run(capsys, wrong, force_phone=True)
    assert errors == [] and payload["phone"] == ""
    assert [warning["warning"] for warning in warnings] == ["Telefono non valido omesso: '***12'"]


def test_an_invalid_tax_code_refuses_the_customer_or_is_dropped_when_forced(capsys):
    wrong = {**ROSSI, "CODFISCALE": "RSSMRA61C07F376B"}
    payloads, errors, _ = _dry_run(capsys, wrong)
    assert payloads == [] and errors[0]["validation_errors"] == ["Codice fiscale non valido: '**************6B'"]
    (payload,), errors, _ = _dry_run(capsys, wrong, force_fiscal=True)
    assert errors == [] and payload["tax_code"] == ""


def test_the_error_files_land_in_an_ignored_folder_with_only_the_code_and_the_name_in_clear(tmp_path, monkeypatch, capsys):
    rows = [
        ROSSI,
        {**ROSSI, "CODICE": "1043"},  # the same name and fiscal code: an error with the row and its payload
        {**ROSSI, "CODICE": "7", "COGNOME": "Oleificio Verdi SRL", "CODFISCALE": "01234567897",
         "PARTITAIVA": "01234567897", "EMAIL": "verdi@"},  # an invalid e-mail: a warning with the payload
        {**ROSSI, "CODICE": "8", "COGNOME": "Bianchi Anna", "CODFISCALE": "RSSMRA61C07F376X"},  # dropped, forced
    ]
    source = tmp_path / "customers.jsonl"
    source.write_text("".join(json.dumps({"customer_code": row["CODICE"], "raw": row}) + "\n" for row in rows))
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys, "argv", ["migrate_customers.py", str(source), "--dry-run", "--force-invalid-fiscal"])
    assert lc.main() == 0
    capsys.readouterr()
    # data/ is in the repository's .gitignore at any depth: run from the root, from scripts/ or from here
    folder = tmp_path / "data" / "ingestion"
    errors = json.loads((folder / "errors.json").read_text(encoding="utf-8"))
    warnings = json.loads((folder / "warnings.json").read_text(encoding="utf-8"))
    written = json.dumps([errors, warnings], ensure_ascii=False)
    for personal in ("RSSMRA61C07F376A", "RSSMRA61C07F376X", "01234567897", "080 1234567", "0801234567",
                     "333 1234567", "3331234567", "verdi@", "Maiorana", "Monopoli", "1961-03-07", "07/03/1961"):
        assert personal not in written
    (duplicate,) = errors
    assert (duplicate["customer_code"], duplicate["stage"], "raw" in duplicate) == ("1043", "duplicate", False)
    assert duplicate["payload"] == {
        # what finds the row in the old program
        "customer_number": "1043", "full_name": "Mario Rossi", "first_name": "Mario", "middle_name": "",
        "last_name": "Rossi",
        # everything else masked: the last two characters at most
        "tax_code": "**************6A", "vat_number": "", "phone": "********67", "mobile": "********67",
        "street_type": "******DA", "street_name": "******na", "street_number": "**", "residence": "******li",
        "city": "******li", "province": "**", "comune_code": "", "country_code": "**", "birth_date": "********07",
        "customer_type": "", "customer_flag": "", "is_member": "****", "conferitore": "*", "badge": "",
        "address": "******************12", "email": "",
    }
    (email,) = [entry for entry in warnings if entry["customer_code"] == "7"]
    assert email["warning"] == "Email non valida omessa: '****i@'"
    assert (email["payload"]["full_name"], email["payload"]["vat_number"], email["payload"]["phone"]) == (
        "Oleificio Verdi SRL", "*********97", "********67")
    assert [entry["warning"] for entry in warnings if entry["customer_code"] == "8"] == [
        "Codice fiscale non valido omesso: '**************6X'"]


def test_the_address_and_the_birth_date_are_named_masked_in_the_warnings(monkeypatch):
    (payload,), errors, warnings = _sent(monkeypatch, {**ROSSI, "CITTA": "Monopoli", "SIGLA": "B4", "STATO": "1T"})
    assert errors == [] and (payload["province"], payload["country_code"]) == ("", "IT")
    assert [warning["warning"] for warning in warnings] == [
        "Provincia non valida omessa: '**'", "Country code non valido, forzato 'IT': '**'"]
    _, _, warnings = lc.validate_payload({"customer_number": "1042", "full_name": "Mario Rossi", "birth_date": "07/03/1961"})
    assert warnings == ["Data nascita non valida omessa: '********61'"]


def test_an_invalid_identifier_is_named_masked_in_the_refusal(capsys):
    payloads, errors, _ = _dry_run(capsys, {**ROSSI, "CODFISCALE": "RSSMRA61C07F376B", "PARTITAIVA": "01234567890"})
    (error,) = errors
    assert payloads == [] and (error["customer_code"], error["stage"]) == ("1042", "validation")
    assert error["validation_errors"] == ["Codice fiscale non valido: '**************6B'",
                                          "Partita IVA non valida: '*********90'"]
    assert error["payload"]["tax_code"] == "**************6B" and "raw" not in error


def test_two_rows_with_the_same_name_and_no_fiscal_data_are_told_apart_by_nobody(capsys):
    first = {**ROSSI, "CODFISCALE": ""}
    payloads, errors, _ = _dry_run(capsys, first, {**first, "CODICE": "1043"})
    assert [payload["customer_number"] for payload in payloads] == ["1042"]
    assert errors[0]["stage"] == "duplicate" and errors[0]["customer_code"] == "1043"


# --- the names: "Cognome Nome" split as written (UC-CLI-03 X2) -------------------------------------


def _names(capsys, name, **columns):
    (payload,), errors, warnings = _dry_run(capsys, {**ROSSI, "COGNOME": name, "CODFISCALE": "", **columns})
    assert errors == []
    names = (payload["first_name"], payload["middle_name"], payload["last_name"], payload["full_name"])
    return names, [warning["warning"] for warning in warnings]


def test_a_surname_with_a_detached_particle_stays_whole(capsys):
    assert _names(capsys, "De Luca Mario")[0] == ("Mario", "", "De Luca", "Mario De Luca")
    assert _names(capsys, "Lo Russo Giuseppe Antonio")[0] == ("Giuseppe", "Antonio", "Lo Russo",
                                                              "Giuseppe Antonio Lo Russo")
    assert _names(capsys, "De La Cruz Maria")[0] == ("Maria", "", "De La Cruz", "Maria De La Cruz")
    assert _names(capsys, "D' Angelo Maria")[0] == ("Maria", "", "D'Angelo", "Maria D'Angelo")
    assert _names(capsys, "D'Angelo Maria")[0] == ("Maria", "", "D'Angelo", "Maria D'Angelo")


def test_the_tax_code_tells_a_second_surname_from_a_second_name(capsys):
    # RSS NNA: surname Rossi Bianchi, name Anna (Bianchi Anna as names would give BCH)
    names, warnings = _names(capsys, "Rossi Bianchi Anna", CODFISCALE="RSSNNA80A41A662R")
    assert (names, warnings) == (("Anna", "", "Rossi Bianchi", "Anna Rossi Bianchi"), [])
    # BNC NMR: surname Bianchi, names Anna Maria (Bianchi Anna as surname would give MRA)
    names, warnings = _names(capsys, "Bianchi Anna Maria", CODFISCALE="BNCNMR80A41A662M")
    assert (names, warnings) == (("Anna", "Maria", "Bianchi", "Anna Maria Bianchi"), [])


def test_a_split_the_tax_code_cannot_confirm_is_a_warning_of_the_dry_run(capsys):
    names, warnings = _names(capsys, "Rossi Bianchi Anna")
    assert names == ("Bianchi", "Anna", "Rossi", "Bianchi Anna Rossi")
    assert warnings == ["Nome da verificare: cognome 'Rossi', nome 'Bianchi Anna'"]


def test_a_person_written_in_capitals_is_not_taken_for_a_company(capsys):
    assert _names(capsys, "ROSSI UGO")[0] == ("UGO", "", "ROSSI", "UGO ROSSI")


def test_a_sole_trader_keeps_the_name_as_written_and_the_split_names(capsys):
    names, _ = _names(capsys, "Rossi Mario", CODFISCALE="RSSMRA61C07F376A", PARTITAIVA="12345678903")
    assert names == ("Mario", "", "Rossi", "Rossi Mario")


# --- the e-mail (UC-CLI-03 X4) ----------------------------------------------------------------------


def test_the_email_of_the_registry_is_imported_and_masked_in_the_dry_run(capsys):
    (payload,), errors, _ = _dry_run(capsys, {**ROSSI, "EMAIL": " Mario.Rossi@example.it "})
    assert errors == [] and payload["email"] == "********************it"


def test_the_email_column_may_have_another_name(monkeypatch):
    (payload,), _, _ = _sent(monkeypatch, {**ROSSI, "E_MAIL": "mario.rossi@example.it"})
    assert payload["email"] == "mario.rossi@example.it"


def test_an_invalid_email_is_dropped_with_a_warning(capsys):
    (payload,), errors, warnings = _dry_run(capsys, {**ROSSI, "EMAIL": "mario.rossi@"})
    assert errors == [] and payload["email"] == ""
    assert [warning["warning"] for warning in warnings] == ["Email non valida omessa: '**********i@'"]


# --- the fiscal code (UC-CLI-03 X1) -----------------------------------------------------------------


def test_an_omocode_fiscal_code_is_valid(capsys):
    # F376 with the last digit as a letter (6 -> S): the fiscal code of a person with a homonym
    (payload,), errors, _ = _dry_run(capsys, {**ROSSI, "CODFISCALE": "RSSMRA61C07F37SX"})
    assert errors == [] and payload["tax_code"] == "**************SX"


def test_the_numeric_fiscal_code_of_a_company_is_valid(capsys):
    company = {**ROSSI, "COGNOME": "Oleificio Verdi SRL", "CODFISCALE": "01234567897", "PARTITAIVA": "01234567897"}
    (payload,), errors, _ = _dry_run(capsys, company)
    assert errors == [] and payload["tax_code"] == "*********97"
    payloads, errors, _ = _dry_run(capsys, {**company, "CODFISCALE": "01234567890"})  # wrong check digit
    assert payloads == [] and errors[0]["validation_errors"] == ["Codice fiscale non valido: '*********90'"]


# the same cases as apps/backend/oilmill/tests/test_customers_registry.py: the backend and the import never import each other, so the rule is
# written twice and checked with one table (change both)
TAX_CODE_CASES = [
    ("RSSMRA80A01H501U", True),   # a person
    ("rssmra80a01h501u", True),   # lower case
    ("RSSMRA80A01H50MM", True),   # omocodia on one digit
    ("RSSMRAUMALMHRMVX", True),   # omocodia on every digit
    ("12345678903", True),        # a company's 11 digits
    ("01234567897", True),
    ("12345678901", False),       # wrong check digit
    ("RSSMRA80A01H501A", False),  # wrong check character
    ("1SSMRA80A01H501M", False),  # a digit in the surname, with its check character
    ("RSSMRA80Z01H501Q", False),  # no month Z, with its check character
    ("RSSMRA80A01H5O1I", False),  # O is not an omocodia letter, with its check character
    ("RSSMRA80A01H501", False),   # 15 characters
]


@pytest.mark.parametrize(("code", "valid"), TAX_CODE_CASES)
def test_the_tax_code_rule_is_the_backend_s(code, valid):
    assert lc.is_valid_codice_fiscale(code) is valid


class _Response:
    def __init__(self, status_code, body):
        self.status_code, self._body = status_code, body

    def json(self):
        return self._body

    def raise_for_status(self):
        if self.status_code >= 400:
            raise lc.requests.exceptions.HTTPError(response=self)


class _Session:
    """The backend with the cooperative on: a payload with is_member true is refused (409 member_book_managed)."""

    cookies = ()

    def __init__(self):
        self.sent = []

    def post(self, url, json=None, **kwargs):
        self.sent.append(json)
        if json.get("is_member"):
            return _Response(409, {"code": "member_book_managed", "field": "is_member"})
        return _Response(201, {"id": 7, **json})


def test_a_member_of_the_old_program_is_created_and_left_to_the_members_book():
    session = _Session()
    body, warning = lc.create_customer(session, "http://backend.invalid/api/v1", {"full_name": "Rossi Mario", "is_member": True})
    assert (body["id"], [("is_member" in sent) for sent in session.sent]) == (7, [True, False])
    assert warning == "Socio nel vecchio gestionale (SOCIO=1): da registrare nel libro soci."
    plain = _Session()
    assert lc.create_customer(plain, "http://backend.invalid/api/v1", {"full_name": "Bianchi Anna", "is_member": False}) == (
        {"id": 7, "full_name": "Bianchi Anna", "is_member": False}, None)
    assert len(plain.sent) == 1
