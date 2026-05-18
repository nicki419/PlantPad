"""Render-error diagnosis.

When PlantUML rejects a source, the error message it returns is often
unhelpful — "Syntax Error? (Assumed diagram type: component)" leaves the
user guessing. This module pattern-matches the error + source to produce
**structured, actionable** suggestions the UI can render as cards under
the error banner.

Each suggestion has:
  * `title`     - one-line summary the user sees first
  * `body`      - 1-3 sentence explanation
  * `line`      - optional 1-indexed line in the user's source to focus
  * `fix`       - optional `{ description, original, replacement }`
                   the UI can offer as a one-click "apply" button

The diagnoser is best-effort and never raises — if it can't make sense
of the error it returns an empty list and we fall back to the raw error
banner.
"""
from __future__ import annotations

import re
from typing import Any, Optional


# ── Patterns we recognise ────────────────────────────────────────────────


_INCLUDE_FAIL_RE = re.compile(r'cannot\s+include\s+[<"]([^>"\n]+)[>"]', re.IGNORECASE)
_FUNCTION_RE     = re.compile(r'(?:function|procedure)\s+(?:not\s+found|undefined)\s+([A-Za-z_]\w*)', re.IGNORECASE)
_DIAG_TYPE_RE    = re.compile(r'Assumed\s+diagram\s+type:\s*(\w+)', re.IGNORECASE)
_LINE_RE         = re.compile(r'Error.*line\s+(\d+)', re.IGNORECASE)
_DUPLICATE_RE    = re.compile(r'(?:already\s+exists|already\s+defined).*?(\w+)', re.IGNORECASE)

# Macros the user has *used* (calls like `Foo(a, b, c)`) we can match
# against to suggest a missing include.
_MACRO_CALL_RE = re.compile(r'(?<![\w.])([A-Z][A-Za-z0-9_]+)\s*\(', re.MULTILINE)

# Macro families we know which include they belong to. When the user has
# called something matching one of these patterns but no matching include
# is present, we can suggest the missing include directly.
_KNOWN_MACRO_LIBRARIES: list[tuple[str, str]] = [
    # (regex matching the macro name, include directive that defines it)
    (r'^(Person|System|System_Ext|Container|Container_Ext|Component|Component_Ext|Rel(?:_[UDLR])?|Boundary|System_Boundary|Container_Boundary|Enterprise_Boundary)$', '<c4/C4_Container.puml>'),
    (r'^Azure[A-Z]', '<azure/AzureCommon.puml> (plus the specific entity file under azure/<Category>/)'),
    (r'^(EC2|Lambda|RDS|S3|DynamoDB|API\w*|Cognito|SNS|SQS|Step\w*)$', '<awslib/AWSCommon.puml> (plus the entity file under awslib/<Service>/)'),
]


# ── Output schema ────────────────────────────────────────────────────────


def _diag(title: str, body: str, *,
          line: Optional[int] = None,
          severity: str = 'hint',
          fix: Optional[dict[str, Any]] = None,
          ref: Optional[str] = None) -> dict[str, Any]:
    """Build a diagnostic dict. `severity` is one of 'hint' | 'warning' |
    'error' — used by the frontend to colour-code the card."""
    out: dict[str, Any] = {
        'title': title,
        'body': body,
        'severity': severity,
    }
    if line is not None: out['line'] = line
    if fix is not None:  out['fix']  = fix
    if ref is not None:  out['ref']  = ref
    return out


# ── Heuristic checks ─────────────────────────────────────────────────────


def _find_macros_called(source: str) -> set[str]:
    """Best-effort list of macro names the user is calling. Drops anything
    that looks like a keyword."""
    return {m.group(1) for m in _MACRO_CALL_RE.finditer(source)} - {
        'if', 'while', 'for', 'switch', 'case', 'note', 'alt', 'opt', 'else',
        'fork', 'group', 'loop', 'ref', 'box', 'package', 'namespace',
    }


def _has_include_for(macro: str, source: str) -> bool:
    """True if the source already includes something that plausibly defines
    `macro` (we look for the library prefix the macro belongs to)."""
    for pattern, include in _KNOWN_MACRO_LIBRARIES:
        if re.match(pattern, macro):
            library = include.split('/', 1)[0].lstrip('<')
            return f'<{library}/' in source
    return False


