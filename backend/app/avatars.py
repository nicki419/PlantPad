"""Resolve display avatars from a custom URL or a Gravatar email hash.

Resolution is a pure function of the user's email and their stored custom
avatar URL. Nothing is persisted for the Gravatar fallback, so existing users
and newly created users follow the same path at read time.
"""

import hashlib
from collections.abc import Mapping
from sqlite3 import Row
from typing import Any
from urllib.parse import urlencode

from .config import settings

DEFAULT_GRAVATAR_BASE_URL = 'https://secure.gravatar.com/avatar/'
DEFAULT_GRAVATAR_DEFAULT_IMAGE = 'mp'


def normalize_email(email: str | None) -> str:
    """Gravatar hashes the trimmed, lowercased address."""
    return (email or '').strip().lower()


def gravatar_hash(email: str | None) -> str | None:
    """MD5 of the normalized email, or None when there is no usable address."""
    normalized = normalize_email(email)
    if not normalized:
        return None
    return hashlib.md5(normalized.encode('utf-8'), usedforsecurity=False).hexdigest()


def _base_url() -> str:
    base = (settings.gravatar_base_url or '').strip() or DEFAULT_GRAVATAR_BASE_URL
    return base if base.endswith('/') else f'{base}/'


def _default_image() -> str:
    return (settings.gravatar_default_image or '').strip() or DEFAULT_GRAVATAR_DEFAULT_IMAGE


def gravatar_url(email: str | None, size: int | None = None) -> str | None:
    """Gravatar URL for the normalized email, or None for a missing address."""
    digest = gravatar_hash(email)
    if digest is None:
        return None
    pixels = max(1, int(size if size is not None else settings.gravatar_size))
    query = urlencode({'d': _default_image(), 's': pixels})
    return f'{_base_url()}{digest}?{query}'


def custom_avatar(custom_url: str | None) -> str | None:
    stripped = (custom_url or '').strip()
    return stripped or None


def resolve_avatar_url(custom_url: str | None, email: str | None, size: int | None = None) -> str | None:
    """Custom avatar wins; otherwise use Gravatar for the user's email."""
    return custom_avatar(custom_url) or gravatar_url(email, size)


def avatar_response_fields(custom_url: str | None, email: str | None) -> dict[str, Any]:
    """Fields shared by every serialized user response."""
    custom = custom_avatar(custom_url)
    return {
        'avatar_url': custom or gravatar_url(email),
        'custom_avatar_url': custom,
        'has_custom_avatar': custom is not None,
    }


def user_response_fields(row: Row | Mapping[str, Any]) -> dict[str, Any]:
    """Resolve avatar fields for a users-table row (sqlite Row or dict)."""
    data = dict(row)
    custom = custom_avatar(data.get('avatar_url'))
    data.update(avatar_response_fields(custom, data.get('email')))
    return data
