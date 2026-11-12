from celery import shared_task

from .audit_retention import purge_expired_audit_events
from .services.audit import record as record_audit
from .services.notices import send_notification_task  # noqa: F401 (registered for the worker: F8)


@shared_task
def purge_audit_events() -> int:
    """Daily retention purge (scheduled in CELERY_BEAT_SCHEDULE)."""
    return purge_expired_audit_events()


@shared_task
def clear_expired_sessions() -> None:
    """Daily: drop expired login sessions (database session backend keeps them otherwise)."""
    from django.core.management import call_command

    call_command("clearsessions")


@shared_task
def process_sian_outbox(record_id: int) -> None:
    record_audit("sian.outbox.stub", {"record_id": record_id, "status": "queued"}, actor=None)


@shared_task
def sync_oidc_groups() -> dict:
    """Fetch group membership from configured sync endpoint and update UserProfile roles.

    The sync endpoint is expected to accept POST JSON {"sub": "<subject>"}
    and return JSON {"groups": ["group1", "group2"]}.
    The endpoint should be protected; its token is stored in AppConfiguration.oidc_sync_auth_token.
    """
    import requests
    from django.conf import settings
    from django.contrib.auth import get_user_model

    from .models import AppConfiguration, UserProfile

    if not getattr(settings, "OIDC_ENABLED", False):
        return {"status": "disabled"}

    User = get_user_model()
    config = AppConfiguration.get_current()
    if not config.oidc_sync_endpoint or not config.oidc_sync_auth_token:
        return {"status": "skipped", "reason": "no sync endpoint configured"}

    updated = 0
    errors = []
    users = User.objects.filter(username__startswith='oidc-')
    for u in users:
        try:
            # extract sub from username: oidc-<provider>-<sub>
            parts = u.username.split('-')
            sub = '-'.join(parts[2:]) if len(parts) >= 3 else u.username
            resp = requests.post(
                config.oidc_sync_endpoint,
                json={"sub": sub},
                headers={"Authorization": f"Bearer {config.oidc_sync_auth_token}", "Accept": "application/json"},
                timeout=10,
            )
            resp.raise_for_status()
            data = resp.json()
            groups = data.get('groups', []) or []
            # map groups to role
            role = None
            role_map = config.get_role_map()
            normalized = {g.strip().lower() for g in groups if isinstance(g, str)}
            for candidate_role, candidate_groups in role_map.items():
                cand_norm = {g.strip().lower() for g in (candidate_groups or [])}
                if normalized & cand_norm:
                    role = candidate_role
                    break
            if not role:
                role = UserProfile.ROLE_VIEWER

            profile, _ = UserProfile.objects.get_or_create(user=u)
            # Role sync only: never re-enable an account an administrator disabled.
            if profile.role != role:
                profile.role = role
                profile.save(update_fields=["role", "updated_at"])
                u.is_superuser = role == UserProfile.ROLE_SUPERUSER
                u.is_staff = role in {UserProfile.ROLE_SUPERUSER, UserProfile.ROLE_ADMIN}
                u.save(update_fields=["is_superuser", "is_staff"])
                updated += 1
        except Exception as exc:
            errors.append({"user": u.username, "error": str(exc)})

    record_audit("oidc.sync", {"updated": updated, "errors": errors}, actor=None)
    return {"status": "ok", "updated": updated, "errors_count": len(errors)}
