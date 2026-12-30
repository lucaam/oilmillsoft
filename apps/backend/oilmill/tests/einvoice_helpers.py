"""Helpers of the WG-F tests (test_einvoicing, test_einvoice_receipts, test_rt_documents;
docs/specs/parere-ondata-g.md §3.10).

The mill is "Frantoio Prova S.r.l.", VAT number 01234567897 (its check digit adds up), seat in Bari,
regime RF01. A partita of ``completed_partita`` with closed charges: weighings at the given price,
the 4 % of ``DEFAULT_VAT_RATE`` frozen at the closing, the prices VAT included (the policy's
default). The SdI receipts are written here as the SdI writes them (namespace
``http://www.fatturapa.gov.it/sdi/messaggi/v1.0``, unqualified children).
"""

import xml.etree.ElementTree as ET
from datetime import datetime
from decimal import Decimal
from importlib import import_module

from django.apps import apps as django_apps
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from oilmill.models import AppConfiguration, Customer, EInvoice, EInvoiceTransmission
from oilmill.services import pricing
from oilmill.services.einvoicing import drafts, issue
from oilmill.tests.credit_helpers import completed_partita
from oilmill.tests.factories import CustomerFactory, RegulatoryThresholdFactory

D = Decimal
SEED_0093 = import_module("oilmill.migrations.0093_g0_seed_einvoicing")
SEED_0101 = import_module("oilmill.migrations.0101_wgf_seed_einvoicing_codes")
SEED_0108 = import_module("oilmill.migrations.0108_wgf_fix_seed_deferred_series")
SEED_0109 = import_module("oilmill.migrations.0109_wgf_fix_nature_references")
MILL_VAT = "01234567897"
COMPANY_VAT = "12345678903"
PRODUCER_VAT = "09876543217"
PERSON_CF = "RSSMRA80A01H501U"
MESSAGES_NS = "http://www.fatturapa.gov.it/sdi/messaggi/v1.0"
ROOTS = {"RC": "RicevutaConsegna", "MC": "NotificaMancataConsegna", "NS": "NotificaScarto", "NE": "NotificaEsito",
         "DT": "NotificaDecorrenzaTermini", "AT": "AttestazioneTrasmissioneFattura"}


def reseed():
    """The seeds a transactional test needs after a flush: the series and thresholds of 0093, the
    code tables of 0101, the series D of 0108, the natures of 0109."""
    SEED_0093.seed(django_apps, None)
    SEED_0101.seed(django_apps, None)
    SEED_0108.seed(django_apps, None)
    SEED_0109.seed(django_apps, None)


def configure_mill(**extra):
    config = AppConfiguration.get_current()
    fields = {
        "legal_name": "Frantoio Prova S.r.l.", "vat_number": MILL_VAT, "tax_code": MILL_VAT, "fiscal_regime_code": "RF01",
        "seat_address": "Via degli Ulivi", "seat_street_number": "10", "seat_postal_code": "70100", "seat_city": "Bari",
        "seat_province": "BA", "seat_country_code": "IT", "rea_office": "BA", "rea_number": "123456",
        "liquidation_status": "LN",
    }
    fields.update(extra)
    for key, value in fields.items():
        setattr(config, key, value)
    config.save()
    return config


def private_customer(**extra):
    fields = {"first_name": "Mario", "last_name": "Bianchi", "full_name": "Mario Bianchi", "tax_code": PERSON_CF,
              "customer_type": 1, "vat_regime": Customer.VAT_REGIME_PRIVATE}
    fields.update(extra)
    return CustomerFactory(**fields)


def company_customer(**extra):
    fields = {"first_name": "", "last_name": "", "full_name": "Oleificio Cliente S.r.l.", "vat_number": COMPANY_VAT,
              "customer_type": 2, "vat_regime": Customer.VAT_REGIME_ORDINARY, "sdi_recipient_code": "M5UXCR1"}
    fields.update(extra)
    return CustomerFactory(**fields)


