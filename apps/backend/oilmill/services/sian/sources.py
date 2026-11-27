"""The facts of the system and what each one registers at the SIAN (docs/specs/amministrazione-
parere-ondata-f.md §2, "Dagli eventi ai codici", with the fix round of the domain review; every
code ``verified=False`` until checked).

``spec_for(source_key)`` reads the fact behind a stable key and returns what its line holds (a
``dict``, below), or None when the fact is not there (any more), happened before
``sian_registry_start_date``, or registers nothing:

| Key | Fact | Code |
|---|---|---|
| ``batch:<id>:T0A`` | a milling completed with oil, given back at once (``sian_mode`` t0a or "") | T0A, no tank; all the oil, molenda included; olives of the partita |
| ``batch:<id>:T0B`` | a milling completed with oil into a tank | T0B with the tank |
| ``movement:<id>`` of a ``molenda_unload`` | the molenda of a T0B out of the customer's tank | T6, document "see the notes" dated the day of the movement (guida v6 p. 82) |
| ``movement:<id>`` of a ``return_bulk`` | a withdrawal of bulk oil | T6, document from the bulk DDT when there is one |
| ``movement:<id>`` of a ``molenda_load`` | the molenda into the mill's tank | C4 of the mill, document "see the notes" dated the day of the movement |
| ``movement:<id>`` of a ``loss`` | a loss | TP1 (a customer's oil) or SP (the mill's) |
| ``movement:<out id>`` of a ``transfer_out`` | a transfer (with its ``transfer_in``) | T12 / M1; T16 / M2 only for a change of macro-area (never today: the system records no other one) |
| ``declass:<out id>:src``, ``declass:<out id>:dst:<customer id or "mill">`` | the DOP/IGP oil a transfer mixes with other oil: the oil moved (``src``, in its tank) or an owner's oil in the destination (``dst``), before the transfer | T11 (a customer's oil) or N (the mill's): the origin out of the DOP/IGP circuit (guida v6 §11.2 pp. 104-105: M2 and T16 are not usable for DOP/IGP) |
| ``declass:<out id>:bio:<customer id or "mill">`` | an owner's organic oil in the destination of a transfer that brings oil not organic: it is not organic any more (the T12/M1 records the change of the oil moved only, ``biologico_fine``) | none: ``needs_code`` with a suggestion, T11 for a customer, O1 for the mill (the administrator decides) |
| ``mix:<id>`` of a ``milling_load``/``molenda_load`` with ``qualification_after`` | a mix of provenance confirmed in a tank | none: ``needs_code`` with a suggestion, T11 for a customer, N (origin) or O1 (qualification) for the mill |
| ``classification:<id>`` | an ``OilClassification`` (services.sian.classifications) | T10 / O0 for oil "in attesa di classificazione", T11 / O1 for a change of category |
| ``run:<id>`` | a bottling run (ADM-3) | TL (labelled) or TL1: kg unloaded, litres obtained, lot |
| ``run:<id>:TL2`` | the labelling of a TL1 lot (``labelled_at``, guida v6 §8.13.9 p. 80) | TL2: the litres of the lot still at the mill, lot, tank, the day of the labelling |
| ``ddt:<id>:run:<run id>`` | a delivery note issued, per lot | T9: litres, lot, DDT number/year and date |
| ``settlement:<id>:c4`` | a molenda without a tank (policy) | C4 without a tank: the ``tank_code`` check blocks it |
| ``manual:<hex>`` | a line recorded by hand on the portal with no fact behind it (``review.record_manual``) | T10, O0, T11, O1, Z: never a spec |
| ``pomace:<id>`` | a pomace exit or the pomace a customer takes away (WG-S, services.pomace; ``PomaceMovement``) | G3 (a pomace plant or another Italian company, a biogas of another company, a spreading on third-party land), G4, G5, G9 (the mill's own reuse); a waste and the customer's pomace ``needs_code`` (G9 / TG<n> suggested: Q-ICQRF-6, Q-ICQRF-8); kg in ``pomace_kg``, the DDT of the pomace or the FIR as document |
| ``pomace_inventory:<id>`` | the difference of a pomace inventory (``PomaceInventory``) | G6 (physical below the book) or G7 (above), kg in ``pomace_kg`` |
| ``run:<id>``, ``run:<id>:TL2`` of a lot of the mill (H0-11, no owner) | the mill's own packaging | L or L1, and L2 (guida v6 §8.11.6): the same spec as a customer's lot, the mill's |
| ``batch:<id>:B3``, ``batch:<id>:B0``, ``batch:<id>:B2`` (wave H, WH-P) | a completed milling of an own partita (``sian_mode`` own) | B3 (olives and oil, tank, category "in attesa" by default), or B0 (olives) + B2 (oil "in attesa", tank) as the batch's ``own_codes`` chose at the completion (``own_milling_codes``; a DOP/IGP provenance is always B3, guida v6 p. 64). ``batch:<id>:B1`` never registers (the oil of a milling waits for its classification, O0). T0A/T0B never for an own partita |
| ``intake:<id>`` (WH-P) | an ``OliveIntake`` not voided whose ``sian_key`` is its own (``a1_aggregation=per_weighing``, and every own harvest) | A1/A2/A3 by the supplier's area (``countries.counterparty_area``), AP for the own harvest; olives kg; the supplier's DDT (``customer_ddt``) or the mill's weighing receipt (``receipt``, to be verified Q-H-ICQRF-2); the DOP/IGP "ora di presa in carico" in the notes (p. 106) |
| ``intake_day:<supplier>:<aaaammgg>`` (WH-P) | the intakes of a supplier on a day (``a1_aggregation=daily_per_supplier``, guida v6 p. 63) | one A1/A2/A3 of their kg, the receipts in the document ("da 12 a 14", or "12/13/15") |
| ``movement:<id>`` of a ``purchase_load`` (WH-P) | bulk oil bought by the mill (``OilPurchase``) | C0/C1/C2 by the seller's area, the mill's tank, the supplier's DDT; "vedasi note" for a customer's oil bought |
| ``movement:<id>`` of a ``sold_to_mill_unload`` (WH-P) | a customer's oil in deposit bought by the mill | T6 of the customer, "vedasi note" dated the day, the note of guida v6 p. 82 with the placeholder of the purchase invoice (``document_required`` until the office names it) |
| ``sale:<line id>`` (WH-P) | a tank of a bulk oil sale (``BulkOilSaleLine``) not voided | S1/S2/S3 by the buyer's area, S5 to a third party's deposit, S4 to another site; ``principal_customer`` the buyer of a triangulation (guida v6 p. 83), the recipient the line's subject; the category derived from the register's stock of the mill in the tank; the DDT ``oil_sale`` as document |
| ``retail:<run id>:<aaaa-Wss>`` (or ``<aaaammgg>``, or ``sale-<sale id>``; H0-5, WH-R) | a lot of the mill sold at the counter in a week (``retail_s0_period=weekly``, the default), a day (``daily``) or one sale (``per_sale``) | S0 in litres with the lot: the litres of the counter's lines of that lot and period not voided, dated the Sunday of the week (the day; the sale's day), the lot's category and provenance |
| ``fg_movement:<id>`` (H0-5, WH-E) | a movement of the finished product of a lot of the mill (``FinishedGoodsMovement``) | S6 a gift, S9 a transfer to a shop, C8 a return, X an emptying (litres out of the lot, kg into the tank, category at the end), a breakage ``needs_code`` (F-ICQRF-3); nothing for the production, the wholesale and the counter sale |
| ``ddt:<id>:run:<run id>`` of a lot of the mill (WH-E) | a sale of packaged oil of the mill (DDT ``product_sale``) | S1/S2/S3 in litres by the buyer's area, never a T9 |
| ``dop_cert:<id>`` (domain fix of wave H, A-2) | a ``DopCertification`` not voided (services.sian.certifications) | C9 of the mill's oil in the tank, origin "12" (DOP/IGP) with the denomination, the certificate as its document (guida v6 p. 70, §11.2 p. 108) |

No line for ``milling_load``, ``correction`` (the T0B's ``batch:*`` follows the oil),
``opening_balance``, ``legacy`` (the base of the register) and ``bottling_unload`` (the TL).

The spec: the links (``customer_id`` None = the mill; ``tank_id``, ``tank_to_id``,
``bottling_run_id``, ``delivery_note_id``, ``ticket_id``, ``milling_batch_id``,
``tank_movement_id``, ``settlement_id``), ``code`` (or ``needs_code`` with ``suggested_code``),
``operation_date`` (the local day of the fact) and, for T0A/T0B, ``date_bounds`` (first weighing,
completion); the quantities (kg with 2 decimals; litres only for the packaged oil); the oil
(``category`` with its ``category_mode``: ``load`` a default the office may change, ``derived``
from the register's stock of the tank, ``fixed`` from the fact; ``category_follows`` a load's
category that follows the T0A/T0B of its partita while that is a draft; ``category_end``,
provenance and origin, and the ones at the end, ``*_end``, for a transfer or a change); the
fields of the DOP/IGP oil the system knows (``dop``: milling day and time, harvest day, vintage,
package capacity); the document the source gives (``document_*``) and default ``notes``.
"""

import re
from datetime import datetime, time, timedelta

from django.db.models import Q, Sum
from django.utils import timezone

from ... import oil_categories
from ...models import (
    AdminPolicy,
    BottlingRun,
    BulkOilSale,
    BulkOilSaleLine,
    DeliveryNote,
    DeliveryNoteLine,
    DeliveryReceipt,
    DopCertification,
    MillingBatch,
    OilClassification,
    OilPurchase,
    OilSettlement,
    OliveIntake,
    QueueTicket,
    SianOperation,
    TankMovement,
    Weighing,
)
from .. import countries
from ..partita import partita_group_key
from . import CENT, ORIGIN_DOP_IGP, ZERO, ledger, normalize_category, quantize

TM = TankMovement
ANY = object()

KEY_PATTERN = re.compile(
    r"^(?:batch:(?P<batch>\d+):(?P<mode>T0A|T0B|B3|B0|B1|B2)|movement:(?P<movement>\d+)|mix:(?P<mix>\d+)"
    r"|run:(?P<run>\d+)(?::(?P<run_step>TL2))?"
    r"|ddt:(?P<ddt>\d+):run:(?P<ddt_run>\d+)|settlement:(?P<settlement>\d+):c4"
    r"|declass:(?P<declass>\d+):(?P<declass_side>src|dst:(?:\d+|mill)|bio:(?:\d+|mill))"
    r"|classification:(?P<classification>\d+)|manual:(?P<manual>[0-9a-f]{32})"
    r"|pomace:(?P<pomace>\d+)|pomace_inventory:(?P<pomace_inventory>\d+)"
    # wave H (H0-5): the own account (WH-P), the counter (WH-R), the finished product (WH-E)
    r"|intake:(?P<intake>\d+)|intake_day:(?P<intake_day_supplier>\d+):(?P<intake_day>\d{8})"
    r"|sale:(?P<sale>\d+)|retail:(?P<retail_run>\d+):(?P<retail_period>\d{4}-W\d{2}|\d{8}|sale-\d+)"
    r"|fg_movement:(?P<fg_movement>\d+)"
    # the domain fix of wave H (A-2): the C9 of a certification of the mill's DOP/IGP oil
    r"|dop_cert:(?P<dop_cert>\d+))$"
)
# the codes of a milling of the own account (H0-5): B3, or B0 with B1 or B2 (``own_milling_codes``)
OWN_BATCH_CODES = ("B3", "B0", "B1", "B2")
MOVEMENT_KINDS = (TM.KIND_MOLENDA_UNLOAD, TM.KIND_RETURN_BULK, TM.KIND_MOLENDA_LOAD, TM.KIND_LOSS, TM.KIND_TRANSFER_OUT,
                  # WH-P: the bulk oil bought (C0/C1/C2) and a customer's oil bought by the mill (T6)
                  TM.KIND_PURCHASE_LOAD, TM.KIND_SOLD_TO_MILL_UNLOAD)
