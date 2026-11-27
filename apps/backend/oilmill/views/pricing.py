"""F3, price list and partita charges (WP-LIST): /price-lists/..., /queue-tickets/{id}/charges/....

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it.
Permissions are declarative (oilmill.permissions): the lists are read by the STAFF and written
by the ADMINS; the charges are read and edited by the STAFF, reopened by the ADMINS.
Errors: ``{detail, code}``; 400 validation, 409 state conflicts. Whether the prices include VAT
is the policy ``price_list_vat_mode`` (review C2); an item's ``vat_rate`` (percent, null: the
default rate ``DEFAULT_VAT_RATE``) changes, like its prices, only while the list is not in use.
Wave F (ADM-6): an item of kind ``by_product`` names its article (``by_product``) and follows
``pricing.check_by_product_item`` (its own VAT rate, per piece, never automatic); a copy keeps it.
Wave H (H0-10): the same for an item of kind ``finished_product`` and its ``product_article``
(``pricing.check_product_article_item``). Wave H (H0-1): the charges of an own partita (conto
proprio) answer 409 ``own_partita_not_supported``.
"""

from datetime import date

from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import PriceList, PriceListItem, QueueTicket
from ..permissions import ADMINS, STAFF, roles_required
from ..services import pricing
from ..services.audit import record as audit
from ..services.credits import CreditError
from ..services.partita import require_third_party
from ..services.pricing import ChargesError


class PriceListItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = PriceListItem
        fields = [
            "id", "kind", "code", "name", "unit", "price_member", "price_non_member", "minimum_quantity",
            "minimum_amount", "auto_apply", "is_active", "position", "vat_rate", "by_product",
            "product_article",  # wave H (H0-10)
        ]
        read_only_fields = ["id"]

    def validate_vat_rate(self, value):
        if value is not None and not (0 <= value <= 100):
            raise serializers.ValidationError("L'aliquota IVA va da 0 a 100.")
        return value

    def validate_price_member(self, value):
        return _non_negative(value)

    def validate_price_non_member(self, value):
        return _non_negative(value)

    def validate_minimum_quantity(self, value):
        return _non_negative(value)

    def validate_minimum_amount(self, value):
        return _non_negative(value)

    def validate(self, attrs):
        current = self.instance
        value = lambda key: attrs[key] if key in attrs else getattr(current, key, None)  # noqa: E731
        kind, unit = value("kind"), value("unit")
        if kind == PriceListItem.KIND_MILLING:
            if unit not in pricing.MILLING_UNITS:
                raise serializers.ValidationError({"unit": "La molitura si prezza a kg o a quintale."})
            if value("auto_apply"):
                raise serializers.ValidationError({"auto_apply": "La molitura si applica sempre: non è una voce automatica."})
        elif value("auto_apply") and unit not in pricing.AUTO_UNITS:
            raise serializers.ValidationError({"auto_apply": "Le voci automatiche sono a kg, a quintale o forfettarie."})
        return attrs


MAX_KG_PER_QUINTAL = 60  # the highest yield the profiles accept (60 %): 60 kg of oil per quintal


def _non_negative(value):
    if value is not None and value < 0:
        raise serializers.ValidationError("Il valore non può essere negativo.")
    return value


class PriceListSerializer(serializers.ModelSerializer):
    class Meta:
        model = PriceList
        fields = ["id", "name", "valid_from", "notes", "molenda_mode", "molenda_percent", "oil_value_per_kg",
                  "molenda_kg_per_quintal"]
        read_only_fields = ["id"]
        # valid_from is unique: the view answers 400 valid_from_taken itself
        extra_kwargs = {"valid_from": {"validators": []}}

    def validate_molenda_percent(self, value):
        if value is not None and not (0 <= value <= 100):
            raise serializers.ValidationError("La percentuale va da 0 a 100.")
        return value

    def validate_oil_value_per_kg(self, value):
        return _non_negative(value)

    def validate_molenda_kg_per_quintal(self, value):
        # domain review B7: kg of oil per quintal of olives, at most the oil a quintal can give
        if value is not None and not (0 <= value <= MAX_KG_PER_QUINTAL):
            raise serializers.ValidationError(f"I kg di olio per quintale vanno da 0 a {MAX_KG_PER_QUINTAL}.")
        return value


