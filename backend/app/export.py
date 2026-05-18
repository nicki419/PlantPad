from __future__ import annotations

import re
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException
import cairosvg

from .config import settings
from .models import ExportRequest
from .renderer import _extract_error_line

_SAFE_BASENAME_RE = re.compile(r'[^A-Za-z0-9._-]+')


@dataclass(frozen=True)
class ExportArtifact:
    content: bytes
    filename: str
    media_type: str


@dataclass(frozen=True)
class ExportFormat:
    plantuml_flag: str
    extension: str
    media_type: str


EXPORT_FORMATS: dict[str, ExportFormat] = {
    'svg': ExportFormat('-tsvg', '.svg', 'image/svg+xml'),
    'png': ExportFormat('-tsvg', '.png', 'image/png'),
    'pdf': ExportFormat('-tsvg', '.pdf', 'application/pdf'),
    'tex': ExportFormat('-tlatex:nopreamble', '.tex', 'text/x-tex; charset=utf-8'),
}


def _safe_basename(filename: str) -> str:
    raw_name = Path(filename or 'diagram').name
    stem = Path(raw_name).stem or 'diagram'
    cleaned = _SAFE_BASENAME_RE.sub('-', stem).strip('.-')
    return cleaned or 'diagram'


def export_diagram(payload: ExportRequest, export_kind: str) -> ExportArtifact:
    if len(payload.source.encode('utf-8')) > settings.max_source_bytes:
        raise HTTPException(status_code=413, detail='PlantUML source exceeds maximum size')
    if export_kind not in EXPORT_FORMATS:
        raise HTTPException(status_code=404, detail='Unsupported export format')

    export_format = EXPORT_FORMATS[export_kind]
    basename = _safe_basename(payload.filename)

    # Inject global_style and (optionally) a transparent-background override
    # right after @startuml so they win over any user skinparam in the source.
    # Transparent uses both the legacy skinparam (broadest renderer support)
    # AND the modern <style> form, since PlantUML 1.2025+ ignores legacy
    # `skinparam backgroundColor` once a `<style>` block is present.
    effective_source = payload.source
    injected_blocks: list[str] = []
    if payload.global_style:
        injected_blocks.append(payload.global_style)
    if payload.options.transparent:
        injected_blocks.append(
            "skinparam backgroundColor transparent\n"
            "<style>\nroot {\n  BackgroundColor transparent\n}\n</style>"
        )
    if injected_blocks:
        lines = payload.source.split('\n')
        insert_at = next(
            (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
            0
        )
        for block in reversed(injected_blocks):
            lines.insert(insert_at, block)
        effective_source = '\n'.join(lines)

    # Same stdlib include resolution path as the live renderer — keeps
    # exports consistent with what the user saw in the preview.
    from . import stdlib_resolver
    effective_source = stdlib_resolver.preprocess(effective_source)

    with tempfile.TemporaryDirectory(prefix='plantpad-export-') as tmp:
        input_path = Path(tmp) / f'{basename}.puml'
        input_path.write_text(effective_source, encoding='utf-8')
        # Match renderer.py: LEGACY profile (default) + explicit include
        # paths so the stdlib-cache fetched files resolve.
        import os as _os
        stdlib_cache = settings.data_dir / 'stdlib-cache'
        include_path = _os.pathsep.join([str(tmp), str(stdlib_cache)])
        command = [
            settings.java_binary,
            f'-Dplantuml.include.path={include_path}',
            '-jar',
            settings.plantuml_jar_path,
            export_format.plantuml_flag,
            str(input_path),
        ]
        try:
            completed = subprocess.run(
                command,
                cwd=tmp,
                text=True,
                capture_output=True,
                timeout=settings.max_render_seconds,
                check=False,
            )
        except subprocess.TimeoutExpired:
            raise HTTPException(status_code=504, detail=f'PlantUML export timed out after {settings.max_render_seconds}s')
        except FileNotFoundError as exc:
            raise HTTPException(status_code=503, detail=f'PlantUML runtime not available: {exc}')

        plantuml_extension = '.svg' if export_kind in {'pdf', 'png'} else export_format.extension
        # PlantUML 1.2026+ names the output after the `@startuml NAME` block
        # rather than the input filename — so `input_path.with_suffix(...)`
        # is no longer reliable. Locate the artifact by extension instead,
        # preferring an exact match on the input stem and falling back to
        # the first/only file PlantUML wrote.
        candidate = input_path.with_suffix(plantuml_extension)
        if not candidate.exists() or candidate.stat().st_size == 0:
            outputs = [p for p in Path(tmp).glob(f'*{plantuml_extension}') if p.is_file() and p.stat().st_size > 0]
            candidate = outputs[0] if outputs else candidate
        if completed.returncode != 0 or not candidate.exists() or candidate.stat().st_size == 0:
            details = completed.stderr or completed.stdout or 'PlantUML did not produce a non-empty export file'
            raise HTTPException(
                status_code=422,
                detail={
                    'error': 'PlantUML export failed',
                    'line': _extract_error_line(details),
                    'details': details,
                },
            )

        content = candidate.read_bytes()
        if export_kind == 'png':
            try:
                content = cairosvg.svg2png(bytestring=content, scale=payload.options.scale or 1.0)
            except Exception as exc:
                raise HTTPException(status_code=422, detail={'error': 'PNG conversion failed', 'line': None, 'details': str(exc)})
        elif export_kind == 'pdf':
            try:
                content = cairosvg.svg2pdf(bytestring=content)
            except Exception as exc:
                raise HTTPException(status_code=422, detail={'error': 'PDF conversion failed', 'line': None, 'details': str(exc)})

        return ExportArtifact(
            content=content,
            filename=f'{basename}{export_format.extension}',
            media_type=export_format.media_type,
        )