# a transfer's mix is its own declassification; WH-P: the oil of an own milling mixed in a tank; the
# domain fix of wave H (A-1): the packaged oil of a lot emptied (X) into oil of another provenance
MIX_KINDS = (TM.KIND_MILLING_LOAD, TM.KIND_MOLENDA_LOAD, TM.KIND_OWN_MILLING_LOAD, TM.KIND_EMPTYING_LOAD)
# WH-P: the codes of the olives bought by area of the supplier, of the bulk oil bought, of the oil sold
INTAKE_CODES = {countries.AREA_IT: "A1", countries.AREA_EU: "A2", countries.AREA_EXTRA_EU: "A3"}
PURCHASE_CODES = {countries.AREA_IT: "C0", countries.AREA_EU: "C1", countries.AREA_EXTRA_EU: "C2"}
SALE_CODES = {countries.AREA_IT: "S1", countries.AREA_EU: "S2", countries.AREA_EXTRA_EU: "S3"}
# guida v6 p. 82: the T6 of a customer's oil bought by the mill
PURCHASE_T6_NOTE = "Scarico di olio dal conto terzi per acquisto diretto del frantoio"
# the origin macro-areas of an olive or an oil from outside Italy (guida v6 §7.6 p. 55): a Member State,
# a third country, and the blends (the EU's, the non-EU's, both); to be verified with the ICQRF
ORIGIN_EU_STATE, ORIGIN_EXTRA_EU_STATE = "2", "4"
ORIGIN_EU_BLEND, ORIGIN_EXTRA_EU_BLEND, ORIGIN_MIXED_BLEND = "3", "7", "9"
EU_ORIGINS = frozenset({"1", "2", "3", "5", "6", "12", "13"})
# the origins of Italian oil (Italy, DOP/IGP Italy, atto a divenire DOP/IGP Italy): a blend of them is Italy
ORIGIN_ITALY = "1"
ITALIAN_ORIGINS = frozenset({"1", "12", "13"})
ORIGIN_DOP_CERTIFIED = "12"
EXTRA_EU_ORIGINS = frozenset({"4", "7", "8", "14"})
MOLENDA_T6_NOTE = "Scarico di olio dal conto terzi per acquisto diretto del frantoio (molenda)"
# the placeholder of the purchase invoice on the molenda's T6 (guida v6 p. 82): the check
# document_required fails until the office replaces it with the invoice's reference (M7)
INVOICE_PLACEHOLDER = "riferimento alla fattura d'acquisto: da indicare"
DOCUMENT_TYPES = frozenset(code for code, _label in SianOperation.DOCUMENT_TYPE_CHOICES if code)
MILL = "mill"
DOP_FIELD_NAMES = (
    "harvest_date", "harvest_time", "milling_date", "milling_time", "vintage", "collar_series_from", "collar_series_to",
    "package_capacity_liters", "certificate_date", "certificate_number",
)
CONVENTIONAL = (False, "", "")


# --- keys --------------------------------------------------------------------------------------


def batch_key(batch_id, mode) -> str:
    return f"batch:{batch_id}:{mode}"


def movement_key(movement_id) -> str:
    return f"movement:{movement_id}"


def mix_key(movement_id) -> str:
    return f"mix:{movement_id}"


def run_key(run_id) -> str:
    return f"run:{run_id}"


def labelling_key(run_id) -> str:
    """The TL2 of a TL1 lot labelled later."""
    return f"run:{run_id}:TL2"


def run_keys(run_id) -> list:
    """The keys of a lot: its TL/TL1 and its TL2."""
    return [run_key(run_id), labelling_key(run_id)]


def ddt_key(note_id, run_id) -> str:
    return f"ddt:{note_id}:run:{run_id}"


def settlement_key(settlement_id) -> str:
    return f"settlement:{settlement_id}:c4"


def declass_key(out_id, *, owner_id=ANY) -> str:
    """``declass:<out id>:src`` (the oil the transfer moves), or ``declass:<out id>:dst:<owner>``
    (the oil of ``owner_id`` in the destination; None the mill)."""
    if owner_id is ANY:
        return f"declass:{out_id}:src"
    return f"declass:{out_id}:dst:{MILL if owner_id is None else owner_id}"


def bio_key(out_id, owner_id) -> str:
    """``declass:<out id>:bio:<owner>``: the organic oil of ``owner_id`` (None the mill) in the
    destination of a transfer that brings oil not organic."""
    return f"declass:{out_id}:bio:{MILL if owner_id is None else owner_id}"


def classification_key(classification_id) -> str:
    return f"classification:{classification_id}"


def manual_key(token) -> str:
    return f"manual:{token}"


def pomace_key(movement_id) -> str:
    """A pomace exit or return (WG-S)."""
    return f"pomace:{movement_id}"


def pomace_inventory_key(inventory_id) -> str:
    """The difference of a pomace inventory (WG-S)."""
    return f"pomace_inventory:{inventory_id}"


# wave H (H0-5): the keys of the own account, the counter and the finished product, registered by
# their packages here (as WG-S and WG-Q did); their specs are placeholders until then


def intake_key(intake_id) -> str:
    """The A1/A2/A3 (or AP) of one ``OliveIntake`` (``a1_aggregation=per_weighing``, WH-P)."""
    return f"intake:{intake_id}"


def intake_day_key(supplier_id, day) -> str:
    """The daily A1 of a supplier (``a1_aggregation=daily_per_supplier``, guida v6 p. 63; WH-P):
    ``intake_day:<supplier id>:<aaaammgg>``."""
    return f"intake_day:{supplier_id}:{day:%Y%m%d}"


def sale_key(line_id) -> str:
    """The S1/S2/S3 (S4, S5) of one tank of a bulk oil sale (WH-P): the id of its
    ``BulkOilSaleLine`` (a sale from two tanks registers two lines)."""
    return f"sale:{line_id}"


def retail_key(run_id, period) -> str:
    """The S0 of a lot of the mill sold at the counter (WH-R): ``period`` is a date (a day of the
    week: the ISO week ``aaaa-Wss``, the default ``retail_s0_period=weekly``) or the text of the
    period itself (``aaaa-Wss``, ``aaaammgg`` for ``daily``, ``sale-<sale id>`` for ``per_sale``)."""
    if hasattr(period, "isocalendar"):
        year, week, _weekday = period.isocalendar()
        period = f"{year}-W{week:02d}"
    return f"retail:{run_id}:{period}"


def fg_movement_key(movement_id) -> str:
    """The line of a movement of the finished product (WH-E, WH-R): C8 of a return, X of an
    emptying, S6/S9, a breakage (``needs_code``)."""
    return f"fg_movement:{movement_id}"


def dop_cert_key(certification_id) -> str:
    """The C9 of a ``DopCertification`` (domain fix of wave H, A-2)."""
    return f"dop_cert:{certification_id}"


def parse_key(source_key):
    """The match of a valid source key, else None."""
    return KEY_PATTERN.match(source_key or "")


def valid_key(source_key) -> bool:
    return parse_key(source_key) is not None


def is_manual_key(source_key) -> bool:
    match = parse_key(source_key)
    return bool(match and match.group("manual"))


# --- reading the facts -------------------------------------------------------------------------


def local_day(moment):
    return timezone.localtime(moment).date()


def _before_start(day, policy) -> bool:
    start = policy.sian_registry_start_date
    return start is not None and day < start


def _is_reversed(movement_id) -> bool:
    return TM.objects.filter(reverses_id=movement_id).exists()


def batch_oil_kg(batch):
    """The kg of a batch's oil (its litres × its density when recorded in litres), None without."""
    if batch.oil_kg is not None and batch.oil_kg > 0:
        return quantize(batch.oil_kg)
    liters = batch.oil_liters or ZERO
    if liters > 0:
        from ..stock import config_density

        return quantize(liters * (batch.oil_density_kg_per_l or config_density()))
    return None


def ticket_origin(ticket_id) -> tuple:
    """``(is_organic, certification, certification_name)`` of a partita (F2): its deliveries share
    one group; a partita typed by hand is conventional."""
    if ticket_id is None:
        return CONVENTIONAL
    weighing = (
        Weighing.objects.filter(queue_ticket_id=ticket_id).order_by("occurred_at", "id")
        .only("is_organic", "certification", "certification_name").first()
    )
    return partita_group_key(weighing) if weighing is not None else CONVENTIONAL


def groups_before(tank_id, movement, *, owner_id=ANY) -> set:
    """The provenance groups ``(is_organic, certification, certification_name)`` of the oil in
    ``tank_id`` just before ``movement`` (of ``owner_id``, None the mill; ANY: every owner), as
    services.stock reads them: for each owner with a positive stock, its live loads since its stock
    last went to zero; a load that mixed provenance gives its qualification to every owner there."""
    return groups_until(tank_id, Q(moved_at__lt=movement.moved_at) | Q(moved_at=movement.moved_at, id__lt=movement.id),
                        owner_id=owner_id)


def groups_until(tank_id, cutoff, *, owner_id=ANY) -> set:
    """``groups_before`` with the movements of ``cutoff`` (a ``Q``)."""
    from ..stock import ORIGIN_KINDS

    rows = list(
        TM.objects.filter(storage_tank_id=tank_id).filter(cutoff).order_by("moved_at", "id")
        .values_list("id", "owner_id", "kind", "direction", "kg", "ticket_id", "origin_keys", "reverses_id", "qualification_after")
    )
    reversed_ids = {row[7] for row in rows if row[7] is not None}
    state = {}
    for movement_id, owner, kind, direction, kg, ticket_id, keys, _reverses, qualification in rows:
        entry = state.setdefault(owner, [ZERO, []])
        entry[0] += (kg or ZERO) * direction
        live_load = direction == TM.DIRECTION_IN and kind in ORIGIN_KINDS and movement_id not in reversed_ids
        if live_load and (ticket_id is not None or keys):
            entry[1].append((ticket_id, keys))
        if entry[0] <= 0:
            entry[1] = []
        if qualification and live_load:
            for other in state.values():
                if other[0] > 0:
                    other[1] = [(None, qualification)]
    groups = set()
    for owner, (stock_kg, loads) in state.items():
        if stock_kg <= 0 or (owner_id is not ANY and owner != owner_id):
            continue
        for ticket_id, keys in loads:
            if keys:
                groups.update(tuple(group) for group in keys)
            else:
                groups.add(ticket_origin(ticket_id))
    return groups


def owners_before(tank_id, movement) -> dict:
    """``{owner_id: kg}`` of the owners with a positive stock in ``tank_id`` just before ``movement``."""
    from ..stock import SIGNED_KG

    rows = (
        TM.objects.filter(storage_tank_id=tank_id)
        .filter(Q(moved_at__lt=movement.moved_at) | Q(moved_at=movement.moved_at, id__lt=movement.id))
        .order_by().values("owner_id").annotate(kg=Sum(SIGNED_KG))
    )
    return {row["owner_id"]: quantize(row["kg"]) for row in rows if row["kg"] is not None and row["kg"] > 0}


def merged(groups) -> tuple:
    """The provenance a mix of ``groups`` keeps: organic only when all are, a certification only
    when all share it (services.stock.merged_qualification); conventional without groups."""
    groups = [tuple(group) for group in groups]
    if not groups:
        return CONVENTIONAL
    certifications = {(group[1], group[2]) for group in groups}
    certification, name = next(iter(certifications)) if len(certifications) == 1 else ("", "")
    return (all(group[0] for group in groups), certification, name)


