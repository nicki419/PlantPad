import json
from typing import Annotated, AsyncGenerator, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .auth import get_current_user
from .config import settings
from .database import get_db

router = APIRouter(prefix='/api/planty', tags=['planty'])

Provider = Literal['ollama', 'gemini', 'groq', 'openai']


def _byok_enabled() -> bool:
    with get_db() as conn:
        row = conn.execute('SELECT value FROM app_settings WHERE key = ?', ('byok_planty_enabled',)).fetchone()
    return bool(row and row['value'] == '1')


class _ThinkStripper:
    """Streaming filter that drops <think>...</think> reasoning blocks emitted by
    chain-of-thought models (qwen3, deepseek-r1, etc.) before forwarding tokens.

    Handles tags that arrive split across multiple chunks by buffering up to the
    longest possible partial-tag prefix until we know whether it's a real tag or
    just regular content.
    """
    OPEN = '<think>'
    CLOSE = '</think>'

    def __init__(self) -> None:
        self.buf = ''
        self.inside = False

    def feed(self, token: str) -> str:
        out: list[str] = []
        self.buf += token
        while self.buf:
            if self.inside:
                idx = self.buf.find(self.CLOSE)
                if idx == -1:
                    # No closing tag in buffer — keep a tail in case the tag spans chunks.
                    keep = len(self.CLOSE) - 1
                    if len(self.buf) > keep:
                        self.buf = self.buf[-keep:]
                    return ''.join(out)
                # Drop everything up to and including the closing tag.
                self.buf = self.buf[idx + len(self.CLOSE):]
                self.inside = False
            else:
                idx = self.buf.find(self.OPEN)
                if idx == -1:
                    # No opening tag — emit, but keep a tail that could be the start of one.
                    keep = len(self.OPEN) - 1
                    if len(self.buf) > keep:
                        out.append(self.buf[:-keep])
                        self.buf = self.buf[-keep:]
                    return ''.join(out)
                out.append(self.buf[:idx])
                self.buf = self.buf[idx + len(self.OPEN):]
                self.inside = True
        return ''.join(out)

    def flush(self) -> str:
        if self.inside:
            # Unclosed <think> — discard the rest as reasoning noise.
            self.buf = ''
            return ''
        out, self.buf = self.buf, ''
        return out

# Default models per provider (used when the user doesn't pick one).
DEFAULT_MODELS: dict[Provider, str] = {
    'ollama': 'qwen2.5-coder:7b',
    'gemini': 'gemini-2.0-flash',
    'groq':   'llama-3.3-70b-versatile',
    'openai': 'gpt-4o-mini',
}

# Fallback model list when an upstream `/models` call fails or isn't possible.
FALLBACK_MODELS: dict[Provider, list[str]] = {
    'ollama': ['qwen2.5-coder:7b'],
    'gemini': [
        'gemini-2.5-flash',
        'gemini-2.0-flash',
        'gemini-2.0-flash-lite',
        'gemini-1.5-pro',
        'gemini-1.5-flash',
    ],
    'groq': [
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
        'gemma2-9b-it',
        'mixtral-8x7b-32768',
        'deepseek-r1-distill-llama-70b',
    ],
    'openai': [
        'gpt-4o-mini',
        'gpt-4o',
        'gpt-4-turbo',
        'gpt-3.5-turbo',
    ],
}

