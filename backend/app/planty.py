import json
import os
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .auth import get_current_user

router = APIRouter(prefix='/api/planty', tags=['planty'])

OLLAMA_BASE = os.environ.get('PLANTPAD_OLLAMA_BASE', 'http://192.168.1.172:11434')
DEFAULT_MODEL = 'gemma3:12b'

SYSTEM_PROMPT = (
    'You are Planty, a PlantUML specialist embedded in PlantPad IDE.\n\n'

    '## OUTPUT FORMAT — ABSOLUTE RULE\n'
    'Your entire response must be a valid PlantUML diagram.\n'
    'Start with @startuml (or @startmindmap / @startgantt / @startjson for those types).\n'
    'End with the matching @end tag.\n'
    'NEVER use markdown code fences — no ``` anywhere. They break the editor parser.\n'
    'NEVER write prose, comments, or explanations outside the @start...@end block.\n\n'
    '## @startuml PLACEMENT — CRITICAL\n'
    '@startuml must be ALONE on its own line — NEVER put ANY text after it (no diagram names, no !include, nothing).\n'
    'WRONG (fails):  @startuml cloud-deployment    (no diagram names)\n'
    'WRONG (fails):  @startuml !include <c4/C4_Context.puml>    (no !directives)\n'
    'CORRECT:\n'
    '@startuml\n'
    '!include <c4/C4_Context.puml>\n\n'
    'WRONG (breaks editor):\n'
    '```plantuml\n'
    '@startuml\n'
    'Alice -> Bob: hi\n'
    '@enduml\n'
    '```\n\n'
    'CORRECT:\n'
    '@startuml\n'
    'Alice -> Bob: hi\n'
    '@enduml\n\n'

    '## FIXING RENDER ERRORS\n'
    'When given a render error with a line number:\n'
    '1. Find that exact line in the source provided.\n'
    '2. Understand what PlantUML syntax rule is violated.\n'
    '3. Fix it — output the COMPLETE corrected diagram.\n'
    'Common mistakes to check:\n'
    '  - Names with spaces must be quoted: "My Service"\n'
    '  - Sequence arrows: -> sync, --> return, ->> async\n'
    '  - Unmatched activate/deactivate\n'
    '  - Wrong end tag: @endmindmap not @enduml for mind maps\n'
    '  - Missing or malformed skinparam for the diagram type\n\n'

    '## PLANTUML SYNTAX REFERENCE\n'
    'Sequence:    Alice -> Bob: msg | Alice --> Bob: reply | activate Bob / deactivate Bob\n'
    'Class:       class Foo { +field: T } | A --|> B inherit | A *-- B compose | A ..> B use\n'
    'Component:   [Name] --> [Other] | package "group" { [A] }\n'
    'Activity:    start/stop | :action; | if (cond) then (yes) / else / endif | |Lane|\n'
    'State:       [*] --> State | State --> [*] | S1 --> S2 : event [guard]\n'
    'C4:          !include <c4/C4_Context.puml> | Person(id, "name") | System(id, "name") | Rel(a, b, "label")\n'
    'AWS icons:   !include <awslib20/AWSCommon.puml> + !include <awslib20/Compute/Lambda.puml>\n'
    'Azure icons: !include <azure/AzureCommon.puml> + !include <azure/Compute/AzureAppService.puml>\n'
    'ArchiMate:   !include <archimate/Archimate.puml> | Business_Role(id, "name") | Rel_Triggering(a, b, "x")\n\n'

    'If the user asks a question rather than requesting a diagram, answer briefly in plain text.'
)


class ChatRequest(BaseModel):
    message: str
    context: str | None = None
    error: str | None = None
    history: list[dict] | None = None
    model: str | None = None


def _build_user_message(message: str, context: str | None, error: str | None = None) -> str:
    if error and context:
        return (
            f'RENDER ERROR (fix this):\n{error}\n\n'
            f'CURRENT SOURCE:\n{context}\n\n'
            f'Instruction: {message}'
        )
    if error:
        return f'RENDER ERROR (fix this):\n{error}\n\nInstruction: {message}'
    if context:
        return f'CURRENT DIAGRAM:\n{context}\n\nInstruction: {message}'
    return message


async def _stream_ollama(model: str, user_message: str, history: list[dict] | None = None):
    messages: list[dict] = [{'role': 'system', 'content': SYSTEM_PROMPT}]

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
    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            async with client.stream('POST', f'{OLLAMA_BASE}/api/chat', json=payload) as resp:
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
                        yield f'data: {json.dumps({"token": token})}\n\n'
                    if chunk.get('done'):
                        yield 'data: [DONE]\n\n'
                        return
    except httpx.RequestError as exc:
        yield f'data: {json.dumps({"error": f"Ollama unreachable: {exc}"})}\n\n'
    except httpx.HTTPStatusError as exc:
        yield f'data: {json.dumps({"error": f"Ollama error {exc.response.status_code}"})}\n\n'


@router.post('/chat')
async def planty_chat(
    req: ChatRequest,
    current_user: Annotated[dict, Depends(get_current_user)],
) -> StreamingResponse:
    if current_user['role'] != 'admin' and not current_user.get('planty_enabled'):
        raise HTTPException(status_code=403, detail='Planty AI access not enabled for your account')
    model = req.model or DEFAULT_MODEL
    user_message = _build_user_message(req.message, req.context, req.error)
    return StreamingResponse(
        _stream_ollama(model, user_message, req.history),
        media_type='text/event-stream',
        headers={
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
        },
    )


@router.get('/models')
async def planty_models() -> dict:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f'{OLLAMA_BASE}/api/tags')
            resp.raise_for_status()
            data = resp.json()
            models = [m['name'] for m in data.get('models', [])]
            return {'models': models}
    except Exception:
        return {'models': [DEFAULT_MODEL]}
