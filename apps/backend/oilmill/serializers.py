import re
from decimal import ROUND_HALF_UP, Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .customer_quality import customer_quality_issues
from .models import (
    AppConfiguration,
    Customer,
    DeliveryReceipt,
    MillingBatch,
    OilSettlement,
    PublicLink,
    QueueTicket,
    ScaleConfiguration,
    StorageTank,
    TankMovement,
    UserProfile,
    Weighing,
    WeighingConfiguration,
)
from .public_payloads import decimal_text
from .services import sso

User = get_user_model()

PERSON_TAX_CODE_RE = re.compile(r"^[A-Z0-9]{16}$")
NUMERIC_TAX_CODE_RE = re.compile(r"^[0-9]{11}$")  # codice fiscale of companies/organisations
VAT_NUMBER_RE = re.compile(r"^[0-9]{11}$")
CUSTOMER_TYPE_PERSON = 1
CUSTOMER_TYPE_COMPANY = 2


class CustomerSerializer(serializers.ModelSerializer):
    data_quality = serializers.SerializerMethodField(read_only=True)
    # Desk/weighing-area quick creation: the address may be completed later
    # (the record is flagged by data_quality instead of storing a fake address).
    quick_create = serializers.BooleanField(write_only=True, required=False, default=False)

    def to_internal_value(self, data):
        mutable = dict(data)
        for key in [
            "customer_number",
            "full_name",
            "first_name",
            "middle_name",
            "last_name",
            "tax_code",
            "vat_number",
            "phone",
            "mobile",
            "residence",
            "city",
            "postal_code",
            "province",
            "comune_code",
            "country_code",
            "conferitore",
            "badge",
            "address",
            "street_type",
            "street_name",
            "street_number",
        ]:
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.strip()

        for key in ["tax_code", "province", "country_code", "conferitore"]:
            value = mutable.get(key)
            if isinstance(value, str):
                mutable[key] = value.upper()

        value = mutable.get("vat_number")
        if isinstance(value, str):
            mutable["vat_number"] = value.replace(" ", "")

        return super().to_internal_value(mutable)

    def validate_customer_number(self, value):
        if not value:
            return value
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,32}", value):
            raise serializers.ValidationError("Numero cliente: ammessi solo lettere, cifre, '.', '-' e '_' (max 32).")
        return value

    def _is_italian(self, data):
        country = data.get("country_code")
        if country is None and self.instance is not None:
            country = self.instance.country_code
        return (country or "IT").upper() == "IT"

    def _validate_fiscal_ids(self, data):
        tax_code = (data.get("tax_code") or "").strip()
        vat_number = (data.get("vat_number") or "").strip()
        errors = {}
        if self._is_italian(data):
            if tax_code and not (PERSON_TAX_CODE_RE.fullmatch(tax_code) or NUMERIC_TAX_CODE_RE.fullmatch(tax_code)):
                errors["tax_code"] = (
                    "Codice fiscale non valido: 16 caratteri per le persone fisiche, 11 cifre per le società."
                )
            if vat_number and not VAT_NUMBER_RE.fullmatch(vat_number):
                errors["vat_number"] = "Partita IVA non valida: servono 11 cifre."
        else:
            if tax_code and not tax_code.isalnum():
                errors["tax_code"] = "Identificativo fiscale: solo lettere e cifre."
            if vat_number and not vat_number.isalnum():
                errors["vat_number"] = "Partita IVA: solo lettere e cifre."
        if errors:
            raise serializers.ValidationError(errors)

    def validate_comune_code(self, value):
        if not value:
            return value
        if len(value) > 6 or not value.isalnum():
            raise serializers.ValidationError("Codice comune: massimo 6 caratteri alfanumerici.")
        return value

    def validate_conferitore(self, value):
        if not value:
            return value
        if value not in {"S", "N", "Y"}:
            raise serializers.ValidationError("Conferitore deve essere S, N o Y.")
        return value

    MERGED_FIELDS = (
        "first_name", "middle_name", "last_name", "full_name", "tax_code", "vat_number", "country_code",
        "customer_type", "street_type", "street_name", "street_number", "street_snc", "address",
    )

    def _merged(self, data):
        """Current instance values overlaid with the incoming (possibly partial) data."""
        if self.instance is None:
            return dict(data)
        merged = {field: getattr(self.instance, field) for field in self.MERGED_FIELDS}
        merged.update(data)
        return merged

    def validate(self, data):
        """Validate creates and (partial) updates against the merged record.

        - fiscal ids: Italian CF = 16 chars (person) or 11 digits (company), P.IVA = 11 digits.
          Checksums never block a save: they are reported by ``data_quality``.
        - customer_type, when not given but a CF or P.IVA is: 2 (company) with a P.IVA or a numeric
          CF, otherwise 1. Without either (e.g. quick_create) it stays empty.
        - names: persons need first and last name, companies a company name.
        - address: required, unless ``quick_create`` (completed later, flagged by data_quality).
        - ``extra`` is merged into the stored value, never replaced (it holds legacy data).
        - no external geocoding on save (address suggestions are an explicit, separate request).
        """
        # quick_create only on creation: on an update it allowed wiping the address.
        quick_create = bool(data.pop("quick_create", False)) and self.instance is None
        merged = self._merged(data)
        # Fiscal ids are checked on the merged record when any of them (or the country) changes:
        # a PATCH of the country alone must not leave an id that is invalid for it. Unrelated
        # edits do not re-validate legacy ids (data_quality reports them).
        if self.instance is None or any(field in data for field in ("tax_code", "vat_number", "country_code")):
            self._validate_fiscal_ids(merged)

        tax_code = (merged.get("tax_code") or "").strip()
        vat_number = (merged.get("vat_number") or "").strip()
        is_company = bool(vat_number) or bool(NUMERIC_TAX_CODE_RE.fullmatch(tax_code))
        if data.get("customer_type") is None and (tax_code or vat_number):
            if self.instance is None or "tax_code" in data or "vat_number" in data:
                data["customer_type"] = CUSTOMER_TYPE_COMPANY if is_company else CUSTOMER_TYPE_PERSON

        extra = dict(self.instance.extra or {}) if self.instance is not None else {}
        incoming_extra = data.get("extra")
        if isinstance(incoming_extra, dict):
            extra.update(incoming_extra)
        for legacy_key in ("legacy_id", "legacy_code", "customer_type", "customer_flag"):
            if data.get(legacy_key):
                extra[legacy_key] = data[legacy_key]
        extra.pop("address_validation", None)  # stale output of the removed on-save geocoding
        data["extra"] = extra

        name_fields = ("first_name", "middle_name", "last_name")
        # Persons only: a company's full_name is its business name (a PATCH of the contact's
        # first name turned "Oleificio Rossi S.r.l." into "Mario").
        merged_type = data.get("customer_type", merged.get("customer_type"))
        is_company_record = merged_type == CUSTOMER_TYPE_COMPANY or is_company
        if not is_company_record and any(field in data for field in name_fields) and any(merged.get(field) for field in name_fields):
            data["full_name"] = " ".join(
                str(merged.get(field) or "").strip() for field in name_fields if str(merged.get(field) or "").strip()
            )[:200] or merged.get("full_name", "")
            merged["full_name"] = data["full_name"]

        street_fields_changed = any(field in data for field in ("street_type", "street_name", "street_number", "street_snc"))
        if street_fields_changed:
            # The address follows the structured fields: rebuilt from them, or emptied when the
            # street is wiped (the old composed address used to survive the wipe, and the street
            # type alone, "Via", passed for an address).
            street_name = (merged.get("street_name") or "").strip()
            if street_name:
                street_number = "SNC" if merged.get("street_snc") else (merged.get("street_number") or "")
                address = " ".join(part for part in (merged.get("street_type") or "", street_name, street_number) if part).strip()
            else:
                address = ""
            data["address"] = address[:255]
            merged["address"] = data["address"]

        if vat_number or NUMERIC_TAX_CODE_RE.fullmatch(tax_code):
            if not str(merged.get("full_name") or "").strip():
                raise serializers.ValidationError({"full_name": "Ragione sociale richiesta per le società."})
        elif not str(merged.get("first_name") or "").strip() or not str(merged.get("last_name") or "").strip():
            raise serializers.ValidationError(
                {"non_field_errors": "Per le persone fisiche sono obbligatori 'first_name' e 'last_name'."}
            )

        if not quick_create:
            street_name = (merged.get("street_name") or "").strip()
            has_number = bool((merged.get("street_number") or "").strip() or merged.get("street_snc"))
            address_field = (merged.get("address") or "").strip()
            if not street_name and not address_field:
                raise serializers.ValidationError(
                    {"address": "Indirizzo mancante: fornire via e numero civico (o SNC) oppure l'indirizzo."}
                )
            # the number is checked on the structured fields as soon as they change (the address
            # rebuilt without it used to satisfy the check)
            if street_name and not has_number and (street_fields_changed or not address_field):
                raise serializers.ValidationError(
                    {"address": "Indirizzo incompleto: indicare il numero civico oppure SNC."}
                )

        return data

    def get_data_quality(self, obj):
        issues = customer_quality_issues(obj)
        return {
            "needs_correction": len(issues) > 0,
            "issues": sorted(set(issues)),
        }

    class Meta:
        model = Customer
        fields = [
            "id",
            "customer_number",
            "legacy_id",
            "legacy_code",
            "first_name",
            "middle_name",
            "last_name",
            "full_name",
            "tax_code",
            "vat_number",
            "phone",
            "mobile",
            "residence",
            "city",
            "postal_code",
            "province",
            "comune_code",
            "country_code",
            "birth_date",
            "customer_type",
            "customer_flag",
            "is_member",
            "conferitore",
            "badge",
            "address",
            "street_type",
            "street_name",
            "street_number",
            "street_snc",
            "email",
            "extra",
            "data_quality",
            "quick_create",
            "consent_email",
            "consent_sms",
            "consent_updated_at",
            "preferred_language",
            "created_at",
            "version",
        ]
        # notice consent (F8): written only by its own endpoint, which audits it; version:
        # the If-Match of an edit (models.VersionedModel), never written by a client
        read_only_fields = ["consent_email", "consent_sms", "consent_updated_at", "preferred_language", "version"]
        extra_kwargs = {
            "tax_code": {"validators": []},
            "vat_number": {"validators": []},
            "customer_number": {"required": False, "allow_blank": True},
            # computed from first/middle/last name for people; required for companies in validate()
            "full_name": {"required": False},
        }