def _suggest_missing_include(macro: str) -> Optional[str]:
    for pattern, include in _KNOWN_MACRO_LIBRARIES:
        if re.match(pattern, macro):
            return include
    return None


def _extract_line_text(source: str, line_num: int) -> Optional[str]:
    """Pull line N (1-indexed) from the source for context."""
    if not source:
        return None
    lines = source.split('\n')
    if 1 <= line_num <= len(lines):
        return lines[line_num - 1]
    return None


def _check_inline_as_on_arrow(source: str) -> list[dict[str, Any]]:
    """Detect `A --> "X" as Y` patterns (already auto-fixed by the resolver,
    but we still tell the user so they learn the correct syntax)."""
    out: list[dict[str, Any]] = []
    lines = source.split('\n')
    pattern = re.compile(
        r'^\s*(?:"[^"]+"|\w+)\s+[-.<>*o#|+=\[\]]+\s+"[^"]+"\s+as\s+\w+',
    )
    for i, line in enumerate(lines, start=1):
        if pattern.match(line):
            out.append(_diag(
                'Inline `as` on arrow target',
                f'`A --> "Label" as Alias` is state-diagram syntax; component diagrams '
                f'need a separate declaration. PlantPad rewrites this automatically, '
                f'but writing it as two lines is clearer:\n\n    '
                f'component "Label" as Alias\n    A --> Alias',
                line=i,
                severity='hint',
            ))
            break  # one example is enough
    return out


def _check_positional_modifier(source: str) -> list[dict[str, Any]]:
    """Detect `component "X" as Y left of Z` patterns."""
    out: list[dict[str, Any]] = []
    lines = source.split('\n')
    pattern = re.compile(
        r'^\s*(?:component|node|database|rectangle|frame|cloud|class|interface)\s+[^\n]*?\s+(?:left|right|above|below)\s+of\s+\w+',
        re.IGNORECASE,
    )
    for i, line in enumerate(lines, start=1):
        if pattern.match(line):
            out.append(_diag(
                'Positional modifier on entity declaration',
                '`left of` / `right of` / `above of` / `below of` are state-diagram '
                'positioning syntax. Component diagrams use hidden arrows for layout:\n\n    '
                'A -[hidden]right- B\n\nPlantPad strips these automatically so the diagram '
                'still renders, but the layout hint is lost.',
                line=i,
                severity='hint',
            ))
            break
    return out


def _check_unmatched_blocks(source: str) -> list[dict[str, Any]]:
    """Detect mismatched note/endnote, alt/end, group/end, etc."""
    out: list[dict[str, Any]] = []
    openers = re.findall(r'^\s*(note|alt|opt|loop|group|par|critical|break|box|package|namespace)\b', source, re.MULTILINE | re.IGNORECASE)
    enders = len(re.findall(r'^\s*end\s*(note|alt|opt|loop|group|par|critical|break|box|package|namespace)?\b', source, re.MULTILINE | re.IGNORECASE))
    # `note "..."` single-line form doesn't need `end note`, so this is fuzzy.
    multiline_notes = len(re.findall(r'^\s*note\s+(?:left|right|over|of|top|bottom)\b(?!.*:\s*\S)', source, re.MULTILINE | re.IGNORECASE))
    multiline_starters = sum(1 for o in openers if o.lower() not in ('note',)) + multiline_notes
    if multiline_starters > enders + 1:
        out.append(_diag(
            'Unmatched block opener',
            'PlantPad counts more block openers (alt / opt / loop / group / note) than '
            'matching `end`. Check that every multi-line block is closed with a matching '
            '`end note`, `end alt`, `end group`, etc.',
            severity='warning',
        ))
    return out


# ── Entry point ──────────────────────────────────────────────────────────


