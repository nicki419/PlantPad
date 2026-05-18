"""Make `!include <library/path>` Just Work.

PlantUML's bundled stdlib only carries certain file names — and they don't
always match what AI assistants or humans guess. Example: the user writes
`!include <azure/Database/AzureSQL.puml>` (singular Database, uppercase QL).
The real path in Azure-PlantUML v2.2.0 is `Databases/AzureSql.puml`. PlantUML
silently fails and the user sees a cryptic "cannot include" error.

This module pre-processes user source before render:

  1. For every `!include <library/path>` directive in a library we know about,
     check the on-disk cache (`/data/stdlib-cache/<library>/<path>`).
  2. Cache miss → fetch from upstream raw URL (e.g. raw.githubusercontent.com).
     We try the exact path first, then walk a small set of common
     fix-ups (Database → Databases, case-insensitive filename match via the
     GitHub Contents API).
  3. On success, rewrite the include in the source to point at the cached
     file using `!include "absolute/path"`. PlantUML then resolves it as a
     plain file, bypassing the bundled stdlib entirely.
  4. Recursively process the fetched file's own `!include <X>` directives so
     transitive deps don't fall back to the bundled stdlib mid-flight.

Resolution is best-effort: anything we can't fetch is passed through
unchanged so PlantUML can produce its own error.
"""
from __future__ import annotations

import json
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Optional

from .config import settings

# Library → raw-content base URL. Trailing slash required.
UPSTREAM_RAW: dict[str, str] = {
    'archimate':     'https://raw.githubusercontent.com/plantuml-stdlib/Archimate-PlantUML/master/',
    'aws':           'https://raw.githubusercontent.com/milo-minderbinder/AWS-PlantUML/master/dist/',
    'awslib':        'https://raw.githubusercontent.com/awslabs/aws-icons-for-plantuml/main/dist/',
    'awslib14':      'https://raw.githubusercontent.com/awslabs/aws-icons-for-plantuml/v14.0/dist/',
    'awslib20':      'https://raw.githubusercontent.com/awslabs/aws-icons-for-plantuml/v20.0/dist/',
    'azure':         'https://raw.githubusercontent.com/plantuml-stdlib/Azure-PlantUML/master/dist/',
    'c4':            'https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/',
    'cloudinsight':  'https://raw.githubusercontent.com/Crashedmind/PlantUML-icons-Cloudinsight/master/',
    'cloudogu':      'https://raw.githubusercontent.com/cloudogu/plantuml-cloudogu-sprites/master/',
    'eip':           'https://raw.githubusercontent.com/plantuml-stdlib/EIP-PlantUML/main/dist/',
    'elastic':       'https://raw.githubusercontent.com/Crashedmind/PlantUML-icons-Elastic/master/',
    'gcp':           'https://raw.githubusercontent.com/davidholsgrove/gcp-icons-for-plantuml/main/dist/',
    'ibm':           'https://raw.githubusercontent.com/IBM/ibm-cloud-architecture-icons-for-plantuml/main/',
    'k8s':           'https://raw.githubusercontent.com/dcasati/kubernetes-PlantUML/master/dist/',
    'kubernetes':    'https://raw.githubusercontent.com/michiel/plantuml-kubernetes-sprites/master/',
    'logos':         'https://raw.githubusercontent.com/dofuuz/plantuml-logos/master/',
    'material':      'https://raw.githubusercontent.com/Crashedmind/PlantUML-Material/master/',
    'office':        'https://raw.githubusercontent.com/Roemer/plantuml-office/master/office/',
    'osa':           'https://raw.githubusercontent.com/Crashedmind/PlantUML-icons-OpenSecurityArchitecture/master/',
    'tupadr3':       'https://raw.githubusercontent.com/tupadr3/plantuml-icon-font-sprites/master/',
}