def declassified(group) -> tuple:
    """``group`` out of the DOP/IGP circuit: the same qualification, no certification."""
    return (bool(group[0]), "", "")


def loses_certification(group, result) -> bool:
    """Whether oil of ``group`` (DOP/IGP) leaves the circuit in a mix whose provenance is ``result``."""
    return bool(group[1]) and (group[1], group[2]) != (result[1], result[2])


def macro_areas(groups, policy) -> set:
    """The macro-areas of the oil of ``groups`` outside the DOP/IGP circuit (the system records no
    origin but the policy's default today)."""
    return {_provenance(declassified(group), policy)["origin_code"] for group in groups}


def macro_area_changed(present, incoming, policy) -> bool:
    """Whether a transfer brings oil of another macro-area into a tank (T16/M2, guida v6 pp. 68,
    78; never for the DOP/IGP oil, which a declassification takes out of the circuit first)."""
    if not present or not incoming:
        return False
    return macro_areas(present, policy) != macro_areas(incoming, policy)


def _provenance(group, policy) -> dict:
    """The provenance fields of a line from a group: DOP/IGP take the origin "13" (atto a divenire)
    and the denomination (guida v6 §7.6, §11.2); the others the policy's default macro-area."""
    is_organic, certification, name = group
    if certification:
        return {"is_organic": bool(is_organic), "certification": certification, "origin_code": ORIGIN_DOP_IGP,
                "origin_specific": (name or "")[:60]}
    return {"is_organic": bool(is_organic), "certification": "", "origin_code": policy.sian_default_origin_code or "1",
            "origin_specific": ""}


def _end(group, policy) -> dict:
    """The provenance at the end of an operation (``*_end``) from a group."""
    fields = _provenance(group, policy)
    return {"is_organic_end": fields["is_organic"], "origin_code_end": fields["origin_code"],
            "origin_specific_end": fields["origin_specific"]}


def _spec(source_key, **fields) -> dict:
    spec = {
        "source_key": source_key, "code": None, "needs_code": False, "suggested_code": "",
        "operation_date": None, "date_bounds": None, "moment": None,
        "customer_id": None, "principal_customer_id": None, "is_third_party": False, "tank_id": None, "tank_to_id": None,
        "bottling_run_id": None,
        "delivery_note_id": None, "ticket_id": None, "milling_batch_id": None, "tank_movement_id": None,
        "settlement_id": None, "olives_kg": None, "oil_kg": None, "oil_liters": None, "pomace_kg": None,
        "category": "", "category_mode": "load", "category_follows": False, "category_end": "", "category_end_follows": False,
        "certification": "", "is_organic": False, "origin_code": "", "origin_specific": "",
        "is_organic_end": None, "origin_code_end": "", "origin_specific_end": "",
        "document_type": "", "document_number": "", "document_date": None, "documents_removed": frozenset(), "notes": "",
        "dop": {},
        # wave G (WG-Q): the "a freddo" of a T0A/T0B, ``{"allowed", "suggested"}`` (services.quality_cold.cold_spec)
        "cold": None,
    }
    spec.update(fields)
    return spec


def _derived(spec, tank_id, owner_id, policy, *, with_end=False):
    """The category of an unload from the register's stock of (tank, owner) on its day; with
    ``with_end`` (a transfer, a mix) the category at the end is the same (the office may change it
    where the code allows it)."""
    category = ledger.derived_category(tank_id, owner_id, on=spec["operation_date"], exclude_key=spec["source_key"], policy=policy)
    spec["category"] = category
    spec["category_mode"] = "derived"
    if with_end:
        spec["category_end"] = category
        spec["category_end_follows"] = True
    return spec


def batch_line_of_ticket(ticket_id):
    """``(category, status)`` of the head of the T0A/T0B line of a partita (not cancelled), or
    ``(default, None)`` without one."""
    if ticket_id is None:
        return oil_categories.DEFAULT, None
    batch_id = MillingBatch.objects.filter(ticket_id=ticket_id).values_list("id", flat=True).first()
    if batch_id is None:
        return oil_categories.DEFAULT, None
    row = (
        SianOperation.objects.filter(source_key__in=[batch_key(batch_id, mode) for mode in ("T0A", "T0B")])
        .exclude(status="cancelled").order_by("-revision", "-id").values_list("category", "status").first()
    )
    if row is None:
        return oil_categories.DEFAULT, None
    return row[0] or oil_categories.DEFAULT, row[1]


def load_category_of_ticket(ticket_id) -> str:
    """The category of the oil of a partita in the register: its T0A/T0B line's, else the default."""
    return batch_line_of_ticket(ticket_id)[0]


def load_categories_of_tickets(ticket_ids) -> dict:
    """``{ticket_id: category}`` of ``load_category_of_ticket`` for many partite in two queries (the
    quality view of the tanks, services.quality_tanks.lots_by_owner)."""
    ticket_ids = {ticket_id for ticket_id in ticket_ids if ticket_id is not None}
    categories = dict.fromkeys(ticket_ids, oil_categories.DEFAULT)
    if not ticket_ids:
        return categories
    batches = dict(MillingBatch.objects.filter(ticket_id__in=ticket_ids).values_list("id", "ticket_id"))
    if not batches:
        return categories
    keys = {batch_key(batch_id, mode): batch_id for batch_id in batches for mode in ("T0A", "T0B")}
    heads = {}
    rows = SianOperation.objects.filter(source_key__in=list(keys)).exclude(status="cancelled").values_list(
        "source_key", "revision", "id", "category")
    for source_key, revision, pk, category in rows:
        batch_id = keys[source_key]
        if batch_id not in heads or (revision, pk) > heads[batch_id][0]:
            heads[batch_id] = ((revision, pk), category)
    for batch_id, (_order, category) in heads.items():
        categories[batches[batch_id]] = category or oil_categories.DEFAULT
    return categories


def _load_category(ticket_id) -> dict:
    """The category of a load of a partita's oil (C4) and whether it follows the T0A/T0B (still a draft)."""
    category, status = batch_line_of_ticket(ticket_id)
    return {"category": category, "category_mode": "load", "category_follows": status == "draft"}


# --- the fields of the DOP/IGP oil (guida v6 §11.2 pp. 105-106) ----------------------------------


def campaign_year(label):
    """The first year of a campaign "2026/2027" or "2026/27" (the "annata", p. 106), None otherwise."""
    match = re.match(r"^\s*(\d{4})\s*/", label or "")
    return int(match.group(1)) if match else None


def _ticket_dop(ticket):
    """What the system knows of a certified partita: the earliest harvest day of its deliveries
    and the vintage of its campaign."""
    harvest = (
        Weighing.objects.filter(queue_ticket_id=ticket.id, harvest_date__isnull=False).order_by("harvest_date")
        .values_list("harvest_date", flat=True).first()
    )
    fields = {"vintage": campaign_year(ticket.campaign.label) if ticket.campaign_id else None}
    if harvest is not None:
        fields["harvest_date"] = harvest
    return fields


def _batch_dop(batch):
    fields = _ticket_dop(batch.ticket)
    start = batch.started_at or batch.completed_at
    if start is not None:
        local = timezone.localtime(start)
        fields.update({"milling_date": local.date(), "milling_time": local.time().replace(second=0, microsecond=0)})
    return fields


def _capacity(lines):
    """The capacity of the packages of ``lines`` (BottlingRunLine/DeliveryNoteLine) when they are of one format."""
    capacities = {line.format.capacity_liters for line in lines if line.format_id is not None}
    return capacities.pop() if len(capacities) == 1 else None


def _run_dop(run, lines=None):
    fields = {}
    year = campaign_year(run.harvest_campaign)
    if year is not None:
        fields["vintage"] = year
    capacity = _capacity(lines if lines is not None else list(run.lines.select_related("format")))
    if capacity is not None:
        fields["package_capacity_liters"] = capacity
    return fields


# --- the specs ---------------------------------------------------------------------------------


def _customer_document(ticket_id):
    """The customer's transport documents of the olives (ADM-1, ``customer_document_*``): type,
    numbers (joined, 40 characters at most) and the latest date; empty without any."""
    rows = list(
        Weighing.objects.filter(queue_ticket_id=ticket_id).exclude(customer_document_number="")
        .order_by("occurred_at", "id").values_list("customer_document_number", "customer_document_date")
    )
    if not rows:
        return "", "", None
    numbers = list(dict.fromkeys(number.strip() for number, _date in rows if number.strip()))
    dates = [day for _number, day in rows if day is not None]
    return "customer_ddt", ", ".join(numbers)[:40], max(dates) if dates else None


def _batch_bounds(batch, completion_day):
    first = (
        Weighing.objects.filter(queue_ticket_id=batch.ticket_id).order_by("occurred_at").values_list("occurred_at", flat=True).first()
    )
    start = local_day(first) if first is not None else (local_day(batch.started_at) if batch.started_at else completion_day)
    return (min(start, completion_day), completion_day)


def batch_spec(batch_id, mode, policy):
    if mode in OWN_BATCH_CODES:
        return own_batch_spec(batch_id, mode, policy)
    batch = MillingBatch.objects.select_related("ticket__campaign").filter(pk=batch_id).first()
    if batch is None or batch.completed_at is None:
        return None
    if batch.ticket.account == QueueTicket.ACCOUNT_OWN:
        return None  # H0-1: T0A/T0B are the third-party millings; an own one registers B3 or B0 + B1/B2
    if batch.sian_mode == MillingBatch.SIAN_MODE_OWN:
        return None
    current = "T0B" if batch.sian_mode == MillingBatch.SIAN_MODE_T0B else "T0A"
    if current != mode:
        return None
    kg = batch_oil_kg(batch)
    if kg is None or kg <= 0:
        return None
    day = local_day(batch.completed_at)
    if _before_start(day, policy):
        return None
    ticket = batch.ticket
    document_type, document_number, document_date = _customer_document(ticket.id)
    group = ticket_origin(ticket.id)
    from .. import quality_cold

    return _spec(
        batch_key(batch.id, mode), code=mode, operation_date=day, date_bounds=_batch_bounds(batch, day), moment=batch.completed_at,
        customer_id=ticket.customer_id, is_third_party=True, tank_id=batch.storage_tank_id if mode == "T0B" else None,
        ticket_id=ticket.id, milling_batch_id=batch.id, olives_kg=quantize(ticket.olives_kg), oil_kg=kg,
        category=oil_categories.DEFAULT, category_mode="load", document_type=document_type, document_number=document_number,
        document_date=document_date, dop=_batch_dop(batch) if group[1] else {}, cold=quality_cold.cold_spec(batch, policy),
        notes=taking_over_note(_first_weighing_at(ticket.id)) if group[1] else "",
        **_provenance(group, policy),
    )


def taking_over_note(moment) -> str:
    """The date and time the mill took over the olives (guida v6 §11.2 p. 106: for B3, T0A and T0B of
    the DOP/IGP oil, when the disciplinare limits the time from the taking over to the milling): the
    first delivery's moment, "" without one (domain fix of wave H, M-3)."""
    if moment is None:
        return ""
    return f"Data e ora di presa in carico delle olive: {timezone.localtime(moment):%d/%m/%Y %H:%M}."


def _first_weighing_at(ticket_id):
    return (Weighing.objects.filter(queue_ticket_id=ticket_id).order_by("occurred_at", "id")
            .values_list("occurred_at", flat=True).first())


def _bulk_document(movement):
    """The document of a withdrawal: the issued DDT of its bulk line, else the reference typed."""
    line = (
        DeliveryNoteLine.objects.filter(tank_movement_id=movement.id, kind=DeliveryNoteLine.KIND_BULK,
                                        note__status=DeliveryNote.STATUS_ISSUED)
        .select_related("note").order_by("-note__issued_on", "-note_id").first()
    )
    if line is not None:
        return "ddt", f"{line.note.number}/{line.note.year}", line.note.issued_on
    if movement.document_ref:
        return "ddt", movement.document_ref[:40], None
    return "", "", None