def producer(**extra):
    fields = {"first_name": "Giuseppe", "last_name": "Verdi", "full_name": "Giuseppe Verdi", "vat_number": PRODUCER_VAT,
              "customer_type": 1, "vat_regime": Customer.VAT_REGIME_AGRI_EXEMPT, "fiscal_regime_code": "RF04"}
    fields.update(extra)
    return CustomerFactory(**fields)


def closed_partita(customer, *, nets=("520.000",), price="0.2000", completed_at=None, actor=None):
    """A completed partita whose charges are closed (its VAT frozen)."""
    ticket = completed_partita(customer, nets=nets, price=price, completed_at=completed_at)
    pricing.close(ticket, actor)
    ticket.refresh_from_db()
    return ticket


def compensation(value="6.40"):
    return RegulatoryThresholdFactory(code="AGRI_COMPENSATION_OLIVE_OIL", value=D(value), unit="PERCENT",
                                      period="operation", valid_from=datetime(2020, 1, 1).date())


def partita_draft(tickets, actor=None, **extra):
    body = {"source": "partita", "ticket_ids": [ticket.id for ticket in tickets], **extra}
    einvoice, _warnings = drafts.create(body, actor=actor)
    return einvoice


def free_draft(customer, lines, actor=None, **extra):
    einvoice, _warnings = drafts.create({"source": "free", "customer_id": customer.id, "lines": lines, **extra}, actor=actor)
    return einvoice


def generated(einvoice, actor=None):
    issue.generate(einvoice.id, actor=actor)
    return EInvoice.objects.get(pk=einvoice.id)


def xml_of(einvoice):
    einvoice.refresh_from_db()
    return ET.fromstring(bytes(einvoice.xml_file.content))  # noqa: S314 (the XML the backend wrote)


def find(root, path):
    element = root.find(path)
    return element.text if element is not None else None


def findall(root, path):
    return [element.text for element in root.findall(path)]


def receipt_xml(kind, file_name, *, sdi_id="4410325", errors=(), hash_value=None, received=None) -> bytes:
    """A receipt as the SdI writes it; ``hash_value`` None: the hash of the file named (when it
    was generated), False: no Hash at all."""
    root = ROOTS[kind]
    received = received or timezone.now()
    if hash_value is None:
        hash_value = EInvoiceTransmission.objects.filter(file_name=file_name).values_list("sha256", flat=True).first()
    parts = ['<?xml version="1.0" encoding="UTF-8"?>',
             f'<types:{root} xmlns:types="{MESSAGES_NS}" versione="1.0">',
             f"<IdentificativoSdI>{sdi_id}</IdentificativoSdI>", f"<NomeFile>{file_name}</NomeFile>"]
    if hash_value:
        parts.append(f"<Hash>{hash_value}</Hash>")
    parts.append(f"<DataOraRicezione>{received.isoformat()}</DataOraRicezione>")
    if kind == "RC":
        parts.append(f"<DataOraConsegna>{received.isoformat()}</DataOraConsegna>")
        parts.append("<Destinatario><Codice>M5UXCR1</Codice><Descrizione>Cliente</Descrizione></Destinatario>")
    if kind == "NS":
        parts.append("<ListaErrori>")
        for code, description in errors:
            parts.append(f"<Errore><Codice>{code}</Codice><Descrizione>{description}</Descrizione></Errore>")
        parts.append("</ListaErrori>")
    parts.append(f"<MessageId>{abs(hash((kind, file_name, sdi_id, received))) % 10**9}</MessageId>")
    parts.append(f"</types:{root}>")
    return "".join(parts).encode("utf-8")


def upload(content, name="IT01234567897_00001_RC_001.xml"):
    return SimpleUploadedFile(name, content, content_type="application/xml")


def import_kind(einvoice, kind, actor=None, **extra):
    einvoice.refresh_from_db()
    return issue.import_receipt(receipt_xml(kind, einvoice.file_name, **extra), filename=f"{kind}.xml", actor=actor)


def aware(*args):
    return timezone.make_aware(datetime(*args))