# GitHub Contents API base for each library so we can do case-insensitive
# directory lookups when the literal path 404s.
UPSTREAM_API: dict[str, str] = {
    'archimate':     'https://api.github.com/repos/plantuml-stdlib/Archimate-PlantUML/contents/',
    'aws':           'https://api.github.com/repos/milo-minderbinder/AWS-PlantUML/contents/dist/',
    'awslib':        'https://api.github.com/repos/awslabs/aws-icons-for-plantuml/contents/dist/',
    'awslib14':      'https://api.github.com/repos/awslabs/aws-icons-for-plantuml/contents/dist?ref=v14.0',
    'awslib20':      'https://api.github.com/repos/awslabs/aws-icons-for-plantuml/contents/dist?ref=v20.0',
    'azure':         'https://api.github.com/repos/plantuml-stdlib/Azure-PlantUML/contents/dist/',
    'c4':            'https://api.github.com/repos/plantuml-stdlib/C4-PlantUML/contents/',
    'gcp':           'https://api.github.com/repos/davidholsgrove/gcp-icons-for-plantuml/contents/dist/',
    'k8s':           'https://api.github.com/repos/dcasati/kubernetes-PlantUML/contents/dist/',
    'kubernetes':    'https://api.github.com/repos/michiel/plantuml-kubernetes-sprites/contents/',
    'office':        'https://api.github.com/repos/Roemer/plantuml-office/contents/office/',
    'tupadr3':       'https://api.github.com/repos/tupadr3/plantuml-icon-font-sprites/contents/',
}

# Directory-level aliases — paths AI / humans commonly get wrong. Applied
# per library when the literal path fails. Keys are case-sensitive.
DIR_ALIASES: dict[str, dict[str, str]] = {
    'azure': {
        'Database':   'Databases',
        'Storages':   'Storage',
        'Computes':   'Compute',
        'Networking': 'Networking',  # keep — common-typo target
    },
    'aws': {},
    'awslib': {},
}

# Matches `!include <library/path>` and `!include_many <library/path>` etc.
# Group 1 = leading whitespace; group 2 = include keyword; group 3 = target.
INCLUDE_RE = re.compile(
    r'^(\s*)(!include(?:_many|sub)?)\s+<([^>\n]+)>\s*$',
    re.MULTILINE,
)

# Directory-listing cache — module-global so concurrent requests share it.
_dir_cache: dict[str, list[str]] = {}
_dir_cache_lock = threading.Lock()

# Per-process negative-resolution cache so we don't hammer GitHub when a
# truly missing file is included on every keystroke.
_miss_cache: set[tuple[str, str]] = set()
_miss_cache_lock = threading.Lock()

# Recursion guard for nested includes.
_MAX_DEPTH = 6
# Network timeout per fetch — kept short so a flaky GitHub doesn't hold
# up the editor's live preview.
_TIMEOUT = 8


def _cache_dir() -> Path:
    d = settings.data_dir / 'stdlib-cache'
    d.mkdir(parents=True, exist_ok=True)
    return d


def _safe_under(base: Path, target: Path) -> bool:
    try:
        target.resolve().relative_to(base.resolve())
        return True
    except ValueError:
        return False


def _fetch(url: str) -> Optional[bytes]:
    req = urllib.request.Request(url, headers={'User-Agent': 'PlantPad-stdlib-resolver/1.0'})
    try:
        with urllib.request.urlopen(req, timeout=_TIMEOUT) as resp:
            if resp.status != 200:
                return None
            return resp.read()
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        return None
    except Exception:
        return None


def _list_dir(library: str, subdir: str) -> list[str]:
    """List filenames in <library>/<subdir> via the GitHub Contents API.
    Returns [] for unknown libraries or network failures."""
    api_base = UPSTREAM_API.get(library)
    if not api_base:
        return []
    cache_key = f'{library}:{subdir}'
    with _dir_cache_lock:
        if cache_key in _dir_cache:
            return _dir_cache[cache_key]
    # GitHub Contents API: append the subdir; if api_base already has ?ref=,
    # we need to splice the path before the query string.
    if '?' in api_base:
        base, _, query = api_base.partition('?')
        url = f'{base.rstrip("/")}/{subdir.strip("/")}?{query}' if subdir else api_base
    else:
        url = f'{api_base.rstrip("/")}/{subdir.strip("/")}'
    raw = _fetch(url)
    if raw is None:
        with _dir_cache_lock:
            _dir_cache[cache_key] = []
        return []
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return []
    names = [item['name'] for item in data if isinstance(item, dict) and 'name' in item]
    with _dir_cache_lock:
        _dir_cache[cache_key] = names
    return names


