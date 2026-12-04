from __future__ import annotations

import re
import subprocess
import tempfile
import time
from pathlib import Path

from fastapi import HTTPException

from . import style_sheet
from .config import settings
from .fonts import align_font_families
from .models import RenderResponse, StyleClass

_WIDTH_RE = re.compile(r'<svg\b[^>]*\bwidth="(?P<value>\d+)', re.IGNORECASE)
_HEIGHT_RE = re.compile(r'<svg\b[^>]*\bheight="(?P<value>\d+)', re.IGNORECASE)
_LINE_RE = re.compile(r'line\s+(\d+)', re.IGNORECASE)
# PlantUML deprecated `skinparam handwritten <bool>` in favor of `!option handwritten <bool>`
# and emits a yellow warning banner if the old form is present.
_HANDWRITTEN_SKINPARAM_RE = re.compile(r'^\s*skinparam\s+handwritten\s+(true|false)\s*$', re.IGNORECASE | re.MULTILINE)

# Other skinparams PlantUML now flags as "Please use CSS style instead of skinparam ...".
# We just drop them; the new <style> syntax requires per-element rules which the visual
# style creator doesn't model, and the defaults look fine.
_DEPRECATED_DROP_SKINPARAMS = ('padding',)
_DEPRECATED_DROP_RE = re.compile(
    r'^\s*skinparam\s+(' + '|'.join(_DEPRECATED_DROP_SKINPARAMS) + r')\s+[^\n]*$',
    re.IGNORECASE | re.MULTILINE,
)


def _sanitize_source(source: str) -> str:
    """Remove/rewrite deprecated skinparams so PlantUML doesn't emit warning banners."""
    def _hw(match: re.Match) -> str:
        value = match.group(1).lower()
        return '' if value == 'false' else '!option handwritten true'
    out = _HANDWRITTEN_SKINPARAM_RE.sub(_hw, source)
    out = _DEPRECATED_DROP_RE.sub('', out)
    return out


def _extract_svg_dimensions(svg: str) -> tuple[int | None, int | None]:
    width_match = _WIDTH_RE.search(svg)
    height_match = _HEIGHT_RE.search(svg)
    width = int(width_match.group('value')) if width_match else None
    height = int(height_match.group('value')) if height_match else None
    return width, height


def _extract_error_line(stderr: str) -> int | None:
    match = _LINE_RE.search(stderr)
    return int(match.group(1)) if match else None


# PlantUML's "error SVG" always paints the version header in lime green (#33FF02).
_ERROR_SVG_FINGERPRINT = re.compile(r'fill="#33FF02"', re.IGNORECASE)


def _is_error_svg(svg: str | None) -> bool:
    if not svg:
        return False
    # PlantUML stamps the version text in #33FF02 on its error frame.
    return bool(_ERROR_SVG_FINGERPRINT.search(svg))


# Grab the human-readable last red-text line from PlantUML's error SVG — that's the
# real cause (e.g. "Function not found AzureAppService").
_ERROR_TEXT_RE = re.compile(
    r'fill="#FF0000"[^>]*>([^<]+)</text>', re.IGNORECASE,
)


def _extract_error_message(svg: str | None) -> str | None:
    if not svg:
        return None
    matches = _ERROR_TEXT_RE.findall(svg)
    if not matches:
        return None
    # Last red text is usually the most specific cause.
    return matches[-1].strip() or None


def render_svg(
    source: str,
    filename: str = 'diagram.puml',
    global_style: str | None = None,
    classes: list[StyleClass] | None = None,
    *,
    jar_path: str | None = None,
) -> RenderResponse:
    if len(source.encode('utf-8')) > settings.max_source_bytes:
        raise HTTPException(status_code=413, detail='PlantUML source exceeds maximum size')

    safe_name = Path(filename).name or 'diagram.puml'
    if not safe_name.endswith(('.puml', '.plantuml', '.iuml')):
        safe_name = f'{safe_name}.puml'

    try:
        normalized, class_warnings = style_sheet.validate_classes(classes)
    except style_sheet.StyleClassesInvalid as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc

    composed = style_sheet.compose_global_style(normalized, global_style)
    reference_warnings = style_sheet.unresolved_references(source, normalized, composed)
    pre_warnings = class_warnings + reference_warnings

    # Inject the composed style after @startuml if provided.
    effective_source = source
    if composed:
        lines = source.split('\n')
        insert_at = next(
            (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
            0
        )
        lines.insert(insert_at, composed)
        effective_source = '\n'.join(lines)
    effective_source = _sanitize_source(effective_source)
    effective_source = align_font_families(effective_source)

    start = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix='plantpad-render-') as tmp:
        input_path = Path(tmp) / safe_name
        input_path.write_text(effective_source, encoding='utf-8')
        command = [
            settings.java_binary,
            '-DPLANTUML_SECURITY_PROFILE=SECURE',
            '-jar',
            jar_path or settings.plantuml_jar_path,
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
            return RenderResponse(
                ok=False, error='PlantUML render timed out',
                details=f'Timeout after {settings.max_render_seconds}s', warnings=pre_warnings,
            )
        except FileNotFoundError as exc:
            return RenderResponse(ok=False, error='PlantUML runtime not available', details=str(exc), warnings=pre_warnings)

        output_path = input_path.with_suffix('.svg')
        elapsed_ms = int((time.perf_counter() - start) * 1000)
        details_text = (completed.stderr or completed.stdout or '').strip()

        # PlantUML often produces an "error SVG" even on failure — it visualises the bad source
        # and underlines the offending token. Surfacing that gives the user a far more useful
        # error than our generic text would.
        error_svg: str | None = None
        if output_path.exists():
            try:
                content = output_path.read_text(encoding='utf-8')
                if content:
                    error_svg = content
            except OSError:
                pass

        if completed.returncode != 0 or not output_path.exists() or _is_error_svg(error_svg):
            extracted = _extract_error_message(error_svg) if error_svg else None
            display_error = extracted or 'PlantUML render failed'
            display_details = details_text or 'PlantUML reported an error rendering this diagram.'
            width, height = (None, None)
            if error_svg:
                width, height = _extract_svg_dimensions(error_svg)
            return RenderResponse(
                ok=False,
                svg=error_svg,
                width=width,
                height=height,
                error=display_error,
                line=_extract_error_line(details_text) or _extract_error_line(error_svg or ''),
                details=display_details,
                render_ms=elapsed_ms,
                warnings=pre_warnings,
            )

        svg = error_svg or ''
        width, height = _extract_svg_dimensions(svg)
        warnings = pre_warnings + ([details_text] if details_text else [])
        return RenderResponse(ok=True, svg=svg, width=width, height=height, render_ms=elapsed_ms, warnings=warnings)