def _voided_documents(movement) -> frozenset:
    """``{("ddt", "<number>/<year>")}`` of the voided DDTs of a withdrawal: a line that still
    carries one of them loses it (MEDIO 4: a removed document is a change of the source)."""
    rows = (
        DeliveryNoteLine.objects.filter(tank_movement_id=movement.id, kind=DeliveryNoteLine.KIND_BULK,
                                        note__status=DeliveryNote.STATUS_VOIDED)
        .values_list("note__number", "note__year")
    )
    return frozenset(("ddt", f"{number}/{year}") for number, year in rows)


def _partita_label(ticket):
    return f"partita {ticket.queue_number}/{ticket.campaign.label}" if ticket is not None else ""


def _tank_dop(group, ticket):
    """The vintage of the oil of a certified group in a tank, when the partita is known."""
    if not group[1] or ticket is None:
        return {}
    year = campaign_year(ticket.campaign.label) if ticket.campaign_id else None
    return {"vintage": year} if year is not None else {}


def movement_spec(movement_id, policy):
    movement = TM.objects.select_related("ticket__campaign", "storage_tank").filter(pk=movement_id).first()
    if movement is None or movement.kind not in MOVEMENT_KINDS or _is_reversed(movement.id):
        return None
    day = local_day(movement.moved_at)
    if _before_start(day, policy):
        return None
    common = {
        "operation_date": day, "moment": movement.moved_at, "customer_id": movement.owner_id,
        "is_third_party": movement.owner_id is not None, "tank_id": movement.storage_tank_id,
        "tank_movement_id": movement.id, "ticket_id": movement.ticket_id, "settlement_id": movement.settlement_id,
        "oil_kg": quantize(movement.kg),
    }
    key = movement_key(movement.id)
    kind = movement.kind
    if kind == TM.KIND_MOLENDA_UNLOAD:
        group = merged(groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id))
        label = _partita_label(movement.ticket)
        # guida v6 p. 82: "vedasi note", the date of the operation, the note and the invoice's reference
        spec = _spec(key, code="T6", document_type="see_notes", document_date=day,
                     notes=f"{MOLENDA_T6_NOTE}, {label}; {INVOICE_PLACEHOLDER}." if label
                     else f"{MOLENDA_T6_NOTE}; {INVOICE_PLACEHOLDER}.",
                     dop=_tank_dop(group, movement.ticket), **common, **_provenance(group, policy))
        return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)
    if kind == TM.KIND_RETURN_BULK:
        group = merged(groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id))
        document_type, document_number, document_date = _bulk_document(movement)
        spec = _spec(key, code="T6", document_type=document_type, document_number=document_number,
                     document_date=document_date, documents_removed=_voided_documents(movement),
                     dop=_tank_dop(group, movement.ticket), **common, **_provenance(group, policy))
        return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)
    if kind == TM.KIND_LOSS:
        group = merged(groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id))
        code = "TP1" if movement.owner_id is not None else "SP"
        spec = _spec(key, code=code, notes=(movement.reason or "")[:300], dop=_tank_dop(group, movement.ticket), **common,
                     **_provenance(group, policy))
        return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)
    if kind == TM.KIND_MOLENDA_LOAD:
        label = _partita_label(movement.ticket)
        group = ticket_origin(movement.ticket_id)
        return _spec(key, code="C4", document_type="see_notes", document_date=day,
                     notes=f"Carico olio da molenda, {label}." if label else "Carico olio da molenda.",
                     dop=_tank_dop(group, movement.ticket), **_load_category(movement.ticket_id),
                     **{**common, "customer_id": None, "is_third_party": False}, **_provenance(group, policy))
    if kind == TM.KIND_PURCHASE_LOAD:
        return purchase_load_spec(movement, common, policy)
    if kind == TM.KIND_SOLD_TO_MILL_UNLOAD:
        return sold_to_mill_spec(movement, common, policy)
    return transfer_spec(movement, policy)


# --- WH-P: the own account (olives bought, own millings, bulk oil bought and sold) ----------------


def area_origin(area, country_code, group, policy) -> tuple:
    """``(origin_code, origin_specific)`` of olives or oil from a counterparty of ``area`` (guida v6
    §7.6 p. 55): a DOP/IGP provenance "13" with its denomination; Italy the policy's macro-area
    ("1"); another Member State "2", a third country "4", with the country's Italian name as the origin
    specific (domain fix B-3: the guide's examples are "Spagna", "Tunisia, Marocco", pp. 55-56; the
    layout of the official record is to be verified)."""
    if group[1]:
        return "13", (group[2] or "")[:60]
    if area == countries.AREA_EU:
        return ORIGIN_EU_STATE, countries.italian_name(country_code)[:60]
    if area == countries.AREA_EXTRA_EU:
        return ORIGIN_EXTRA_EU_STATE, countries.italian_name(country_code)[:60]
    return policy.sian_default_origin_code or "1", ""


def merge_origins(origins) -> tuple:
    """The origin of a blend of ``origins`` (``{(code, specific)}``): one origin stays itself; a blend of
    Italian oil only (Italy, DOP/IGP Italy or atto a divenire: domain fix M-1) is "1", Italy; else a
    blend of the EU ("3"), of third countries ("7"), or of both ("9"), with no origin specific (to be
    verified with the ICQRF: the guide's example of p. 56 is "3")."""
    origins = {tuple(origin) for origin in origins if origin and origin[0]}
    if not origins:
        return "", ""
    if len(origins) == 1:
        return next(iter(origins))
    codes = {code for code, _specific in origins}
    if codes <= ITALIAN_ORIGINS:
        return ORIGIN_ITALY, ""
    if codes <= EU_ORIGINS:
        return ORIGIN_EU_BLEND, ""
    if codes <= EXTRA_EU_ORIGINS:
        return ORIGIN_EXTRA_EU_BLEND, ""
    return ORIGIN_MIXED_BLEND, ""


def intake_origin(intake, policy) -> tuple:
    """The origin of the olives of an intake: the supplier's area (the own harvest is Italian)."""
    supplier = intake.supplier
    group = partita_group_key(intake.weighing)
    if supplier is None:
        return area_origin(countries.AREA_IT, "", group, policy)
    return area_origin(countries.counterparty_area(supplier), supplier.country_code, group, policy)


def _with_origin(provenance, origin) -> dict:
    """``provenance`` (``_provenance``) with the origin ``(code, specific)`` of the own account, unless
    it is a DOP/IGP one (its "13" and denomination stay)."""
    if provenance["certification"] or not origin[0]:
        return provenance
    return {**provenance, "origin_code": origin[0], "origin_specific": (origin[1] or "")[:60]}


def receipt_numbers(numbers) -> str:
    """The receipts of a daily A1 (guida v6 p. 63): "da 12 a 14" for consecutive numbers, else
    "12/13/15"; one number alone as it is."""
    numbers = sorted({int(number) for number in numbers})
    if not numbers:
        return ""
    if len(numbers) == 1:
        return str(numbers[0])
    if numbers == list(range(numbers[0], numbers[-1] + 1)):
        return f"da {numbers[0]} a {numbers[-1]}"
    return "/".join(str(number) for number in numbers)[:40]


def _intake_line(source_key, intakes, day, policy, *, daily):
    """The A1/A2/A3 (AP) of ``intakes`` (one, or a supplier's day)."""
    first = intakes[0]
    supplier = first.supplier
    if first.kind == OliveIntake.KIND_OWN_HARVEST or supplier is None:
        code = "AP"
    else:
        code = INTAKE_CODES[countries.counterparty_area(supplier)]
    group = merged(partita_group_key(intake.weighing) for intake in intakes)
    provenance = _with_origin(_provenance(group, policy), merge_origins(intake_origin(intake, policy) for intake in intakes))
    receipts = dict(DeliveryReceipt.objects.filter(weighing_id__in=[intake.weighing_id for intake in intakes])
                    .values_list("weighing_id", "number"))
    if not daily and first.weighing.customer_document_number:
        document = ("customer_ddt", first.weighing.customer_document_number[:40], first.weighing.customer_document_date)
    elif receipts:
        document = ("receipt", receipt_numbers(receipts.values()), day)
    else:
        document = ("receipt", "", day)
    notes = ""
    if group[1]:
        # guida v6 p. 106: with AP and A1 the "ora di presa in carico" goes in the notes
        times = ", ".join(f"{timezone.localtime(intake.received_at):%H:%M}" for intake in intakes)
        notes = f"Ora di presa in carico: {times}."
    harvests = [intake.weighing.harvest_date for intake in intakes if intake.weighing.harvest_date]
    dop = {}
    if group[1]:
        dop = {"vintage": campaign_year(first.campaign.label) if first.campaign_id else None}
        if harvests:
            dop["harvest_date"] = min(harvests)
    return _spec(source_key, code=code, operation_date=day, moment=min(intake.received_at for intake in intakes),
                 customer_id=supplier.id if supplier is not None else None, is_third_party=False,
                 olives_kg=quantize(sum((intake.kg for intake in intakes), ZERO)), category="", category_mode="fixed",
                 document_type=document[0], document_number=document[1], document_date=document[2], notes=notes[:1000],
                 dop=dop, **provenance)


def intake_spec(intake_id, policy):
    """``intake:<id>``: A1/A2/A3 by the supplier's area (``countries.counterparty_area``), AP for the
    own harvest; the document of the supplier (``customer_ddt``) or the mill's ``receipt``."""
    intake = (OliveIntake.objects.select_related("weighing", "supplier", "campaign")
              .filter(pk=intake_id, voided_at__isnull=True).first())
    if intake is None or intake.sian_key != intake_key(intake.id):
        return None
    day = local_day(intake.received_at)
    if _before_start(day, policy):
        return None
    return _intake_line(intake_key(intake.id), [intake], day, policy, daily=False)


def intake_day_spec(supplier_id, day, policy):
    """``intake_day:<supplier>:<aaaammgg>``: the daily A1 of a supplier, the receipts' numbers in the
    document ("da 12 a 14")."""
    if _before_start(day, policy):
        return None
    key = intake_day_key(supplier_id, day)
    intakes = list(OliveIntake.objects.select_related("weighing", "supplier", "campaign")
                   .filter(sian_key=key, voided_at__isnull=True).order_by("received_at", "id"))
    if not intakes:
        return None
    return _intake_line(key, intakes, day, policy, daily=True)


def own_ticket_origin(ticket_id, policy) -> tuple:
    """The origin of the olives of an own partita: the blend of its live intakes' origins."""
    intakes = (OliveIntake.objects.select_related("weighing", "supplier")
               .filter(weighing__queue_ticket_id=ticket_id, voided_at__isnull=True))
    return merge_origins(intake_origin(intake, policy) for intake in intakes)