def _candidates(library: str, path: str) -> list[str]:
    """Generate candidate relative paths (most-likely first) to try when the
    user's literal path fails. Always includes the original."""
    out: list[str] = [path]
    parts = path.split('/')
    if len(parts) < 2:
        return out
    dirname = '/'.join(parts[:-1])
    filename = parts[-1]

    # 1. Apply directory aliases.
    aliased_dir = dirname
    for wrong, right in DIR_ALIASES.get(library, {}).items():
        if dirname == wrong or dirname.startswith(wrong + '/'):
            aliased_dir = right + dirname[len(wrong):]
            out.append(f'{aliased_dir}/{filename}')
            break

    # 2. Case-insensitive filename match against the (aliased) directory.
    listing = _list_dir(library, aliased_dir)
    if listing:
        # Exact match first.
        if filename in listing:
            cand = f'{aliased_dir}/{filename}'
            if cand not in out:
                out.append(cand)
        else:
            target_lc = filename.lower()
            # Direct case-insensitive match.
            for name in listing:
                if name.lower() == target_lc:
                    out.append(f'{aliased_dir}/{name}')
                    break
            else:
                # Squeeze: drop separators + lower for fuzzy match. e.g.
                # "AzureSQL.puml" → "azuresql.puml" should match "AzureSql.puml".
                def squeeze(s: str) -> str:
                    return re.sub(r'[^a-z0-9.]', '', s.lower())
                target_sq = squeeze(filename)
                for name in listing:
                    if squeeze(name) == target_sq:
                        out.append(f'{aliased_dir}/{name}')
                        break

    return out


def _ensure_cached(library: str, path: str, depth: int) -> Optional[Path]:
    """Return a cached file path for <library>/<path>, fetching from upstream
    if necessary. Returns None for unresolvable includes."""
    base = UPSTREAM_RAW.get(library)
    if not base:
        return None
    cache_root = _cache_dir() / library
    target = cache_root / path
    if not _safe_under(cache_root, target):
        return None
    if target.exists() and target.stat().st_size > 0:
        return target
    miss_key = (library, path)
    with _miss_cache_lock:
        if miss_key in _miss_cache:
            return None

    for candidate in _candidates(library, path):
        url = base + candidate
        body = _fetch(url)
        if body is None:
            continue
        try:
            text = body.decode('utf-8', errors='replace')
        except Exception:
            continue
        # Recursively resolve transitive includes BEFORE we cache so the
        # cached copy stays self-contained.
        text = _resolve(text, depth + 1)
        # Write the cached file under the USER'S requested path so the
        # rewrite step always finds it, even if upstream lives at a
        # different path.
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            target.write_text(text, encoding='utf-8')
        except OSError:
            return None
        return target

    with _miss_cache_lock:
        _miss_cache.add(miss_key)
    return None


def _resolve(text: str, depth: int) -> str:
    if depth > _MAX_DEPTH:
        return text

    def replace(m: re.Match[str]) -> str:
        indent = m.group(1)
        keyword = m.group(2)
        target = m.group(3).strip()
        if '/' not in target:
            return m.group(0)  # not library/path
        library, _, path = target.partition('/')
        local = _ensure_cached(library, path, depth)
        if local is None:
            return m.group(0)  # leave alone — PlantUML will surface its own error
        # PlantUML 1.2026+ rejects `!include "/abs/path"` (the quoted form is
        # treated as a string literal, not a file path). Use the unquoted
        # form which is parsed as a file path. Safe because our cache dir
        # is fixed and contains no spaces.
        return f'{indent}{keyword} {local.as_posix()}'

    return INCLUDE_RE.sub(replace, text)


def preprocess(source: str) -> str:
    """Public entry point: resolve stdlib includes in the given source and
    return rewritten source ready for PlantUML. Idempotent — re-processing
    already-rewritten source is a no-op because file-path includes don't
    match INCLUDE_RE."""
    return _resolve(source, depth=0)
