import re
from decimal import Decimal

from rest_framework import serializers

from .address_lookup import enrich_customer_address
from .customer_quality import customer_quality_issues
from .istat_data import is_italian_company, is_italian_person
from .models import (
    AppConfiguration,
    Customer,
    MillingBatch,
    QueueTicket,
    ScaleConfiguration,
    StorageTank,
    TankMovement,
    UserProfile,
    Weighing,
    WeighingConfiguration,
)


class CustomerSerializer(serializers.ModelSerializer):
    data_quality = serializers.SerializerMethodField(read_only=True)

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
            if tax_code and len(tax_code) != 16:
                errors["tax_code"] = "Codice fiscale non valido: servono 16 caratteri."
            if vat_number and (len(vat_number) != 11 or not vat_number.isdigit()):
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

    def validate(self, data):
        """
        Cross-validation: CF/P.IVA consistency check (person vs company).
        Rules:
        - If CF (codice fiscale) is present: indicates persona fisica (individual)
        - If P.IVA (partita IVA) is present: indicates azienda (company)
        - Both can be present (dual business model) but should be validated for consistency
        """
        self._validate_fiscal_ids(data)
        tax_code = data.get("tax_code", "").strip()
        vat_number = data.get("vat_number", "").strip()

        # If both are provided, they should be logically consistent
        if tax_code and vat_number and self._is_italian(data):
            # Check that at least one is formatted correctly
            is_person = is_italian_person(tax_code)
            is_company = is_italian_company(vat_number)

            if not is_person or not is_company:
                raise serializers.ValidationError(
                    "CF e P.IVA forniti: CF deve essere 16 caratteri (persona fisica), "
                    "P.IVA deve essere 11 cifre (azienda)."
                )

            # Auto-populate customer_type based on tax classification if not set
            if "customer_type" not in data or data["customer_type"] is None:
                # 1 = persona fisica, 2 = azienda
                data["customer_type"] = 2 if is_company else 1

        # Populate extra fields with legacy information for automatic import
        extra = data.get("extra", {}) or {}
        if not isinstance(extra, dict):
            extra = {}

        # Store legacy info in extra for ingestion importer
        if data.get("legacy_id"):
            extra["legacy_id"] = data["legacy_id"]
        if data.get("legacy_code"):
            extra["legacy_code"] = data["legacy_code"]
        if data.get("customer_type"):
            extra["customer_type"] = data["customer_type"]
        if data.get("customer_flag"):
            extra["customer_flag"] = data["customer_flag"]

        if any(data.get(k) for k in ["first_name", "middle_name", "last_name"]):
            data["full_name"] = " ".join(
                [
                    data.get("first_name", ""),
                    data.get("middle_name", ""),
                    data.get("last_name", ""),
                ]
            ).strip() or data.get("full_name", "")

        if any(data.get(k) for k in ["street_type", "street_name", "street_number"]):
            street_number = "SNC" if data.get("street_snc") else data.get("street_number", "")
            data["address"] = " ".join(
                [
                    data.get("street_type", ""),
                    data.get("street_name", ""),
                    street_number,
                ]
            ).strip()

        # Enforce presence of name for people or company name for businesses
        is_company = bool(data.get("vat_number"))
        # If VAT provided, expect a company name (ragione sociale) or at least full_name
        if is_company:
            if not data.get("full_name") or not str(data.get("full_name")).strip():
                raise serializers.ValidationError({
                    "full_name": "Ragione sociale richiesta quando è fornita la Partita IVA."
                })
        else:
            # For individuals require both first_name and last_name
            if not data.get("first_name") or not str(data.get("first_name")).strip() or not data.get("last_name") or not str(data.get("last_name")).strip():
                raise serializers.ValidationError({
                    "non_field_errors": "Per le persone fisiche sono obbligatori 'first_name' e 'last_name'."
                })

        # Enforce address components: either structured street data (street_name + (street_number or street_snc)) or a free-form address
        street_name = (data.get("street_name") or "").strip()
        street_number = (data.get("street_number") or "").strip()
        street_snc = bool(data.get("street_snc"))
        address_field = (data.get("address") or "").strip()

        if not street_name and not address_field:
            raise serializers.ValidationError({
                "address": "Indirizzo mancante: fornire 'street_name' (e 'street_number' o 'street_snc') oppure 'address'."
            })

        if street_name and not (street_number or street_snc) and not address_field:
            raise serializers.ValidationError({
                "address": "Indirizzo incompleto: 'street_name' richiede 'street_number' oppure 'street_snc' (SNC)."
            })

        # Canonicalize and validate address using a free-provider-first strategy.
        # This is best-effort and must not block saves if providers are unavailable.
        enriched = enrich_customer_address(data)
        if enriched.get("address"):
            data["address"] = enriched["address"]
        if enriched.get("street_type"):
            data["street_type"] = enriched["street_type"]
        if enriched.get("street_name"):
            data["street_name"] = enriched["street_name"]
        if enriched.get("street_number"):
            data["street_number"] = enriched["street_number"]
        if enriched.get("city"):
            data["city"] = enriched["city"]
        if enriched.get("province"):
            data["province"] = enriched["province"]

        extra["address_validation"] = {
            "status": enriched.get("status", "unknown"),
            "provider": enriched.get("provider", "none"),
            "warning": enriched.get("warning", ""),
            "suggestions": enriched.get("suggestions", []),
        }

        data["extra"] = extra

        return data

    def get_data_quality(self, obj):
        issues = customer_quality_issues(obj)
        return {
            "needs_correction": len(issues) > 0,
            "issues": sorted(set(issues)),
        }

    class Meta:
        model = Customer
        extra_kwargs = {
            "tax_code": {"validators": []},
            "vat_number": {"validators": []},
        }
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
            "created_at",
        ]
        extra_kwargs = {
            "customer_number": {"required": False, "allow_blank": True},
        }


