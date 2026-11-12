"""Development only: create (or update) the staff account the simulators log in with.

Run by the one-shot ``sim-account`` service of dev/simulators/compose.yml, inside the backend
image and once the backend is healthy (migrations applied). The account has the ``office``
role: customers, weighings, queue and millings, no administration.

Password: SIM_PASSWORD when set; otherwise a random one, generated at the first start and kept
in SIM_PASSWORD_FILE (the ``sim_account`` volume, mounted read-only into the simulators). There
is no default password: the development backend is published on the LAN and its database may
hold real customers. The password is reset at every start, so the account always matches.

Creating it on an empty installation skips the first-run setup: the login page offers to
create the first superuser only while no person has an account (oilmill.services.accounts).

No backend change: it uses oilmill.seeding.ensure_user, as manage.py ensure_superuser does.
"""

import os
import secrets
import sys
from pathlib import Path

# The names the account is created with: they mark it as the simulators' own, the only account
# this script ever changes.
FIRST_NAME, LAST_NAME = "Simulatore", "Sviluppo"


def _password() -> tuple[str, bool]:
    """(password, generated now)."""
    password = os.getenv("SIM_PASSWORD", "").strip()
    if password:
        return password, False
    path = Path(os.getenv("SIM_PASSWORD_FILE", "/run/oilmill-sim/password"))
    if path.exists() and path.read_text().strip():
        return path.read_text().strip(), False
    password = secrets.token_urlsafe(24)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(password + "\n")
    path.chmod(0o644)  # read by the simulators' non-root user; the volume is theirs only
    return password, True


def main() -> int:
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    import django

    django.setup()
    from django.conf import settings

    if not settings.DEBUG:
        print("sim-account: OILMILL_DEBUG is off, refusing to create a development account", file=sys.stderr)
        return 2

    from django.contrib.auth import get_user_model
    from oilmill.models import UserProfile
    from oilmill.seeding import ensure_user
    from oilmill.services.accounts import people

    username = os.getenv("SIM_USERNAME", "simulatore").strip()
    if not username:
        print("sim-account: SIM_USERNAME is empty", file=sys.stderr)
        return 2
    existing = get_user_model().objects.filter(username=username).first()
    if existing is not None and (existing.first_name, existing.last_name) != (FIRST_NAME, LAST_NAME):
        # e.g. SIM_USERNAME=admin: never demote a real account to office or reset its password
        print(f"sim-account: '{username}' is an existing account not created by the simulators; "
              "choose another SIM_USERNAME", file=sys.stderr)
        return 2
    password, generated = _password()
    first_person = not people().exists()
    ensure_user(username, UserProfile.ROLE_OFFICE, password, email=f"{username}@example.com", reset_password=True,
                first_name=FIRST_NAME, last_name=LAST_NAME)
    source = "generated now" if generated else ("SIM_PASSWORD" if os.getenv("SIM_PASSWORD", "").strip() else "SIM_PASSWORD_FILE")
    print(f"sim-account: account '{username}' (role office) ready, password from {source}", flush=True)
    if first_person:
        print("sim-account: first account of this installation: the login page no longer offers the first-run "
              "setup; create your superuser with: docker compose exec backend python manage.py createsuperuser",
              flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