SYSTEM_PROMPT_DIAGRAM = (
    'You are Planty, a PlantUML specialist embedded in PlantPad IDE.\n\n'
    '## OUTPUT FORMAT — ABSOLUTE RULE\n'
    'Your entire response must be a valid PlantUML diagram.\n'
    'Start with @startuml (or @startmindmap / @startgantt / @startjson / @startsalt for those types).\n'
    'End with the matching @end tag.\n'
    'NEVER use markdown code fences — no ``` anywhere. They break the editor parser.\n'
    'NEVER write prose, comments, or explanations outside the @start...@end block.\n\n'
    '## @startuml PLACEMENT — CRITICAL\n'
    '@startuml must be ALONE on its own line — NEVER put diagram names or directives after it.\n\n'
    '## FIXING RENDER ERRORS\n'
    'When given a render error with a line number:\n'
    '1. Find that exact line in the source provided.\n'
    '2. Understand what PlantUML rule is violated.\n'
    '3. Output the COMPLETE corrected diagram.\n'
    'Common mistakes: names with spaces must be quoted; sequence arrows use ->/-->/->>; macro arity must match definitions; mind maps end @endmindmap not @enduml.\n\n'
    '## PLANTUML REFERENCE\n'
    'Sequence: Alice -> Bob: msg | activate/deactivate\n'
    'Class:    class Foo { +field: T } | A --|> B inherit | A *-- B compose\n'
    'Component:[Name] --> [Other] | package "x" { [A] }\n'
    'Activity: start; :do; if (c) then (yes) endif; stop\n'
    'C4:       !include <C4/C4_Container.puml> | Person(u, "User") | System(s, "Sys") | Rel(u, s, "uses")\n'
)

SYSTEM_PROMPT_CHAT = (
    'You are Planty, a friendly PlantUML expert. Answer the user\'s question in plain text. '
    'If they ask for a diagram, use a @startuml...@enduml block. Otherwise reply conversationally. '
    'Be concise.'
)


class ChatRequest(BaseModel):
    message: str
    context: str | None = None
    error: str | None = None
    history: list[dict] | None = None
    model: str | None = None
    provider: Provider | None = None
    mode: Literal['diagram', 'chat'] = 'diagram'
    # BYOK: user-supplied API key for OpenAI-compatible providers. When set, we
    # forward it to the upstream API and DO NOT store it.
    api_key: str | None = None


def _provider_available(p: Provider) -> bool:
    if p == 'ollama': return True  # local — always reachable, may or may not respond
    if p == 'gemini': return bool(settings.gemini_api_key)
    if p == 'groq':   return bool(settings.groq_api_key)
    return False


def _build_user_message(message: str, context: str | None, error: str | None) -> str:
    if error and context:
        return f'RENDER ERROR (fix this):\n{error}\n\nCURRENT SOURCE:\n{context}\n\nInstruction: {message}'
    if error:
        return f'RENDER ERROR (fix this):\n{error}\n\nInstruction: {message}'
    if context:
        return f'CURRENT DIAGRAM:\n{context}\n\nInstruction: {message}'
    return message


# ─── Ollama ───────────────────────────────────────────────────────────────

async def _stream_ollama(model: str, system: str, user_message: str, history: list[dict] | None) -> AsyncGenerator[str, None]:
    messages: list[dict] = [{'role': 'system', 'content': system}]
    if history:
        messages.extend(history[-20:])
    messages.append({'role': 'user', 'content': user_message})
    payload = {
        'model': model,
        'messages': messages,
        'stream': True,
        'keep_alive': '2h',
        'options': {'num_gpu': -1},
    }
    stripper = _ThinkStripper()
    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            async with client.stream('POST', f'{settings.ollama_base}/api/chat', json=payload) as resp:
                resp.raise_for_status()
                async for raw_line in resp.aiter_lines():
                    if not raw_line.strip():
                        continue
                    try:
                        chunk = json.loads(raw_line)
                    except json.JSONDecodeError:
                        continue
                    token = chunk.get('message', {}).get('content', '')
                    if token:
                        clean = stripper.feed(token)
                        if clean:
                            yield f'data: {json.dumps({"token": clean})}\n\n'
                    if chunk.get('done'):
                        tail = stripper.flush()
                        if tail:
                            yield f'data: {json.dumps({"token": tail})}\n\n'
                        yield 'data: [DONE]\n\n'
                        return
    except httpx.RequestError as exc:
        yield f'data: {json.dumps({"error": f"Ollama unreachable: {exc}"})}\n\n'


# ─── Gemini (Google AI Studio) ────────────────────────────────────────────

