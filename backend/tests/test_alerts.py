import json
import logging
import re

import httpx
import pytest

from app.config import settings


@pytest.fixture
def signal(monkeypatch):
    from app import alerts

    alerts.reset_for_tests()
    monkeypatch.setattr(settings, 'signal_api_url', 'http://signal.test:8081/')
    monkeypatch.setattr(settings, 'signal_account', '+12025550100')
    monkeypatch.setattr(settings, 'signal_recipients', ' +12025550101, , group.test , ')
    monkeypatch.setattr(settings, 'environment', 'test')
    monkeypatch.setattr(settings, 'signal_alert_window_seconds', 300)
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(200, json={'result': {}})

    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    yield alerts, requests
    alerts.reset_for_tests()


def test_send_signin_alert(signal):
    alerts, requests = signal
    assert alerts.notify_signin_unavailable('ms_token_exchange_failed', blocking=True)
    request, = requests
    assert request.method == 'POST'
    assert str(request.url) == 'http://signal.test:8081/api/v1/rpc'
    body = json.loads(request.content)
    assert body['jsonrpc'] == '2.0'
    assert body['method'] == 'send'
    assert body['params']['account'] == '+12025550100'
    assert body['params']['recipients'] == ['+12025550101', 'group.test']
    message = body['params']['message']
    assert re.fullmatch(
        'PlantPad sign-in blocked\n'
        'what: Microsoft token exchange failed\n'
        'reason: ms_token_exchange_failed\n'
        'environment: test\n'
        r'time: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', message,
    )
    assert '@' not in message


def test_build_message(signal):
    alerts, _ = signal
    assert alerts.build_message('example_reason', detail='Something failed', environment='production',
                                timestamp='2026-01-02T03:04:05Z') == (
        'PlantPad sign-in blocked\nwhat: Something failed\nreason: example_reason\n'
        'environment: production\ntime: 2026-01-02T03:04:05Z'
    )


def test_deduplication_is_per_reason_and_expires(signal, monkeypatch, caplog):
    alerts, requests = signal
    reason = 'ms_token_exchange_failed'
    with caplog.at_level(logging.INFO, logger='app.alerts'):
        assert alerts.notify_signin_unavailable(reason, blocking=True)
        assert not alerts.notify_signin_unavailable(reason, blocking=True)
    assert any(reason in record.message and record.levelno == logging.INFO for record in caplog.records)
    assert len(requests) == 1
    assert alerts.notify_signin_unavailable('microsoft_invalid_state', blocking=True)
    assert len(requests) == 2
    monkeypatch.setattr(settings, 'signal_alert_window_seconds', 0)
    assert alerts.notify_signin_unavailable(reason, blocking=True)
    assert len(requests) == 3
    ids = [int(json.loads(request.content)['id']) for request in requests]
    assert ids == list(range(ids[0], ids[0] + 3))


@pytest.mark.parametrize(('field', 'value'), [
    ('signal_api_url', None), ('signal_account', None),
    ('signal_recipients', None), ('signal_recipients', ' , , '),
])
def test_missing_signal_configuration_does_not_send(signal, monkeypatch, caplog, field, value):
    alerts, requests = signal
    monkeypatch.setattr(settings, field, value)
    assert not alerts.notify_signin_unavailable('microsoft_invalid_state', blocking=True)
    assert requests == []
    assert any(field in record.message and record.levelno == logging.ERROR for record in caplog.records)


@pytest.mark.parametrize('failure', ['connection', 'status', 'rpc_error', 'malformed', 'non_object'])
def test_failed_delivery_does_not_raise_or_log_private_details(signal, monkeypatch, caplog, failure):
    alerts, _ = signal
    private = 'private-upstream-data'

    def handler(request):
        if failure == 'connection':
            raise httpx.ConnectError(private, request=request)
        if failure == 'status':
            return httpx.Response(503, text=private)
        if failure == 'rpc_error':
            return httpx.Response(200, json={'error': {'message': private}})
        if failure == 'non_object':
            return httpx.Response(200, json=[private])
        return httpx.Response(200, text=private)

    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    assert not alerts.notify_signin_unavailable('microsoft_invalid_state', blocking=True)
    assert any(record.levelno == logging.ERROR for record in caplog.records)
    assert private not in caplog.text


