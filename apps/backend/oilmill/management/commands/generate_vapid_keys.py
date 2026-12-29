"""Print a new VAPID key pair for web push, as the two lines of the .env file."""

import base64

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.core.management.base import BaseCommand


def _base64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


class Command(BaseCommand):
    help = (
        "Print OILMILL_VAPID_PUBLIC_KEY (the uncompressed P-256 point) and OILMILL_VAPID_PRIVATE_KEY "
        "(the raw 32-byte key, as pywebpush reads it), both base64url."
    )

    def handle(self, *args, **options):
        key = ec.generate_private_key(ec.SECP256R1())
        public = key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        private = key.private_numbers().private_value.to_bytes(32, "big")
        self.stdout.write(f"OILMILL_VAPID_PUBLIC_KEY={_base64url(public)}")
        self.stdout.write(f"OILMILL_VAPID_PRIVATE_KEY={_base64url(private)}")
        self.stderr.write("Keep the private key secret. New keys void every push subscription: the devices subscribe again.")
