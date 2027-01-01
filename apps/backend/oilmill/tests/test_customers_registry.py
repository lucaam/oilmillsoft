import json

import pytest
from django.urls import resolve

from oilmill.customer_quality import (
    customer_quality_issues,
    is_valid_tax_code,
    is_valid_vat_number,
    tax_code_matches_person,
)
from oilmill.istat_data import COUNTRY_CODES, ISTAT_COMMUNES, ITALIAN_PROVINCES
from oilmill.models import AdminPolicy, AuditEvent, Customer, UserProfile
from oilmill.serializers import CustomerSerializer
from oilmill.tests.factories import CustomerFactory, UserFactory, WeighingFactory

pytestmark = pytest.mark.django_db

PERSON = {
    "first_name": "Mario", "last_name": "Rossi", "tax_code": "RSSMRA80A01H501U", "mobile": "+393331234567",
    "street_type": "Via", "street_name": "Roma", "street_number": "1", "city": "Bari", "province": "BA",
}


@pytest.fixture
def office_client(client):
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    return client


def _post(client, payload):
    return client.post("/api/v1/customers/", json.dumps(payload), content_type="application/json")


def _patch(client, customer, payload):
    return client.patch(f"/api/v1/customers/{customer.id}/", json.dumps(payload), content_type="application/json")


@pytest.mark.parametrize("vat", ["12345678903", "00905811006", "01114601006", "02488410016"])
def test_valid_vat_numbers_pass_the_checksum(vat):
    assert is_valid_vat_number(vat)  # the inverted checksum rejected 8 of 10 real numbers


def test_invalid_vat_number_is_rejected_by_the_checksum():
    assert not is_valid_vat_number("12345678901")


def test_omocodic_tax_code_is_valid_and_matches_the_person():
    assert is_valid_tax_code("RSSMRA80A01H50MM")
    assert tax_code_matches_person("RSSMRA80A01H50MM", "Mario", "Rossi", "1980-01-01")


# the same cases as services/ingestion/tests/test_legacy_customers.py: the backend and the import never import each other, so the rule is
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
def test_the_tax_code_rule_is_the_import_s(code, valid):
    assert is_valid_tax_code(code) is valid


def test_company_with_numeric_tax_code_is_accepted(office_client):
    response = _post(office_client, {
        "full_name": "Frantoio Sociale Soc. Coop.", "tax_code": "12345678903", "vat_number": "12345678903",
        "mobile": "+393331234567", "street_type": "Via", "street_name": "Olivi", "street_number": "3",
    })
    assert response.status_code == 201, response.content
    assert response.json()["customer_type"] == 2


def test_person_gets_customer_type_1(office_client):
    response = _post(office_client, PERSON)
    assert response.status_code == 201, response.content
    assert response.json()["customer_type"] == 1


def test_partial_patch_does_not_require_the_whole_record(office_client):
    customer = CustomerFactory()
    response = _patch(office_client, customer, {"mobile": "+393339998877"})
    assert response.status_code == 200, response.content
    customer.refresh_from_db()
    assert customer.mobile == "+393339998877"


def test_updates_merge_extra_instead_of_wiping_legacy_data(office_client):
    customer = CustomerFactory(extra={"legacy_id": 4711, "tb1_flag": "X"})
    assert _patch(office_client, customer, {"mobile": "+393339998877"}).status_code == 200
    assert _patch(office_client, customer, {"extra": {"note": "ok"}}).status_code == 200
    customer.refresh_from_db()
    assert customer.extra == {"legacy_id": 4711, "tb1_flag": "X", "note": "ok"}


def test_saving_a_customer_never_calls_the_geocoder(office_client, monkeypatch):
    def no_network(*args, **kwargs):
        raise AssertionError("no external geocoding on save")

    monkeypatch.setattr("requests.get", no_network)
    assert _post(office_client, PERSON).status_code == 201


def test_quick_create_allows_a_missing_address_and_flags_it(office_client):
    payload = {"first_name": "Luigi", "last_name": "Bianchi", "quick_create": True}
    response = _post(office_client, payload)
    assert response.status_code == 201, response.content
    customer = Customer.objects.get(pk=response.json()["id"])
    assert customer.street_name == "" and customer.address == ""
    assert "missing_address" in customer_quality_issues(customer)

    without_flag = _post(office_client, {"first_name": "Luigi", "last_name": "Verdi"})
    assert without_flag.status_code == 400


