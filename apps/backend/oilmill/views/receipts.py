"""F4, delivery receipt with QR and PIN (WP-RIC): GET/POST /weighings/{id}/receipt/.

Included by config/urls.py under /api/v1/ before the router: paths here are relative to it.
Permissions are declarative (oilmill.permissions): INTAKE (forklift and office staff).

- ``POST`` ``{format: a4|t80|t58, copy: customer|mill, lang: it|en}`` (defaults t80, customer,
  it): the PDF, with ``X-Receipt-Number``, ``X-Receipt-Campaign``, ``X-Public-Token`` and, for
  the customer copy only, ``X-Receipt-Pin`` (the new PIN, in clear this once); always
  ``Cache-Control: no-store``. 409 ``customer_required`` without a customer, 400
  ``invalid_format``/``invalid_copy``/``invalid_lang``.
  Not idempotent on purpose (no ``@idempotent``): a replayed response would have to store the
  PIN, and a second print is a reprint anyway (a new PIN).
- ``GET``: ``{number, campaign, print_count, last_printed_at, pin_issued_at}`` (nulls and 0
  before the first print).
"""

from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.urls import path
from rest_framework.response import Response
from rest_framework.views import APIView

from ..models import Weighing
from ..permissions import INTAKE, roles_required
from ..services import receipts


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
            return Response({"detail": "Pesata non trovata.", "code": "not_found"}, status=404)
        except receipts.ReceiptError as error:
            return Response({"detail": error.detail, "code": error.code}, status=error.status)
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