def test_dispatch_is_nonblocking_and_claims_before_delivery(signal, monkeypatch):
    from threading import Event

    alerts, requests = signal
    started = Event()
    release = Event()
    threads = []
    thread_class = alerts.Thread

    def capture_thread(**kwargs):
        thread = thread_class(**kwargs)
        assert thread.daemon
        threads.append(thread)
        return thread

    def handler(request):
        requests.append(request)
        started.set()
        assert release.wait(timeout=5)
        return httpx.Response(200, json={'result': {}})

    monkeypatch.setattr(alerts, 'Thread', capture_thread)
    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    try:
        assert alerts.notify_signin_unavailable('microsoft_invalid_state')
        assert started.wait(timeout=5)
        assert not alerts.notify_signin_unavailable('microsoft_invalid_state', blocking=True)
        assert len(requests) == 1
    finally:
        release.set()
        for thread in threads:
            thread.join(timeout=5)
            assert not thread.is_alive()


def test_thread_start_failure_does_not_raise(signal, monkeypatch, caplog):
    alerts, requests = signal

    class UnstartableThread:
        def __init__(self, **kwargs):
            pass

        def start(self):
            raise RuntimeError('private-thread-error')

    monkeypatch.setattr(alerts, 'Thread', UnstartableThread)
    assert not alerts.notify_signin_unavailable('microsoft_invalid_state')
    assert requests == []
    assert any(record.levelno == logging.ERROR for record in caplog.records)
    assert 'private-thread-error' not in caplog.text


def test_failed_blocking_delivery_can_retry_same_reason(signal, monkeypatch):
    alerts, requests = signal
    reason = 'microsoft_invalid_state'

    def handler(request):
        requests.append(request)
        if len(requests) == 1:
            raise httpx.ConnectError('offline', request=request)
        return httpx.Response(200, json={'result': {}})

    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    assert alerts.notify_signin_unavailable(reason, blocking=True) is False
    assert alerts.notify_signin_unavailable(reason, blocking=True) is True
    assert len(requests) == 2


def test_failed_threaded_delivery_can_retry_same_reason(signal, monkeypatch):
    alerts, requests = signal
    reason = 'microsoft_invalid_state'
    threads = []
    thread_class = alerts.Thread

    def capture_thread(**kwargs):
        thread = thread_class(**kwargs)
        assert thread.daemon
        threads.append(thread)
        return thread

    def handler(request):
        requests.append(request)
        if len(requests) == 1:
            raise httpx.ConnectError('offline', request=request)
        return httpx.Response(200, json={'result': {}})

    monkeypatch.setattr(alerts, 'Thread', capture_thread)
    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    assert alerts.notify_signin_unavailable(reason) is True
    thread, = threads
    thread.join(timeout=5)
    assert not thread.is_alive()
    assert alerts.notify_signin_unavailable(reason, blocking=True) is True
    assert len(requests) == 2


def test_failed_delivery_does_not_release_another_reason(signal, monkeypatch):
    alerts, requests = signal
    reason_a = 'microsoft_invalid_state'
    reason_b = 'microsoft_unreachable'

    def handler(request):
        requests.append(request)
        if f'reason: {reason_a}\n' in json.loads(request.content)['params']['message']:
            raise httpx.ConnectError('offline', request=request)
        return httpx.Response(200, json={'result': {}})

    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    assert alerts.notify_signin_unavailable(reason_b, blocking=True) is True
    assert alerts.notify_signin_unavailable(reason_a, blocking=True) is False
    assert alerts.notify_signin_unavailable(reason_b, blocking=True) is False
    assert len(requests) == 2


@pytest.mark.parametrize('result', [{}, {'timestamp': 123}])
def test_successful_delivery_logs_evidence_without_private_details(signal, monkeypatch, caplog, result):
    alerts, _ = signal
    reason = 'microsoft_invalid_state'
    detail = 'private-alert-detail'

    def handler(request):
        return httpx.Response(200, json={'result': result})

    monkeypatch.setattr(alerts, '_transport', httpx.MockTransport(handler))
    with caplog.at_level(logging.INFO, logger='app.alerts'):
        assert alerts.notify_signin_unavailable(reason, detail=detail, blocking=True) is True
    record, = (record for record in caplog.records if record.name == 'app.alerts' and record.levelno == logging.INFO)
    assert reason in record.message
    if result:
        assert '123' in record.message
    for private in (detail, '+120****0100', '+120****0101', 'group.test'):
        assert private not in record.message
