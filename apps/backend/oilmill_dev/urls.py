# Relative to /api/v1/; included by config/urls.py only when this app is installed.
from django.urls import path

from .views import debug_booking_code, debug_reset_production_clean, debug_seed_test_data

urlpatterns = [
    path("debug/reset-production-clean/", debug_reset_production_clean, name="debug-reset-production-clean"),
    path("debug/seed-test-data/", debug_seed_test_data, name="debug-seed-test-data"),
    # wave H (WH-B): the E2E reads a booking's verification code here (no SMS provider in the stack)
    path("debug/booking-code/", debug_booking_code, name="debug-booking-code"),
]
