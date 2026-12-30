"""Generated CF and P.IVA pass the backend's checks; customers look like the office's ones."""

from datetime import date
from random import Random
from types import SimpleNamespace

import pytest

from oilmill_sim import anagrafica

CUSTOMER_FIELDS = ("first_name", "last_name", "full_name", "tax_code", "vat_number", "mobile", "phone", "email",
                   "street_name", "address", "country_code", "birth_date")


def _as_customer(payload):
    """What customer_quality_issues reads from a saved customer."""
    values = {name: payload.get(name, "") for name in CUSTOMER_FIELDS}
    values["country_code"] = payload.get("country_code", "IT")
    values["birth_date"] = date.fromisoformat(payload["birth_date"]) if payload.get("birth_date") else None
    return SimpleNamespace(**values)


def test_a_known_codice_fiscale_is_computed_right():
    # the textbook example: Mario Rossi, born in Rome (H501) on 1 January 1980
    assert anagrafica.codice_fiscale("Mario", "Rossi", date(1980, 1, 1), female=False, belfiore="H501") == "RSSMRA80A01H501U"


@pytest.mark.parametrize("seed", range(200))
def test_generated_tax_codes_and_vat_numbers_pass_the_backend_checks(customer_quality, seed):
    rng = Random(seed)
    customer = anagrafica.random_customer(rng, company_share=0.5, incomplete_share=0.3).payload
    tax_code, vat = customer.get("tax_code", ""), customer.get("vat_number", "")
    if tax_code:
        assert customer_quality.is_valid_tax_code(tax_code), tax_code
    if vat:
        assert customer_quality.is_valid_vat_number(vat), vat
        assert not tax_code or tax_code == vat  # a company's CF, when present, is its P.IVA
    if customer.get("first_name") and tax_code:
        assert customer_quality.tax_code_matches_person(tax_code, customer["first_name"], customer["last_name"], customer["birth_date"])


@pytest.mark.parametrize("seed", range(100))
def test_vat_numbers_are_valid_for_every_office(customer_quality, seed):
    rng = Random(seed)
    for comune in anagrafica.COMUNI:
        assert customer_quality.is_valid_vat_number(anagrafica.partita_iva(rng, comune.istat[:3]))


def test_female_birth_days_are_shifted_by_forty_and_still_match(customer_quality):
    code = anagrafica.codice_fiscale("Vita", "D'Introno", date(1958, 7, 9), female=True, belfiore="A662")
    assert code[6:11] == "58L49" and code[11:15] == "A662"
    assert customer_quality.tax_code_matches_person(code, "Vita", "D'Introno", "1958-07-09")


def test_complete_customers_need_no_correction_and_incomplete_ones_do(customer_quality):
    rng = Random(42)
    expected = {
        "senza_cf": "missing_fiscal",
        "senza_cellulare": "missing_mobile",
        "senza_email": "missing_email",
        "senza_indirizzo": "missing_address",
    }
    seen = {"complete": 0, "incomplete": 0, "company": 0, "member": 0}
    for _ in range(400):
        generated = anagrafica.random_customer(rng)
        issues = customer_quality.customer_quality_issues(_as_customer(generated.payload))
        if generated.defects:
            seen["incomplete"] += 1
            assert sorted(issues) == sorted(expected[defect] for defect in generated.defects), generated.defects
        else:
            seen["complete"] += 1
            assert issues == [], issues
        seen["company"] += generated.company
        seen["member"] += generated.member
    # the default shares: about 25 % incomplete, 20 % companies, 40 % members
    assert 60 < seen["incomplete"] < 150 and 40 < seen["company"] < 130 and 110 < seen["member"] < 210


def test_payloads_respect_the_serializer_rules():
    rng = Random(5)
    for _ in range(300):
        generated = anagrafica.random_customer(rng, incomplete_share=0.5)
        payload = generated.payload
        assert "customer_number" not in payload  # assigned by the server
        if generated.company:
            assert payload["full_name"] and len(payload["vat_number"]) == 11
            assert "first_name" not in payload
        else:
            assert payload["first_name"] and payload["last_name"]
            assert len(payload["tax_code"]) in (0, 16)
        has_street = bool(payload.get("street_name"))
        assert has_street or payload.get("quick_create") is True  # an address, or a desk quick creation
        if has_street:
            assert payload["street_number"] or payload["street_snc"]
        assert payload["province"] in {"BA", "BT", "BR", "LE"} and len(payload["comune_code"]) == 6
        domain = payload["email"].rpartition("@")[2]
        assert not payload["email"] or domain == "example.com" or domain.endswith(".example.com")  # the reserved domain


def test_the_summary_never_carries_personal_data():
    rng = Random(9)
    for _ in range(100):
        generated = anagrafica.random_customer(rng, incomplete_share=0.5)
        summary = generated.summary()
        for key in ("first_name", "last_name", "full_name", "tax_code", "vat_number", "mobile", "phone", "email", "street_name"):
            value = generated.payload.get(key)
            if value and len(value) > 3:
                assert value not in summary


def test_every_customer_can_be_found_again_by_an_exact_filter():
    rng = Random(13)
    for _ in range(500):
        payload = anagrafica.random_customer(rng, incomplete_share=1.0).payload
        (field_name, value), = anagrafica.lookup_filter(payload).items()
        assert field_name in ("tax_code", "vat_number", "mobile") and value == payload[field_name]


def test_a_customer_whose_answer_was_lost_is_not_created_twice():
    from oilmill_sim import customers
    from oilmill_sim.runtime import Runtime, TransientError

    class LossyBackend:
        """The first POST is committed but its answer is lost (backend restarting)."""

        def __init__(self):
            self.created, self.posts = [], 0

        def post(self, path, body):
            self.posts += 1
            self.created.append({"id": len(self.created) + 1, "customer_number": str(len(self.created) + 1), **body})
            if self.posts == 1:
                raise TransientError("ReadTimeout")
            return self.created[-1]

        def results(self, path, **filters):
            ((field_name, value),) = filters.items()
            return [row for row in self.created if row.get(field_name) == value]

    backend = LossyBackend()
    runtime = Runtime(sleep=lambda _seconds: True)
    done = customers.run(runtime, Random(1), backend, company_share=0.3, member_share=0.4, incomplete_share=0.5,
                         min_interval=0, max_interval=0, count=3, dry_run=False)
    assert done == 3 and backend.posts == 3 and len(backend.created) == 3


def test_the_same_seed_gives_the_same_customers():
    def sequence(seed):
        rng = Random(seed)
        return [anagrafica.random_customer(rng).payload for _ in range(5)]

    assert sequence("7:customers") == sequence("7:customers") != sequence("8:customers")