class QueueTicketSerializer(serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    campaign = serializers.SlugRelatedField(slug_field="label", read_only=True)
    # The deliveries milled in this partita (attached through oilmill.services.partita).
    weighings = serializers.PrimaryKeyRelatedField(many=True, read_only=True)
    batch = serializers.SerializerMethodField()
    # the moves the UI may offer (services.queue.TRANSITIONS); status changes only through them
    allowed_transitions = serializers.SerializerMethodField()
    # Phase 2, read-only: the group of its deliveries and their cultivars (F2), when the
    # charges were closed (F3), the oil delivery (F6)
    provenance = serializers.SerializerMethodField()
    charges_closed_at = serializers.DateTimeField(read_only=True)
    # F3: charge lines exist or the charges are closed (no amounts: every queue operator sees it)
    has_charges = serializers.SerializerMethodField()
    settlement = serializers.SerializerMethodField()

    def get_has_charges(self, obj):
        if obj.charges_closed_at is not None:
            return True
        annotated = getattr(obj, "has_charge_lines", None)  # QueueTicketViewSet's Exists: no query per row
        return bool(annotated) if annotated is not None else obj.charges.exists()

    def get_allowed_transitions(self, obj):
        from .services.queue import allowed_transitions

        return allowed_transitions(obj)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True
    )

    def get_batch(self, obj):
        try:
            batch = obj.batch
        except MillingBatch.DoesNotExist:
            return None
        return MillingBatchSerializer(batch).data

    def get_provenance(self, obj):
        from .services.partita import provenance_of

        return provenance_of(obj)

    def _reader_is_staff(self):
        """Once per serializer: with many=True one child instance serializes every row, and
        the role is read from the database."""
        if not hasattr(self, "_staff_reader"):
            from .permissions import STAFF, has_role

            request = self.context.get("request")
            self._staff_reader = request is not None and has_role(request.user, *STAFF)
        return self._staff_reader

    def get_settlement(self, obj):
        # F6: no access to the delivery outside the office (tablet, forklift, viewer), and no
        # debt status on the tablet (fase-2-pagamenti-e-limiti.md §2.9): null, as without one.
        # allowed_transitions already leaves out the moves a delivery forbids.
        if not self._reader_is_staff():
            return None
        try:
            settlement = obj.settlement
        except OilSettlement.DoesNotExist:
            return None
        return {
            "payment_mode": settlement.payment_mode,
            "molenda_kg": _decimal_text(settlement.molenda_kg),
            "oil_returned_kg": _decimal_text(settlement.oil_returned_kg),
            "amount_due_cash": _decimal_text(settlement.amount_due_cash),
            "delivered_at": serializers.DateTimeField().to_representation(settlement.delivered_at),
        }

    def validate(self, attrs):
        # A partita with deliveries: its customer is theirs and its kilos are their total.
        instance = self.instance
        if instance is not None and instance.weighings.exists():
            if "customer" in attrs and attrs["customer"] != instance.customer:
                raise serializers.ValidationError({"customer_id": "La partita contiene pesate di questo cliente: non si può cambiare cliente."})
            if "olives_kg" in attrs and attrs["olives_kg"] != instance.olives_kg:
                raise serializers.ValidationError({"olives_kg": "Il peso della partita è la somma delle sue pesate."})
        return attrs

    class Meta:
        model = QueueTicket
        fields = [
            "id",
            "customer",
            "weighings",
            "batch",
            "customer_id",
            "status",
            "allowed_transitions",
            "queue_number",
            "position",
            "campaign",
            "olives_kg",
            "milling_due_date",
            "provenance",
            "charges_closed_at",
            "has_charges",
            "settlement",
            "created_at",
            "updated_at",
        ]
        # Allocated by services.numbering (per-campaign counter / global position): a client
        # must never pick them, or it could collide with the unique (campaign, number).
        read_only_fields = ["queue_number", "position", "campaign", "status"]