def test_province_table_matches_the_istat_comuni_dataset():
    in_dataset = {commune["province"] for commune in ISTAT_COMMUNES.values()}
    assert set(ITALIAN_PROVINCES) == in_dataset
    assert ITALIAN_PROVINCES["FM"] == {"name": "Fermo", "region": "Marche"}
    assert ITALIAN_PROVINCES["SU"]["region"] == "Sardegna"


def test_country_list_is_the_full_iso_set():
    assert len(COUNTRY_CODES) == 249
    assert COUNTRY_CODES["DE"] == "Germania"
    assert COUNTRY_CODES["US"]


def test_quick_create_is_ignored_on_updates(office_client):
    # Security review: honoured on PATCH, it allowed wiping the address.
    customer = CustomerFactory()
    response = _patch(office_client, customer, {"street_name": "", "street_number": "", "address": "", "quick_create": True})
    assert response.status_code == 400
    customer.refresh_from_db()
    assert customer.street_name == "Roma"


def test_changing_the_country_revalidates_the_stored_fiscal_ids(office_client):
    customer = CustomerFactory(country_code="DE", tax_code="DE123456789X", province="", postal_code="80331", city="München")
    response = _patch(office_client, customer, {"country_code": "IT"})
    assert response.status_code == 400
    assert "tax_code" in response.json()


def test_unrelated_edits_do_not_revalidate_legacy_fiscal_ids(office_client):
    customer = CustomerFactory(tax_code="LEGACY-BAD")  # imported data, reported by data_quality
    assert _patch(office_client, customer, {"phone": "080123456"}).status_code == 200


def test_a_company_name_survives_a_patch_of_the_contact_name(office_client):
    company = CustomerFactory(first_name="", last_name="", full_name="Oleificio Rossi S.r.l.", vat_number="12345678903", customer_type=2)
    response = _patch(office_client, company, {"first_name": "Mario"})
    assert response.status_code == 200, response.content
    company.refresh_from_db()
    assert company.full_name == "Oleificio Rossi S.r.l."


@pytest.mark.django_db
def test_migration_0032_never_disables_the_last_superuser(django_user_model):
    from importlib import import_module

    from django.apps import apps

    disable = import_module("oilmill.migrations.0032_sync_user_is_active").disable_users_with_inactive_profile
    root = django_user_model.objects.create_superuser("root", "root@example.com", "Password123!")
    clerk = django_user_model.objects.create_user("clerk", "clerk@example.com", "Password123!")
    UserProfile.objects.filter(user__in=[root, clerk]).update(is_active=False)
    UserProfile.objects.filter(user=root).update(role=UserProfile.ROLE_SUPERUSER)

    disable(apps, None)

    root.refresh_from_db()
    clerk.refresh_from_db()
    assert root.is_active is True  # the only superuser keeps access
    assert UserProfile.objects.get(user=root).is_active is True  # and is shown as active
    assert clerk.is_active is False


# --- the reduced form of the tablet and the forklift (GDPR art. 5 c. 1 lett. c) -----------------------

OPERATIONAL = {"id", "customer_number", "first_name", "middle_name", "last_name", "full_name", "city", "province"}
STAFF_ONLY = {
    "legacy_id", "legacy_code", "tax_code", "vat_number", "phone", "mobile", "residence", "postal_code", "comune_code",
    "country_code", "birth_date", "customer_type", "customer_flag", "is_member", "conferitore", "badge", "address",
    "street_type", "street_name", "street_number", "street_snc", "email", "extra", "data_quality", "consent_email",
    "consent_sms", "consent_updated_at", "preferred_language", "reminders_opt_out", "reminders_opt_out_at",
    "sian_subject_code", "sdi_recipient_code", "pec", "fiscal_regime_code", "einvoice_checked_at", "is_olive_trader", "is_oil_operator",
    "vat_regime", "created_at", "version",
}


def _known_customer():
    return CustomerFactory(customer_number="C0007", first_name="Anna", last_name="Defazio", full_name="Anna Defazio",
                           city="Bitonto", province="BA", tax_code="DFZNNA60A41A893X", vat_number="", phone="0803710000",
                           mobile="+393401234567", email="anna@example.com", badge="TESSERA-77", is_member=True)