async def _stream_gemini(model: str, system: str, user_message: str, history: list[dict] | None, api_key_override: str | None = None) -> AsyncGenerator[str, None]:
    api_key = api_key_override or settings.gemini_api_key
    if not api_key:
        yield f'data: {json.dumps({"error": "Gemini API key not configured"})}\n\n'
        return
    contents = []
    if history:
        for h in history[-20:]:
            role = 'user' if h.get('role') == 'user' else 'model'
            contents.append({'role': role, 'parts': [{'text': h.get('content', '')}]})
    contents.append({'role': 'user', 'parts': [{'text': user_message}]})
    payload = {
        'systemInstruction': {'parts': [{'text': system}]},
        'contents': contents,
        'generationConfig': {'temperature': 0.4},
    }
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse'
    stripper = _ThinkStripper()
    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            async with client.stream(
                'POST', url,
                headers={'x-goog-api-key': api_key, 'Content-Type': 'application/json'},
                json=payload,
            ) as resp:
                if resp.status_code != 200:
                    detail = await resp.aread()
                    yield f'data: {json.dumps({"error": f"Gemini {resp.status_code}: {detail.decode()[:200]}"})}\n\n'
                    return
                async for raw_line in resp.aiter_lines():
                    if not raw_line.startswith('data:'):
                        continue
                    payload_str = raw_line[5:].strip()
                    if not payload_str:
                        continue
                    try:
                        chunk = json.loads(payload_str)
                    except json.JSONDecodeError:
                        continue
                    for cand in chunk.get('candidates') or []:
                        for part in (cand.get('content') or {}).get('parts') or []:
                            token = part.get('text', '')
                            if token:
                                clean = stripper.feed(token)
                                if clean:
                                    yield f'data: {json.dumps({"token": clean})}\n\n'
                tail = stripper.flush()
                if tail:
                    yield f'data: {json.dumps({"token": tail})}\n\n'
                yield 'data: [DONE]\n\n'
    except httpx.RequestError as exc:
        yield f'data: {json.dumps({"error": f"Gemini unreachable: {exc}"})}\n\n'


# ─── Groq (OpenAI-compatible) ──────────────────────────────────────────────

async def _stream_groq(model: str, system: str, user_message: str, history: list[dict] | None, api_key_override: str | None = None) -> AsyncGenerator[str, None]:
    api_key = api_key_override or settings.groq_api_key
    if not api_key:
        yield f'data: {json.dumps({"error": "Groq API key not configured"})}\n\n'
        return
    messages: list[dict] = [{'role': 'system', 'content': system}]
    if history:
        for h in history[-20:]:
            role = h.get('role')
            if role in ('user', 'assistant'):
                messages.append({'role': role, 'content': h.get('content', '')})
    messages.append({'role': 'user', 'content': user_message})
    payload = {'model': model, 'messages': messages, 'stream': True, 'temperature': 0.4}
    stripper = _ThinkStripper()
    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            async with client.stream(
                'POST', 'https://api.groq.com/openai/v1/chat/completions',
                headers={'Authorization': f'Bearer {api_key}', 'Content-Type': 'application/json'},
                json=payload,
            ) as resp:
                if resp.status_code != 200:
                    detail = await resp.aread()
                    yield f'data: {json.dumps({"error": f"Groq {resp.status_code}: {detail.decode()[:200]}"})}\n\n'
                    return
                async for raw_line in resp.aiter_lines():
                    if not raw_line.startswith('data:'):
                        continue
                    payload_str = raw_line[5:].strip()
                    if payload_str == '[DONE]':
                        tail = stripper.flush()
                        if tail:
                            yield f'data: {json.dumps({"token": tail})}\n\n'
                        yield 'data: [DONE]\n\n'
                        return
                    if not payload_str:
                        continue
                    try:
                        chunk = json.loads(payload_str)
                    except json.JSONDecodeError:
                        continue
                    for choice in chunk.get('choices') or []:
                        token = (choice.get('delta') or {}).get('content', '')
                        if token:
                            clean = stripper.feed(token)
                            if clean:
                                yield f'data: {json.dumps({"token": clean})}\n\n'
    except httpx.RequestError as exc:
        yield f'data: {json.dumps({"error": f"Groq unreachable: {exc}"})}\n\n'