def _decimal_text(value):
    return None if value is None else str(value)


class MillingBatchSerializer(serializers.ModelSerializer):
    """A milling and its oil (F1), read-only: the oil is written through the queue service
    (PATCH /milling-batches/{id}/, set-status, advance-queue), never by this serializer.
    Kilos, litres, density, yield % (oil kg / olives kg, computed) and L/kg as strings."""

    yield_percent = serializers.SerializerMethodField()

    def get_yield_percent(self, obj):
        from .services.oil import yield_percent

        return _decimal_text(yield_percent(obj.oil_kg, obj.ticket.olives_kg))

    class Meta:
        model = MillingBatch
        fields = [
            "id",
            "started_at",
            "completed_at",
            "oil_kg",
            "oil_liters",
            "oil_density_kg_per_l",
            "oil_measured_unit",
            "yield_percent",
            "oil_yield_l_per_kg",
            "notes",
            "version",  # If-Match of PATCH /milling-batches/{id}/
        ]
        read_only_fields = fields


class StorageTankSerializer(serializers.ModelSerializer):
    current_liters = serializers.SerializerMethodField()
    fill_percentage = serializers.SerializerMethodField()

    class Meta:
        model = StorageTank
        fields = [
            "id",
            "code",
            "name",
            "capacity_liters",
            "current_liters",
            "fill_percentage",
            "material",
            "location",
            "status",
            "notes",
            "created_at",
        ]

    # decimal strings like the columns (L at 2 decimals, percent at 1), never floats
    def get_current_liters(self, obj):
        return decimal_text(obj.current_liters, Decimal("0.01"))

    def get_fill_percentage(self, obj):
        return decimal_text(obj.fill_percentage, Decimal("0.1"))