def test_every_field_of_a_customer_is_classified_for_the_operational_roles():
    """A new field of the customer API is for the office until it is classified here."""
    assert set(CustomerSerializer.OPERATIONAL_FIELDS) == OPERATIONAL
    assert set(CustomerSerializer.Meta.fields) - {"quick_create"} == OPERATIONAL | STAFF_ONLY


@pytest.mark.parametrize("role", [UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT])
def test_the_tablet_and_the_forklift_read_only_who_the_customer_is_and_where(client, role):
    customer = _known_customer()
    weighing = WeighingFactory(customer=customer, is_validated=False)
    client.force_login(UserFactory(role=role))

    (row,) = client.get("/api/v1/customers/").json()["results"]
    detail = client.get(f"/api/v1/customers/{customer.id}/").json()

    assert row == {"id": customer.id, "customer_number": "C0007", "first_name": "Anna", "middle_name": "",
                   "last_name": "Defazio", "full_name": "Anna Defazio", "city": "Bitonto", "province": "BA"}
    assert detail == row
    if role == UserProfile.ROLE_FORKLIFT:  # nested in a weighing too
        assert set(client.get(f"/api/v1/weighings/{weighing.id}/").json()["customer"]) == OPERATIONAL


def test_the_office_reads_the_whole_customer(client):
    customer = _known_customer()
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))

    (row,) = client.get("/api/v1/customers/").json()["results"]

    assert set(row) == OPERATIONAL | STAFF_ONLY
    assert (row["tax_code"], row["mobile"], row["id"]) == ("DFZNNA60A41A893X", "+393401234567", customer.id)


@pytest.mark.parametrize("role", [UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT])
def test_the_operational_roles_never_find_a_customer_by_personal_data(client, role):
    _known_customer()
    CustomerFactory(customer_number="C0001", first_name="Bruno", last_name="Zaccaro", full_name="Bruno Zaccaro",
                    city="Molfetta", province="BA")
    client.force_login(UserFactory(role=role))

    def numbers(query):
        return [row["customer_number"] for row in client.get(f"/api/v1/customers/?{query}").json()["results"]]

    for query in ("search=DFZNNA60A41A893X", "search=3401234567", "search=0803710000", "search=anna@example.com",
                  "tax_code=DFZNNA60A41A893X", "phone=0803710000", "mobile=%2B393401234567", "is_member=true",
                  "quick_filter=missing_email", "needs_correction=true", "correction_code=missing_email"):
        assert numbers(query) == [], query
    for query in ("search=C0007", "search=Defazio", "search=Bitonto", "search=TESSERA-77", "customer_number=C0007",
                  "city=Bitonto"):
        assert numbers(query) == ["C0007"], query
    assert numbers("province=BA") == ["C0001", "C0007"]
    assert numbers("ordering=-tax_code") == ["C0001", "C0007"]  # an ordering by personal data is ignored
    assert numbers("ordering=-customer_number") == ["C0007", "C0001"]


def test_the_office_still_finds_a_customer_by_tax_code_and_phone(client):
    _known_customer()
    client.force_login(UserFactory(role=UserProfile.ROLE_OFFICE))
    for query in ("search=DFZNNA60A41A893X", "search=3401234567", "tax_code=DFZNNA60A41A893X", "is_member=true"):
        assert [row["customer_number"] for row in client.get(f"/api/v1/customers/?{query}").json()["results"]] == [
            "C0007"], query


def test_a_customer_is_edited_with_patch_only(office_client):
    customer = CustomerFactory(first_name="Mario", last_name="Rossi")
    replaced = office_client.put(f"/api/v1/customers/{customer.id}/", json.dumps({**PERSON, "first_name": "Luigi"}),
                                 content_type="application/json")
    assert replaced.status_code == 405
    assert Customer.objects.get(pk=customer.id).first_name == "Mario"
    assert set(resolve(f"/api/v1/customers/{customer.id}/").func.actions) == {"get", "head", "patch", "delete"}


# --- membership: the members' book decides it while the cooperative is on --------------------------


