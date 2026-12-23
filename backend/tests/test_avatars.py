"""Regression tests for read-time Gravatar default avatar resolution.

These tests lock in that an existing account with no custom avatar URL gets a
Gravatar URL derived from its normalized email (MD5, lowercase, trimmed), while
custom avatars still win and blank/missing emails fall back to no image URL.
All assertions check constructed strings only; no network calls are made.
"""

from urllib.parse import parse_qs, urlsplit

import pytest

from app.avatars import (
    avatar_response_fields,
    gravatar_hash,
    gravatar_url,
    normalize_email,
    resolve_avatar_url,
    user_response_fields,
)
from app.config import settings
from app.database import get_db

EXISTING_EMAIL = 'existing.user@example.test'
EXISTING_HASH = '05290a47c9052ac07f292b8a2d71b27d'
GRAVATAR_BASE = 'https://secure.gravatar.com/avatar/'
DEFAULT_URL = f'{GRAVATAR_BASE}{EXISTING_HASH}?d=mp&s=128'


@pytest.fixture(autouse=True)
def pin_gravatar_settings(monkeypatch):
    """Keep expected URLs independent of host environment variables."""
    monkeypatch.setattr(settings, 'gravatar_base_url', GRAVATAR_BASE)
    monkeypatch.setattr(settings, 'gravatar_default_image', 'mp')
    monkeypatch.setattr(settings, 'gravatar_size', 128)


@pytest.mark.parametrize('custom_url', [None, '', '   '])
def test_existing_user_without_custom_avatar_gets_gravatar_url(custom_url):
    url = resolve_avatar_url(custom_url, EXISTING_EMAIL)
    assert url == DEFAULT_URL
    parts = urlsplit(url)
    assert parts.scheme == 'https'
    assert parts.netloc == 'secure.gravatar.com'
    assert parts.path == f'/avatar/{EXISTING_HASH}'
    assert parse_qs(parts.query) == {'d': ['mp'], 's': ['128']}
    assert EXISTING_EMAIL not in url


def test_gravatar_hash_matches_documented_vector():
    # Hash published in Gravatar's documentation for MyEmailAddress@example.com
    # (the trailing space on the address must be trimmed before hashing).
    assert gravatar_hash(' MyEmailAddress@example.com ') == '0bc83cb571cd1c50ba6f3e8a78ef1346'


@pytest.mark.parametrize('email', [
    '  Existing.User@Example.Test  ',
    '\tEXISTING.USER@EXAMPLE.TEST\n',
    'existing.user@example.test',
])
def test_mixed_case_and_whitespace_email_normalizes_to_clean_hash(email):
    assert normalize_email(email) == EXISTING_EMAIL
    assert gravatar_hash(email) == gravatar_hash(EXISTING_EMAIL) == EXISTING_HASH
    assert gravatar_url(email) == gravatar_url(EXISTING_EMAIL) == DEFAULT_URL
    assert resolve_avatar_url(None, email) == DEFAULT_URL


def test_custom_avatar_url_wins_over_gravatar():
    custom = 'https://cdn.example.test/avatars/custom.png'
    assert resolve_avatar_url(custom, EXISTING_EMAIL) == custom
    assert resolve_avatar_url(f'  {custom}  ', EXISTING_EMAIL) == custom
    fields = avatar_response_fields(custom, EXISTING_EMAIL)
    assert fields == {
        'avatar_url': custom,
        'custom_avatar_url': custom,
        'has_custom_avatar': True,
    }
    assert 'gravatar' not in fields['avatar_url']


@pytest.mark.parametrize('email', [None, '', '   ', '\t\n'])
def test_missing_or_blank_email_falls_back_without_error(email):
    assert gravatar_hash(email) is None
    assert gravatar_url(email) is None
    assert resolve_avatar_url(None, email) is None
    assert resolve_avatar_url('  ', email) is None
    assert avatar_response_fields(None, email) == {
        'avatar_url': None,
        'custom_avatar_url': None,
        'has_custom_avatar': False,
    }