def _list_payload(price_list, *, items=True):
    data = PriceListSerializer(price_list).data
    data["in_use"] = pricing.price_list_in_use(price_list)
    current = pricing.applicable_price_list()
    data["is_current"] = current is not None and current.id == price_list.id
    if items:
        data["items"] = PriceListItemSerializer(price_list.items.all(), many=True).data
        # review C2: how the prices read (with or without VAT) and the rate of an item without its own
        vat = pricing.VatContext()
        data["prices_include_vat"] = vat.included
        rate = vat.default_rate(max(price_list.valid_from, timezone.localdate()))
        data["default_vat_rate"] = None if rate is None else str(rate)
    return data


def _error(exc):
    return Response(exc.as_dict(), status=exc.status)


def _valid_from_taken():
    return Response({"detail": "Esiste già un listino con questa data di inizio.", "code": "valid_from_taken"},
                    status=status.HTTP_400_BAD_REQUEST)


def _snapshot(price_list, *, items=False):
    """The list for the audit; with ``items`` its items too (a copy creates them, a deletion
    drops them: the audit keeps what the prices were)."""
    data = {key: str(value) if value is not None else None for key, value in PriceListSerializer(price_list).data.items()}
    if items:
        data["items"] = [_item_snapshot(item) for item in price_list.items.all()]
    return data


def _item_snapshot(item):
    """Code, kind, unit, prices, minimums, automatic and active flags of an item (decimal strings)."""
    return {key: value for key, value in PriceListItemSerializer(item).data.items()}


def _in_use():
    return ChargesError("Il listino è usato da addebiti chiusi: duplicalo con una nuova data per cambiare i prezzi.",
                        code="price_list_in_use")


def _referenced():
    return ChargesError("Il listino è usato da addebiti: non si può eliminare.", code="price_list_in_use")


def _item_in_use():
    return ChargesError("La voce è usata da addebiti aperti: eliminali prima, o disattiva la voce.", code="item_in_use")


def _locked_list(pk):
    price_list = PriceList.objects.select_for_update().filter(pk=pk).first()
    if price_list is None:
        raise ChargesError("Listino non trovato.", 404, code="not_found")
    return price_list


class PriceListsView(APIView):
    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request):
        return Response([_list_payload(price_list, items=False) for price_list in PriceList.objects.order_by("-valid_from")])

    def post(self, request):
        """A new list; with ``copy_from`` its items and molenda come from that list (the
        given fields win)."""
        source = None
        copy_from = request.data.get("copy_from")
        if copy_from not in (None, ""):
            source = PriceList.objects.filter(pk=copy_from).first() if str(copy_from).isdigit() else None
            if source is None:
                return Response({"detail": "Listino da copiare non trovato.", "code": "invalid_copy_from"},
                                status=status.HTTP_400_BAD_REQUEST)
        data = {key: value for key, value in request.data.items() if key != "copy_from"}
        if source is not None:
            for key in ("notes", "molenda_mode", "molenda_percent", "oil_value_per_kg", "molenda_kg_per_quintal"):
                data.setdefault(key, getattr(source, key))
        serializer = PriceListSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        if PriceList.objects.filter(valid_from=serializer.validated_data["valid_from"]).exists():
            return _valid_from_taken()
        try:
            with transaction.atomic():
                price_list = serializer.save(created_by=request.user)
                if source is not None:
                    PriceListItem.objects.bulk_create([
                        PriceListItem(
                            price_list=price_list, kind=item.kind, code=item.code, name=item.name, unit=item.unit,
                            price_member=item.price_member, price_non_member=item.price_non_member,
                            minimum_quantity=item.minimum_quantity, minimum_amount=item.minimum_amount,
                            auto_apply=item.auto_apply, is_active=item.is_active, position=item.position,
                            vat_rate=item.vat_rate, by_product_id=item.by_product_id,
                            product_article_id=item.product_article_id,
                        )
                        for item in source.items.all()
                    ])
                audit("price_list.created",
                      {"price_list_id": price_list.id, "copy_from": source.id if source else None},
                      actor=request.user, target=price_list, before=None, after=_snapshot(price_list, items=True))
        except IntegrityError:
            return _valid_from_taken()
        return Response(_list_payload(price_list), status=status.HTTP_201_CREATED)


class CurrentPriceListView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request):
        raw = request.query_params.get("date")
        try:
            day = date.fromisoformat(raw) if raw else None
        except ValueError:
            return Response({"detail": "Data non valida (AAAA-MM-GG).", "code": "invalid_date"}, status=status.HTTP_400_BAD_REQUEST)
        price_list = pricing.applicable_price_list(day)
        if price_list is None:
            return Response({"detail": "Nessun listino in vigore.", "code": "no_price_list"}, status=status.HTTP_404_NOT_FOUND)
        return Response(_list_payload(price_list))