def own_batch_spec(batch_id, code, policy):
    """``batch:<id>:B3`` (olives and oil, tank, category "in attesa" by default, origin, organic,
    the "a freddo" of the batch and the DOP fields), or ``batch:<id>:B0`` (the olives) with
    ``batch:<id>:B2`` (the oil "in attesa", tank), as the batch's ``own_codes`` (chosen at the
    completion from ``own_milling_codes``, B3 for a DOP/IGP provenance: ``dop_requires_b3``); B1
    never (module doc)."""
    batch = MillingBatch.objects.select_related("ticket__campaign").filter(pk=batch_id).first()
    if batch is None or batch.completed_at is None or batch.ticket.account != QueueTicket.ACCOUNT_OWN:
        return None
    if batch.sian_mode != MillingBatch.SIAN_MODE_OWN or batch.storage_tank_id is None:
        return None
    codes = ("B0", "B2") if batch.own_codes == MillingBatch.OWN_CODES_B0_B2 else ("B3",)
    if code not in codes:
        return None
    kg = batch_oil_kg(batch)
    olives = quantize(batch.ticket.olives_kg)
    if (code != "B0" and (kg is None or kg <= 0)) or (code != "B2" and (olives is None or olives <= 0)):
        return None
    day = local_day(batch.completed_at)
    if _before_start(day, policy):
        return None
    ticket = batch.ticket
    group = ticket_origin(ticket.id)
    provenance = _with_origin(_provenance(group, policy), own_ticket_origin(ticket.id, policy))
    from .. import quality_cold

    fields = {"operation_date": day, "moment": batch.completed_at, "customer_id": None, "is_third_party": False,
              "ticket_id": ticket.id, "milling_batch_id": batch.id}
    label = _partita_label(ticket)
    if code == "B0":
        return _spec(batch_key(batch.id, code), code=code, olives_kg=olives, category="", category_mode="fixed",
                     notes=f"Olive avviate alla molitura, {label}."[:1000], **fields, **provenance)
    oil = {"tank_id": batch.storage_tank_id, "oil_kg": kg, "cold": quality_cold.cold_spec(batch, policy),
           "dop": _batch_dop(batch) if group[1] else {}}
    if code == "B2":
        return _spec(batch_key(batch.id, code), code=code, category=oil_categories.PENDING, category_mode="fixed",
                     notes=f"Olio in attesa di classificazione, {label}."[:1000], **fields, **oil, **provenance)
    notes = f"Molitura conto proprio, {label}."
    if group[1]:
        # M-3 (guida v6 p. 106): a DOP/IGP B3 names the date and time of taking over of its olives, the
        # first of its intakes (else of its weighings)
        received = (OliveIntake.objects.filter(weighing__queue_ticket_id=ticket.id, voided_at__isnull=True)
                    .order_by("received_at", "id").values_list("received_at", flat=True).first())
        notes = f"{notes} {taking_over_note(received or _first_weighing_at(ticket.id))}".strip()
    return _spec(batch_key(batch.id, code), code=code, olives_kg=olives, category=oil_categories.DEFAULT,
                 category_mode="load", date_bounds=_batch_bounds(batch, day), notes=notes[:1000],
                 **fields, **oil, **provenance)


def _purchase_of(movement, field):
    return (OilPurchase.objects.select_related("supplier", "ticket__campaign")
            .filter(**{field: movement.id}, voided_at__isnull=True).first())


def purchase_load_spec(movement, common, policy):
    """``movement:<id>`` of a ``purchase_load``: C0/C1/C2 by the seller's area into the mill's tank,
    with the category the seller declared (the office may change it), the provenance and the origin
    of the purchase (the register's, after ``origin_tank_mismatch``), the supplier's DDT; a customer's
    oil bought by the mill "vedasi note" (guida v6 p. 82: C0 after its T6 or T0A)."""
    purchase = _purchase_of(movement, "load_movement_id")
    if purchase is None:
        return None
    code = PURCHASE_CODES[countries.counterparty_area(purchase.supplier)]
    group = (bool(purchase.is_organic), (purchase.certification or "").strip().lower(),
             (purchase.certification_name or "").strip() if purchase.certification else "")
    provenance = _with_origin(_provenance(group, policy), (purchase.origin_code, purchase.origin_specific))
    day = common["operation_date"]
    if purchase.source == OilPurchase.SOURCE_SUPPLIER:
        document = ("customer_ddt", purchase.ddt_number[:40], purchase.ddt_date) if purchase.ddt_number else ("", "", None)
        notes = ""
    else:
        document = ("see_notes", "", day)
        label = _partita_label(purchase.ticket) if purchase.ticket_id else ""
        notes = (f"Carico di olio acquistato dal conto terzi (acquisto diretto del frantoio){', ' + label if label else ''}; "
                 f"{INVOICE_PLACEHOLDER}.")
    return _spec(movement_key(movement.id), code=code, document_type=document[0], document_number=document[1],
                 document_date=document[2], notes=notes[:1000], category=normalize_category(purchase.category),
                 category_mode="load", dop=_tank_dop(group, purchase.ticket),
                 **{**common, "customer_id": purchase.supplier_id, "is_third_party": False, "ticket_id": purchase.ticket_id},
                 **provenance)


def sold_to_mill_spec(movement, common, policy):
    """``movement:<id>`` of a ``sold_to_mill_unload``: the T6 of a customer's oil in deposit bought by
    the mill, "vedasi note" dated the day, the note of guida v6 p. 82 with the purchase invoice's
    placeholder (``document_required`` until the office names the invoice or the self-invoice)."""
    if _purchase_of(movement, "unload_movement_id") is None:
        return None
    group = merged(groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id))
    spec = _spec(movement_key(movement.id), code="T6", document_type="see_notes", document_date=common["operation_date"],
                 notes=f"{PURCHASE_T6_NOTE}; {INVOICE_PLACEHOLDER}.", dop=_tank_dop(group, movement.ticket), **common,
                 **_provenance(group, policy))
    return _derived(spec, movement.storage_tank_id, movement.owner_id, policy)


def sale_spec(line_id, policy):
    """``sale:<line id>``: S1/S2/S3 by the buyer's area, S5 to a third party's deposit, S4 to another
    site of the company; ``principal_customer`` the buyer of a triangulation (guida v6 p. 83), whose
    recipient is the line's subject; the category of the mill's stock in the tank (derived), the
    provenance recorded on the line, the DDT ``oil_sale`` as document."""
    line = (BulkOilSaleLine.objects.select_related("sale__buyer", "sale__recipient", "sale__delivery_note")
            .filter(pk=line_id).first())
    if line is None or line.tank_movement_id is None or line.sale.voided_at is not None or _is_reversed(line.tank_movement_id):
        return None
    sale = line.sale
    day = local_day(sale.delivered_at)
    if _before_start(day, policy):
        return None
    principal = None
    if sale.destination == BulkOilSale.DEST_OWN_SITE:
        code, customer_id = "S4", None
    elif sale.destination == BulkOilSale.DEST_THIRD_PARTY_DEPOSIT:
        code, customer_id = "S5", sale.buyer_id
    else:
        code = SALE_CODES[countries.counterparty_area(sale.buyer)]
        customer_id = sale.recipient_id or sale.buyer_id
        principal = sale.buyer_id if sale.recipient_id and sale.recipient_id != sale.buyer_id else None
    note = sale.delivery_note
    document, removed = ("", "", None), frozenset()
    if note is not None and note.status == DeliveryNote.STATUS_ISSUED:
        document = ("ddt", f"{note.number}/{note.year}", note.issued_on)
    elif note is not None:
        removed = frozenset({("ddt", f"{note.number}/{note.year}")})
    group = (bool(line.is_organic), (line.certification or "").strip().lower(),
             (line.certification_name or "").strip() if line.certification else "")
    provenance = certified_origin(_with_origin(_provenance(group, policy), (line.origin_code, line.origin_specific)),
                                  line.tank_id, sale.delivered_at)
    notes = "Triangolazione: committente l'acquirente, destinatario il soggetto della riga." if principal else ""
    spec = _spec(sale_key(line.id), code=code, operation_date=day, moment=sale.delivered_at, customer_id=customer_id,
                 principal_customer_id=principal, is_third_party=False, tank_id=line.tank_id,
                 tank_movement_id=line.tank_movement_id, oil_kg=quantize(line.kg), document_type=document[0],
                 document_number=document[1], document_date=document[2], documents_removed=removed, notes=notes,
                 delivery_note_id=note.pk if document[0] == "ddt" else None, **provenance)
    return _derived(spec, line.tank_id, None, policy)


def _transfer(movement):
    """``(out, into, incoming, present, result)`` of a live transfer keyed on ``movement`` (its
    out): the provenance groups of the oil moved and of the oil in the destination, and the
    provenance of the destination after it; None when the transfer is not complete or reversed."""
    if movement.kind != TM.KIND_TRANSFER_OUT or _is_reversed(movement.id):
        return None
    into = TM.objects.filter(pair_id=movement.id, kind=TM.KIND_TRANSFER_IN).first()
    if into is None or _is_reversed(into.id):
        return None
    incoming = {tuple(group) for group in (into.origin_keys or [])} or groups_before(
        movement.storage_tank_id, movement, owner_id=movement.owner_id)
    present = groups_before(into.storage_tank_id, into)
    result = merged(set(present) | set(incoming)) if present else merged(incoming)
    return movement, into, incoming, present, result


def transfer_spec(movement, policy):
    """T12 (a customer's oil) or M1 (the mill's): the oil moved, with its provenance after any
    declassification (``declass:*``) at the start and the destination's at the end; T16/M2 only for
    a change of macro-area."""
    facts = _transfer(movement)
    if facts is None:
        return None
    _out, into, incoming, present, result = facts
    moved = merged(incoming)
    start = declassified(moved) if loses_certification(moved, result) else moved
    changed = macro_area_changed(present, incoming, policy)
    third = movement.owner_id is not None
    code = ("T16" if changed else "T12") if third else ("M2" if changed else "M1")
    day = local_day(movement.moved_at)
    spec = _spec(movement_key(movement.id), code=code, operation_date=day, moment=movement.moved_at,
                 customer_id=movement.owner_id, is_third_party=third, tank_id=movement.storage_tank_id,
                 tank_to_id=into.storage_tank_id, tank_movement_id=movement.id, ticket_id=movement.ticket_id,
                 oil_kg=quantize(movement.kg), notes=(movement.reason or "")[:300],
                 dop=_tank_dop(start, movement.ticket), **_provenance(start, policy), **_end(result, policy))
    return _derived(spec, movement.storage_tank_id, movement.owner_id, policy, with_end=True)


def declass_spec(out_id, side, policy):
    """The DOP/IGP oil a transfer mixes with oil of another provenance, taken out of the circuit
    before the transfer (B1, guida v6 §11.2 pp. 104-105): T11 for a customer's oil, N for the
    mill's, origin "13" with the denomination → the policy's macro-area, in the same tank:
    - ``src``: the oil moved, in its tank (the kg of the transfer);
    - ``dst:<owner>``: the owner's oil in the destination (its kg there before the transfer).
    ``bio:<owner>``: ``bio_spec``."""
    if side.startswith("bio:"):
        token = side.split(":", 1)[1]
        return bio_spec(out_id, None if token == MILL else int(token), policy)
    movement = TM.objects.select_related("ticket__campaign").filter(pk=out_id).first()
    if movement is None:
        return None
    facts = _transfer(movement)
    if facts is None:
        return None
    day = local_day(movement.moved_at)
    if _before_start(day, policy):
        return None
    _out, into, incoming, _present, result = facts
    if side == "src":
        group = merged(incoming)
        owner_id, tank_id, kg = movement.owner_id, movement.storage_tank_id, quantize(movement.kg)
        where = f"prima del travaso nella botte {into.storage_tank.code}"
    else:
        token = side.split(":", 1)[1]
        owner_id = None if token == MILL else int(token)
        groups = groups_before(into.storage_tank_id, into, owner_id=owner_id)
        if not groups:
            return None
        group = merged(groups)
        owner_id, tank_id = owner_id, into.storage_tank_id
        kg = owners_before(into.storage_tank_id, into).get(owner_id)
        where = f"per il travaso di olio di altra provenienza dalla botte {movement.storage_tank.code}"
    if not loses_certification(group, result) or kg is None or kg <= 0:
        return None
    third = owner_id is not None
    name = f"{group[1].upper()} {group[2]}".strip()
    notes = f"Cambio di origine: olio {name} fuori dal circuito DOP/IGP {where} (guida SIAN v6 §11.2)."
    spec = _spec(declass_key(out_id, owner_id=ANY if side == "src" else owner_id), code="T11" if third else "N",
                 operation_date=day, moment=movement.moved_at, customer_id=owner_id, is_third_party=third, tank_id=tank_id,
                 tank_movement_id=movement.id, ticket_id=movement.ticket_id if side == "src" else None, oil_kg=kg,
                 notes=notes[:1000], **_provenance(group, policy), **_end(declassified(group), policy))
    return _derived(spec, tank_id, owner_id, policy, with_end=True)


