"""Delivery receipt of a weighing: ``POST weighings/{id}/receipt/`` prints it (the PDF, with
``X-Receipt-Number``, ``X-Receipt-Campaign``, ``X-Public-Token`` and, for the customer copy only,
``X-Receipt-Pin`` in clear this once; always ``Cache-Control: no-store``), ``GET`` reads its state.
Not idempotent on purpose: a replayed response would have to store the PIN, and a second print is a
reprint anyway (a new PIN).
"""

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import path
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import Weighing
from ..permissions import INTAKE, roles_required
from ..services import receipts
from .common import error_response


class WeighingReceiptView(APIView):
    permission_classes = [roles_required(*INTAKE)]

    def get(self, request, pk):
        weighing = get_object_or_404(Weighing, pk=pk)
        response = Response(receipts.receipt_status(weighing))
        response["Cache-Control"] = "no-store"
        return response

    def post(self, request, pk):
        data = request.data if isinstance(request.data, dict) else {}
        options = {
            "fmt": str(data.get("format") or "t80"),
            "copy": str(data.get("copy") or "customer"),
            "lang": str(data.get("lang") or "it"),
        }
        try:
            printed = receipts.print_receipt(pk, actor=request.user, **options)
        except Weighing.DoesNotExist:
            return error_response("Pesata non trovata.", code="not_found", http_status=404)
        receipt = printed.receipt
        response = HttpResponse(printed.pdf, content_type="application/pdf")
        filename = f"ricevuta-{receipt.campaign.label.replace('/', '-')}-{receipt.number}.pdf"
        response["Content-Disposition"] = f'inline; filename="{filename}"'
        response["Cache-Control"] = "no-store"
        response["X-Receipt-Number"] = str(receipt.number)
        response["X-Receipt-Campaign"] = receipt.campaign.label
        response["X-Public-Token"] = printed.token
        if printed.pin:
            response["X-Receipt-Pin"] = printed.pin
        return response


urlpatterns = [
    path("weighings/<int:pk>/receipt/", WeighingReceiptView.as_view(), name="weighing-receipt"),
]
