"""The single place that serializes named style classes.

The renderer must consume compose_global_style() instead of re-implementing it.
Its legacy_source argument carries generated CSS and may still hold legacy skinparams.
See docs/class-based-styles.md §4.
"""

import re

from .models import StyleClass, StyleDeclaration

PP_PREFIX = 'pp-'
SCOPE_ORDER = ('classDiagram', 'sequenceDiagram', 'activityDiagram', 'componentDiagram', 'stateDiagram', 'usecase')
KNOWN_PROPERTIES = ('BackgroundColor', 'LineColor', 'FontColor', 'FontName', 'FontSize', 'LineThickness', 'RoundCorner', 'Padding', 'shadowing')
NAME_PATTERN = re.compile(r'^[a-z][a-z0-9-]{0,39}$')
PROPERTY_PATTERN = re.compile(r'^[A-Za-z][A-Za-z0-9]{0,39}$')
_SCOPE_NAMES = {scope.lower() for scope in SCOPE_ORDER}
_KNOWN_PROPERTY_NAMES = {prop.lower() for prop in KNOWN_PROPERTIES}


class StyleClassesInvalid(ValueError):
    def __init__(self, error: str, field: str, rule: str) -> None:
        super().__init__(error)
        self.error = error
        self.field = field
        self.rule = rule

    @property
    def detail(self) -> dict[str, str]:
        return {'error': self.error, 'field': self.field, 'rule': self.rule}


def validate_classes(classes: list[StyleClass] | None) -> tuple[list[StyleClass], list[str]]:
    normalized: list[StyleClass] = []
    warnings: list[str] = []
    seen_names: set[str] = set()
    for i, style_class in enumerate(classes or []):
        field = f'classes[{i}]'
        name = style_class.name.strip().lower()
        if not NAME_PATTERN.fullmatch(name):
            raise StyleClassesInvalid(
                f'{name!r} is not a valid class name (expected lowercase letters, digits and hyphens, '
                'starting with a letter, max 40 chars)',
                f'{field}.name', 'invalid-name',
            )
        if name in seen_names:
            raise StyleClassesInvalid(f'duplicate style class {name!r}', f'{field}.name', 'duplicate-name')
        seen_names.add(name)

        if not style_class.declarations:
            raise StyleClassesInvalid(
                f'style class {name!r} needs at least one declaration', f'{field}.declarations', 'empty-declarations',
            )
        declarations: dict[str, StyleDeclaration] = {}
        for j, declaration in enumerate(style_class.declarations):
            declaration_field = f'{field}.declarations[{j}]'
            prop = declaration.property
            if not PROPERTY_PATTERN.fullmatch(prop):
                raise StyleClassesInvalid(
                    f'{prop!r} is not a valid style property', f'{declaration_field}.property', 'invalid-property',
                )
            value = declaration.value.strip()
            # Values aren't limited to colors, numbers, booleans or quoted strings: LineStyle dashed is legal.
            if not value or len(value) > 200 or any(char in value for char in '\n\r{};'):
                raise StyleClassesInvalid(
                    'style values must be nonempty, single-line, at most 200 characters, and contain no braces or semicolons',
                    f'{declaration_field}.value', 'invalid-value',
                )
            # Replacing a key keeps its original position.
            declarations[prop] = StyleDeclaration(property=prop, value=value)

        scopes: set[str] = set()
        for scope in style_class.scopes:
            scope_name = scope.lower()
            if scope_name not in _SCOPE_NAMES:
                raise StyleClassesInvalid(f'unknown style scope {scope!r}', f'{field}.scopes', 'unknown-scope')
            scopes.add(scope_name)

        warnings.extend(
            f"unknown style property '{prop}' in class '{name}'"
            for prop in declarations if prop.lower() not in _KNOWN_PROPERTY_NAMES
        )
        normalized.append(StyleClass(
            name=name,
            description=style_class.description,
            declarations=list(declarations.values()),
            scopes=[scope for scope in SCOPE_ORDER if scope.lower() in scopes],
        ))
    return normalized, warnings


def serialize_style_sheet(classes: list[StyleClass] | None) -> str:
    """Expects classes already normalised by validate_classes() and does not re-normalise names or scopes."""
    if not classes:
        return ''

    def rule(style_class: StyleClass, indent: str) -> list[str]:
        lines = [f'{indent}.{PP_PREFIX}{style_class.name} {{']
        lines.extend(f'{indent}  {d.property} {d.value}' for d in style_class.declarations)
        lines.append(f'{indent}}}')
        return lines

    lines = ["' PlantPad classes: START"]
    lines.extend(f'hide <<{PP_PREFIX}{c.name}>> stereotype' for c in classes)
    lines.append('<style>')
    for style_class in classes:
        if not style_class.scopes:
            lines.extend(rule(style_class, ''))
    for scope in SCOPE_ORDER:
        scoped = [c for c in classes if scope in c.scopes]
        if scoped:
            lines.append(f'{scope} {{')
            for style_class in scoped:
                lines.extend(rule(style_class, '  '))
            lines.append('}')
    lines.extend(['</style>', "' PlantPad classes: END", ''])
    return '\n'.join(lines)


def compose_global_style(classes: list[StyleClass] | None, legacy_source: str | None) -> str:
    """Prepend class rules to the generated style block or legacy skinparam text."""
    sheet = serialize_style_sheet(classes)
    if not sheet:
        return legacy_source or ''
    return sheet + (legacy_source or '')


def selectors(text: str) -> list[str]:
    return list(dict.fromkeys(
        token.lower()[len(PP_PREFIX):] for token in re.findall(r'\.(pp-[A-Za-z0-9-]+)', text)
    ))


def selectors_from_inline_style(source: str) -> list[str]:
    blocks = re.findall(r'<style>(.*?)</style>', source, flags=re.DOTALL)
    return selectors('\n'.join(blocks))


def unresolved_references(
    source: str, classes: list[StyleClass] | None = None, global_style: str | None = None,
) -> list[str]:
    # Scan only the document: the injected prelude can contain hide directives.
    refs = {m.lower()[len(PP_PREFIX):] for m in re.findall(r'<<(pp-[A-Za-z0-9-]+)>>', source)}
    known = {c.name for c in classes or []} | set(selectors(global_style or '')) | set(selectors_from_inline_style(source))
    return [f"unresolved style class '{name}' (no definition in the active style)" for name in sorted(refs - known)]