BIO_LOST_NOTE = (
    "Perdita della qualifica biologica: l'olio biologico nella botte {tank} non è più biologico dopo il travaso di olio non "
    "biologico dalla botte {source}. Codice da scegliere (suggerito {code}, cambio di qualifica dell'olio {whose}); se la "
    "perdita è già registrata altrimenti, scarta la riga con il motivo."
)


def bio_spec(out_id, owner_id, policy):
    """The organic oil of ``owner_id`` (None the mill) already in the destination of a transfer
    that brings oil not organic: after the transfer the oil there is not organic (organic only when
    all of it is, services.stock), and the T12/M1 records the change of the oil moved only
    (``biologico_fine``). No code is chosen by the system: ``needs_code`` with the suggestion T11
    (a customer's oil) or O1 (the mill's), the administrator decides; the owner's kg there before
    the transfer, in the same tank. A DOP/IGP oil that leaves the circuit too has its change of
    origin first (``dst:<owner>``): this line starts from the oil already declassified."""
    movement = TM.objects.select_related("storage_tank").filter(pk=out_id).first()
    if movement is None:
        return None
    facts = _transfer(movement)
    if facts is None:
        return None
    day = local_day(movement.moved_at)
    if _before_start(day, policy):
        return None
    _out, into, _incoming, _present, result = facts
    groups = groups_before(into.storage_tank_id, into, owner_id=owner_id)
    if not groups:
        return None
    group = merged(groups)
    if not group[0] or result[0]:
        return None  # not organic before the transfer, or still organic after it
    kg = owners_before(into.storage_tank_id, into).get(owner_id)
    if kg is None or kg <= 0:
        return None
    start = declassified(group) if loses_certification(group, result) else group
    end = (False, start[1], start[2])
    third = owner_id is not None
    suggested = "T11" if third else "O1"
    notes = BIO_LOST_NOTE.format(tank=into.storage_tank.code, source=movement.storage_tank.code, code=suggested,
                                 whose="di terzi" if third else "del frantoio")
    spec = _spec(bio_key(out_id, owner_id), needs_code=True, suggested_code=suggested, operation_date=day,
                 moment=movement.moved_at, customer_id=owner_id, is_third_party=third, tank_id=into.storage_tank_id,
                 tank_movement_id=movement.id, oil_kg=kg, notes=notes[:1000], **_provenance(start, policy), **_end(end, policy))
    return _derived(spec, into.storage_tank_id, owner_id, policy, with_end=True)


def _mix_start(movement, after):
    """The provenance a mix changes: the owner's oil before the load, or the oil loaded (its partita's,
    or the provenance it carries: an X's, A-1), whichever is not already ``after``."""
    before = groups_before(movement.storage_tank_id, movement, owner_id=movement.owner_id)
    loaded = merged(movement.origin_keys) if movement.origin_keys else ticket_origin(movement.ticket_id)
    candidates = ([merged(before)] if before else []) + [loaded]
    return next((group for group in candidates if tuple(group) != tuple(after)), after)


def mix_spec(movement_id, policy):
    movement = TM.objects.select_related("storage_tank").filter(pk=movement_id).first()
    if movement is None or movement.kind not in MIX_KINDS or not movement.qualification_after or _is_reversed(movement.id):
        return None
    day = local_day(movement.moved_at)
    if _before_start(day, policy):
        return None
    after = tuple(movement.qualification_after[0])
    start = _mix_start(movement, after)
    origin_change = (start[1], start[2]) != (after[1], after[2])
    third = movement.owner_id is not None
    suggested = "T11" if third else ("N" if origin_change else "O1")
    qualification = ("biologico" if after[0] else "non biologico") + (f", {after[1].upper()} {after[2]}".rstrip() if after[1] else "")
    notes = (f"Miscela di olio di provenienza diversa nella botte {movement.storage_tank.code}: dopo il carico l'olio è "
             f"{qualification}. Codice da scegliere (olio di terzi: T11; olio del frantoio: N per l'origine, O1 per la "
             "qualifica).")
    spec = _spec(mix_key(movement.id), needs_code=True, suggested_code=suggested, operation_date=day, moment=movement.moved_at,
                 customer_id=movement.owner_id, is_third_party=third, tank_id=movement.storage_tank_id,
                 tank_movement_id=movement.id, ticket_id=movement.ticket_id, oil_kg=ledger.owner_balance_after(movement),
                 notes=notes[:1000], **_provenance(start, policy), **_end(after, policy))
    return _derived(spec, movement.storage_tank_id, movement.owner_id, policy, with_end=True)


def classification_spec(classification_id, policy):
    """An ``OilClassification`` (A1): T10 (a customer's oil) / O0 (the mill's) for oil "in attesa
    di classificazione", T11 / O1 for a change of category; the kg of the owner in the tank, the
    category at the start and at the end, the provenance of the owner's oil there."""
    item = (OilClassification.objects.select_related("tank", "analysis", "analysis__laboratory", "analysis__panel")
            .filter(pk=classification_id).first())
    if item is None or item.reversed_at is not None or _before_start(item.classified_on, policy):
        return None
    third = item.owner_id is not None
    if item.category_from == oil_categories.PENDING:
        code = "T10" if third else "O0"
    else:
        code = "T11" if third else "O1"
    from ..stock import start_of

    cutoff = Q(moved_at__lt=start_of(item.classified_on + timedelta(days=1)))
    group = merged(groups_until(item.tank_id, cutoff, owner_id=item.owner_id))
    label = oil_categories.label(item.category_to) or item.category_to
    notes = f"Classificazione: {label}" + (f"; analisi {item.analysis_ref}" if item.analysis_ref else "") + "."
    # wave G (WG-Q, §1.2): the test report the classification rests on, as the document of the line
    # (how the official adapter maps it is question Q-ICQRF-2)
    document = {}
    if item.analysis_id is not None:
        analysis = item.analysis
        notes = f"Classificazione: {label}. {lab_report_note(analysis)}"
        document = {"document_type": "lab_report", "document_number": analysis.report_number[:40],
                    "document_date": analysis.report_date}
    end = _end(group, policy)
    if normalize_category(item.category_to) not in oil_categories.WITH_ORIGIN:  # the lampante has no origin (p. 55)
        end.update({"origin_code_end": "", "origin_specific_end": ""})
    return _spec(classification_key(item.id), code=code, operation_date=item.classified_on,
                 moment=timezone.make_aware(datetime.combine(item.classified_on, time.max)), customer_id=item.owner_id,
                 is_third_party=third, tank_id=item.tank_id, oil_kg=quantize(item.kg),
                 category=normalize_category(item.category_from), category_mode="fixed",
                 category_end=normalize_category(item.category_to), notes=notes[:1000],
                 **_provenance(group, policy), **end, **document)


def lab_report_note(analysis) -> str:
    """"Rapporto di prova n. X del gg/mm/aaaa (laboratorio L), panel P.": the note of a T10/O0
    (T11/O1) resting on an analysis (wave G, WG-Q)."""
    note = f"Rapporto di prova n. {analysis.report_number} del {analysis.report_date:%d/%m/%Y}"
    if analysis.laboratory_id:
        note += f" (laboratorio {analysis.laboratory.name})"
    if analysis.panel_id:
        note += f", panel {analysis.panel.name}"
    return note + "."


def certified_origin(provenance, tank_id, moment) -> dict:
    """``provenance`` with the origin "12" (DOP/IGP) when its DOP/IGP oil is certified in ``tank_id`` at
    ``moment`` (a C9 after the tank's last load: services.sian.certifications; domain fix A-2)."""
    if not provenance.get("certification") or provenance.get("origin_code") != ORIGIN_DOP_IGP:
        return provenance
    from .certifications import certification_at

    if certification_at(tank_id, moment, certification=provenance["certification"], name=provenance["origin_specific"]) is None:
        return provenance
    return {**provenance, "origin_code": ORIGIN_DOP_CERTIFIED}


def run_provenance(run, policy) -> dict:
    """The provenance of the oil of a lot (TL, TL1, TL2, T9) as its run recorded it from the tank:
    organic, the certification and, for a DOP/IGP lot, the origin "13" (atto a divenire DOP/IGP)
    with its denomination ``certification_name`` as the origin specific (guida v6 §7.6 p. 55,
    §11.2 p. 104), or "12" (DOP/IGP) for a lot bottled under a certification (its C9 after the tank's
    last load and before the bottling: domain fix A-2), whatever origin the run holds; another lot
    the run's origin, else the policy's default macro-area."""
    certification = run.certification or ""
    name = (run.certification_name or "").strip() if certification else ""
    provenance = _provenance((bool(run.is_organic), certification, name), policy)
    if certification:
        from .certifications import run_certification

        if run_certification(run) is not None:
            provenance["origin_code"] = ORIGIN_DOP_CERTIFIED
    elif run.origin_code:
        provenance["origin_code"] = run.origin_code
    return provenance


def run_spec(run_id, policy):
    run = BottlingRun.objects.filter(pk=run_id).first()
    if run is None or run.reversed_at is not None or _before_start(run.performed_on, policy):
        return None
    # H0-11: a lot of the mill (no owner) is the mill's own packaging, L or L1 (guida v6 §8.11.6)
    third = run.owner_id is not None
    code = ("TL" if run.labelled else "TL1") if third else ("L" if run.labelled else "L1")
    spec = _spec(run_key(run.id), code=code, operation_date=run.performed_on, moment=run.performed_at,
                 customer_id=run.owner_id, is_third_party=third, tank_id=run.tank_id, bottling_run_id=run.id,
                 tank_movement_id=run.tank_movement_id, oil_kg=quantize(run.bulk_kg), oil_liters=quantize(run.liters_obtained),
                 category=normalize_category(run.category), category_mode="fixed",
                 dop=_run_dop(run) if run.certification else {}, **run_provenance(run, policy))
    if not spec["category"]:
        return _derived(spec, run.tank_id, run.owner_id, policy)
    return spec


def labelling_liters(run):
    """The litres a TL2 labels: the litres of the lot (its TL1) less those given back unlabelled
    before the labelling (the T9 of the DDTs issued on an earlier day, or on its day before it)."""
    labelled_at = run.labelled_at
    day = local_day(labelled_at)
    returned = (
        DeliveryNoteLine.objects.filter(run_id=run.id, kind=DeliveryNoteLine.KIND_PACKAGED, note__status=DeliveryNote.STATUS_ISSUED)
        .filter(Q(note__issued_on__lt=day) | Q(note__issued_on=day, note__created_at__lte=labelled_at))
        .aggregate(total=Sum("liters"))["total"]
    )
    return quantize(run.liters_obtained - (returned or ZERO))


def _tl_category(run_id) -> str:
    """The category of the TL/TL1 line of a lot (its head not cancelled), "" without one."""
    row = (
        SianOperation.objects.filter(source_key=run_key(run_id)).exclude(status="cancelled").order_by("-revision")
        .values_list("category", flat=True).first()
    )
    return row or ""


