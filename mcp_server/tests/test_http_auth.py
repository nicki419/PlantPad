"""Exercise the MCP HTTP protocol and PlantPad session introspection in-process."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from pydantic import BaseModel
from starlette.testclient import TestClient

from plantpad_mcp import __version__, plantpad
from plantpad_mcp.http import CallerIdentity, IntrospectionUnavailable, Introspector, create_http_app
from plantpad_mcp.registry import ToolRegistry, ToolSpec
from plantpad_mcp.server import create_server

BASE_URL = "http://mcp.example"
INTROSPECT_URL = "http://plantpad:3000/api/auth/session"
TOKEN = "test-token"
INVALID = {"detail": "Invalid or expired session"}
UNAVAILABLE = {"detail": "Authentication service unavailable"}
LIST_TOOLS = {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}
CALL_TOOL = {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "actor_id"}}


class FakeVerifier:
    def __init__(self):
        self.valid = {TOKEN: 7, "second-token": 8}
        self.seen: list[str] = []
        self.unavailable = False
        self.closed = False

    async def verify(self, token: str) -> CallerIdentity | None:
        self.seen.append(token)
        if self.unavailable:
            raise IntrospectionUnavailable(f"upstream exception: {INTROSPECT_URL} {token}")
        if token not in self.valid:
            return None
        return CallerIdentity(
            user={"id": self.valid[token], "email": "", "role": "user", "via": "mcp"},
            session_id=None,
            expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        )

    async def aclose(self) -> None:
        self.closed = True


class ActorInput(BaseModel):
    pass


class ActorId(BaseModel):
    actor_id: int


@pytest.fixture
def http_config(config):
    return config.with_overrides(
        transport="http", introspect_url=INTROSPECT_URL, allowed_hosts=("mcp.example",)
    )


@pytest.fixture
def actor_server(http_config):
    registry = ToolRegistry()
    registry.register(ToolSpec(
        name="actor_id", title="Actor ID", description="Return the authenticated user ID.",
        input_model=ActorInput, output_model=ActorId,
        handler=lambda ctx, args: {"actor_id": ctx.user["id"]},
    ))
    return create_server(http_config, registry=registry)


@pytest.fixture
def client(http_config, actor_server):
    verifier = FakeVerifier()
    app = create_http_app(http_config, server=actor_server, verifier=verifier)
    with TestClient(app, base_url=BASE_URL, follow_redirects=False) as http_client:
        yield http_client, verifier
    assert verifier.closed


def _headers(token: str = TOKEN) -> dict[str, str]:
    return {
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
        "Authorization": f"Bearer {token}",
    }


def _assert_unauthorized(response):
    assert response.status_code == 401
    assert response.json() == INVALID
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-type"] == "application/json"


def test_health_is_public(client):
    http_client, verifier = client
    response = http_client.get("/healthz")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "server": "plantpad", "version": __version__}
    assert verifier.seen == []


@pytest.mark.parametrize("authorization", [None, "Basic value", "Bearer", "Bearer  ", "Bearer a b"])
def test_missing_or_malformed_auth_does_not_introspect(client, authorization):
    http_client, verifier = client
    headers = {} if authorization is None else {"Authorization": authorization}
    _assert_unauthorized(http_client.post("/mcp", headers=headers, json=LIST_TOOLS))
    assert verifier.seen == []


def test_session_cookie_is_not_an_authorization_credential(client):
    http_client, verifier = client
    response = http_client.post("/mcp", headers={"Cookie": f"plantpad_session={TOKEN}"}, json=LIST_TOOLS)
    _assert_unauthorized(response)
    assert verifier.seen == []


def test_invalid_token_is_unauthorized(client):
    http_client, verifier = client
    response = http_client.post("/mcp", headers=_headers("garbage"), json=LIST_TOOLS)
    _assert_unauthorized(response)
    assert verifier.seen == ["garbage"]


def test_failure_is_sanitized(client):
    http_client, verifier = client
    verifier.unavailable = True
    response = http_client.post("/mcp", headers=_headers(), json=LIST_TOOLS)
    assert response.status_code == 503
    assert response.json() == UNAVAILABLE
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["content-type"] == "application/json"
    assert "www-authenticate" not in response.headers


def test_valid_token_can_initialize_list_and_call(client):
    http_client, verifier = client
    headers = _headers()
    response = http_client.post("/mcp", headers=headers, json={
        "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": {"name": "test-client", "version": "1"},
        },
    })
    assert response.status_code == 200
    assert response.json()["result"]["serverInfo"]["name"] == "plantpad"
    response = http_client.post("/mcp", headers=headers, json=LIST_TOOLS)
    assert response.status_code == 200
    assert [tool["name"] for tool in response.json()["result"]["tools"]] == ["actor_id"]
    response = http_client.post("/mcp", headers=headers, json=CALL_TOOL)
    assert response.status_code == 200
    assert response.json()["result"]["structuredContent"]["data"] == {"actor_id": 7}
    assert verifier.seen == [TOKEN, TOKEN, TOKEN]


def test_identity_is_per_request(client):
    http_client, _ = client
    for token, actor_id in [(TOKEN, 7), ("second-token", 8)]:
        response = http_client.post("/mcp", headers=_headers(token), json=CALL_TOOL)
        assert response.status_code == 200
        assert response.json()["result"]["structuredContent"]["data"] == {"actor_id": actor_id}


def test_project_creation_uses_authenticated_actor_for_duplicate_check(http_config, backend):
    with backend.get_db() as conn:
        conn.execute(
            "INSERT INTO users (id, email, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)",
            (7, "caller@example.test", "Caller", "user", "2026-01-01T00:00:00+00:00"),
        )
    projects = plantpad.import_backend("projects", http_config)
    projects.create_project(projects.ProjectRequest(name="Shared name"), user={"id": 1})
    app = create_http_app(http_config, verifier=FakeVerifier())
    with TestClient(app, base_url=BASE_URL) as client:
        response = client.post("/mcp", headers=_headers(), json={
            "jsonrpc": "2.0", "id": 4, "method": "tools/call",
            "params": {"name": "create_project", "arguments": {"name": "Shared name"}},
        })
    assert response.status_code == 200
    envelope = response.json()["result"]["structuredContent"]
    assert envelope["ok"], envelope
    with backend.get_db() as conn:
        row = conn.execute("SELECT owner_id FROM projects WHERE id = ?", (envelope["data"]["id"],)).fetchone()
    assert row["owner_id"] == 7


def test_transport_rejects_unknown_host(client):
    http_client, _ = client
    response = http_client.post("/mcp", headers={**_headers(), "Host": "other.example"}, json=LIST_TOOLS)
    assert response.status_code == 421


@pytest.mark.parametrize(("method", "expected"), [("GET", 406), ("DELETE", 405)])
def test_get_and_delete_reach_the_transport(client, method, expected):
    http_client, verifier = client
    _assert_unauthorized(http_client.request(method, "/mcp"))
    # Decline the standalone SSE stream so TestClient doesn't wait for it to close.
    response = http_client.request(method, "/mcp", headers={**_headers(), "Accept": "application/json"})
    assert response.status_code == expected
    assert verifier.seen == [TOKEN]


def test_revocation_is_checked_on_the_next_request(client):
    http_client, verifier = client
    assert http_client.post("/mcp", headers=_headers(), json=LIST_TOOLS).status_code == 200
    del verifier.valid[TOKEN]
    _assert_unauthorized(http_client.post("/mcp", headers=_headers(), json=LIST_TOOLS))
    assert verifier.seen == [TOKEN, TOKEN]


def test_tool_context_copies_the_actor(context):
    actor = {"id": 7}
    per_call = context.for_user(actor)
    actor["id"] = 8
    per_call.user["id"] = 9
    assert per_call.user == {"id": 7}
    assert context.user["id"] == context.config.user_id


def _payload(issued_hours=0, expiry_hours=1, kind="mcp", authenticated=True, ttl_seconds=None):
    now = datetime.now(timezone.utc)
    session = {
        "id": 123,
        "kind": kind,
        "issued_at": (now + timedelta(hours=issued_hours)).isoformat().replace("+00:00", "Z"),
        "expires_at": (now + timedelta(hours=expiry_hours)).isoformat(),
    }
    if ttl_seconds is not None:
        session["ttl_seconds"] = ttl_seconds
    return {
        "authenticated": authenticated,
        "user": {"id": "7", "email": "caller@example.test", "role": "user"},
        "session": session,
    }


def _verify_response(response):
    async def verify():
        def upstream(request):
            assert request.method == "GET"
            assert str(request.url) == INTROSPECT_URL
            assert request.headers["authorization"] == f"Bearer {TOKEN}"
            assert request.headers["accept"] == "application/json"
            assert request.extensions["timeout"]["read"] == 1.25
            return response

        verifier = Introspector(INTROSPECT_URL, timeout_seconds=1.25, transport=httpx.MockTransport(upstream))
        try:
            return await verifier.verify(TOKEN)
        finally:
            await verifier.aclose()

    return asyncio.run(verify())


@pytest.mark.parametrize(("payload_args", "status"), [
    ({}, 200),
    ({"issued_hours": -5}, 401),
    ({"expiry_hours": -1}, 401),
    ({"kind": "web"}, 401),
    ({"authenticated": False}, 401),
])
def test_http_enforces_introspected_session(http_config, payload_args, status):
    response = httpx.Response(200, json=_payload(**payload_args))
    assert (_verify_response(response) is not None) == (status == 200)
    verifier = Introspector(INTROSPECT_URL, transport=httpx.MockTransport(lambda request: response))
    with TestClient(create_http_app(http_config, verifier=verifier), base_url=BASE_URL) as client:
        result = client.post("/mcp", headers=_headers(), json=LIST_TOOLS)
    assert result.status_code == status
    if status == 401:
        _assert_unauthorized(result)


def test_introspector_caps_deadline_and_normalizes_identity():
    payload = _payload(expiry_hours=6)
    payload["user"] = {"id": "7"}
    identity = _verify_response(httpx.Response(200, json=payload))
    assert identity == CallerIdentity(
        user={"id": 7, "email": "", "role": "user", "via": "mcp"},
        session_id=123,
        expires_at=datetime.fromisoformat(payload["session"]["issued_at"]) + timedelta(hours=4),
    )


def test_introspector_honours_longer_explicit_ttl():
    ttl = 366 * 24 * 3600
    payload = _payload(expiry_hours=ttl // 3600, ttl_seconds=ttl)
    identity = _verify_response(httpx.Response(200, json=payload))
    assert identity is not None
    assert identity.expires_at == datetime.fromisoformat(payload["session"]["expires_at"])


def test_introspector_caps_forged_expiry_above_reported_ttl():
    payload = _payload(expiry_hours=24 * 400, ttl_seconds=86400)
    identity = _verify_response(httpx.Response(200, json=payload))
    assert identity is not None
    assert identity.expires_at == (
        datetime.fromisoformat(payload["session"]["issued_at"]) + timedelta(seconds=86400)
    )


@pytest.mark.parametrize("ttl_seconds", [True, "31536000", -1, 0, 1.5, "bad"])
def test_introspector_ignores_invalid_reported_ttl(ttl_seconds):
    payload = _payload(expiry_hours=6)
    payload["session"]["ttl_seconds"] = ttl_seconds
    identity = _verify_response(httpx.Response(200, json=payload))
    assert identity is not None
    assert identity.expires_at == (
        datetime.fromisoformat(payload["session"]["issued_at"]) + timedelta(hours=4)
    )


def test_http_allows_long_lived_mcp_token(http_config):
    ttl = 366 * 24 * 3600
    payload = _payload(expiry_hours=ttl // 3600, ttl_seconds=ttl)
    response = httpx.Response(200, json=payload)
    verifier = Introspector(INTROSPECT_URL, transport=httpx.MockTransport(lambda request: response))
    with TestClient(create_http_app(http_config, verifier=verifier), base_url=BASE_URL) as client:
        result = client.post("/mcp", headers=_headers(), json=LIST_TOOLS)
    assert result.status_code == 200
    assert isinstance(result.json()["result"]["tools"], list)


@pytest.mark.parametrize("status", [401, 403])
def test_introspector_rejects_unauthorized_upstream_status(status):
    assert _verify_response(httpx.Response(status)) is None


@pytest.mark.parametrize("response", [
    httpx.Response(500),
    httpx.Response(302, headers={"Location": "https://unexpected.test"}),
    httpx.Response(200, text="not json"),
    httpx.Response(200, json=[]),
    httpx.Response(200, json={"authenticated": True, "session": [], "user": {}}),
])
def test_introspector_reports_unavailable_on_upstream_failure(response):
    with pytest.raises(IntrospectionUnavailable):
        _verify_response(response)


def test_introspector_reports_unavailable_on_network_error():
    def upstream(request):
        raise httpx.ReadTimeout("sensitive message", request=request)

    async def verify():
        verifier = Introspector(INTROSPECT_URL, transport=httpx.MockTransport(upstream))
        try:
            with pytest.raises(IntrospectionUnavailable, match="^$"):
                await verifier.verify(TOKEN)
        finally:
            await verifier.aclose()

    asyncio.run(verify())


@pytest.mark.parametrize(("section", "field", "value"), [
    ("session", "issued_at", "bad date"),
    ("session", "expires_at", "2026-01-01T00:00:00"),
    ("user", "id", "not an int"),
])
def test_introspector_rejects_invalid_session_fields(section, field, value):
    payload = _payload()
    payload[section][field] = value
    assert _verify_response(httpx.Response(200, json=payload)) is None
