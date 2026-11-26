"""The views of the AdminPolicy sections served by services.policy_sections (wave G, G0-3): not a
URL module. ``section_view(section)`` is the APIView of ``GET`` (STAFF) and ``PATCH`` (ADMINS)
``/api/v1/admin-policy/<section>/``, as the sections of waves E and F: the URL modules of the
packages mount it (views/quality.py ``quality``, views/pomace.py ``spreading``, views/einvoicing.py
``einvoicing``, views/haccp.py ``haccp``; views/byproducts.py keeps ``byproducts``). Wave H (H0-7):
views/purchases.py ``own_account``, views/cooperative.py ``cooperative``, views/booking.py
``booking``, views/labels.py ``labels``, views/retail.py ``retail``, views/plant.py ``plant``.

PATCH: only the section's fields, 400 ``invalid_policy`` with ``errors`` per field, audit
``policy.changed``; the answer is the section as GET gives it (decimals as text, dates ISO,
``updated_at``, ``updated_by_username``).
"""

from rest_framework.response import Response
from rest_framework.views import APIView

from ..permissions import ADMINS, STAFF, roles_required
from ..services import policy_sections


def section_view(section):
    """The APIView class of the section ``section``."""

    class PolicySectionView(APIView):
        permission_classes = [roles_required(*ADMINS, read=STAFF)]

        def get(self, request):
            return Response(policy_sections.payload(section))

        def patch(self, request):
            body = request.data if isinstance(request.data, dict) else None
            try:
                policy = policy_sections.update(section, body, actor=request.user)
            except policy_sections.PolicyError as exc:
                return Response(exc.as_dict(), status=exc.status)
            return Response(policy_sections.payload(section, policy))

    PolicySectionView.__name__ = f"PolicySectionView_{section}"
    PolicySectionView.__doc__ = f"GET (STAFF) and PATCH (ADMINS) of the AdminPolicy section ``{section}``."
    return PolicySectionView
