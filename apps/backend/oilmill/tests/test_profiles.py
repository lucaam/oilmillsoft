import pytest
from django.contrib.auth import get_user_model

from oilmill.models import UserProfile
from oilmill.services.profiles import _get_or_create_profile

pytestmark = pytest.mark.django_db

User = get_user_model()


def _without_profile(username, **fields):
    user = User.objects.create_user(username=username, password="Password123!", **fields)
    UserProfile.objects.filter(user=user).delete()
    return User.objects.get(pk=user.pk)


@pytest.mark.parametrize("superuser, role, auto_close", [(False, UserProfile.ROLE_VIEWER, True),
                                                         (True, UserProfile.ROLE_SUPERUSER, False)])
def test_a_profile_made_on_first_use_is_the_one_the_signal_makes(superuser, role, auto_close):
    from_signal = User.objects.create_user(username="signal", password="Password123!", is_superuser=superuser).profile
    made = _get_or_create_profile(_without_profile("first-use", is_superuser=superuser))
    made.refresh_from_db()
    assert (made.role, made.get_auto_close_fullscreen_views(), made.is_active) == (role, auto_close, True)
    assert (from_signal.role, from_signal.get_auto_close_fullscreen_views(), from_signal.is_active) == (role, auto_close, True)
    assert made.notification_preferences == from_signal.notification_preferences



def test_a_profile_made_on_first_use_takes_the_auto_close_of_its_new_role_like_the_signals():
    from_signal = User.objects.create_user(username="signal", password="Password123!").profile
    made = _get_or_create_profile(_without_profile("first-use"))
    for profile in (from_signal, made):
        profile.role = UserProfile.ROLE_OFFICE
        profile.save(update_fields=["role", "updated_at"])
        profile.refresh_from_db()
    assert from_signal.get_auto_close_fullscreen_views() is False
    assert made.get_auto_close_fullscreen_views() is False