def test_with_the_cooperative_on_the_membership_changes_only_in_the_members_book(office_client):
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(cooperative_mode=AdminPolicy.ON)
    customer = CustomerFactory(is_member=False)

    refused = _patch(office_client, customer, {"is_member": True})
    created = _post(office_client, {**PERSON, "customer_number": "SOCIO1", "is_member": True})
    unchanged = _patch(office_client, customer, {"is_member": False, "city": "Bitonto"})

    assert refused.status_code == 409
    assert (refused.json()["code"], refused.json()["field"]) == ("member_book_managed", "is_member")
    assert (created.status_code, created.json()["code"]) == (409, "member_book_managed")
    assert not Customer.objects.filter(customer_number="SOCIO1").exists()
    assert unchanged.status_code == 200, unchanged.content  # the same value passes
    customer.refresh_from_db()
    assert (customer.is_member, customer.city) == (False, "Bitonto")
    assert not AuditEvent.objects.filter(event_type="customer.updated", payload__fields__contains=["is_member"]).exists()


def test_with_the_cooperative_off_the_office_marks_a_member(office_client):
    customer = CustomerFactory(is_member=False)
    assert _patch(office_client, customer, {"is_member": True}).status_code == 200
    assert Customer.objects.get(pk=customer.id).is_member is True


# --- data quality: what is to be corrected, what is only incomplete ----------------------------------


def _rossi(number, **fields):
    return CustomerFactory(customer_number=number, first_name="Mario", last_name="Rossi", full_name="Mario Rossi",
                           **{"tax_code": "RSSMRA80A01H501U", "mobile": "+393331234567", "email": "mario@example.com",
                              **fields})


def test_missing_contacts_are_warnings_and_wrong_data_is_to_be_corrected(office_client):
    complete, contacts, wrong = _rossi("Q1"), _rossi("Q2", mobile="", email=""), _rossi("Q3", tax_code="RSSMRA80A01H501X")

    def quality(customer):
        return office_client.get(f"/api/v1/customers/{customer.id}/").json()["data_quality"]

    def numbers(query):
        return [row["customer_number"] for row in office_client.get(f"/api/v1/customers/?{query}").json()["results"]]

    assert quality(complete) == {"needs_correction": False, "issues": []}
    assert quality(contacts) == {"needs_correction": False, "issues": [
        {"code": "missing_email", "severity": "warning"}, {"code": "missing_mobile", "severity": "warning"}]}
    assert quality(wrong) == {"needs_correction": True, "issues": [
        {"code": "invalid_tax_code", "severity": "correction"}, {"code": "name_surname_mismatch", "severity": "correction"}]}
    assert numbers("needs_correction=true") == ["Q3"]
    assert numbers("correction_code=missing_email") == ["Q2"]
    assert numbers("needs_correction=false&correction_code=invalid_tax_code") == ["Q1", "Q2"]


def test_the_quality_filters_cost_the_same_queries_for_one_or_many_customers(office_client, django_assert_max_num_queries):
    CustomerFactory(email="")
    with django_assert_max_num_queries(10):
        assert office_client.get("/api/v1/customers/?needs_correction=true").status_code == 200
    CustomerFactory.create_batch(10, email="", mobile="", country_code="IT", phone="080123456")
    with django_assert_max_num_queries(10):
        assert office_client.get("/api/v1/customers/?correction_code=missing_email").json()["count"] == 11


def test_with_the_cooperative_on_the_import_creates_a_customer_without_its_membership(office_client):
    # services/ingestion's create_customer sends the payload again without is_member on this refusal
    AdminPolicy.objects.filter(pk=AdminPolicy.get_current().pk).update(cooperative_mode="on")
    payload = {**PERSON, "customer_number": "L1042", "is_member": True}
    refused = _post(office_client, payload)
    assert (refused.status_code, refused.json().get("code"), refused.json().get("field")) == (409, "member_book_managed", "is_member")
    assert not Customer.objects.filter(customer_number="L1042").exists()
    created = _post(office_client, {key: value for key, value in payload.items() if key != "is_member"})
    assert created.status_code == 201, created.content
    assert Customer.objects.get(customer_number="L1042").is_member is False


# --- the customer number: one customer each ----------------------------------------------------------

NUMBER_TAKEN = {"detail": "Numero cliente già usato: scegline un altro.", "code": "customer_number_taken",
                "field": "customer_number"}