def test_default_query_parameters_are_configured_size_and_default_image():
    url = gravatar_url(EXISTING_EMAIL)
    assert parse_qs(urlsplit(url).query) == {'d': ['mp'], 's': ['128']}


def test_gravatar_url_honors_configured_endpoint_default_image_and_size(monkeypatch):
    monkeypatch.setattr(settings, 'gravatar_base_url', 'https://gravatar.example.test/avatar')
    monkeypatch.setattr(settings, 'gravatar_default_image', 'identicon')
    monkeypatch.setattr(settings, 'gravatar_size', 96)
    url = gravatar_url(EXISTING_EMAIL)
    assert url == f'https://gravatar.example.test/avatar/{EXISTING_HASH}?d=identicon&s=96'
    assert parse_qs(urlsplit(url).query) == {'d': ['identicon'], 's': ['96']}


def test_explicit_size_overrides_configured_default():
    url = gravatar_url(EXISTING_EMAIL, size=64)
    assert parse_qs(urlsplit(url).query) == {'d': ['mp'], 's': ['64']}


def test_user_response_fields_resolve_existing_row_without_custom_avatar():
    fields = user_response_fields({
        'id': 7,
        'email': '  Existing.User@Example.Test ',
        'avatar_url': None,
    })
    assert fields['avatar_url'] == DEFAULT_URL
    assert fields['custom_avatar_url'] is None
    assert fields['has_custom_avatar'] is False


def test_user_response_fields_keep_stored_custom_avatar():
    custom = 'https://cdn.example.test/avatars/existing.png'
    fields = user_response_fields({
        'id': 8,
        'email': EXISTING_EMAIL,
        'avatar_url': f'  {custom}  ',
    })
    assert fields['avatar_url'] == custom
    assert fields['custom_avatar_url'] == custom
    assert fields['has_custom_avatar'] is True


def test_profile_payload_for_existing_user_without_avatar_returns_gravatar(
    existing_user_without_avatar, anonymous_client,
):
    account = existing_user_without_avatar
    login = anonymous_client.post(
        '/api/auth/login',
        json={'email': account['email'], 'password': account['password']},
    )
    assert login.status_code == 200, login.text
    login_body = login.json()
    assert login_body['avatar_url'] == DEFAULT_URL
    assert login_body['custom_avatar_url'] is None
    assert login_body['has_custom_avatar'] is False

    me = anonymous_client.get('/api/auth/me')
    assert me.status_code == 200, me.text
    profile = me.json()
    assert profile['avatar_url'] == DEFAULT_URL
    assert profile['custom_avatar_url'] is None
    assert profile['has_custom_avatar'] is False

    session = anonymous_client.get('/api/auth/session')
    assert session.status_code == 200, session.text
    assert session.json()['user']['avatar_url'] == DEFAULT_URL


def test_profile_payload_for_existing_user_with_custom_avatar_keeps_custom_url(
    existing_user_without_avatar, anonymous_client,
):
    account = existing_user_without_avatar
    custom = 'https://cdn.example.test/avatars/existing.png'
    with get_db() as conn:
        conn.execute('UPDATE users SET avatar_url = ? WHERE id = ?', (custom, account['id']))

    login = anonymous_client.post(
        '/api/auth/login',
        json={'email': account['email'], 'password': account['password']},
    )
    assert login.status_code == 200, login.text
    assert login.json()['avatar_url'] == custom
    assert login.json()['custom_avatar_url'] == custom
    assert login.json()['has_custom_avatar'] is True

    me = anonymous_client.get('/api/auth/me')
    assert me.status_code == 200, me.text
    profile = me.json()
    assert profile['avatar_url'] == custom
    assert profile['custom_avatar_url'] == custom
    assert profile['has_custom_avatar'] is True
