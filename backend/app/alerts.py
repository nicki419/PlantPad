"""Fire-and-forget operator alerts over the signal-cli JSON-RPC daemon.

Alert failures never propagate to request handlers.
"""

import logging
import time
from datetime import datetime, timezone
from itertools import count
from threading import Lock, Thread

import httpx

from .config import settings

log = logging.getLogger(__name__)

ALERT_DETAILS: dict[str, str] = {
    'microsoft_not_configured': 'Microsoft sign-in is not configured (client id/secret missing)',
    'ms_token_exchange_failed': 'Microsoft token exchange failed',
    'microsoft_unreachable': 'Microsoft token endpoint unreachable',
    'microsoft_invalid_state': 'OAuth state or PKCE verifier rejected',
    'microsoft_invalid_id_token': 'Microsoft ID token failed verification',
    'microsoft_internal_error': 'Unhandled error in the Microsoft callback',
    'microsoft_missing_session_secret': 'Session signing secret missing',
}

_transport: httpx.BaseTransport | None = None
_last_alert: dict[str, float] = {}
_in_flight: set[str] = set()
_lock = Lock()
_rpc_ids = count(1)


def reset_for_tests() -> None:
    with _lock:
        _last_alert.clear()
        _in_flight.clear()


def _claim(reason: str) -> bool:
    with _lock:
        now = time.monotonic()
        last = _last_alert.get(reason)
        if reason not in _in_flight and (last is None or now - last >= settings.signal_alert_window_seconds):
            _in_flight.add(reason)
            _last_alert[reason] = now
            return True
    log.info('Signal alert suppressed while in flight or within de-duplication window: %s', reason)
    return False


def _release(reason: str, *, delivered: bool = False) -> None:
    with _lock:
        _in_flight.discard(reason)
        if not delivered:
            _last_alert.pop(reason, None)


def build_message(reason: str, *, detail: str, environment: str, timestamp: str) -> str:
    return (f'PlantPad sign-in blocked\nwhat: {detail}\nreason: {reason}\n'
            f'environment: {environment}\ntime: {timestamp}')


def _deliver(reason: str, base: str, account: str, recipients: list[str], message: str) -> bool:
    try:
        with _lock:
            rpc_id = str(next(_rpc_ids))
        with httpx.Client(timeout=settings.signal_timeout_seconds, transport=_transport) as client:
            response = client.post(f'{base.rstrip("/")}/api/v1/rpc', json={
                'jsonrpc': '2.0', 'id': rpc_id, 'method': 'send',
                'params': {'account': account, 'recipients': recipients, 'message': message},
            })
        if not response.is_success:
            log.error('Signal alert delivery failed (HTTP %d)', response.status_code)
            return False
        body = response.json()
        if not isinstance(body, dict) or 'error' in body:
            log.error('Signal alert delivery failed (invalid or error JSON-RPC response)')
            return False
        result = body.get('result')
        timestamp = result.get('timestamp') if isinstance(result, dict) else None
        if type(timestamp) is int:
            log.info('Signal alert delivered: %s (RPC timestamp: %d)', reason, timestamp)
        else:
            log.info('Signal alert delivered: %s', reason)
        return True
    except Exception:
        # Transport exceptions and response bodies may contain private data.
        log.error('Signal alert delivery failed (transport or response decoding error)')
        return False


def _run(reason: str, base: str, account: str, recipients: list[str], message: str) -> bool:
    delivered = False
    try:
        delivered = _deliver(reason, base, account, recipients, message)
        return delivered
    finally:
        _release(reason, delivered=delivered)


def notify_signin_unavailable(reason: str, *, detail: str | None = None, blocking: bool = False) -> bool:
    """Send inline or queue a daemon thread; return False if skipped or failed."""
    try:
        base = (settings.signal_api_url or '').strip()
        account = (settings.signal_account or '').strip()
        recipients = [part for item in (settings.signal_recipients or '').split(',') if (part := item.strip())]
        missing = [name for name, value in (
            ('signal_api_url', base), ('signal_account', account), ('signal_recipients', recipients),
        ) if not value]
        if missing:
            log.error('Signal alert configuration incomplete; missing: %s', ', '.join(missing))
            return False
        message = build_message(
            reason, detail=ALERT_DETAILS.get(reason, reason) if detail is None else detail,
            environment=settings.environment, timestamp=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        )
        if not _claim(reason):
            return False
        args = (reason, base, account, recipients, message)
        if blocking:
            return _run(*args)
        try:
            Thread(target=_run, args=args, daemon=True).start()
        except Exception:
            _release(reason)
            raise
        return True
    except Exception:
        log.exception('Could not dispatch Signal alert', exc_info=False)
        return False
