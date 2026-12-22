"""Streamable HTTP transport backed by PlantPad's revocable sessions."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol

import httpx
import uvicorn
from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser
from mcp.server.auth.provider import AccessToken
from mcp.server.fastmcp.server import StreamableHTTPASGIApp
from mcp.server.lowlevel import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings
from starlette.applications import Starlette
from starlette.authentication import AuthCredentials
from starlette.datastructures import Headers
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Mount, Route
from starlette.types import ASGIApp, Receive, Scope, Send

from . import __version__
from .config import ConfigError, ServerConfig
from .plantpad import ensure_storage_dirs

logger = logging.getLogger(__name__)


class IntrospectionUnavailable(Exception):
    """The web app could not provide an authoritative auth decision."""


@dataclass(frozen=True)
class CallerIdentity:
    user: dict[str, Any]
    session_id: int | None
    expires_at: datetime


class _Verifier(Protocol):
    async def verify(self, token: str) -> CallerIdentity | None: ...


def _timestamp(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


class Introspector:
    """Reuse a connection pool, but never cache a session decision."""

    def __init__(
        self,
        url: str,
        *,
        timeout_seconds: float = 5.0,
        transport: httpx.AsyncBaseTransport | None = None,
        session_ttl_seconds: int = 14400,
    ) -> None:
        self._url = url
        self._timeout_seconds = timeout_seconds
        self._transport = transport
        self._session_ttl_seconds = session_ttl_seconds
        self._client: httpx.AsyncClient | None = None

    async def verify(self, token: str) -> CallerIdentity | None:
        if self._client is None:
            self._client = httpx.AsyncClient(timeout=self._timeout_seconds, transport=self._transport)
        try:
            # Building the request directly prevents replay of upstream cookies.
            request = httpx.Request("GET", self._url, headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/json",
            })
            response = await self._client.send(request)
        except (httpx.RequestError, httpx.InvalidURL, UnicodeError) as exc:
            logger.warning("Session introspection request failed (%s)", type(exc).__name__)
            raise IntrospectionUnavailable() from None
        if response.status_code in (401, 403):
            return None
        if response.status_code != 200:
            logger.warning("Session introspection returned status %d", response.status_code)
            raise IntrospectionUnavailable()

        try:
            payload = response.json()
            if not isinstance(payload, dict) or "authenticated" not in payload:
                raise ValueError()
            if payload["authenticated"] is not True:
                return None
            session = payload.get("session")
            user = payload.get("user")
            if not isinstance(session, dict) or not isinstance(user, dict):
                raise ValueError()
        except (ValueError, RecursionError) as exc:
            logger.warning("Invalid session introspection response (%s)", type(exc).__name__)
            raise IntrospectionUnavailable() from None

        if session.get("kind") != "mcp":
            return None
        issued_at = _timestamp(session.get("issued_at"))
        expires_at = _timestamp(session.get("expires_at"))
        if issued_at is None or expires_at is None:
            return None
        try:
            user_id = int(user["id"])
        except (KeyError, TypeError, ValueError, OverflowError):
            return None
        deadline = expires_at
        reported_ttl = session.get("ttl_seconds")
        if type(reported_ttl) is int and reported_ttl > 0:
            # Never shorten an explicitly longer mint from the web app.
            cap = max(self._session_ttl_seconds, reported_ttl)
        else:
            cap = self._session_ttl_seconds
        if (expires_at - issued_at).total_seconds() > cap:
            deadline = issued_at + timedelta(seconds=cap)
        if deadline <= datetime.now(timezone.utc):
            return None

        email, role = user.get("email"), user.get("role")
        session_id = session.get("id")
        return CallerIdentity(
            user={
                "id": user_id,
                "email": email if isinstance(email, str) else "",
                "role": role if isinstance(role, str) and role else "user",
                "via": "mcp",
            },
            session_id=session_id if type(session_id) is int else None,
            expires_at=deadline,
        )

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None


class SessionAuthMiddleware:
    """Authenticate before dispatching to the MCP transport."""

    def __init__(self, app: ASGIApp, verifier: _Verifier) -> None:
        self.app = app
        self.verifier = verifier

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        authorization = Headers(scope=scope).getlist("authorization")
        parts = authorization[0].split() if len(authorization) == 1 else []
        identity = None
        if len(parts) == 2 and parts[0].lower() == "bearer":
            try:
                identity = await self.verifier.verify(parts[1])
            except IntrospectionUnavailable:
                response = JSONResponse(
                    {"detail": "Authentication service unavailable"},
                    status_code=503,
                    headers={"Cache-Control": "no-store"},
                )
                await response(scope, receive, send)
                return
        if identity is None:
            response = JSONResponse(
                {"detail": "Invalid or expired session"},
                status_code=401,
                headers={"WWW-Authenticate": "Bearer", "Cache-Control": "no-store"},
            )
            await response(scope, receive, send)
            return

        subject = str(identity.user["id"])
        access_token = AccessToken(
            token="",
            client_id=subject,
            scopes=[],
            expires_at=int(identity.expires_at.timestamp()),
            subject=subject,
            claims={"iss": "plantpad", "plantpad_user": identity.user},
        )
        scope = {**scope, "user": AuthenticatedUser(access_token), "auth": AuthCredentials([])}
        await self.app(scope, receive, send)


def create_http_app(
    config: ServerConfig, *, server: Server | None = None, verifier: _Verifier | None = None
) -> Starlette:
    from .server import create_server

    mcp_server = server or create_server(config)
    if verifier is None:
        if config.introspect_url is None:
            raise ConfigError("PLANTPAD_MCP_INTROSPECT_URL is required when PLANTPAD_MCP_TRANSPORT=http")
        verifier = Introspector(
            config.introspect_url,
            timeout_seconds=config.introspect_timeout_seconds,
            session_ttl_seconds=config.session_ttl_seconds,
        )
    manager = StreamableHTTPSessionManager(
        app=mcp_server,
        stateless=True,
        json_response=config.json_response,
        security_settings=TransportSecuritySettings(
            enable_dns_rebinding_protection=True, allowed_hosts=list(config.allowed_hosts)
        ) if config.allowed_hosts else None,
    )
    protected_app = SessionAuthMiddleware(StreamableHTTPASGIApp(manager), verifier)

    async def healthz(request: Request) -> JSONResponse:
        return JSONResponse({"ok": True, "server": "plantpad", "version": __version__})

    @asynccontextmanager
    async def lifespan(app: Starlette):
        try:
            async with manager.run():
                yield
        finally:
            close = getattr(verifier, "aclose", None)
            if close is not None:
                await close()

    return Starlette(
        routes=[
            Route("/healthz", healthz),
            # Starlette's Mount alone redirects the bare path to /mcp/.
            Route("/mcp", protected_app),
            Mount("/mcp", app=protected_app),
        ],
        lifespan=lifespan,
    )


def serve_http(config: ServerConfig) -> None:
    ensure_storage_dirs(config)
    app = create_http_app(config)
    uvicorn.run(
        app, host=config.host, port=config.port, log_level=config.log_level.lower(),
        access_log=False, lifespan="on",
    )
