"""The customers of the legacy registry (``customers.jsonl``) turned into the payloads of
``POST /api/v1/customers/`` by ingestion.legacy_customers (scripts/migrate_customers.py), in dry run."""

import json
import logging
from types import SimpleNamespace

from ingestion import legacy_customers as lc

ROSSI = {
    "CODICE": "1042", "COGNOME": "Rossi Mario", "RESIDENZA": "C/DA Maiorana 12", "CITTA": "70043 Monopoli (BA)",
    "SIGLA": "BA", "TELEFONO": "080 1234567", "CELLULARE": "333 1234567", "DATANASCITA": "07/03/1961 00:00:00",
    "CODFISCALE": "RSSMRA61C07F376A", "PARTITAIVA": "", "SOCIO": "1", "CONFERITORE": "S", "COMUNE": "", "STATO": "IT",
}


def _dry_run(capsys, *records, force_phone=False, force_fiscal=False):
    """(printed payloads, errors, warnings) of a dry run over ``records`` (raw rows of TB1)."""
    args = SimpleNamespace(dry_run=True, force_invalid_phone=force_phone, force_invalid_fiscal=force_fiscal,
                           session=None, backend_url="http://backend.invalid/api/v1")
    errors, warnings, seen = [], [], {}
    for line, raw in enumerate(records, start=1):
        lc.process_single_record({"raw": raw}, raw["CODICE"], line, seen, args, logging.getLogger("test"), errors, warnings)
    printed = capsys.readouterr().out
    decoder, payloads, index = json.JSONDecoder(), [], 0
    while index < len(printed):
        if printed[index].isspace():
            index += 1
            continue
        payload, index = decoder.raw_decode(printed, index)
        payloads.append(payload)
    return payloads, errors, warnings


def test_a_person_of_the_registry_becomes_a_masked_payload(capsys):
    (payload,), errors, warnings = _dry_run(capsys, ROSSI)
    assert (errors, warnings) == ([], [])
    assert payload == {
        "customer_number": "1042", "full_name": "Mario Rossi", "first_name": "Mario", "middle_name": "",
        "last_name": "Rossi", "street_type": "CONTRADA", "street_name": "Maiorana", "street_number": "12",
        "address": "Contrada Maiorana 12", "residence": "Monopoli", "city": "Monopoli", "province": "BA",
        "comune_code": "", "country_code": "IT", "birth_date": "1961-03-07", "customer_type": None,
        "customer_flag": None, "is_member": True, "conferitore": "S", "badge": "", "email": "",
        # the dry run masks the identifiers: only the last two characters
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
    assert payloads == [] and errors[0]["validation_errors"] == ["Telefono non valido: '08012'"]
    (payload,), errors, warnings = _dry_run(capsys, wrong, force_phone=True)
    assert errors == [] and payload["phone"] == ""
    assert [warning["warning"] for warning in warnings] == ["Telefono non valido omesso: '08012'"]


def test_an_invalid_tax_code_refuses_the_customer_or_is_dropped_when_forced(capsys):
    wrong = {**ROSSI, "CODFISCALE": "RSSMRA61C07F376B"}
    payloads, errors, _ = _dry_run(capsys, wrong)
    assert payloads == [] and errors[0]["validation_errors"] == ["Codice fiscale non valido: 'RSSMRA61C07F376B'"]
    (payload,), errors, _ = _dry_run(capsys, wrong, force_fiscal=True)
    assert errors == [] and payload["tax_code"] == ""


def test_two_rows_with_the_same_name_and_no_fiscal_data_are_told_apart_by_nobody(capsys):
    first = {**ROSSI, "CODFISCALE": ""}
    payloads, errors, _ = _dry_run(capsys, first, {**first, "CODICE": "1043"})
    assert [payload["customer_number"] for payload in payloads] == ["1042"]
    assert errors[0]["stage"] == "duplicate" and errors[0]["customer_code"] == "1043"
