from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from oilmill.customer_quality import customer_quality_issues
from oilmill.device_auth import issue_device_token
from oilmill.models import Customer, MillingBatch, QueueTicket, UserProfile, Weighing

User = get_user_model()


def _list_payload(data):
    if isinstance(data, list):
        return data
    return data.get("results", []) if isinstance(data, dict) else []


class RefactFlowTests(APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="admin_test", password="pass12345")
        profile, _ = UserProfile.objects.get_or_create(user=self.user, defaults={"role": UserProfile.ROLE_ADMIN, "is_active": True})
        profile.role = UserProfile.ROLE_ADMIN
        profile.is_active = True
        profile.save(update_fields=["role", "is_active", "updated_at"])
        self.client.force_authenticate(user=self.user)

        self.customer_a = Customer.objects.create(
            customer_number="1001",
            first_name="Mario",
            last_name="Rossi",
            full_name="Mario Rossi",
            tax_code="RSSMRA80A01H501U",
            mobile="+393331112233",
            email="mario@example.com",
            street_type="Via",
            street_name="Roma",
            street_number="1",
            city="Roma",
            province="RM",
            country_code="IT",
        )
        self.customer_b = Customer.objects.create(
            customer_number="1002",
            first_name="Luigi",
            last_name="Bianchi",
            full_name="Luigi Bianchi",
            tax_code="BNCLGU80A01H501U",
            mobile="+393334445556",
            email="luigi@example.com",
            street_type="Via",
            street_name="Milano",
            street_number="2",
            city="Milano",
            province="MI",
            country_code="IT",
        )

    def test_queue_cannot_be_collected_before_completed(self):
        ticket = QueueTicket.objects.create(
            customer=self.customer_a,
            queue_number=1,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=10,
        )

        url = f"/api/v1/queue-tickets/{ticket.id}/set-status/"
        invalid = self.client.post(url, {"status": QueueTicket.STATUS_COLLECTED}, format="json")
        self.assertEqual(invalid.status_code, 409)  # transition not allowed from this state

        to_milling = self.client.post(url, {"status": QueueTicket.STATUS_MILLING}, format="json")
        self.assertEqual(to_milling.status_code, 200)

        from_milling_to_collected = self.client.post(url, {"status": QueueTicket.STATUS_COLLECTED}, format="json")
        self.assertEqual(from_milling_to_collected.status_code, 409)

        to_completed = self.client.post(url, {"status": QueueTicket.STATUS_COMPLETED}, format="json")
        self.assertEqual(to_completed.status_code, 200)

        to_collected = self.client.post(url, {"status": QueueTicket.STATUS_COLLECTED}, format="json")
        self.assertEqual(to_collected.status_code, 200)

    def test_completion_with_liters_calculates_yield(self):
        ticket = QueueTicket.objects.create(
            customer=self.customer_a,
            queue_number=2,
            status=QueueTicket.STATUS_QUEUED,
            olives_kg=100,
        )
        url = f"/api/v1/queue-tickets/{ticket.id}/set-status/"

        self.assertEqual(
            self.client.post(url, {"status": QueueTicket.STATUS_MILLING}, format="json").status_code,
            200,
        )
        response = self.client.post(
            url,
            {"status": QueueTicket.STATUS_COMPLETED, "oil_liters": "15.50"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        batch = MillingBatch.objects.get(ticket=ticket)
        self.assertEqual(batch.oil_liters, Decimal("15.50"))
        self.assertEqual(batch.oil_yield_l_per_kg, Decimal("0.155"))

    def test_weighing_manual_without_customer_is_rejected(self):
        payload = {
            "source": "manual",
            "occurred_at": "2026-07-22T10:00:00Z",
            "net_kg": 100,
            "tare_kg": 5,
            "movement_type": 1,
            "raw": {},
        }
        response = self.client.post("/api/v1/weighings/", payload, format="json")
        self.assertEqual(response.status_code, 400)

    def test_customer_change_allowed_only_before_validation(self):
        weighing = Weighing.objects.create(
            customer=self.customer_a,
            source="manual",
            source_ref="manual-change-test",
            occurred_at=timezone.now(),
            net_kg=100,
            tare_kg=5,
            movement_type=1,
            raw={},
            is_validated=False,
        )
        weighing_id = weighing.id

        pre_validate_patch = self.client.patch(
            f"/api/v1/weighings/{weighing_id}/",
            {"customer_id": self.customer_b.id},
            format="json",
        )
        self.assertEqual(pre_validate_patch.status_code, 200)

        validated = self.client.post(f"/api/v1/weighings/{weighing_id}/validate/", {}, format="json")
        self.assertEqual(validated.status_code, 200)

        post_validate_patch = self.client.patch(
            f"/api/v1/weighings/{weighing_id}/",
            {"customer_id": self.customer_a.id},
            format="json",
        )
        self.assertEqual(post_validate_patch.status_code, 400)

    def test_scale_weighing_without_customer_can_be_assigned(self):
        # scale_device records come from the scale reader itself (device token), never a session
        issue_device_token("scale", "scale-key-0123456789abcdefghij", allowed_sources=["scale_device"], scopes=["ingest"])
        device = APIClient(HTTP_AUTHORIZATION="Device scale-key-0123456789abcdefghij")
        ingest = device.post(
            "/api/v1/weighings/ingest/",
            {
                "records": [
                    {
                        "source": "scale_device",
                        "source_ref": "abc-123",
                        "occurred_at": "2026-07-22T12:00:00Z",
                        "net_kg": 50.0,
                        "movement_type": 1,
                        "raw": {"note": "no customer"},
                    }
                ]
            },
            format="json",
        )
        self.assertEqual(ingest.status_code, 201)

        weighing = Weighing.objects.get(source="scale_device", source_ref="abc-123")
        self.assertIsNone(weighing.customer)

        assign = self.client.post(
            f"/api/v1/weighings/{weighing.id}/assign-customer/",
            {"customer_id": self.customer_a.id},
            format="json",
        )
        self.assertEqual(assign.status_code, 200)

        weighing.refresh_from_db()
        self.assertEqual(weighing.customer_id, self.customer_a.id)

        validate = self.client.post(f"/api/v1/weighings/{weighing.id}/validate/", {}, format="json")
        self.assertEqual(validate.status_code, 200)

    def test_customer_quality_filters(self):
        bad_customer = Customer.objects.create(
            customer_number="2001",
            first_name="",
            last_name="",
            full_name="",
            tax_code="",
            vat_number="",
            mobile="",
            email="",
            street_type="Via",
            street_name="Test",
            street_number="3",
            city="Roma",
            province="RM",
            country_code="IT",
        )

        missing_mobile = self.client.get("/api/v1/customers/?quick_filter=missing_mobile")
        self.assertEqual(missing_mobile.status_code, 200)
        mobile_rows = _list_payload(missing_mobile.json())
        mobile_ids = {row["id"] for row in mobile_rows}
        self.assertIn(bad_customer.id, mobile_ids)
        self.assertNotIn(self.customer_a.id, mobile_ids)

        needs_correction = self.client.get("/api/v1/customers/?needs_correction=true")
        self.assertEqual(needs_correction.status_code, 200)
        correction_rows = _list_payload(needs_correction.json())
        correction_ids = {row["id"] for row in correction_rows}
        self.assertIn(bad_customer.id, correction_ids)

    def test_customer_quality_detects_checksums_and_name_mismatch(self):
        invalid = Customer.objects.create(
            customer_number="2002",
            first_name="Mario",
            last_name="Rossi",
            full_name="Mario Rossi",
            tax_code="RSSMRA80A01H501A",
            vat_number="12345678901",
            mobile="3331234567",
            email="mario@example.com",
        )
        issues = customer_quality_issues(invalid)
        self.assertIn("invalid_tax_code", issues)
        self.assertIn("invalid_vat_number", issues)

        mismatch = Customer.objects.create(
            customer_number="2003",
            first_name="Luigi",
            last_name="Bianchi",
            full_name="Luigi Bianchi",
            tax_code="RSSMRA80A01H501U",
            mobile="3331234567",
            email="luigi@example.com",
        )
        self.assertIn("name_surname_mismatch", customer_quality_issues(mismatch))

    def test_protected_operational_endpoints_require_roles(self):
        self.client.force_authenticate(user=None)
        self.assertEqual(self.client.get("/api/v1/operations/insights/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/storage-tanks/").status_code, 403)

        self.client.force_authenticate(user=self.user)
        profile = self.user.profile
        profile.role = UserProfile.ROLE_VIEWER
        profile.save(update_fields=["role", "updated_at"])
        self.assertEqual(self.client.get("/api/v1/operations/insights/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/storage-tanks/").status_code, 403)