class QueueTicketSerializer(serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    weighing = serializers.PrimaryKeyRelatedField(read_only=True)
    batch = serializers.SerializerMethodField()
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True
    )
    weighing_id = serializers.PrimaryKeyRelatedField(
        source="weighing",
        queryset=Weighing.objects.all(),
        write_only=True,
        required=False,
        allow_null=True,
    )

    def get_batch(self, obj):
        try:
            batch = obj.batch
        except MillingBatch.DoesNotExist:
            return None
        return MillingBatchSerializer(batch).data

    class Meta:
        model = QueueTicket
        fields = [
            "id",
            "customer",
            "weighing",
            "batch",
            "customer_id",
            "weighing_id",
            "status",
            "queue_number",
            "olives_kg",
            "milling_due_date",
            "created_at",
            "updated_at",
        ]


class MillingBatchSerializer(serializers.ModelSerializer):
    class Meta:
        model = MillingBatch
        fields = [
            "id",
            "started_at",
            "completed_at",
            "oil_liters",
            "oil_yield_l_per_kg",
            "notes",
        ]

    def update(self, instance, validated_data):
        oil_liters = validated_data.pop("oil_liters", None)
        oil_yield_l_per_kg = validated_data.pop("oil_yield_l_per_kg", None)

        if oil_liters is not None or oil_yield_l_per_kg is not None:
            instance.apply_yield_data(
                oil_liters=oil_liters,
                oil_yield_l_per_kg=oil_yield_l_per_kg,
            )

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        return instance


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

    def get_current_liters(self, obj):
        return round(float(obj.current_liters or 0), 2)

    def get_fill_percentage(self, obj):
        return round(float(obj.fill_percentage or 0), 1)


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


