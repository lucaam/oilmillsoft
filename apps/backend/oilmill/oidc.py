import re

from django.conf import settings
from django.contrib.auth import get_user_model

from .models import UserProfile

User = get_user_model()


def _normalize_group_name(group_name):
    if group_name is None:
        return ""
    return re.sub(r"[^a-z0-9]+", "", str(group_name).strip().lower())


def _extract_groups(value):
    if isinstance(value, str):
        return [g.strip() for g in re.split(r"[;,\s]+", value) if g.strip()]
    if isinstance(value, (list, tuple, set)):
        return [str(g).strip() for g in value if g is not None]
    return []


def _build_role_map():
    mapping = getattr(settings, "OIDC_ROLE_MAP", {}) or {}
    normalized = {}
    for role, group_names in mapping.items():
        if isinstance(group_names, str):
            group_names = [group_names]
        normalized[role] = {_normalize_group_name(name) for name in group_names if name}
    return normalized


def _map_groups_to_role(groups):
    normalized_groups = {_normalize_group_name(group) for group in groups}
    role_map = _build_role_map()

    ordered_roles = [
        UserProfile.ROLE_SUPERUSER,
        UserProfile.ROLE_ADMIN,
        UserProfile.ROLE_OFFICE,
        UserProfile.ROLE_TABLET,
        UserProfile.ROLE_FORKLIFT,
        UserProfile.ROLE_VIEWER,
    ]

    for role in ordered_roles:
        allowed_groups = role_map.get(role, set())
        if any(group in allowed_groups for group in normalized_groups):
            return role

    return UserProfile.ROLE_VIEWER
