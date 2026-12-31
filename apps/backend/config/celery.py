import os

from celery import Celery
from celery.signals import heartbeat_sent

from oilmill.worker_liveness import mark_alive

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("oilmill")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()

# The worker's liveness file (oilmill/worker_liveness.py). Connected at import, before the
# worker's consumer starts: Celery's heartbeat only sends the signal when it had receivers then.
heartbeat_sent.connect(mark_alive, weak=False, dispatch_uid="oilmill.worker_liveness")
