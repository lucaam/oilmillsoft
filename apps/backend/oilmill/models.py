from django.contrib.auth import get_user_model
from django.core.validators import RegexValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone


User = get_user_model()


tax_code_validator = RegexValidator(
    regex=r"^[A-Z0-9]{16}$",
    message="Tax code must be 16 alphanumeric characters.",
)

vat_number_validator = RegexValidator(
    regex=r"^[0-9]{11}$",
    message="VAT number must be 11 digits.",
)

province_validator = RegexValidator(
    regex=r"^[A-Z]{2,3}$",
    message="Province must contain 2-3 uppercase letters.",
)

country_validator = RegexValidator(
    regex=r"^[A-Z]{2}$",
    message="Country code must contain 2 uppercase letters.",
)


class Customer(models.Model):
    customer_number = models.CharField(max_length=32, unique=True)
    legacy_id = models.PositiveIntegerField(null=True, blank=True, unique=True)
    legacy_code = models.PositiveIntegerField(null=True, blank=True)
    full_name = models.CharField(max_length=200)
    tax_code = models.CharField(max_length=16, blank=True, validators=[tax_code_validator])
    vat_number = models.CharField(max_length=11, blank=True, validators=[vat_number_validator])
    phone = models.CharField(max_length=30, blank=True)
    mobile = models.CharField(max_length=30, blank=True)
    residence = models.CharField(max_length=50, blank=True)
    city = models.CharField(max_length=50, blank=True)
    province = models.CharField(max_length=3, blank=True, validators=[province_validator])
    comune_code = models.CharField(max_length=3, blank=True)
    country_code = models.CharField(max_length=2, default="IT", validators=[country_validator])
    birth_date = models.DateField(null=True, blank=True)
    customer_type = models.IntegerField(null=True, blank=True)
    customer_flag = models.IntegerField(null=True, blank=True)
    is_member = models.BooleanField(default=False)
    conferitore = models.CharField(max_length=1, blank=True)
    badge = models.CharField(max_length=255, blank=True)
    address = models.CharField(max_length=255, blank=True)
    email = models.EmailField(blank=True)
    extra = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.customer_number} - {self.full_name}"


class QueueTicket(models.Model):
    STATUS_REGISTERED = "registered"
    STATUS_ACCEPTED = "accepted"
    STATUS_QUEUED = "queued"
    STATUS_MILLING = "milling"
    STATUS_COMPLETED = "completed"
    STATUS_COLLECTED = "collected"

    STATUS_CHOICES = [
        (STATUS_REGISTERED, "Registered"),
        (STATUS_ACCEPTED, "Accepted"),
        (STATUS_QUEUED, "Queued"),
        (STATUS_MILLING, "Milling"),
        (STATUS_COMPLETED, "Completed"),
        (STATUS_COLLECTED, "Collected"),
    ]

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="queue_tickets")
    weighing = models.OneToOneField("Weighing", on_delete=models.SET_NULL, null=True, blank=True, related_name="queue_ticket")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_REGISTERED)
    queue_number = models.PositiveIntegerField()
    olives_kg = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["queue_number"]
        constraints = [
            models.UniqueConstraint(fields=["queue_number"], name="uq_queue_number")
        ]


class MillingBatch(models.Model):
    ticket = models.OneToOneField(QueueTicket, on_delete=models.PROTECT, related_name="batch")
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    oil_liters = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    notes = models.TextField(blank=True)


class StorageTank(models.Model):
    STATUS_AVAILABLE = "available"
    STATUS_IN_USE = "in_use"
    STATUS_MAINTENANCE = "maintenance"
    STATUS_FULL = "full"

    STATUS_CHOICES = [
        (STATUS_AVAILABLE, "Available"),
        (STATUS_IN_USE, "In Use"),
        (STATUS_MAINTENANCE, "Maintenance"),
        (STATUS_FULL, "Full"),
    ]

    code = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=120)
    capacity_liters = models.DecimalField(max_digits=10, decimal_places=2)
    material = models.CharField(max_length=80, blank=True)
    location = models.CharField(max_length=120, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_AVAILABLE)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"

    @property
    def current_liters(self):
        total = 0
        for movement in self.movements.all():
            if movement.movement_type == TankMovement.TYPE_LOAD:
                total += movement.liters
            elif movement.movement_type == TankMovement.TYPE_UNLOAD:
                total -= movement.liters
            else:
                total += movement.liters
        return total

    @property
    def fill_percentage(self):
        if not self.capacity_liters:
            return 0
        return (self.current_liters / self.capacity_liters) * 100


class TankMovement(models.Model):
    TYPE_LOAD = "load"
    TYPE_UNLOAD = "unload"
    TYPE_ADJUSTMENT = "adjustment"

    MOVEMENT_CHOICES = [
        (TYPE_LOAD, "Load"),
        (TYPE_UNLOAD, "Unload"),
        (TYPE_ADJUSTMENT, "Adjustment"),
    ]

    storage_tank = models.ForeignKey(StorageTank, on_delete=models.CASCADE, related_name="movements")
    milling_batch = models.ForeignKey(MillingBatch, on_delete=models.SET_NULL, null=True, blank=True, related_name="tank_movements")
    movement_type = models.CharField(max_length=20, choices=MOVEMENT_CHOICES)
    liters = models.DecimalField(max_digits=10, decimal_places=2)
    moved_at = models.DateTimeField(default=timezone.now)
    notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-moved_at"]

    def __str__(self) -> str:
        return f"{self.storage_tank.code} {self.movement_type} {self.liters}L"


class UserProfile(models.Model):
    ROLE_ADMIN = "admin"
    ROLE_OFFICE = "office"
    ROLE_TABLET = "tablet"
    ROLE_VIEWER = "viewer"

    ROLE_CHOICES = [
        (ROLE_ADMIN, "Administrator"),
        (ROLE_OFFICE, "Office Staff"),
        (ROLE_TABLET, "Tablet Operator"),
        (ROLE_VIEWER, "Viewer"),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default=ROLE_VIEWER)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["user__username"]

    def __str__(self) -> str:
        return f"{self.user.username} ({self.role})"

    def can_manage_customers(self) -> bool:
        return self.role in {self.ROLE_ADMIN, self.ROLE_OFFICE}

    def can_manage_queue(self) -> bool:
        return self.role in {self.ROLE_ADMIN, self.ROLE_TABLET}

    def can_view_all(self) -> bool:
        return self.role == self.ROLE_ADMIN


class AuditEvent(models.Model):
    event_type = models.CharField(max_length=64)
    payload = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]


class Weighing(models.Model):
    customer = models.ForeignKey(Customer, on_delete=models.SET_NULL, null=True, blank=True, related_name="weighings")
    source = models.CharField(max_length=40)
    source_ref = models.CharField(max_length=120, blank=True, default="")
    occurred_at = models.DateTimeField()
    net_kg = models.DecimalField(max_digits=10, decimal_places=3)
    tare_kg = models.DecimalField(max_digits=10, decimal_places=3, null=True, blank=True)
    movement_type = models.PositiveSmallIntegerField(default=1)
    raw = models.JSONField(default=dict)
    is_validated = models.BooleanField(default=False)
    validated_at = models.DateTimeField(null=True, blank=True)
    validated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="validated_weighings",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-occurred_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["source", "source_ref"],
                condition=~Q(source_ref=""),
                name="uq_weighing_source_ref_nonempty",
            )
        ]
