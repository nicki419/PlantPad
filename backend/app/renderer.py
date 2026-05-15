from __future__ import annotations

import re
import subprocess
import tempfile
import time
from pathlib import Path

from fastapi import HTTPException

from .config import settings
from .models import RenderResponse

_WIDTH_RE = re.compile(r'<svg\b[^>]*\bwidth="(?P<value>\d+)', re.IGNORECASE)
_HEIGHT_RE = re.compile(r'<svg\b[^>]*\bheight="(?P<value>\d+)', re.IGNORECASE)
_LINE_RE = re.compile(r'line\s+(\d+)', re.IGNORECASE)


def _extract_svg_dimensions(svg: str) -> tuple[int | None, int | None]:
    width_match = _WIDTH_RE.search(svg)
    height_match = _HEIGHT_RE.search(svg)
    width = int(width_match.group('value')) if width_match else None
    height = int(height_match.group('value')) if height_match else None
    return width, height


def _extract_error_line(stderr: str) -> int | None:
    match = _LINE_RE.search(stderr)
    return int(match.group(1)) if match else None


def render_svg(source: str, filename: str = 'diagram.puml', global_style: str | None = None) -> RenderResponse:
    if len(source.encode('utf-8')) > settings.max_source_bytes:
        raise HTTPException(status_code=413, detail='PlantUML source exceeds maximum size')

    safe_name = Path(filename).name or 'diagram.puml'
    if not safe_name.endswith(('.puml', '.plantuml', '.iuml')):
        safe_name = f'{safe_name}.puml'

    # Inject global_style after @startuml if provided
    effective_source = source
    if global_style:
        lines = source.split('\n')
        insert_at = next(
            (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
            0
        )
        lines.insert(insert_at, global_style)
        effective_source = '\n'.join(lines)

    start = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix='plantpad-render-') as tmp:
        input_path = Path(tmp) / safe_name
        input_path.write_text(effective_source, encoding='utf-8')
        command = [
            settings.java_binary,
            '-DPLANTUML_SECURITY_PROFILE=SECURE',
            '-jar',
            settings.plantuml_jar_path,
            '-tsvg',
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
            return RenderResponse(ok=False, error='PlantUML render timed out', details=f'Timeout after {settings.max_render_seconds}s')
        except FileNotFoundError as exc:
            return RenderResponse(ok=False, error='PlantUML runtime not available', details=str(exc))

        output_path = input_path.with_suffix('.svg')
        elapsed_ms = int((time.perf_counter() - start) * 1000)
        if completed.returncode != 0 or not output_path.exists():
            details = completed.stderr or completed.stdout or 'PlantUML did not produce an SVG file'
            return RenderResponse(ok=False, error='PlantUML render failed', line=_extract_error_line(details), details=details, render_ms=elapsed_ms)

        svg = output_path.read_text(encoding='utf-8')
        width, height = _extract_svg_dimensions(svg)
        warnings = [completed.stderr.strip()] if completed.stderr.strip() else []
        return RenderResponse(ok=True, svg=svg, width=width, height=height, render_ms=elapsed_ms, warnings=warnings)