def labelling_spec(run_id, policy):
    """The TL2 of a TL1 lot labelled later (guida v6 §8.13.9 p. 80; domain review of wave F, M4):
    in litres only (the unit of the code), the litres of the lot still at the mill at the
    labelling (``labelling_liters``), the lot, its tank, the local day of ``labelled_at``; the
    category and the provenance of the lot, no document (as the TL). None for a TL (labelled when
    packaged), a TL1 not labelled yet, a lot reversed, a labelling before the start of the
    register or with nothing left to label. A DOP/IGP lot is never a TL1 (bottling refuses it):
    should one be there, the check ``code_valid`` blocks its TL2 (guida v6 §11.2 p. 105)."""
    run = BottlingRun.objects.filter(pk=run_id).first()
    if run is None or run.reversed_at is not None or run.labelled or run.labelled_at is None:
        return None
    day = local_day(run.labelled_at)
    if _before_start(day, policy):
        return None
    liters = labelling_liters(run)
    if liters <= 0:
        return None
    # the lot's category; a lot recorded without one (before the vocabulary) takes its TL's, else
    # the office chooses it
    category = normalize_category(run.category) or _tl_category(run.id)
    third = run.owner_id is not None  # H0-11: L2 for a lot of the mill
    return _spec(labelling_key(run.id), code="TL2" if third else "L2", operation_date=day, moment=run.labelled_at,
                 customer_id=run.owner_id, is_third_party=third, tank_id=run.tank_id, bottling_run_id=run.id, oil_liters=liters,
                 category=category, category_mode="fixed" if category else "derived",
                 dop=_run_dop(run) if run.certification else {}, **run_provenance(run, policy))


def ddt_spec(note_id, run_id, policy):
    note = DeliveryNote.objects.filter(pk=note_id).first()
    if note is None or note.status != DeliveryNote.STATUS_ISSUED or _before_start(note.issued_on, policy):
        return None
    lines = list(DeliveryNoteLine.objects.filter(note_id=note.id, kind=DeliveryNoteLine.KIND_PACKAGED, run_id=run_id)
                 .select_related("format"))
    if not lines:
        return None
    run = BottlingRun.objects.filter(pk=run_id).first()
    if run is None or run.owner_id is None:
        # H0-11: a lot of the mill leaves with a sale (S1/S2/S3 in litres with the lot, WH-E), not a T9
        return mill_lot_ddt_spec(note, run, lines, policy)
    liters = sum((line.liters or ZERO for line in lines), ZERO).quantize(CENT)
    provenance = run_provenance(run, policy)
    return _spec(ddt_key(note.id, run_id), code="T9", operation_date=note.issued_on,
                 moment=timezone.make_aware(datetime.combine(note.issued_on, time.min)),
                 customer_id=note.customer_id, is_third_party=True, bottling_run_id=run.id, delivery_note_id=note.id,
                 oil_liters=liters, category=normalize_category(run.category) or oil_categories.DEFAULT, category_mode="fixed",
                 document_type="ddt", document_number=f"{note.number}/{note.year}", document_date=note.issued_on,
                 dop=_run_dop(run, lines) if run.certification else {}, **provenance)


def settlement_spec(settlement_id, policy):
    settlement = OilSettlement.objects.select_related("ticket__campaign").filter(pk=settlement_id).first()
    if settlement is None or settlement.tank_movement_id is not None or not settlement.molenda_kg or settlement.molenda_kg <= 0:
        return None
    day = local_day(settlement.delivered_at)
    if _before_start(day, policy):
        return None
    label = _partita_label(settlement.ticket)
    group = ticket_origin(settlement.ticket_id)
    return _spec(settlement_key(settlement.id), code="C4", operation_date=day, moment=settlement.delivered_at,
                 ticket_id=settlement.ticket_id, settlement_id=settlement.id, oil_kg=quantize(settlement.molenda_kg),
                 document_type="see_notes", document_date=day, **_load_category(settlement.ticket_id),
                 notes=f"Carico olio da molenda, {label}: botte da indicare (molenda senza botte)."[:1000],
                 dop=_tank_dop(group, settlement.ticket), **_provenance(group, policy))


POMACE_DESTINATION_NOTES = {
    "pomace_plant": "Vendita o cessione di sansa a ditta italiana",
    "foreign_company": "Vendita o cessione di sansa a ditta estera",
    "own_establishment": "Trasferimento di sansa verso altro stabilimento proprio",
    "biogas_third_party": "Cessione di sansa a impianto di biogas o compostaggio di altra impresa (G3, mai G9: guida v6 p. 74)",
    "own_reuse": "Sansa reimpiegata nell'impresa (energia, compost o spandimento)",
    "spreading_third_party": "Cessione di sansa umida per lo spandimento su terreni di terzi (codice da verificare con l'ICQRF)",
    "waste": "Sansa smaltita come rifiuto: codice da scegliere (domanda Q-ICQRF-8)",
}
CUSTOMER_POMACE_NOTE = "Sansa del conto terzi: codice da scegliere (TG3 o TG9, domanda Q-ICQRF-6)"


def pomace_spec(movement_id, policy):
    """A pomace exit or return (WG-S, services.pomace): the mill's pomace by its destination (G3,
    G4, G5, G9), a waste or the customer's pomace without a code (``needs_code``: G9, TG<n>
    suggested); the subject is the counterparty of a G3/G4 or the customer whose pomace it is; the
    kg in ``pomace_kg``; the document the issued DDT of the pomace, or the FIR of a waste."""
    from ...models import PomaceMovement
    from ..pomace import DESTINATION_SUFFIX

    PM = PomaceMovement
    movement = PM.objects.select_related("delivery_note", "ticket__campaign").filter(pk=movement_id).first()
    if movement is None or movement.kind not in (PM.KIND_EXIT, PM.KIND_CUSTOMER_RETURN):
        return None
    if PM.objects.filter(reverses_id=movement.pk).exists():
        return None
    day = local_day(movement.occurred_at)
    if _before_start(day, policy):
        return None
    third = movement.owner_id is not None
    suffix = DESTINATION_SUFFIX.get(movement.destination) if movement.kind == PM.KIND_EXIT else "3"
    if third:
        code, needs, suggested = None, True, f"TG{suffix or '9'}"
        notes = CUSTOMER_POMACE_NOTE
        if movement.kind == PM.KIND_CUSTOMER_RETURN:
            notes += f": ritirata dal cliente, {_partita_label(movement.ticket)}"
    elif suffix is None:
        code, needs, suggested = None, True, "G9"
        notes = POMACE_DESTINATION_NOTES.get(movement.destination, "")
    else:
        code, needs, suggested = f"G{suffix}", False, ""
        notes = POMACE_DESTINATION_NOTES.get(movement.destination, "")
    if movement.destination == PM.DESTINATION_WASTE:
        notes += f"; EER {movement.eer_code}, FIR {movement.fir_number}"
    note = movement.delivery_note
    removed = frozenset()
    if note is not None and note.status == DeliveryNote.STATUS_ISSUED:
        document = ("ddt", f"{note.number}/{note.year}", note.issued_on)
    elif movement.destination == PM.DESTINATION_WASTE and movement.fir_number:
        document = ("fir", movement.fir_number[:40], day)
    else:
        document = ("", "", None)
    if note is not None and note.status == DeliveryNote.STATUS_VOIDED:
        removed = frozenset({("ddt", f"{note.number}/{note.year}")})
    return _spec(pomace_key(movement.pk), code=code, needs_code=needs, suggested_code=suggested, operation_date=day,
                 moment=movement.occurred_at, customer_id=movement.owner_id if third else movement.counterparty_id,
                 is_third_party=third, delivery_note_id=note.pk if document[0] == "ddt" else None,
                 pomace_kg=quantize(movement.kg), category_mode="fixed", document_type=document[0],
                 document_number=document[1], document_date=document[2], documents_removed=removed, notes=notes[:1000])


def pomace_inventory_spec(inventory_id, policy):
    """The difference of a pomace inventory not voided (WG-S): G6 when the count is below the book
    stock, G7 above, in ``pomace_kg``, dated the day of the count."""
    from ...models import PomaceInventory, PomaceMovement

    inventory = PomaceInventory.objects.filter(pk=inventory_id).first()
    if inventory is None or inventory.voided_at is not None or _before_start(inventory.counted_on, policy):
        return None
    movement = (PomaceMovement.objects.filter(inventory=inventory, kind__in=[PomaceMovement.KIND_LOSS, PomaceMovement.KIND_SURPLUS])
                .order_by("id").first())
    if movement is None or PomaceMovement.objects.filter(reverses_id=movement.pk).exists():
        return None
    loss = movement.kind == PomaceMovement.KIND_LOSS
    notes = (f"Inventario della sansa del {inventory.counted_on:%d/%m/%Y} (n. {inventory.pk}): giacenza teorica "
             f"{quantize(inventory.theoretical_kg)} kg, fisica {quantize(inventory.physical_kg)} kg; "
             f"{'perdite o cali' if loss else 'superi'} di sansa (guida v6 §8.12.3).")
    return _spec(pomace_inventory_key(inventory.pk), code="G6" if loss else "G7", operation_date=inventory.counted_on,
                 moment=movement.occurred_at, pomace_kg=quantize(movement.kg), category_mode="fixed", notes=notes[:1000])


# --- wave H (H0-5): the seams of the counter and the finished product -----------------------------
# Placeholders with their final signatures: each returns the spec of its key (module doc) or None;
# None today, so no draft is born until its package fills it (the own account's are above, WH-P).


def retail_spec(run_id, period, policy):
    """``retail:<run id>:<period>`` (WH-R, docs/specs/parere-ondata-h.md §5.2 point 7): the S0 of the
    litres of a lot of the mill sold at the counter in the period (the lines of the confirmed sales,
    not voided, whose ``s0_period`` is it: frozen at the confirmation, a change of the policy never
    moves a sale), dated the Sunday of the ISO week (guida v6 §7.1 p. 53: the total of the week from
    Monday to Sunday, registered by the next Saturday, the term after the Sunday), the day, or the
    sale's day; the lot, its category and provenance; no document (the commercial documents are not
    named one by one). None without litres (every sale voided), for a customer's lot, before the
    register's start."""
    from ...models import RetailSale, RetailSaleLine
    from ..retail import period_day

    run = BottlingRun.objects.filter(pk=run_id).first()
    if run is None or run.owner_id is not None:
        return None
    day = period_day(period)
    if day is None or _before_start(day, policy):
        return None
    lines = RetailSaleLine.objects.filter(run_id=run.id, s0_period=period, kind=RetailSaleLine.KIND_FINISHED_PRODUCT,
                                          sale__status=RetailSale.STATUS_CONFIRMED)
    totals = lines.aggregate(liters=Sum("liters"))
    liters = quantize(totals["liters"] or ZERO)
    if liters <= 0:
        return None
    sales = lines.values("sale_id").distinct().count()
    if period.startswith("sale-"):
        what = f"vendita al banco n. {period[5:]}"
    elif "-W" in period:
        monday = day - timedelta(days=6)
        what = f"settimana {period} ({monday.strftime('%d/%m')}-{day.strftime('%d/%m/%Y')})"
    else:
        what = f"giorno {day.strftime('%d/%m/%Y')}"
    notes = f"Vendita al consumatore finale di olio confezionato del lotto {run.lot_code}, {what}: {sales} vendite al banco"
    return _spec(retail_key(run.id, period), code="S0", operation_date=day,
                 moment=timezone.make_aware(datetime.combine(day, time(23, 59))), customer_id=None, is_third_party=False,
                 bottling_run_id=run.id, oil_liters=liters, category=normalize_category(run.category) or oil_categories.DEFAULT,
                 category_mode="fixed", notes=notes[:1000], dop=_run_dop(run) if run.certification else {},
                 **run_provenance(run, policy))


