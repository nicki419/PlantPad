import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from .config import settings


def _cipher() -> Fernet:
    """Rotating PLANTPAD_JWT_SECRET invalidates stored OAuth tokens."""
    digest = hashlib.sha256((settings.jwt_secret or 'plantpad-dev').encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_token(value: str) -> str:
    return _cipher().encrypt(value.encode()).decode('ascii')


def decrypt_token(value: str | None) -> str | None:
    if not value:
        return None
    try:
        encoded = value.encode('ascii')
        # Reject noncanonical base64 instead of letting the decoder ignore changes.
        if base64.urlsafe_b64encode(base64.urlsafe_b64decode(encoded)) != encoded:
            return None
        return _cipher().decrypt(encoded).decode()
    except (InvalidToken, ValueError):
        return None
