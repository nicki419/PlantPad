"""Keep the physical font used to size a diagram the same as the one that paints it.

PlantUML measures labels with AWT, but CairoSVG paints them using fontconfig. Rewrite
requested families to a physical face both stacks resolve so that boxes are sized for
what gets painted. Align both legacy font-name skinparams and FontName declarations
in <style> blocks. Only faces the JVM loads (RUNTIME_FONT_FAMILIES) are valid targets.
"""

from __future__ import annotations

import logging
import re
import subprocess
from functools import lru_cache

logger = logging.getLogger(__name__)

# Families installed in the runtime image that OpenJDK/AWT also resolves, validated by
# the docs/repro/pdf-text-overflow measurements. Keep in sync with the Dockerfile.
RUNTIME_FONT_FAMILIES = frozenset({'DejaVu Sans', 'DejaVu Serif', 'DejaVu Sans Mono'})

_FONT_SKINPARAM_RE = re.compile(
    r'^(?P<prefix>[^\S\r\n]*skinparam[^\S\r\n]+\w*FontName[^\S\r\n]+)'
    r'(?P<quote>["\'])?'
    # Quoted values can contain the other quote; unquoted values end on a non-space.
    r'(?P<family>(?(quote)(?:(?!(?P=quote))[^\r\n])+|[^\s"\'](?:[^"\'\r\n]*[^\s"\'])?))'
    r'(?P<close>(?(quote)(?P=quote)))[^\S\r\n]*\r?$',
    re.IGNORECASE | re.MULTILINE,
)


# Skip PlantUML comments before looking for actual stylesheet tags.
_STYLE_REGION_RE = re.compile(
    r"/'[\s\S]*?'/|^[ \t]*'[^\r\n]*|^[ \t]*<style>(?P<body>[\s\S]*?)</style>",
    re.IGNORECASE | re.MULTILINE,
)
_FONT_STYLE_RE = re.compile(
    r"/\*[\s\S]*?\*/|/'[\s\S]*?'/|^[ \t]*'[^\r\n]*|"
    # Match either a property on its own line or a nested inline rule.
    r'^[ \t]*(?:[\w.-]+[ \t]*\{[ \t]*)*FontName[ \t]+'
    r'(?P<quote>["\'])?'
    r'(?P<family>(?(quote)(?:(?!(?P=quote))[^\r\n])+|[^\s"\'{}](?:[^"\'{}\r\n]*[^\s"\'{}])?))'
    r'(?(quote)(?P=quote))(?=[ \t]*(?:\}|\r?$))',
    re.IGNORECASE | re.MULTILINE,
)


@lru_cache(maxsize=64)
def resolve_font_family(family: str) -> str | None:
    """Return fontconfig's physical family if the runtime JVM can also use it."""
    if family in RUNTIME_FONT_FAMILIES:
        return family
    if '\x00' in family:
        return None
    try:
        completed = subprocess.run(
            ['fc-match', '--format=%{family}', '--', family],
            capture_output=True, text=True, timeout=2.0, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if completed.returncode != 0:
        return None

    resolved = completed.stdout.partition(',')[0].strip()
    return resolved if resolved in RUNTIME_FONT_FAMILIES else None


def _align_matches(source: str, pattern: re.Pattern[str]) -> str:
    chunks: list[str] = []
    offset = 0
    for match in pattern.finditer(source):
        family = match['family']
        if family is None:  # A comment matched by the stylesheet pattern.
            continue
        resolved = resolve_font_family(family)
        if resolved is None or resolved == family:
            continue
        logger.debug('Aligning PlantUML font family %r to %r', family, resolved)
        start, end = match.span('family')
        chunks.extend((source[offset:start], resolved))
        offset = end
    if not chunks:
        return source
    chunks.append(source[offset:])
    return ''.join(chunks)


def align_font_families(source: str) -> str:
    """Rewrite resolvable font declarations without changing surrounding source."""
    source = _align_matches(source, _FONT_SKINPARAM_RE)
    chunks: list[str] = []
    offset = 0
    for region in _STYLE_REGION_RE.finditer(source):
        body = region['body']
        if body is None:
            continue
        aligned = _align_matches(body, _FONT_STYLE_RE)
        if aligned is body:
            continue
        start, end = region.span('body')
        chunks.extend((source[offset:start], aligned))
        offset = end
    if not chunks:
        return source
    chunks.append(source[offset:])
    return ''.join(chunks)