# WH-E (docs/specs/parere-ondata-h.md §4.2 point 8): the codes of the movements of the finished
# product of a lot of the mill; the production has the lot's L/L1, the wholesale its DDT's
# S1/S2/S3, the counter sale WH-R's S0
FG_CODES = {"gift": "S6", "shop_transfer": "S9", "return": "C8", "emptying": "X"}
FG_NOTES = {
    "gift": "Omaggio di olio confezionato del lotto {lot}",
    "shop_transfer": "Uscita di olio confezionato del lotto {lot} verso un punto vendita aziendale: documento da indicare",
    "return": "Reso di olio confezionato del lotto {lot}, in quarantena (rimessa in vendita da verificare, Q-H-ICQRF-7)",
    "emptying": "Svuotamento di olio confezionato del lotto {lot} in olio sfuso",
    "breakage": "Rottura di olio confezionato del lotto {lot}: codice da scegliere (domanda F-ICQRF-3)",
}
# the area of the buyer of a DDT of the mill's lot (services.countries): S1 Italy, S2 EU, S3 outside
SALE_CODES = {"it": "S1", "eu": "S2", "extra_eu": "S3"}


def fg_movement_spec(movement_id, policy):
    """``fg_movement:<id>``: the line of a movement of the finished product of a lot of the mill, in
    litres with the lot, the provenance and the category of the lot (WH-E): S6 a gift, S9 a transfer
    to a shop of the company, C8 a return ("vedi note"), X an emptying (the litres of the lot out, the
    kg of bulk into the tank, the category at the end), a breakage without a code (``needs_code``:
    F-ICQRF-3). None for the production (L/L1), the wholesale (its DDT's key), the counter sale (WH-R),
    a reversal, a movement reversed, a customer's lot, a day before the register's start."""
    from ...models import FinishedGoodsMovement

    FGM = FinishedGoodsMovement
    movement = FGM.objects.select_related("run", "format", "tank_movement").filter(pk=movement_id).first()
    if movement is None or movement.kind not in (*FG_CODES, FGM.KIND_BREAKAGE):
        return None
    run = movement.run
    if run.owner_id is not None or FGM.objects.filter(reverses_id=movement.pk).exists():
        return None
    day = local_day(movement.occurred_at)
    if _before_start(day, policy):
        return None
    category = normalize_category(run.category)
    code = FG_CODES.get(movement.kind)
    fields = {
        "code": code, "needs_code": code is None, "operation_date": day, "moment": movement.occurred_at,
        "customer_id": None, "is_third_party": False, "bottling_run_id": run.id, "oil_liters": quantize(movement.liters),
        "category": category, "category_mode": "fixed", "notes": FG_NOTES[movement.kind].format(lot=run.lot_code)[:1000],
        "dop": _run_dop(run) if run.certification else {}, **run_provenance(run, policy),
    }
    if movement.kind == FGM.KIND_RETURN:
        fields.update(document_type="see_notes", document_date=day)
        if movement.retail_sale_id is not None:
            # wave H (WH-R, §5.2 point 6; guida v6 §8.11.1 p. 68): the consumer's return at the counter
            fields["notes"] = (f"Reso di olio confezionato da consumatore finale, lotto {run.lot_code}, vendita al banco "
                               f"n. {movement.retail_sale_id} (rimessa in vendita da verificare, Q-H-ICQRF-7)")[:1000]
            # domain fix M-2 (p. 68: "vedi note" only when the commercial document of the return is
            # missing): the RT's return document, the movement's return line's
            document = _retail_return_document(movement)
            if document is not None:
                fields.update(document_type="commercial", document_number=document[0], document_date=document[1])
        elif movement.counterparty_id is not None:
            # M-2: a return of a wholesale customer names it and its transport document (else "vedi note")
            fields.update(customer_id=movement.counterparty_id,
                          notes=f"Reso di olio confezionato da cliente, lotto {run.lot_code}"[:1000])
            if movement.document_number:
                fields.update(document_type="customer_ddt", document_number=movement.document_number[:40],
                              document_date=movement.document_date or day)
    if movement.kind == FGM.KIND_EMPTYING and movement.tank_movement is not None:
        load = movement.tank_movement
        fields.update(tank_id=load.storage_tank_id, tank_movement_id=load.id, oil_kg=quantize(load.kg),
                      category_end=normalize_category(movement.category_end) or category)
    return _spec(fg_movement_key(movement.pk), **fields)


def _retail_return_document(movement):
    """``(number, date)`` of the RT's return document of a counter return movement (its
    ``RetailReturnLine``'s return), None without one."""
    from ...models import RetailReturnLine

    row = (RetailReturnLine.objects.filter(movement_id=movement.pk)
           .values_list("retail_return__fiscal_document__number", "retail_return__fiscal_document__issued_on").first())
    if row is None or not row[0]:
        return None
    return row[0][:40], row[1]


def dop_cert_spec(certification_id, policy):
    """``dop_cert:<id>``: the C9 of a ``DopCertification`` not voided (domain fix of wave H, A-2; guida v6
    §8.11.5 p. 70, §11.2 pp. 104-108): the mill's oil in the tank, its kg certified, the origin "12"
    (DOP/IGP) with the denomination, the certificate of the control body as the document and in the
    DOP fields (``certificate_*``), the category of the register's stock, dated the local day of
    ``certified_at``. None when voided or before the register's start."""
    item = DopCertification.objects.select_related("tank").filter(pk=certification_id).first()
    if item is None or item.voided_at is not None:
        return None
    day = local_day(item.certified_at)
    if _before_start(day, policy):
        return None
    name = f"{item.certification.upper()} {item.certification_name}".strip()
    notes = (f"Certificazione olio {name}: certificato n. {item.certificate_number} del {item.certificate_date:%d/%m/%Y}, "
             f"organismo di controllo {item.certifying_body}; cambio di origine da atto a divenire DOP/IGP (13) a DOP/IGP (12).")
    spec = _spec(dop_cert_key(item.id), code="C9", operation_date=day, moment=item.certified_at, customer_id=None,
                 is_third_party=False, tank_id=item.tank_id, oil_kg=quantize(item.kg), certification=item.certification,
                 is_organic=bool(merged(groups_until(item.tank_id, Q(moved_at__lte=item.certified_at), owner_id=None))[0]),
                 origin_code=ORIGIN_DOP_CERTIFIED, origin_specific=item.certification_name[:60],
                 document_type="certificate", document_number=item.certificate_number[:40], document_date=item.certificate_date,
                 notes=notes[:1000], dop={"certificate_number": item.certificate_number[:40], "certificate_date": item.certificate_date})
    return _derived(spec, item.tank_id, None, policy)


def mill_lot_ddt_spec(note, run, lines, policy):
    """``ddt:<id>:run:<run id>`` of a lot of the mill (no owner): the sale of its packages with the DDT
    ``product_sale`` (WH-E), never a T9: S1/S2/S3 by the buyer's area, in litres with the lot (§4.2
    point 8; the codes seeded by H0-5 say kg and a tank: the check ``unit_consistency`` shows it until
    the code table is verified), the DDT as its document, the lot's category and provenance."""
    if run is None or note.customer_id is None:
        return None
    from ..countries import counterparty_area

    liters = sum((line.liters or ZERO for line in lines), ZERO).quantize(CENT)
    code = SALE_CODES.get(counterparty_area(note.customer) or "it", "S1")
    return _spec(ddt_key(note.id, run.id), code=code, operation_date=note.issued_on,
                 moment=timezone.make_aware(datetime.combine(note.issued_on, time.min)),
                 customer_id=note.customer_id, is_third_party=False, bottling_run_id=run.id, delivery_note_id=note.id,
                 oil_liters=liters, category=normalize_category(run.category) or oil_categories.DEFAULT, category_mode="fixed",
                 document_type="ddt", document_number=f"{note.number}/{note.year}", document_date=note.issued_on,
                 notes=f"Vendita di olio confezionato del lotto {run.lot_code}"[:1000],
                 dop=_run_dop(run, lines) if run.certification else {}, **run_provenance(run, policy))


def is_pomace_key(source_key) -> bool:
    match = parse_key(source_key)
    return bool(match and (match.group("pomace") or match.group("pomace_inventory")))


def spec_for(source_key, *, policy=None):
    """The spec of ``source_key`` (module doc), or None."""
    match = parse_key(source_key)
    if match is None:
        return None
    policy = policy or AdminPolicy.get_current()
    groups = match.groupdict()
    if groups["batch"]:
        return batch_spec(int(groups["batch"]), groups["mode"], policy)
    if groups["movement"]:
        return movement_spec(int(groups["movement"]), policy)
    if groups["mix"]:
        return mix_spec(int(groups["mix"]), policy)
    if groups["run"]:
        if groups["run_step"]:
            return labelling_spec(int(groups["run"]), policy)
        return run_spec(int(groups["run"]), policy)
    if groups["ddt"]:
        return ddt_spec(int(groups["ddt"]), int(groups["ddt_run"]), policy)
    if groups["settlement"]:
        return settlement_spec(int(groups["settlement"]), policy)
    if groups["declass"]:
        return declass_spec(int(groups["declass"]), groups["declass_side"], policy)
    if groups["classification"]:
        return classification_spec(int(groups["classification"]), policy)
    if groups["pomace"]:
        return pomace_spec(int(groups["pomace"]), policy)
    if groups["pomace_inventory"]:
        return pomace_inventory_spec(int(groups["pomace_inventory"]), policy)
    if groups["intake"]:
        return intake_spec(int(groups["intake"]), policy)
    if groups["intake_day"]:
        try:
            day = datetime.strptime(groups["intake_day"], "%Y%m%d").date()
        except ValueError:
            return None  # not a day
        return intake_day_spec(int(groups["intake_day_supplier"]), day, policy)
    if groups["sale"]:
        return sale_spec(int(groups["sale"]), policy)
    if groups["retail_run"]:
        return retail_spec(int(groups["retail_run"]), groups["retail_period"], policy)
    if groups["fg_movement"]:
        return fg_movement_spec(int(groups["fg_movement"]), policy)
    if groups["dop_cert"]:
        return dop_cert_spec(int(groups["dop_cert"]), policy)
    return None  # a manual line: no fact behind it


def order_key(source_key) -> tuple:
    """The order of the keys of facts of the same moment: as the keys sort, but the loss of the
    organic qualification (``declass:*:bio:*``) after the changes of origin of the same transfer
    (it starts from the oil they declassified), still before the transfer (``movement:``)."""
    prefix = source_key.split(":", 1)[0]
    return (prefix, 1 if prefix == "declass" and ":bio:" in source_key else 0, source_key)


def declass_keys(out_id) -> list:
    """The keys of the changes a transfer may need before it (``src``, one ``dst`` and one ``bio``
    per owner in the destination) and those already with lines: a key whose spec is None
    registers nothing."""
    keys = set(SianOperation.objects.filter(source_key__startswith=f"declass:{out_id}:").values_list("source_key", flat=True))
    into = TM.objects.filter(pair_id=out_id, kind=TM.KIND_TRANSFER_IN).first()
    if into is not None:
        keys.add(declass_key(out_id))
        for owner_id in owners_before(into.storage_tank_id, into):
            keys.update((declass_key(out_id, owner_id=owner_id), bio_key(out_id, owner_id)))
    return sorted(keys, key=order_key)


def keys_of_movement(movement) -> list:
    """The source keys a movement may give: its own (a transfer's on its out, after the
    declassifications it needs) and its mix."""
    keys = []
    if movement.kind == TM.KIND_TRANSFER_IN:
        if movement.pair_id is not None:
            keys.extend(declass_keys(movement.pair_id))
            keys.append(movement_key(movement.pair_id))
    elif movement.kind == TM.KIND_TRANSFER_OUT:
        keys.extend(declass_keys(movement.id))
        keys.append(movement_key(movement.id))
    elif movement.kind in MOVEMENT_KINDS:
        keys.append(movement_key(movement.id))
    if movement.kind in MIX_KINDS:
        keys.append(mix_key(movement.id))
    return keys
