"""Expose the PlantUML stdlib catalog so the editor can help users find the
right `!include <...>` path.

The stdlib ships inside `plantuml.jar` (bundled `.spm` packs that PlantUML
expands at preprocess time). We can't easily decode those packs here, but
`java -jar plantuml.jar -stdlib` prints every library name + version + the
upstream GitHub repo. That gives users a discoverable starting point — they
click a library, land on the GitHub repo, and see the real file tree.

Cached once at startup so we don't shell out per request.
"""
from __future__ import annotations

import re
import subprocess
from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel

from .config import settings

router = APIRouter(prefix='/api/stdlib', tags=['stdlib'])


class StdlibLibrary(BaseModel):
    name: str
    version: Optional[str] = None
    delivered_by: Optional[str] = None


class StdlibCatalog(BaseModel):
    libraries: list[StdlibLibrary]
    source: str = 'plantuml -stdlib'


_cache: list[StdlibLibrary] | None = None


def _parse_stdlib_output(text: str) -> list[StdlibLibrary]:
    """`plantuml -stdlib` output looks like:

        adaml
        Version null
        Delivered by null
        \n
        archimate
        Version 3.2.2
        Delivered by https://github.com/plantuml-stdlib/Archimate-PlantUML

    Three lines per library, separated by blanks. We tolerate missing
    Version/Delivered lines so a future format change degrades gracefully.
    """
    libraries: list[StdlibLibrary] = []
    current: dict[str, str | None] = {'name': None, 'version': None, 'delivered_by': None}

    def flush() -> None:
        if current['name']:
            libraries.append(StdlibLibrary(
                name=current['name'],
                version=current['version'] if current['version'] not in (None, 'null') else None,
                delivered_by=current['delivered_by'] if current['delivered_by'] not in (None, 'null') else None,
            ))
        current['name'] = None
        current['version'] = None
        current['delivered_by'] = None

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            flush()
            continue
        version_match = re.match(r'^Version\s+(.+)$', line)
        delivered_match = re.match(r'^Delivered by\s+(.+)$', line)
        if version_match:
            current['version'] = version_match.group(1).strip()
        elif delivered_match:
            current['delivered_by'] = delivered_match.group(1).strip()
        else:
            # New library — flush the previous one first.
            if current['name']:
                flush()
            current['name'] = line
    flush()
    return libraries


def _load_catalog() -> list[StdlibLibrary]:
    try:
        completed = subprocess.run(
            [settings.java_binary, '-jar', settings.plantuml_jar_path, '-stdlib'],
            text=True,
            capture_output=True,
            timeout=15,
            check=False,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return []
    output = completed.stdout or ''
    return _parse_stdlib_output(output)


def warm_cache() -> None:
    """Called once at FastAPI startup to populate the cache off the
    request path."""
    global _cache
    _cache = _load_catalog()


@router.get('', response_model=StdlibCatalog)
def get_stdlib_catalog() -> StdlibCatalog:
    """Return every PlantUML stdlib library available in the bundled jar.

    The `delivered_by` URL points at the upstream GitHub repo where the
    actual file tree (and therefore the legal `!include <library/path>`
    paths) lives. This is the discoverability surface for the editor's
    "stdlib explorer" hint card.
    """
    global _cache
    if _cache is None:
        _cache = _load_catalog()
    return StdlibCatalog(libraries=_cache)