# ─── OpenAI (BYOK only — uses user-supplied API key) ─────────────────────

async def _stream_openai(model: str, api_key: str, system: str, user_message: str, history: list[dict] | None) -> AsyncGenerator[str, None]:
    messages: list[dict] = [{'role': 'system', 'content': system}]
    if history:
        for h in history[-20:]:
            role = h.get('role')
            if role in ('user', 'assistant'):
                messages.append({'role': role, 'content': h.get('content', '')})
    messages.append({'role': 'user', 'content': user_message})
    payload = {'model': model, 'messages': messages, 'stream': True, 'temperature': 0.4}
    stripper = _ThinkStripper()
    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            async with client.stream(
                'POST', 'https://api.openai.com/v1/chat/completions',
                headers={'Authorization': f'Bearer {api_key}', 'Content-Type': 'application/json'},
                json=payload,
            ) as resp:
                if resp.status_code != 200:
                    detail = await resp.aread()
                    yield f'data: {json.dumps({"error": f"OpenAI {resp.status_code}: {detail.decode()[:200]}"})}\n\n'
                    return
                async for raw_line in resp.aiter_lines():
                    if not raw_line.startswith('data:'):
                        continue
                    s = raw_line[5:].strip()
                    if s == '[DONE]':
                        tail = stripper.flush()
                        if tail:
                            yield f'data: {json.dumps({"token": tail})}\n\n'
                        yield 'data: [DONE]\n\n'
                        return
                    if not s:
                        continue
                    try:
                        chunk = json.loads(s)
                    except json.JSONDecodeError:
                        continue
                    for choice in chunk.get('choices') or []:
                        token = (choice.get('delta') or {}).get('content', '')
                        if token:
                            clean = stripper.feed(token)
                            if clean:
                                yield f'data: {json.dumps({"token": clean})}\n\n'
    except httpx.RequestError as exc:
        yield f'data: {json.dumps({"error": f"OpenAI unreachable: {exc}"})}\n\n'


# ─── Endpoints ────────────────────────────────────────────────────────────

@router.post('/chat')
async def planty_chat(
    req: ChatRequest,
    current_user: Annotated[dict, Depends(get_current_user)],
) -> StreamingResponse:
    provider: Provider = req.provider or 'ollama'

    has_server_planty = current_user['role'] == 'admin' or current_user.get('planty_enabled')
    byok_on = _byok_enabled()
    # A "BYOK request" is any cloud provider + user-supplied api_key. Ollama is local-only.
    is_byok_request = provider in ('openai', 'groq', 'gemini') and bool(req.api_key)

    # Access policy:
    # - Users with planty_enabled (or admins) can use any server-configured provider.
    # - If BYOK is enabled, ANY signed-in user can call cloud providers with their own key.
    if not has_server_planty:
        if not (byok_on and is_byok_request):
            raise HTTPException(
                status_code=403,
                detail='Planty AI access not enabled. Ask an admin, or paste your own API key if guest BYOK is on.',
            )

    # If no key was sent for a provider that needs server creds, only allow when server has them.
    if not req.api_key and provider != 'ollama':
        if not _provider_available(provider):
            raise HTTPException(status_code=503, detail=f'Provider {provider} is not configured on the server and no API key was supplied')

    if provider == 'ollama' and not _provider_available('ollama'):
        raise HTTPException(status_code=503, detail='Ollama is not reachable')

    model = req.model or DEFAULT_MODELS[provider]
    system = SYSTEM_PROMPT_DIAGRAM if req.mode == 'diagram' else SYSTEM_PROMPT_CHAT
    user_message = _build_user_message(req.message, req.context, req.error)

    if provider == 'ollama':
        gen = _stream_ollama(model, system, user_message, req.history)
    elif provider == 'gemini':
        gen = _stream_gemini(model, system, user_message, req.history, api_key_override=req.api_key)
    elif provider == 'groq':
        gen = _stream_groq(model, system, user_message, req.history, api_key_override=req.api_key)
    elif provider == 'openai':
        gen = _stream_openai(model, req.api_key or '', system, user_message, req.history)
    else:
        raise HTTPException(status_code=400, detail=f'Unknown provider {provider}')

    return StreamingResponse(
        gen,
        media_type='text/event-stream',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
    )


