from __future__ import annotations

import re
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException
import cairosvg

from . import svg_highlight, svg_pdf
from .config import settings
from .fonts import align_font_families
from .models import ExportRequest
from .renderer import _extract_error_line, _extract_error_message, _is_error_svg
from .svg_text import contain_text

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
    'pdf-1to1': ExportFormat('-tsvg', '.pdf', 'application/pdf'),
    'tex': ExportFormat('-tlatex:nopreamble', '.tex', 'text/x-tex; charset=utf-8'),
}


def _safe_basename(filename: str) -> str:
    raw_name = Path(filename or 'diagram').name
    stem = Path(raw_name).stem or 'diagram'
    cleaned = _SAFE_BASENAME_RE.sub('-', stem).strip('.-')
    return cleaned or 'diagram'


def export_diagram(
    payload: ExportRequest, export_kind: str, *, jar_path: str | None = None,
) -> ExportArtifact:
    if len(payload.source.encode('utf-8')) > settings.max_source_bytes:
        raise HTTPException(status_code=413, detail='PlantUML source exceeds maximum size')
    if export_kind not in EXPORT_FORMATS:
        raise HTTPException(status_code=404, detail='Unsupported export format')

    export_format = EXPORT_FORMATS[export_kind]
    basename = _safe_basename(payload.filename)

    # Inject global_style after @startuml if provided
    effective_source = payload.source
    if payload.global_style:
        lines = payload.source.split('\n')
        insert_at = next(
            (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
            0
        )
        lines.insert(insert_at, payload.global_style)
        effective_source = '\n'.join(lines)
    effective_source = align_font_families(effective_source)

    with tempfile.TemporaryDirectory(prefix='plantpad-export-') as tmp:
        input_path = Path(tmp) / f'{basename}.puml'
        input_path.write_text(effective_source, encoding='utf-8')
        command = [
            settings.java_binary,
            '-DPLANTUML_SECURITY_PROFILE=SECURE',
            '-jar',
            jar_path or settings.plantuml_jar_path,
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

        plantuml_extension = '.svg' if export_kind in {'pdf', 'png', 'pdf-1to1'} else export_format.extension
        output_path = input_path.with_suffix(plantuml_extension)
        if completed.returncode != 0 or not output_path.exists() or output_path.stat().st_size == 0:
            details = completed.stderr or completed.stdout or 'PlantUML did not produce a non-empty export file'
            raise HTTPException(
                status_code=422,
                detail={
                    'error': 'PlantUML export failed',
                    'line': _extract_error_line(details),
                    'details': details,
                },
            )

        content = output_path.read_bytes()
        if export_kind == 'pdf-1to1':
            svg = content.decode('utf-8', errors='replace')
            if _is_error_svg(svg):
                raise HTTPException(
                    status_code=422,
                    detail={
                        'error': 'PDF export failed',
                        'line': None,
                        'details': _extract_error_message(svg) or 'PlantUML returned an error diagram',
                    },
                )
        if export_kind in {'png', 'pdf', 'pdf-1to1'}:
            # CairoSVG ignores textLength/lengthAdjust, so enforce the fit before painting.
            content = contain_text(content)
            content = svg_highlight.bake_highlight_backgrounds(content)
        if export_kind == 'pdf-1to1':
            try:
                content, _ = svg_pdf.svg_to_pdf(content)
            except svg_pdf.SvgPdfError as exc:
                raise HTTPException(
                    status_code=422,
                    detail={'error': 'PDF export failed', 'line': None, 'details': str(exc)},
                ) from exc
        elif export_kind == 'png':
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
