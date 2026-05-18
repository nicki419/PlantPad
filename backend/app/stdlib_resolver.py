"""Make `!include <library/path>` Just Work — plus several other AI-output forgiveness layers.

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

import contextvars
import json
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Optional

from .config import settings

# Per-request log of every fix we applied. The renderer drains this after
# each call so users see exactly what we did for them — builds trust + helps
# debug remaining issues. Stored in a contextvar so concurrent renders don't
# stomp each other (live preview keystrokes can overlap).
_applied_fixes: contextvars.ContextVar[list[str]] = contextvars.ContextVar(
    'plantpad_applied_fixes', default=None,
)


def _note(fix: str) -> None:
    log = _applied_fixes.get()
    if log is not None and fix not in log:
        log.append(fix)


def consume_applied_fixes() -> list[str]:
    """Drain the per-request fix log. Caller (renderer) takes ownership."""
    log = _applied_fixes.get() or []
    _applied_fixes.set([])
    return log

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
    'gcp':           'https://raw.githubusercontent.com/davidholsgrove/gcp-icons-for-plantuml/master/dist/',
    'ibm':           'https://raw.githubusercontent.com/IBM/ibm-cloud-architecture-icons-for-plantuml/main/',
    'k8s':           'https://raw.githubusercontent.com/dcasati/kubernetes-PlantUML/master/dist/',
    'kubernetes':    'https://raw.githubusercontent.com/dcasati/kubernetes-PlantUML/master/dist/',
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
    'gcp':           'https://api.github.com/repos/davidholsgrove/gcp-icons-for-plantuml/contents/dist?ref=master',
    'k8s':           'https://api.github.com/repos/dcasati/kubernetes-PlantUML/contents/dist/',
    'kubernetes':    'https://api.github.com/repos/dcasati/kubernetes-PlantUML/contents/dist/',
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

# Filename aliases per library. AI assistants often append product
# qualifiers that aren't in the real filename (eg. SimpleStorageServiceS3
# instead of SimpleStorageService). The squeeze-fuzzy matcher only
# tolerates case + separator drift, so we hard-code the common drift here.
FILE_ALIASES: dict[str, dict[str, str]] = {
    'awslib': {
        # The v18+ catalogue dropped the trailing "S3" — files are now just
        # SimpleStorageService.puml etc.
        'Storage/SimpleStorageServiceS3.puml':       'Storage/SimpleStorageService.puml',
        'Storage/S3.puml':                           'Storage/SimpleStorageService.puml',
        'Storage/SimpleStorageS3.puml':              'Storage/SimpleStorageService.puml',
    },
    'azure': {
        'Database/AzureSQL.puml':                    'Databases/AzureSql.puml',
        'Database/AzureSqlDatabase.puml':            'Databases/AzureSqlDatabase.puml',
        'Database/AzureCosmosDB.puml':               'Databases/AzureCosmosDb.puml',
        'Database/AzureCosmosDb.puml':               'Databases/AzureCosmosDb.puml',
    },
    'gcp': {},
}

# Implicit prerequisites — when the source includes ANY file under one
# of these library prefixes, we also auto-include the library's common
# file (which defines the colour / coloring macros the entity files rely
# on). Without this an isolated `!include <azure/Compute/AzureAppService>`
# parses but render fails because AZURE_SYMBOL_COLOR / AzureEntityColoring
# are undefined.
IMPLICIT_PREREQS: dict[str, list[str]] = {
    'azure':       ['<azure/AzureCommon.puml>'],
    'awslib':      ['<awslib/AWSCommon.puml>'],
    'gcp':         ['<gcp/GCPCommon.puml>'],
    'kubernetes':  ['<kubernetes/kubernetes_Common.puml>'],
    'c4':          [],  # the user always names the specific C4 file
}

# Matches `!include <library/path>` and `!include_many <library/path>` etc.
# Group 1 = leading whitespace; group 2 = include keyword; group 3 = target.
INCLUDE_RE = re.compile(
    r'^(\s*)(!include(?:_many|sub)?)\s+<([^>\n]+)>\s*$',
    re.MULTILINE,
)

# Captures a `!define MacroName(arg1, arg2, ...) body` declaration. Allows
# whitespace tolerance and supports `!definelong` separately (those have
# multi-line bodies we don't try to re-export).
MACRO_DEF_RE = re.compile(
    r'^[ \t]*!define[ \t]+([A-Za-z_]\w*)[ \t]*\(([^)]*)\)',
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

    # 0. Explicit filename alias (the highest-confidence override).
    aliased = FILE_ALIASES.get(library, {}).get(path)
    if aliased and aliased not in out:
        out.append(aliased)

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

    requested_stem = Path(path).stem
    for candidate in _candidates(library, path):
        url = base + candidate
        body = _fetch(url)
        if body is None:
            continue
        try:
            text = body.decode('utf-8', errors='replace')
        except Exception:
            continue
        if candidate != path:
            _note(f"Resolved <{library}/{path}> → upstream <{library}/{candidate}>")
        # Recursively resolve transitive includes BEFORE we cache so the
        # cached copy stays self-contained.
        text = _resolve(text, depth + 1)
        # Inject case aliases if upstream filename casing differs from what
        # the user typed (eg. requested AzureSQL.puml, upstream AzureSql.puml).
        text = _synthesize_case_aliases(text, requested_stem, Path(candidate).stem)
        # Inject 1-/2-arg overloads so AI-style shorthand calls work.
        text = _synthesize_overloads(text)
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


def _synthesize_case_aliases(text: str, requested_stem: str, actual_stem: str) -> str:
    """When fuzzy resolution maps `AzureSQL.puml` → `AzureSql.puml`, the file
    defines `AzureSql(...)` macros — but the user types `AzureSQL(...)` in
    their diagram. PlantUML is case-sensitive on macro names, so we need to
    add aliases that let the user's spelling resolve to the file's spelling.
    """
    if requested_stem == actual_stem:
        return text
    # Find every arity the actual macro is defined at.
    arities: dict[str, set[int]] = {}
    for m in MACRO_DEF_RE.finditer(text):
        name = m.group(1)
        if name != actual_stem:
            continue
        args_text = m.group(2).strip()
        n_args = 0 if not args_text else len([a for a in args_text.split(',') if a.strip()])
        arities.setdefault(name, set()).add(n_args)
    if actual_stem not in arities:
        return text
    additions: list[str] = []
    for n in sorted(arities[actual_stem]):
        if n == 0:
            additions.append(f'!define {requested_stem}() {actual_stem}()')
            continue
        params = ', '.join(f'a{i+1}' for i in range(n))
        additions.append(f'!define {requested_stem}({params}) {actual_stem}({params})')
    if not additions:
        return text
    _note(f"Case alias: {requested_stem} → {actual_stem}")
    banner = f"' --- plantpad-stdlib-resolver: case alias {requested_stem} → {actual_stem} ---"
    return text + '\n\n' + banner + '\n' + '\n'.join(additions) + '\n'


def _synthesize_overloads(text: str) -> str:
    """Inject lower-arity overloads for macros that only have 3+/4+ arg forms.

    The Azure / AWS / K8s stdlibs define each entity macro with three or four
    required arguments — `MacroName(alias, label, techn[, descr])`. AI
    assistants frequently emit shorthand like `AzureAppService(web_app)`
    with just an alias, which PlantUML rejects as "Function not found".

    For every macro that has a 3-arg or 4-arg form but no 1-arg / 2-arg
    form, we append:
        !define MacroName(e_alias) MacroName(e_alias, e_alias, "")
        !define MacroName(e_alias, e_label) MacroName(e_alias, e_label, "")

    The defaults use the alias as a fallback label so the diagram renders
    something readable. PlantUML overloads by arity, so this never
    conflicts with the existing 3-/4-arg definitions.
    """
    arities: dict[str, set[int]] = {}
    for m in MACRO_DEF_RE.finditer(text):
        name = m.group(1)
        args_text = m.group(2).strip()
        n_args = 0 if not args_text else len([a for a in args_text.split(',') if a.strip()])
        arities.setdefault(name, set()).add(n_args)

    additions: list[str] = []
    for name, seen in arities.items():
        # Only synthesise when the macro looks like an entity-style helper
        # (3+ args). Don't touch macros that are already low-arity (those
        # are probably already shorthand or have a different intent).
        if not any(n >= 3 for n in seen):
            continue
        if 1 not in seen:
            additions.append(f'!define {name}(e_alias) {name}(e_alias, e_alias, "")')
        if 2 not in seen:
            additions.append(f'!define {name}(e_alias, e_label) {name}(e_alias, e_label, "")')

    if not additions:
        return text
    macro_names = sorted({a.split('(')[0].removeprefix('!define ').strip() for a in additions})
    _note(f"Added shorthand 1-/2-arg overloads for: {', '.join(macro_names)}")
    banner = "' --- plantpad-stdlib-resolver: synthesised low-arity overloads ---"
    return text + '\n\n' + banner + '\n' + '\n'.join(additions) + '\n'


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


# Known macro names → the stdlib include that provides them. When the user
# calls one of these macros without the matching `!include <X>` in their
# source (a common AI mistake), we auto-inject the include so the diagram
# renders. Order matters when multiple macros map to the same include —
# first wins.
AUTOINCLUDE: list[tuple[str, str]] = [
    # C4 Context — Person, System, etc.
    ('Person',            '<c4/C4_Container.puml>'),
    ('Person_Ext',        '<c4/C4_Container.puml>'),
    ('System',            '<c4/C4_Container.puml>'),
    ('System_Ext',        '<c4/C4_Container.puml>'),
    ('Container',         '<c4/C4_Container.puml>'),
    ('Container_Ext',     '<c4/C4_Container.puml>'),
    ('Container_Boundary','<c4/C4_Container.puml>'),
    ('Component',         '<c4/C4_Component.puml>'),
    ('Component_Ext',     '<c4/C4_Component.puml>'),
    ('Rel',               '<c4/C4_Container.puml>'),
    ('Rel_U',             '<c4/C4_Container.puml>'),
    ('Rel_D',             '<c4/C4_Container.puml>'),
    ('Rel_L',             '<c4/C4_Container.puml>'),
    ('Rel_R',             '<c4/C4_Container.puml>'),
    ('Boundary',          '<c4/C4_Container.puml>'),
    ('System_Boundary',   '<c4/C4_Container.puml>'),
    ('Enterprise_Boundary','<c4/C4_Container.puml>'),
]


def _auto_inject_includes(source: str) -> str:
    """Scan the source for macro calls that need a stdlib include the user
    forgot. Inject the include after the `@startuml` line.

    Conservative: only injects if the macro is called AND no equivalent
    include is already present. Multiple macros may map to the same include
    — we dedupe so each gets added at most once.
    """
    needed: list[str] = []
    seen_includes: set[str] = set()
    for include in INCLUDE_RE.finditer(source):
        seen_includes.add(include.group(3).strip())

    # Don't re-add an include that's already present (in any form).
    def already_has(include: str) -> bool:
        target = include.strip('<>')
        for s in seen_includes:
            if s == target:
                return True
            # Same library + similar file — eg. <c4/C4_Container.puml> vs <C4/C4_Context.puml>
            if target.split('/')[0].lower() == s.split('/')[0].lower():
                return True
        return False

    for macro, include in AUTOINCLUDE:
        # \b doesn't quite work because macro names like `Rel_U` end in word
        # chars but we want to match `Rel_U(`. Look ahead for `(`.
        if re.search(rf'(?<![\w.]){re.escape(macro)}\s*\(', source):
            if include not in needed and not already_has(include):
                needed.append(include)

    if not needed:
        return source
    _note(f"Auto-included missing stdlib for detected macros: {', '.join(needed)}")
    lines = source.split('\n')
    insert_at = next(
        (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
        0,
    )
    banner = "' plantpad-stdlib-resolver: auto-injected for detected macros"
    inject = [banner] + [f'!include {inc}' for inc in needed]
    return '\n'.join(lines[:insert_at] + inject + lines[insert_at:])


# Smart quotes / fancy punctuation AI models often emit when generating
# PlantUML code in chat (Markdown renderers replace `"x"` with `“x”`).
# PlantUML doesn't recognise these and silently drops the labels.
_SMART_QUOTE_MAP = {
    '“': '"',  # left double quote
    '”': '"',  # right double quote
    '„': '"',  # double low-9
    '‘': "'",  # left single quote
    '’': "'",  # right single quote / apostrophe
    '«': '"',  # left guillemet
    '»': '"',  # right guillemet
}

# Unicode arrows some models prefer. PlantUML only knows ASCII. We
# intentionally don't touch em-dash / en-dash here — replacing `—` with
# `--` could collide with PlantUML's relation syntax in prose-heavy
# diagrams, and the visual diff is small.
_UNICODE_ARROW_MAP = {
    '→': '->',   # rightwards arrow
    '⇒': '==>',  # rightwards double arrow
    '←': '<-',
    '⇐': '<==',
    '↑': '-up->',
    '↓': '-down->',
}


def _normalize_unicode(source: str) -> str:
    """Replace smart quotes, unicode arrows, em-dashes etc. with their ASCII
    equivalents PlantUML actually understands."""
    out = source
    quote_hits = 0
    for fancy, ascii_ in _SMART_QUOTE_MAP.items():
        if fancy in out:
            quote_hits += out.count(fancy)
            out = out.replace(fancy, ascii_)
    arrow_hits = 0
    for fancy, ascii_ in _UNICODE_ARROW_MAP.items():
        if fancy in out:
            arrow_hits += out.count(fancy)
            out = out.replace(fancy, ascii_)
    if quote_hits:
        _note(f"Normalised {quote_hits} smart-quote character(s) to ASCII")
    if arrow_hits:
        _note(f"Normalised {arrow_hits} unicode arrow/dash(es) to ASCII")
    return out


# Diagram-opener directives PlantUML recognises. Used to detect whether the
# user remembered to wrap the source.
_STARTERS = (
    '@startuml', '@startmindmap', '@startgantt', '@startwbs', '@startjson',
    '@startyaml', '@startsalt', '@startregex', '@startdot', '@startditaa',
    '@startchen', '@startebnf', '@startbpm',
)


def _ensure_diagram_wrapping(source: str) -> str:
    """AI tools often emit the diagram body without the `@startuml … @enduml`
    wrapper. PlantUML then shows its 'Welcome to PlantUML!' default. Add the
    wrapper if missing — but only if the source has something diagram-like
    in it, so an empty editor stays empty."""
    stripped = source.strip()
    if not stripped:
        return source
    lower = stripped.lower()
    if any(s in lower for s in _STARTERS):
        return source
    # Only wrap if the source has at least one line that looks like PlantUML
    # syntax (an arrow, a stereotype, a state/class/note keyword, etc.). This
    # avoids wrapping plain prose someone might be pasting.
    looks_like_uml = bool(re.search(
        r'(-->|->|<--|<-|::|<<|>>|^@|^\s*(class|interface|state|note|actor|participant|component|package|namespace|skinparam|title|node|database|rectangle|entity|usecase|object|enum|component|cloud|frame|folder|file|stack|storage|queue|boundary|control|collections|hexagon|abstract|annotation|circle|interface|left to|right to|top to|bottom to|hide|show|scale|skin|footer|header|caption|center|legend|newpage)\b)',
        source, re.IGNORECASE | re.MULTILINE,
    ))
    if not looks_like_uml:
        return source
    _note("Wrapped source with @startuml / @enduml (was missing)")
    return f'@startuml\n{stripped}\n@enduml\n'


# Entity-declaration keywords that AI assistants commonly stick a stray
# `left of X` / `above of X` etc. onto, copying state-diagram syntax into
# a component diagram. We strip the trailing positional modifier so
# PlantUML at least parses the line.
_ENTITY_KEYWORDS = (
    'component', 'node', 'database', 'rectangle', 'frame', 'cloud',
    'folder', 'file', 'storage', 'agent', 'hexagon', 'card', 'stack',
    'queue', 'usecase', 'interface', 'class', 'object', 'enum', 'entity',
    'actor', 'boundary', 'control', 'collections', 'participant',
    'artifact', 'package', 'namespace',
)

# Trailing `(left|right|above|below) of <name>` after an otherwise-valid
# entity declaration.
_POSITION_SUFFIX_RE = re.compile(
    r'^(?P<head>\s*(?:' + '|'.join(_ENTITY_KEYWORDS) + r')\s+[^\n]*?)'
    r'\s+(?P<dir>left|right|above|below)\s+of\s+[A-Za-z_]\w*'
    r'(?P<trail>\s*(?::[^\n]*)?)$',
    re.IGNORECASE | re.MULTILINE,
)

# `A --> "Label" as Alias` (with optional trailing `: edge label`). The AI
# wants to declare a new node inline along with the arrow — PlantUML
# rejects this in component diagrams. We split it into a separate
# declaration plus a clean arrow.
_ARROW_INLINE_AS_RE = re.compile(
    r'^(?P<indent>\s*)'
    r'(?P<src>(?:"[^"]+"|[A-Za-z_]\w*))\s+'
    r'(?P<arrow>[-.<>*o#|+=\[\]]+)\s+'
    r'"(?P<label>[^"]+)"\s+as\s+(?P<alias>[A-Za-z_]\w*)'
    r'(?P<edge>\s*:\s*[^\n]*)?$',
    re.MULTILINE,
)


def _strip_entity_position(source: str) -> str:
    """Drop `(left|right|above|below) of <name>` suffixes from entity
    declarations. PlantUML treats those as state-diagram syntax and
    doesn't accept them on component/class declarations — the layout
    hint is lost, but the diagram renders."""
    hits = [0]
    def _repl(m: re.Match[str]) -> str:
        hits[0] += 1
        return (m.group('head') or '') + (m.group('trail') or '')
    out = _POSITION_SUFFIX_RE.sub(_repl, source)
    if hits[0]:
        _note(f"Stripped {hits[0]} positional modifier(s) PlantUML doesn't accept on component-style declarations")
    return out


def _pick_entity_keyword(source: str) -> str:
    """When we need to inject a node declaration for `A --> X as Y`, pick
    a keyword that matches the diagram style the user is using."""
    if re.search(r'^\s*component\b', source, re.IGNORECASE | re.MULTILINE):
        return 'component'
    if re.search(r'^\s*class\b', source, re.IGNORECASE | re.MULTILINE):
        return 'class'
    if re.search(r'^\s*node\b', source, re.IGNORECASE | re.MULTILINE):
        return 'node'
    if re.search(r'^\s*usecase\b', source, re.IGNORECASE | re.MULTILINE):
        return 'usecase'
    # Rectangle works in nearly every PlantUML diagram type and falls
    # back to a labelled box, so it's a safe default.
    return 'rectangle'


def _split_arrow_inline_as(source: str) -> str:
    """Rewrite `<src> <arrow> "label" as Alias [: edge label]` into a
    separate declaration plus a clean arrow."""
    if not _ARROW_INLINE_AS_RE.search(source):
        return source
    keyword = _pick_entity_keyword(source)
    hits = [0]
    def _repl(m: re.Match[str]) -> str:
        hits[0] += 1
        indent = m.group('indent') or ''
        src = m.group('src')
        arrow = m.group('arrow')
        label = m.group('label')
        alias = m.group('alias')
        edge = m.group('edge') or ''
        return (
            f'{indent}{keyword} "{label}" as {alias}\n'
            f'{indent}{src} {arrow} {alias}{edge}'
        )
    out = _ARROW_INLINE_AS_RE.sub(_repl, source)
    if hits[0]:
        _note(f"Split {hits[0]} arrow-with-inline-`as` into separate {keyword} declaration(s)")
    return out


def _ensure_library_prereqs(source: str) -> str:
    """If the source includes any file under a library that has implicit
    prerequisites, inject the prerequisite includes too. Common case:
    user writes `!include <azure/Compute/AzureAppService.puml>` alone —
    parses, but the file references `AZURE_SYMBOL_COLOR` and
    `AzureEntityColoring` defined in `<azure/AzureCommon.puml>`, which
    isn't included, so render fails. We slip the common in for them."""
    present: set[str] = set()
    for m in INCLUDE_RE.finditer(source):
        present.add(m.group(3).strip())

    needed: list[str] = []
    for library, prereqs in IMPLICIT_PREREQS.items():
        # Does the source use this library?
        if not any(p.startswith(f'{library}/') for p in present):
            continue
        for prereq in prereqs:
            target = prereq.strip('<>').strip()
            if target in present:
                continue
            needed.append(prereq)
            present.add(target)

    if not needed:
        return source

    _note(f"Auto-included stdlib prerequisites: {', '.join(needed)}")

    lines = source.split('\n')
    # Inject right after @startuml. Each prereq goes on its own line.
    insert_at = next(
        (i + 1 for i, line in enumerate(lines) if line.strip().startswith('@startuml')),
        0,
    )
    banner = "' plantpad-stdlib-resolver: auto-included library prerequisites"
    inject = [banner] + [f'!include {p}' for p in needed]
    return '\n'.join(lines[:insert_at] + inject + lines[insert_at:])