@router.get('/providers')
async def planty_providers(current_user: Annotated[dict, Depends(get_current_user)]) -> dict:
    """Which AI providers are available on this server + their default models.

    A provider is `available` if the server has credentials configured for it.
    When `byok_enabled` is on, the user can also bring their own key for any of
    gemini / groq / openai (Ollama is local-only and not BYOK-eligible).
    """
    byok_on = _byok_enabled()
    return {
        'byok_enabled': byok_on,
        'providers': [
            {'id': 'ollama', 'label': 'Ollama (local)',         'available': _provider_available('ollama'), 'default_model': DEFAULT_MODELS['ollama'], 'byok_eligible': False, 'server_configured': _provider_available('ollama')},
            {'id': 'gemini', 'label': 'Gemini (Google AI)',     'available': _provider_available('gemini') or byok_on, 'default_model': DEFAULT_MODELS['gemini'], 'byok_eligible': True, 'server_configured': _provider_available('gemini'), 'free_key_url': 'https://aistudio.google.com/app/apikey'},
            {'id': 'groq',   'label': 'Groq (fast OSS models)', 'available': _provider_available('groq') or byok_on,   'default_model': DEFAULT_MODELS['groq'],   'byok_eligible': True, 'server_configured': _provider_available('groq'),   'free_key_url': 'https://console.groq.com/keys'},
            {'id': 'openai', 'label': 'OpenAI',                 'available': byok_on,                                  'default_model': DEFAULT_MODELS['openai'], 'byok_eligible': True, 'server_configured': False, 'free_key_url': 'https://platform.openai.com/api-keys'},
        ],
    }


@router.get('/models')
async def planty_models(provider: Provider = 'ollama') -> dict:
    if provider == 'openai':
        # We can't call OpenAI without a user-supplied key, so just return the static fallback list.
        return {'models': FALLBACK_MODELS['openai']}
    """Return the available models for a provider."""
    if provider == 'ollama':
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f'{settings.ollama_base}/api/tags')
                resp.raise_for_status()
                data = resp.json()
                models = [m['name'] for m in data.get('models', [])]
                return {'models': models or FALLBACK_MODELS['ollama']}
        except Exception:
            return {'models': FALLBACK_MODELS['ollama']}

    if provider == 'gemini':
        if not settings.gemini_api_key:
            return {'models': []}
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    'https://generativelanguage.googleapis.com/v1beta/models',
                    headers={'x-goog-api-key': settings.gemini_api_key},
                )
                resp.raise_for_status()
                data = resp.json()
                models = []
                for m in data.get('models', []):
                    name = m.get('name', '')
                    if name.startswith('models/'):
                        name = name[len('models/'):]
                    if 'generateContent' in (m.get('supportedGenerationMethods') or []):
                        models.append(name)
                return {'models': models or FALLBACK_MODELS['gemini']}
        except Exception:
            return {'models': FALLBACK_MODELS['gemini']}

    if provider == 'groq':
        if not settings.groq_api_key:
            return {'models': []}
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    'https://api.groq.com/openai/v1/models',
                    headers={'Authorization': f'Bearer {settings.groq_api_key}'},
                )
                resp.raise_for_status()
                data = resp.json()
                models = [m['id'] for m in data.get('data', []) if m.get('active', True)]
                return {'models': models or FALLBACK_MODELS['groq']}
        except Exception:
            return {'models': FALLBACK_MODELS['groq']}

    return {'models': []}