def diagnose(
    *,
    ok: bool,
    error: Optional[str],
    details: Optional[str],
    line: Optional[int],
    source: str,
) -> list[dict[str, Any]]:
    """Produce a list of actionable suggestions. Empty when render succeeded
    or when we can't make sense of the failure."""
    diagnoses: list[dict[str, Any]] = []
    err_text = ' '.join(s for s in (error, details) if s)

    # 1. cannot include <X>
    inc = _INCLUDE_FAIL_RE.search(err_text)
    if inc:
        target = inc.group(1)
        # Find the user's `!include` line so the UI can underline it.
        include_line: Optional[int] = None
        for i, ln in enumerate(source.split('\n'), start=1):
            if target in ln and '!include' in ln.lower():
                include_line = i
                break
        body = (
            f'PlantUML and PlantPad both failed to locate `{target}`. '
            f'PlantPad auto-resolves wrong dirs and case for these libraries: '
            f'azure, awslib, c4, gcp, k8s, kubernetes, office, tupadr3. '
            f'If the path you wrote isn\'t close to a real one, the fetch fails.'
        )
        # Specific hint for the well-known azure mistake.
        if 'azure/Database/' in target:
            body += '\n\nDid you mean `<azure/Databases/AzureSql.puml>`? (Plural "Databases", and the entity is `AzureSql`, not `AzureSQL`.)'
        diagnoses.append(_diag(
            f'Include not found: `{target}`',
            body, line=include_line, severity='error',
        ))

    # 2. Function not found X
    fn = _FUNCTION_RE.search(err_text)
    if fn:
        macro = fn.group(1)
        has_inc = _has_include_for(macro, source)
        if not has_inc:
            suggested = _suggest_missing_include(macro)
            if suggested:
                diagnoses.append(_diag(
                    f'`{macro}` is not defined',
                    f'PlantPad usually auto-includes the right stdlib for common macros, '
                    f'but couldn\'t for this call. Add this at the top of your diagram:\n\n    '
                    f'!include {suggested}',
                    severity='error',
                    fix={
                        'description': f'Add !include {suggested}',
                        'inject_after_startuml': f'!include {suggested}',
                    },
                ))
        else:
            # Library is included but the macro isn't defined → likely wrong
            # number of arguments. Azure / AWS macros typically need 3 or 4.
            diagnoses.append(_diag(
                f'`{macro}` was called but PlantUML can\'t find a matching signature',
                f'The library is included, so the macro probably needs different arguments. '
                f'Azure entity macros take 3 or 4 args (alias, label, technology, optional description). '
                f'PlantPad auto-adds 1- and 2-arg shortcuts — if you\'re still hitting this, '
                f'the spelling of `{macro}` may be wrong. Check the Cheatsheet for the canonical names.',
                severity='error',
            ))

    # 3. Generic syntax error — look at the actual offending line for clues.
    sx = _DIAG_TYPE_RE.search(err_text)
    if sx and not diagnoses:  # only emit if nothing more specific fired
        dtype = sx.group(1).lower()
        line_match = _LINE_RE.search(err_text)
        line_num = int(line_match.group(1)) if line_match else (line or 0)
        line_text = _extract_line_text(source, line_num) if line_num else None
        hints = {
            'sequence':  'Common gotchas: arrows need `->`, `-->`, `..>`, or `==>`. Use `:` to separate the arrow from the message text.',
            'component': 'Common gotchas: declarations use `component "X" as Y` — drop trailing `left of Z` (that\'s state-diagram syntax). For layout use `A -[hidden]right- B`.',
            'class':     'Common gotchas: relations use `--|>` (inherits), `..|>` (implements), `*--` (composition), `o--` (aggregation), `-->` (association).',
            'state':     'Common gotchas: states use `[*]` for start/end, `state "X" as Y <<choice>>` for decision points.',
            'activity':  'Common gotchas: actions end with `;`. Conditions: `if (cond?) then (yes)` / `else (no)` / `endif`.',
            'usecase':   'Common gotchas: `(Use case)` for use cases, `:Actor:` for actors, or use the `actor` / `usecase` keywords.',
        }
        body_parts = []
        if line_text:
            body_parts.append(f'Offending line:\n\n    {line_text.strip()}')
        body_parts.append(hints.get(dtype, 'Check the diagram-specific Cheatsheet section for the exact syntax.'))
        diagnoses.append(_diag(
            f'Syntax error · PlantUML read this as a {dtype} diagram',
            '\n\n'.join(body_parts),
            line=line_num or None,
            severity='error',
        ))

    # 4. Patterns the resolver already auto-fixed — emit educational hints
    # so the user learns the right syntax even though their diagram rendered.
    if ok:
        diagnoses.extend(_check_inline_as_on_arrow(source))
        diagnoses.extend(_check_positional_modifier(source))

    # 5. Unmatched blocks (high false-positive rate, only on failure)
    if not ok:
        diagnoses.extend(_check_unmatched_blocks(source))

    return diagnoses