class TankMovementSerializer(serializers.ModelSerializer):
    storage_tank = StorageTankSerializer(read_only=True)
    storage_tank_id = serializers.PrimaryKeyRelatedField(
        source="storage_tank", queryset=StorageTank.objects.all(), write_only=True
    )
    milling_batch_id = serializers.PrimaryKeyRelatedField(
        source="milling_batch", queryset=MillingBatch.objects.all(), write_only=True, required=False, allow_null=True
    )

    class Meta:
        model = TankMovement
        fields = [
            "id",
            "storage_tank",
            "storage_tank_id",
            "milling_batch",
            "milling_batch_id",
            "movement_type",
            "liters",
            "moved_at",
            "notes",
        ]


class WeighingConfigurationSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeighingConfiguration
        fields = [
            "id",
            "box_tare_kg",
            "single_box_weight_limit_kg",
            "created_at",
            "updated_at",
        ]


# Credentials stored in AppConfiguration: writable, never returned by the API.
APP_SECRET_FIELDS = (
    "oidc_client_secret",
    "notification_smtp_password",
    "notification_sms_auth_token",
)
LOGO_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", {".png"}),
    (b"\xff\xd8\xff", {".jpg", ".jpeg"}),
    (b"GIF87a", {".gif"}),
    (b"GIF89a", {".gif"}),
)
LOGO_MAX_BYTES = 2 * 1024 * 1024