def test_a_number_of_another_customer_is_refused_on_creation_and_on_edit(office_client):
    taken = CustomerFactory(customer_number="C0042")
    other = CustomerFactory(customer_number="C0043", city="Bari")

    created = _post(office_client, {**PERSON, "customer_number": " C0042 "})
    edited = _patch(office_client, other, {"customer_number": "C0042", "city": "Bitonto"})

    assert (created.status_code, created.json()) == (409, NUMBER_TAKEN)
    assert (edited.status_code, edited.json()) == (409, NUMBER_TAKEN)
    assert list(Customer.objects.filter(customer_number="C0042").values_list("id", flat=True)) == [taken.id]
    assert not Customer.objects.filter(last_name="Rossi", tax_code=PERSON["tax_code"]).exists()
    other.refresh_from_db()
    assert (other.customer_number, other.city, other.version) == ("C0043", "Bari", 1)
    assert not AuditEvent.objects.filter(event_type__in=["customer.created", "customer.updated"]).exists()


def test_a_customer_keeps_its_own_number_on_an_edit(office_client):
    customer = CustomerFactory(customer_number="C0042")

    kept = _patch(office_client, customer, {"customer_number": "C0042", "city": "Bitonto"})

    assert kept.status_code == 200, kept.content
    customer.refresh_from_db()
    assert (customer.customer_number, customer.city) == ("C0042", "Bitonto")


@pytest.mark.parametrize("blank", ["", "   "])
def test_an_edit_never_empties_the_number_of_a_customer(office_client, blank):
    customer = CustomerFactory(customer_number="C0042", city="Bari")

    refused = _patch(office_client, customer, {"customer_number": blank, "city": "Bitonto"})

    assert (refused.status_code, refused.json()) == (400, {"customer_number": ["Il numero cliente non può restare vuoto."]})
    customer.refresh_from_db()
    assert (customer.customer_number, customer.city, customer.version) == ("C0042", "Bari", 1)
    assert not AuditEvent.objects.filter(event_type="customer.updated").exists()


@pytest.mark.parametrize("role", [UserProfile.ROLE_VIEWER, UserProfile.ROLE_TABLET, UserProfile.ROLE_FORKLIFT])
def test_the_roles_without_the_registry_get_403_before_any_check_of_the_number(client, role):
    CustomerFactory(customer_number="C0042")
    client.force_login(UserFactory(role=role))

    refused = _post(client, {**PERSON, "customer_number": "C0042"})

    assert (refused.status_code, refused.json()["code"]) == (403, "permission_denied")
    assert Customer.objects.filter(customer_number="C0042").count() == 1


@pytest.mark.django_db(transaction=True)
def test_two_offices_typing_the_same_new_number_get_one_201_and_one_409(monkeypatch):
    """Both pass the check of the number before either INSERT: the unique index decides, never a 500."""
    import threading

    from django.db import close_old_connections, connection
    from django.test import Client

    from oilmill.services import customers as customers_service

    office = UserFactory(role=UserProfile.ROLE_OFFICE)
    both_checked = threading.Barrier(2, timeout=15)
    check = customers_service._refuse_taken_number

    def checked_together(*args, **kwargs):
        check(*args, **kwargs)
        both_checked.wait()

    monkeypatch.setattr(customers_service, "_refuse_taken_number", checked_together)
    answers = {}

    def create(name):
        close_old_connections()
        try:
            client = Client(raise_request_exception=False)
            client.force_login(office)
            answer = _post(client, {**PERSON, "last_name": name, "customer_number": "C0042"})
            answers[name] = (answer.status_code, answer.json() if answer.status_code != 500 else None)
        finally:
            connection.close()

    threads = [threading.Thread(target=create, args=(name,)) for name in ("Rossi", "Bianchi")]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert sorted(status for status, _body in answers.values()) == [201, 409], answers
    assert [body for status, body in answers.values() if status == 409] == [NUMBER_TAKEN]
    winner = next(name for name, (status, _body) in answers.items() if status == 201)
    assert list(Customer.objects.values_list("customer_number", "last_name")) == [("C0042", winner)]
    assert list(AuditEvent.objects.filter(event_type="customer.created").values_list("payload__customer_number", flat=True)) == ["C0042"]