def preprocess(source: str) -> str:
    """Public entry point: resolve stdlib includes in the given source and
    return rewritten source ready for PlantUML. Idempotent — re-processing
    already-rewritten source is a no-op because file-path includes don't
    match INCLUDE_RE."""
    # Reset the per-request fix log so we can report what we did.
    _applied_fixes.set([])
    # Step 0: cheap text normalisations (smart quotes, unicode arrows).
    source = _normalize_unicode(source)
    # Step 1: wrap @startuml/@enduml if missing.
    source = _ensure_diagram_wrapping(source)
    # Step 2: drop AI-hallucinated state-diagram positional modifiers on
    # component/class declarations. Cheap regex, no false positives on
    # valid PlantUML (positional modifiers there mean something else).
    source = _strip_entity_position(source)
    # Step 3: split `A --> "X" as Y` into a separate node declaration +
    # clean arrow. PlantUML rejects the inline form in component diagrams.
    source = _split_arrow_inline_as(source)
    # Step 4: auto-inject any missing well-known includes the user forgot.
    # Done BEFORE resolution so the injected `!include <c4/...>` gets the
    # same fetch + cache + rewrite treatment as everything else.
    source = _auto_inject_includes(source)
    # Step 5: auto-inject library prerequisites (Azure/AWS/GCP commons)
    # for users who only included a specific entity file.
    source = _ensure_library_prereqs(source)
    # Step 6: resolve every `!include <library/path>` to a cached file.
    return _resolve(source, depth=0)