class AppConfigurationSerializer(serializers.ModelSerializer):
    mill_logo_url = serializers.SerializerMethodField(read_only=True)

    def get_mill_logo_url(self, obj):
        if not obj.mill_logo:
            return ""
        request = self.context.get("request")
        if request is not None:
            return request.build_absolute_uri(obj.mill_logo.url)
        return obj.mill_logo.url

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
            "oidc_sync_endpoint",
            "oidc_sync_auth_token",
            "oidc_callback_url",
            "oidc_login_redirect_url",
            "oidc_group_attribute",
            "oidc_scopes",
            "oidc_role_map",
            "oidc_allow_local_login",
            "oidc_auto_create_users",
            "oidc_existing_user_policy",
            "milling_due_days",
            "milling_capacity",
            "expected_weighing_to_queue_minutes",
            "expected_queue_to_milling_minutes",
            "expected_milling_minutes",
            "expected_kg_per_hour",
            "expected_kg_per_day",
            "member_price_per_kg",
            "non_member_price_per_kg",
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
        ]
        extra_kwargs = {
            "mill_logo": {"required": False, "allow_null": True},
        }


class WeighingSerializer(serializers.ModelSerializer):
    customer = CustomerSerializer(read_only=True)
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all(), write_only=True, required=False, allow_null=True
    )
    validated_by_username = serializers.CharField(source="validated_by.username", read_only=True, default=None)
    queue_ticket_id = serializers.IntegerField(source="queue_ticket.id", read_only=True, default=None)
    queue_ticket_number = serializers.IntegerField(source="queue_ticket.queue_number", read_only=True, default=None)
    queue_ticket_status = serializers.CharField(source="queue_ticket.status", read_only=True, default=None)
    public_view_url = serializers.SerializerMethodField(read_only=True)
    applied_price_per_kg = serializers.DecimalField(max_digits=8, decimal_places=2, allow_null=True, required=False)

    def get_public_view_url(self, obj):
        request = self.context.get("request")
        path = f"/public/weighing?weighing_id={obj.id}"
        if request is not None:
            return request.build_absolute_uri(path)
        return path

    def validate(self, attrs):
        instance = getattr(self, "instance", None)
        if instance is not None and instance.is_validated:
            incoming_customer = attrs.get("customer", instance.customer)
            if incoming_customer != instance.customer:
                raise serializers.ValidationError({
                    "customer_id": "Non puoi cambiare il cliente di una pesata gia validata."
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
            "public_view_url",
            "created_at",
        ]


class WeighingManualCreateSerializer(serializers.ModelSerializer):
    """Serializer for manually creating weighings — customer is required."""
    customer_id = serializers.PrimaryKeyRelatedField(
        source="customer", queryset=Customer.objects.all()
    )
    gross_kg = serializers.FloatField(required=False, allow_null=True)
    box_count = serializers.IntegerField(required=False, min_value=1)
    tare_confirmed = serializers.BooleanField(required=False, default=False)
    applied_price_per_kg = serializers.DecimalField(max_digits=8, decimal_places=2, required=False, allow_null=True)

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
        gross_kg = data.pop("gross_kg", None)
        box_count = data.pop("box_count", None)
        tare_confirmed = data.pop("tare_confirmed", False)
        provided_tare = data.get("tare_kg")

        if gross_kg is None:
            if data.get("net_kg") is None:
                raise serializers.ValidationError("Inserisci il peso lordo o il peso netto della pesata.")
            return data

        gross = Decimal(str(gross_kg))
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
        elif box_count is not None:
            tare = settings.calculate_tare(gross, box_count=box_count)
        else:
            tare = settings.calculate_tare(gross)

        net = gross - tare
        if net <= 0:
            raise serializers.ValidationError(
                {"gross_kg": "Il peso netto dopo la tara deve essere maggiore di zero."}
            )

        data["tare_kg"] = float(tare)
        data["net_kg"] = float(net)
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
    source = serializers.CharField(max_length=40)
    source_ref = serializers.CharField(max_length=120, required=False, allow_blank=True)
    occurred_at = serializers.DateTimeField()
    customer_code = serializers.CharField(max_length=32, required=False, allow_blank=True, allow_null=True)
    net_kg = serializers.FloatField()
    tare_kg = serializers.FloatField(required=False, allow_null=True)
    movement_type = serializers.IntegerField(required=False, default=1)
    raw = serializers.JSONField(required=False, default=dict)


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
            "scale_command",
            "only_stable",
            "duplicate_window_seconds",
            "updated_at",
        ]
