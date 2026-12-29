"""``section_view(section)``: the APIView of GET (STAFF) and PATCH (ADMINS) of
``/api/v1/admin-policy/<section>/`` on services.policy_sections, mounted by the URL modules of the
packages. Not a URL module."""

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
            policy = policy_sections.update(section, body, actor=request.user)
            return Response(policy_sections.payload(section, policy))

    PolicySectionView.__name__ = f"PolicySectionView_{section}"
    PolicySectionView.__doc__ = f"GET (STAFF) and PATCH (ADMINS) of the AdminPolicy section ``{section}``."
    return PolicySectionView
