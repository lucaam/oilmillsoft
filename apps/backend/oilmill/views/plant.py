"""The integration of the plant, read only (devices, tags, samples of the PLC): only its policy section
is mounted for now (``admin-policy/plant/``). The backend never connects to a PLC."""

from django.urls import path

from .policy_sections import section_view

urlpatterns = [
    path("admin-policy/plant/", section_view("plant").as_view(), name="admin-policy-plant"),
]