def _is_webp(header: bytes) -> bool:
    return header[:4] == b"RIFF" and header[8:12] == b"WEBP"


class AppConfigurationSerializer(serializers.ModelSerializer):
    mill_logo_url = serializers.SerializerMethodField(read_only=True)
    oidc_client_secret_is_set = serializers.SerializerMethodField()
    # the SSO settings come from OILMILL_OIDC_* and are rewritten at every start
    sso_managed_by_env = serializers.SerializerMethodField()
    notification_smtp_password_is_set = serializers.SerializerMethodField()
    notification_sms_auth_token_is_set = serializers.SerializerMethodField()

    def get_mill_logo_url(self, obj):
        if not obj.mill_logo:
            return ""
        request = self.context.get("request")
        if request is not None:
            from .public_payloads import public_absolute_url

            return public_absolute_url(request, obj.mill_logo.url)
        return obj.mill_logo.url

    def get_oidc_client_secret_is_set(self, obj):
        return bool(obj.oidc_client_secret)

    def get_sso_managed_by_env(self, obj):
        return sso.managed_by_environment()

    def validate_oidc_provider_url(self, value):
        if sso.transport_error(sso.issuer_of(value)):
            raise serializers.ValidationError(
                "Con il debug spento il provider SSO deve usare https: in chiaro chiunque in rete può "
                "falsificare i token (per una LAN fidata: OILMILL_OIDC_ALLOW_INSECURE_ISSUER=true)."
            )
        return value

    def validate_oidc_role_map(self, value):
        try:
            return sso.clean_role_map(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from None

    def validate_oidc_scopes(self, value):
        try:
            return sso.clean_scopes(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from None

    def validate_oidc_login_redirect_url(self, value):
        try:
            return sso.clean_login_redirect(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from None

    def get_notification_smtp_password_is_set(self, obj):
        return bool(obj.notification_smtp_password)

    def get_notification_sms_auth_token_is_set(self, obj):
        return bool(obj.notification_sms_auth_token)

    def validate_mill_logo(self, value):
        """Raster images only: an uploaded SVG/HTML is served from the backend origin and
        could run script in the browser of whoever opens it (privilege escalation)."""
        if not value:
            return value
        if value.size > LOGO_MAX_BYTES:
            raise serializers.ValidationError("Logo troppo grande (massimo 2 MB).")
        name = (value.name or "").lower()
        extension = name[name.rfind("."):] if "." in name else ""
        header = value.read(12)
        value.seek(0)
        if _is_webp(header) and extension == ".webp":
            return value
        for signature, extensions in LOGO_SIGNATURES:
            if header.startswith(signature) and extension in extensions:
                return value
        raise serializers.ValidationError("Formato logo non ammesso: usare PNG, JPEG, WebP o GIF.")

    def update(self, instance, validated_data):
        # Secrets are write-only: an empty value (what the UI sends when untouched) keeps the stored one.
        for field in APP_SECRET_FIELDS:
            if validated_data.get(field, None) == "":
                validated_data.pop(field)
        return super().update(instance, validated_data)

    class Meta:
        model = AppConfiguration
        fields = [
            "id",
            "mill_name",
            "mill_logo",
            "mill_logo_url",
            "oidc_enabled",
            "oidc_provider_url",
            "oidc_client_id",
            "oidc_client_secret",
            "oidc_callback_url",
            "oidc_login_redirect_url",
            "oidc_group_attribute",
            "oidc_scopes",
            "oidc_role_map",
            "oidc_default_role",
            "oidc_allow_local_login",
            "oidc_auto_create_users",
            "sso_managed_by_env",
            "milling_due_days",
            "milling_capacity",
            "expected_weighing_to_queue_minutes",
            "expected_queue_to_milling_minutes",
            "expected_milling_minutes",
            "expected_kg_per_hour",
            "expected_kg_per_day",
            "member_price_per_kg",
            "non_member_price_per_kg",
            "oil_density_kg_per_l",
            "expected_yield_percent",
            "audit_history_days",
            "archived_view_mode",
            "archived_view_limit",
            "auto_enqueue_validated_weighings",
            "public_queue_carousel_enabled",
            "public_queue_max_cards_per_page",
            "public_queue_carousel_seconds",
            "notification_email_enabled",
            "notification_smtp_host",
            "notification_smtp_port",
            "notification_smtp_username",
            "notification_smtp_password",
            "notification_smtp_use_tls",
            "notification_from_email",
            "notification_sms_enabled",
            "notification_sms_webhook_url",
            "notification_sms_auth_token",
            "notification_sms_sender",
            "oidc_client_secret_is_set",
            "notification_smtp_password_is_set",
            "notification_sms_auth_token_is_set",
        ]
        extra_kwargs = {
            "mill_logo": {"required": False, "allow_null": True},
            **{field: {"write_only": True, "required": False, "allow_blank": True} for field in APP_SECRET_FIELDS},
        }


PRICE_PER_KG = {"max_digits": 10, "decimal_places": 4}  # Weighing.applied_price_per_kg (F3: €/q.le / 100)


class WeighingSerializer(serializers.ModelSerializer):
    """A weighing for the authenticated intake and office pages (never a public endpoint:
    the public pages use public_payloads). Phase 2, read-only: the provenance summary (F2;
    the parcels themselves only through the provenance endpoint), the receipt number (F4)
    and the token of the weighing's public link, once one exists (the QR of the receipt)."""

    customer = CustomerSerializer(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True, required=False, allow_null=True
    )
    validated_by_username = serializers.CharField(source="validated_by.username", read_only=True, default=None)
    queue_ticket_id = serializers.IntegerField(source="queue_ticket.id", read_only=True, default=None)
    queue_ticket_number = serializers.IntegerField(source="queue_ticket.queue_number", read_only=True, default=None)
    queue_ticket_status = serializers.CharField(source="queue_ticket.status", read_only=True, default=None)
    applied_price_per_kg = serializers.DecimalField(**PRICE_PER_KG, allow_null=True, required=False)
    provenance = serializers.SerializerMethodField()
    receipt_number = serializers.SerializerMethodField()
    public_token = serializers.SerializerMethodField()

    def get_provenance(self, obj):
        return {
            "cultivar": obj.cultivar.name if obj.cultivar_id else None,
            "cultivar_id": obj.cultivar_id,
            "harvest_date": obj.harvest_date.isoformat() if obj.harvest_date else None,
            "harvest_method": obj.harvest_method,
            "is_organic": obj.is_organic,
            "certification": obj.certification,
            "certification_name": obj.certification_name,
            "parcels_count": len(obj.parcels.all()),  # prefetched by the list
        }

    def get_receipt_number(self, obj):
        try:
            return obj.receipt.number
        except DeliveryReceipt.DoesNotExist:
            return None

    def get_public_token(self, obj):
        try:
            link = obj.public_link
        except PublicLink.DoesNotExist:
            return None
        return link.token if link.revoked_at is None else None

    def validate(self, attrs):
        instance = getattr(self, "instance", None)
        if instance is not None and "customer" in attrs and attrs["customer"] != instance.customer:
            if instance.is_validated:
                raise serializers.ValidationError({
                    "customer_id": "Non puoi cambiare il cliente di una pesata gia validata."
                })
            if instance.queue_ticket_id is not None:
                # a partita holds the deliveries of one customer only
                raise serializers.ValidationError({
                    "customer_id": "La pesata è in coda in una partita: toglila dalla coda prima di cambiare cliente."
                })
        return attrs

    class Meta:
        model = Weighing
        fields = [
            "id",
            "customer",
            "customer_id",
            "source",
            "source_ref",
            "occurred_at",
            "gross_kg",
            "box_count",
            "net_kg",
            "applied_price_per_kg",
            "tare_kg",
            "movement_type",
            "raw",
            "is_validated",
            "validated_at",
            "validated_by_username",
            "queue_ticket_id",
            "queue_ticket_number",
            "queue_ticket_status",
            "provenance",
            "receipt_number",
            "public_token",
            "created_at",
            "version",
        ]
        # Validation only through the validate/invalidate actions; device fields only through
        # /ingest/ (a session could otherwise write "scale_device" records and their refs);
        # version: the If-Match of the writes (models.VersionedModel).
        read_only_fields = ["is_validated", "validated_at", "gross_kg", "box_count", "source", "source_ref", "raw", "version"]


class KgField(serializers.DecimalField):
    """Kilograms to the gram, never negative. Devices send floats (412.50000000001):
    rounded to the gram instead of rejecting the whole batch."""

    def __init__(self, **kwargs):
        kwargs.setdefault("max_digits", 10)
        kwargs.setdefault("decimal_places", 3)
        kwargs.setdefault("min_value", Decimal("0"))
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        if isinstance(data, bool):
            self.fail("invalid")
        try:
            data = Decimal(str(data).strip()).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
        except (ArithmeticError, ValueError, TypeError):
            self.fail("invalid")
        return super().to_internal_value(data)


class WeighingManualCreateSerializer(serializers.ModelSerializer):
    """Serializer for manually creating weighings — customer is required."""
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all()
    )
    gross_kg = KgField(required=False, allow_null=True)
    box_count = serializers.IntegerField(required=False, min_value=1, max_value=999)
    tare_confirmed = serializers.BooleanField(required=False, default=False)
    applied_price_per_kg = serializers.DecimalField(**PRICE_PER_KG, required=False, allow_null=True)

    class Meta:
        model = Weighing
        fields = [
            "customer_id",
            "occurred_at",
            "gross_kg",
            "net_kg",
            "applied_price_per_kg",
            "tare_kg",
            "box_count",
            "tare_confirmed",
            "movement_type",
        ]
        extra_kwargs = {
            "net_kg": {"required": False, "allow_null": True},
            "tare_kg": {"required": False, "allow_null": True},
            "movement_type": {"default": 1},
        }

    def validate(self, data):
        gross_kg = data.get("gross_kg")
        box_count = data.get("box_count")
        tare_confirmed = data.pop("tare_confirmed", False)
        provided_tare = data.get("tare_kg")

        if gross_kg is None:
            if data.get("net_kg") is None:
                raise serializers.ValidationError("Inserisci il peso lordo o il peso netto della pesata.")
            data["box_count"] = None  # no gross weight: crates cannot be derived
            return data

        gross = gross_kg
        if gross <= 0:
            raise serializers.ValidationError({"gross_kg": "Il peso lordo deve essere maggiore di zero."})

        settings = WeighingConfiguration.get_current()
        if provided_tare is not None:
            tare = Decimal(str(provided_tare))
            default_tare = settings.calculate_tare(gross)
            if tare != default_tare and not tare_confirmed:
                raise serializers.ValidationError(
                    {"tare_confirmed": "Conferma la tara manuale per continuare."}
                )
            data["box_count"] = None  # tare typed by hand: the crate count is unknown
        else:
            data["box_count"] = box_count or settings.box_count_for(gross)
            tare = settings.calculate_tare(gross, box_count=data["box_count"])

        net = gross - tare
        if net <= 0:
            raise serializers.ValidationError(
                {"gross_kg": "Il peso netto dopo la tara deve essere maggiore di zero."}
            )

        data["gross_kg"] = gross
        data["tare_kg"] = Decimal(tare).quantize(Decimal("0.001"))
        data["net_kg"] = Decimal(net).quantize(Decimal("0.001"))
        return data

    def validate_net_kg(self, value):
        if value <= 0:
            raise serializers.ValidationError("Il peso netto deve essere maggiore di zero.")
        return value

    def create(self, validated_data):
        validated_data.setdefault("source", "manual")
        validated_data.setdefault("source_ref", "")
        validated_data.setdefault("raw", {})
        return super().create(validated_data)


class WeighingIngestItemSerializer(serializers.Serializer):
    """One record of the ingest contract, version 2.

    - ``gross_kg``: gross weight (lordo), required;
    - the tare, in order of precedence: ``tare_kg`` (an explicit 0 means "no tare", as the
      forklift sends it), else ``gross_kg - net_kg`` when ``net_kg`` is given, else
      ``box_count`` crates × box tare, else crates computed from the gross weight;
    - ``net_kg`` together with ``tare_kg`` must match ``gross_kg - tare_kg``.
    Version 1 sent only ``net_kg`` carrying the *gross* weight (the K54 "netto" field) and an
    optional ``tare_kg``: still accepted with that meaning.
    """

    source = serializers.CharField(max_length=40)
    source_ref = serializers.CharField(max_length=120, required=False, allow_blank=True)
    occurred_at = serializers.DateTimeField()
    customer_code = serializers.CharField(max_length=32, required=False, allow_blank=True, allow_null=True)
    # bounded: a single load above 100 t is a device error, and its crate count would
    # overflow the column (the record then failed with a 500 forever)
    gross_kg = KgField(required=False, allow_null=True, max_value=Decimal("100000"))
    tare_kg = KgField(required=False, allow_null=True, max_value=Decimal("100000"))
    net_kg = KgField(required=False, allow_null=True, max_value=Decimal("100000"))
    box_count = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=999)
    movement_type = serializers.IntegerField(required=False, default=1, min_value=0, max_value=32767)
    raw = serializers.JSONField(required=False, default=dict)

    def validate_raw(self, value):
        if value is None:
            return {}
        if not isinstance(value, dict):  # dict(raw) used to crash with a 500
            raise serializers.ValidationError("raw deve essere un oggetto JSON.")
        return value

    def validate(self, attrs):
        gross, tare, net = attrs.get("gross_kg"), attrs.get("tare_kg"), attrs.get("net_kg")
        if gross is None:
            if net is None:
                raise serializers.ValidationError({"gross_kg": "Peso lordo obbligatorio."})
            attrs["gross_kg"], attrs["net_kg"] = net, None  # contract v1: net_kg was the gross weight
            return attrs
        if tare is not None and tare > gross:
            raise serializers.ValidationError({"tare_kg": "La tara supera il peso lordo."})
        if net is not None and net > gross:
            raise serializers.ValidationError({"net_kg": "Il netto supera il peso lordo."})
        if tare is not None and net is not None and gross - tare != net:
            raise serializers.ValidationError({"net_kg": "Lordo, tara e netto non sono coerenti (lordo - tara = netto)."})
        return attrs


class WeighingIngestSerializer(serializers.Serializer):
    records = WeighingIngestItemSerializer(many=True)


class UserProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source="user.username", read_only=True)
    email = serializers.EmailField(source="user.email", read_only=True)
    first_name = serializers.CharField(source="user.first_name", read_only=True)
    last_name = serializers.CharField(source="user.last_name", read_only=True)
    is_superuser = serializers.BooleanField(source="user.is_superuser", read_only=True)
    auto_close_fullscreen_views = serializers.SerializerMethodField()

    def get_auto_close_fullscreen_views(self, obj):
        return obj.get_auto_close_fullscreen_views()

    class Meta:
        model = UserProfile
        fields = [
            "id",
            "username",
            "email",
            "first_name",
            "last_name",
            "is_superuser",
            "notification_preferences",
            "auto_close_fullscreen_views",
            "role",
            "is_active",
            "created_at",
        ]


class CreateUserSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(min_length=8, write_only=True)
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    role = serializers.ChoiceField(choices=UserProfile.ROLE_CHOICES, default=UserProfile.ROLE_VIEWER)

    def validate(self, data):
        candidate = User(
            username=data.get("username", ""),
            first_name=data.get("first_name", ""),
            last_name=data.get("last_name", ""),
            email=data.get("email", ""),
        )
        try:
            validate_password(data["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from None
        return data


class ScaleConfigurationSerializer(serializers.ModelSerializer):
    class Meta:
        model = ScaleConfiguration
        fields = [
            "id",
            "transport_mode",
            "scale_host",
            "scale_port",
            "listen_host",
            "serial_port",
            "baudrate",
            "parity",
            "data_bits",
            "stop_bits",
            "only_stable",
            "updated_at",
        ]