class PriceListDetailView(APIView):
    permission_classes = [roles_required(*ADMINS, read=STAFF)]

    def get(self, request, pk):
        price_list = PriceList.objects.filter(pk=pk).first()
        if price_list is None:
            return Response({"detail": "Listino non trovato.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(_list_payload(price_list))

    def patch(self, request, pk):
        try:
            with transaction.atomic():
                price_list = _locked_list(pk)
                before = _snapshot(price_list)
                serializer = PriceListSerializer(price_list, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                day = serializer.validated_data.get("valid_from")
                if day is not None and day != price_list.valid_from and pricing.price_list_in_use(price_list):
                    # moving a frozen list would change which list prices the open partite
                    raise _in_use()
                if day is not None and PriceList.objects.filter(valid_from=day).exclude(pk=pk).exists():
                    return _valid_from_taken()
                price_list = serializer.save()
                audit("price_list.updated", {"price_list_id": price_list.id}, actor=request.user, target=price_list,
                      before=before, after=_snapshot(price_list))
        except ChargesError as exc:
            return _error(exc)
        return Response(_list_payload(price_list))

    def delete(self, request, pk):
        try:
            with transaction.atomic():
                # pricing.add_line locks the list too: no line slips in after this check
                price_list = _locked_list(pk)
                if pricing.price_list_referenced(price_list):
                    raise _referenced()
                before = _snapshot(price_list, items=True)
                audit("price_list.deleted", {"price_list_id": price_list.id}, actor=request.user, target=price_list,
                      before=before, after=None)
                price_list.delete()
        except ChargesError as exc:
            return _error(exc)
        except (IntegrityError, ProtectedError):  # a charge line references an item after all
            return _error(_referenced())
        return Response(status=status.HTTP_204_NO_CONTENT)


def _save_item(serializer, **extra):
    """Save, or a 400 for the uniqueness constraints (code in the list, one active milling)."""
    try:
        with transaction.atomic():
            return serializer.save(**extra), None
    except IntegrityError as exc:
        message = str(exc)
        if "uq_price_list_active_milling" in message:
            return None, Response({"detail": "Il listino ha già una voce di molitura attiva.", "code": "milling_exists"},
                                  status=status.HTTP_400_BAD_REQUEST)
        return None, Response({"detail": "Codice già presente nel listino.", "code": "code_taken"},
                              status=status.HTTP_400_BAD_REQUEST)


class PriceListItemsView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    def post(self, request, pk):
        try:
            with transaction.atomic():
                price_list = _locked_list(pk)
                serializer = PriceListItemSerializer(data=request.data)
                serializer.is_valid(raise_exception=True)
                kind = serializer.validated_data.get("kind", PriceListItem._meta.get_field("kind").default)
                if pricing.frozen_for(price_list, kind):  # a by-product or a finished product: never a charge
                    raise _in_use()
                pricing.check_by_product_item(serializer.validated_data, price_list=price_list)  # wave F, ADM-6
                pricing.check_product_article_item(serializer.validated_data, price_list=price_list)  # wave H, H0-10
                item, error = _save_item(serializer, price_list=price_list)
                if error is not None:
                    return error
                audit("price_list.item_added", {"price_list_id": price_list.id, "code": item.code},
                      actor=request.user, target=price_list, before=None, after=_item_snapshot(item))
        except ChargesError as exc:
            return _error(exc)
        return Response(PriceListItemSerializer(item).data, status=status.HTTP_201_CREATED)


class PriceListItemDetailView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    def _item(self, price_list, item_id):
        item = price_list.items.filter(pk=item_id).first()
        if item is None:
            raise ChargesError("Voce non trovata.", 404, code="not_found")
        return item

    def patch(self, request, pk, item_id):
        try:
            with transaction.atomic():
                price_list = _locked_list(pk)
                item = self._item(price_list, item_id)
                before = _item_snapshot(item)
                serializer = PriceListItemSerializer(item, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                if pricing.frozen_for(price_list, item.kind, serializer.validated_data.get("kind", item.kind)):
                    raise _in_use()
                pricing.check_by_product_item(serializer.validated_data, price_list=price_list, instance=item)  # wave F, ADM-6
                pricing.check_product_article_item(serializer.validated_data, price_list=price_list, instance=item)  # H0-10
                item, error = _save_item(serializer)
                if error is not None:
                    return error
                audit("price_list.item_updated", {"price_list_id": price_list.id, "code": item.code},
                      actor=request.user, target=price_list, before=before, after=_item_snapshot(item))
        except ChargesError as exc:
            return _error(exc)
        return Response(PriceListItemSerializer(item).data)

    def delete(self, request, pk, item_id):
        try:
            with transaction.atomic():
                price_list = _locked_list(pk)
                item = self._item(price_list, item_id)
                if pricing.frozen_for(price_list, item.kind):
                    raise _in_use()
                if item.charges.exists():
                    raise _item_in_use()
                before = _item_snapshot(item)
                item.delete()
                audit("price_list.item_removed", {"price_list_id": price_list.id, "code": before["code"]},
                      actor=request.user, target=price_list, before=before, after=None)
        except ChargesError as exc:
            return _error(exc)
        except (IntegrityError, ProtectedError):  # a charge line references the item after all
            return _error(_item_in_use())
        return Response(status=status.HTTP_204_NO_CONTENT)


# --- charges of a partita ------------------------------------------------------------------


def _ticket_or_404(ticket_id):
    ticket = QueueTicket.objects.select_related("customer", "charges_closed_by").filter(pk=ticket_id).first()
    if ticket is None:
        raise ChargesError("Partita non trovata.", 404, code="not_found")
    return require_third_party(ticket)  # wave H (H0-1): 409 own_partita_not_supported


def _charges_payload(ticket, result=None):
    data = result if result is not None else pricing.summary(ticket)
    data["can_add"] = not data["closed"] and ticket.status in pricing.CHARGEABLE_STATUSES
    data["available_items"] = pricing.available_items(ticket) if data["can_add"] else []
    return data


def _reload(ticket_id):
    return QueueTicket.objects.select_related("customer", "charges_closed_by").get(pk=ticket_id)


class TicketChargesView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def get(self, request, ticket_id):
        try:
            ticket = _ticket_or_404(ticket_id)
        except ChargesError as exc:
            return _error(exc)
        return Response(_charges_payload(ticket))

    def post(self, request, ticket_id):
        note = request.data.get("note") or ""
        if not isinstance(note, str) or len(note) > 80:
            return Response({"detail": "Nota non valida (massimo 80 caratteri).", "code": "invalid_note"},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            result = pricing.add_line(ticket_id, request.data.get("item_id"), request.data.get("quantity"),
                                      actor=request.user, note=note)
        except (ChargesError, CreditError) as exc:  # the credit follows the charges (credits.threshold_missing)
            return _error(exc)
        return Response(_charges_payload(_reload(ticket_id), result), status=status.HTTP_201_CREATED)


class TicketChargeLineView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def delete(self, request, ticket_id, line_id):
        try:
            result = pricing.remove_line(ticket_id, line_id, actor=request.user)
        except (ChargesError, CreditError) as exc:  # the credit follows the charges (credits.threshold_missing)
            return _error(exc)
        return Response(_charges_payload(_reload(ticket_id), result))


class TicketChargesCloseView(APIView):
    permission_classes = [roles_required(*STAFF)]

    def post(self, request, ticket_id):
        try:
            result = pricing.close(ticket_id, request.user)
        except (ChargesError, CreditError) as exc:  # the credit follows the charges (credits.threshold_missing)
            return _error(exc)
        return Response(_charges_payload(_reload(ticket_id), result))


class TicketChargesReopenView(APIView):
    permission_classes = [roles_required(*ADMINS)]

    def post(self, request, ticket_id):
        try:
            result = pricing.reopen(ticket_id, request.user)
        except (ChargesError, CreditError) as exc:  # the credit follows the charges (credits.threshold_missing)
            return _error(exc)
        return Response(_charges_payload(_reload(ticket_id), result))


urlpatterns = [
    path("price-lists/", PriceListsView.as_view(), name="price-lists"),
    path("price-lists/current/", CurrentPriceListView.as_view(), name="price-list-current"),
    path("price-lists/<int:pk>/", PriceListDetailView.as_view(), name="price-list-detail"),
    path("price-lists/<int:pk>/items/", PriceListItemsView.as_view(), name="price-list-items"),
    path("price-lists/<int:pk>/items/<int:item_id>/", PriceListItemDetailView.as_view(), name="price-list-item-detail"),
    path("queue-tickets/<int:ticket_id>/charges/", TicketChargesView.as_view(), name="ticket-charges"),
    path("queue-tickets/<int:ticket_id>/charges/close/", TicketChargesCloseView.as_view(), name="ticket-charges-close"),
    path("queue-tickets/<int:ticket_id>/charges/reopen/", TicketChargesReopenView.as_view(), name="ticket-charges-reopen"),
    path("queue-tickets/<int:ticket_id>/charges/<int:line_id>/", TicketChargeLineView.as_view(), name="ticket-charge-line"),
]
