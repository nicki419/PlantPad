"""Visual regression checks for the style studio's skinparam -> CSS migration.

Every theme the studio ships (the default property set, a distinct-value probe
theme and all 16 presets) is rendered through the real render pipeline
(``app.renderer.render_svg``: style injection, sanitising, font alignment,
PlantUML) against a set of representative diagram sources. The resulting SVG is
normalised for non-visual noise and compared byte-for-byte with the golden files
in ``tests/fixtures/visual/golden``.

The goldens were rendered from the *pre-migration* code (the
``generateSkinparams`` generator), so a migration that changes any rendered
pixel fails these tests — the invariant this suite exists for.

Regenerate the baselines (always from a pre-migration checkout) with:

    scripts/regenerate-visual-baselines.sh

or, inside an already-extracted pre-migration tree:

    PLANTUML_VISUAL_UPDATE=1 python -m pytest tests/test_style_visual_regression.py

See docs/visual-regression.md for the full story.
"""

from __future__ import annotations

import difflib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from app import renderer
from app.config import settings

FIXTURE_ROOT = Path(__file__).resolve().parent / 'fixtures' / 'visual'
SOURCES_DIR = FIXTURE_ROOT / 'sources'
GOLDEN_DIR = FIXTURE_ROOT / 'golden'
MANIFEST = GOLDEN_DIR / 'index.json'
REPO_ROOT = FIXTURE_ROOT.parents[3]
DUMP_SCRIPT = REPO_ROOT / 'scripts' / 'visual-regression' / 'dump-style-themes.mjs'

UPDATE = os.environ.get('PLANTUML_VISUAL_UPDATE') == '1'

# Sources that exercise the whole property surface. The default and the
# distinct-value themes are rendered against all of them.
CORE_SOURCES = (
    'sequence',
    'classdiagram',
    'component',
    'activity',
    'state',
    'usecase',
    'notes',
)
# Presets mostly vary colours, so three widget-dense families are enough to prove
# they still paint what they used to.
PRESET_SOURCES = ('sequence', 'classdiagram', 'component')
# Themes that get the full source matrix.
FULL_MATRIX_THEMES = ('studio-default', 'distinct-values')
# User overrides are checked in front of two different themes so that a theme
# cannot accidentally mask the override.
OVERRIDE_SOURCES = ('overrides-legacy-skinparam', 'overrides-user-style')
OVERRIDE_THEMES = ('studio-default', 'distinct-values')

# Multi-rule (class (b)) keys from docs/skinparam-to-css-mapping.md §7.2 need a
# fixture that actually shows the widgets their rules target. Extend this map
# when a new multi-rule key appears; the coverage test fails otherwise.
WIDGET_FIXTURES = {
    'SequenceGroupBorderColor': ('sequence', 'group Retry policy'),
}


# --------------------------------------------------------------------------- #
# Non-visual noise
# --------------------------------------------------------------------------- #
# PlantUML stamps several things into the SVG that depend on the input text
# rather than on the styling, so two style blocks that render identically still
# differ in bytes. These substitutions erase only that noise:
#   * the random <filter> id (different on every render),
#   * data-source-line / codeLine (the injected block has a different line count),
#   * the embedded <?plantuml-src ...?> copy of the source (differs with the block).
_NORMALISERS = (
    (re.compile(r'\b(id|filter)="f[0-9a-z]{8,}"'), r'\1="_filter_"'),
    (re.compile(r'url\(#f[0-9a-z]{8,}\)'), 'url(#_filter_)'),
    (re.compile(r' data-source-line="\d+"'), ''),
    (re.compile(r' codeLine="\d+"'), ''),
    (re.compile(r'<\?plantuml-src [^>]*\?>'), ''),
)


def normalise(svg: str) -> str:
    """Strip render-to-render noise and put every element on its own line."""
    for pattern, replacement in _NORMALISERS:
        svg = pattern.sub(replacement, svg)
    # One element per line: PlantUML emits a single line, which makes diffs
    # useless when a render really does change.
    return svg.replace('><', '>\n<')


# --------------------------------------------------------------------------- #
# Tooling and case matrix
# --------------------------------------------------------------------------- #
def _jar_path() -> Path:
    return Path(os.environ.get('PLANTUML_JAR', settings.plantuml_jar_path))


def _node_path() -> str | None:
    return shutil.which(os.environ.get('NODE_BINARY', 'node'))


def _plantuml_version(jar: Path) -> str:
    completed = subprocess.run(
        [settings.java_binary, '-jar', str(jar), '-version'],
        capture_output=True, text=True, timeout=60, check=False,
    )
    match = re.search(r'PlantUML version ([0-9][^\s/]*)', completed.stdout + completed.stderr)
    return match.group(1) if match else 'unknown'


THEME_DUMP_ERROR: str | None = None


def _load_themes() -> dict | None:
    """Generate the style block of every theme with the frontend code under test."""
    global THEME_DUMP_ERROR
    node = _node_path()
    if node is None:
        return None
    if not DUMP_SCRIPT.is_file():
        THEME_DUMP_ERROR = f'missing style theme dump script: {DUMP_SCRIPT}'
        return None
    completed = subprocess.run(
        [node, str(DUMP_SCRIPT)],
        capture_output=True, text=True, timeout=120, check=False, cwd=REPO_ROOT,
    )
    if completed.returncode != 0:
        THEME_DUMP_ERROR = f'{DUMP_SCRIPT.name} failed:\n{completed.stderr}'
        return None
    return json.loads(completed.stdout)


THEMES = _load_themes()

if UPDATE and THEMES is None:
    # A refresh run that cannot generate themes would silently write nothing.
    raise RuntimeError(f'cannot regenerate baselines: {THEME_DUMP_ERROR or "node not found"}')


def _build_cases(themes: dict | None) -> list[tuple[str, str]]:
    if not themes:
        return []
    matrix: list[tuple[str, str]] = []
    for theme in themes['themes']:
        sources = CORE_SOURCES if theme['id'] in FULL_MATRIX_THEMES else PRESET_SOURCES
        matrix.extend((theme['id'], source) for source in sources)
    matrix.extend(
        (theme, source) for theme in OVERRIDE_THEMES for source in OVERRIDE_SOURCES
    )
    return matrix


CASES = _build_cases(THEMES)
THEME_BLOCKS = {theme['id']: theme['block'] for theme in THEMES['themes']} if THEMES else {}

pytestmark = pytest.mark.skipif(
    THEMES is None,
    reason='visual regression needs node to generate theme style blocks'
    + (f' ({THEME_DUMP_ERROR})' if THEME_DUMP_ERROR else ''),
)


@pytest.fixture
def render(monkeypatch, tmp_path):
    """Render a case through the real pipeline with the pinned jar wired in."""
    jar = _jar_path()
    if not jar.is_file():
        pytest.skip(f'PlantUML jar not found at {jar} (set PLANTUML_JAR)')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(jar))
    results = tmp_path

    def run(theme: str, source: str) -> str:
        source_text = (SOURCES_DIR / f'{source}.puml').read_text(encoding='utf-8')
        response = renderer.render_svg(
            source_text,
            filename=f'{theme}__{source}.puml',
            global_style=THEME_BLOCKS[theme],
        )
        if not response.ok:
            pytest.fail(
                f'{theme} / {source} failed to render: {response.error}'
                + (f'\n{response.details}' if response.details else '')
            )
        return normalise(response.svg)

    run.jar = jar  # type: ignore[attr-defined]
    run.results = results  # type: ignore[attr-defined]
    return run


# --------------------------------------------------------------------------- #
# Tests
# --------------------------------------------------------------------------- #
def test_theme_blocks_are_generated():
    assert THEME_DUMP_ERROR is None, THEME_DUMP_ERROR
    assert THEMES is not None
    generators = {THEMES['generator']}
    assert len(THEMES['themes']) >= 18, 'expected the default, the probe theme and 16 presets'
    assert generators <= {'generateStyleSheet', 'generateSkinparams'}, generators


def test_matrix_covers_every_theme_and_the_required_shapes():
    theme_ids = {theme for theme, _ in CASES}
    assert theme_ids == set(THEME_BLOCKS), 'every theme needs at least one fixture render'
    sources = sorted({source for _, source in CASES})
    assert set(CORE_SOURCES) <= set(sources)
    assert set(OVERRIDE_SOURCES) <= set(sources)
    assert len(CASES) >= 60, f'visual regression matrix shrank to {len(CASES)} cases'


def test_baselines_use_the_pinned_plantuml():
    if UPDATE:
        pytest.skip('baseline refresh run')
    jar = _jar_path()
    if not jar.is_file():
        pytest.skip(f'PlantUML jar not found at {jar}')
    expected = json.loads(MANIFEST.read_text(encoding='utf-8'))['plantuml_version']
    actual = _plantuml_version(jar)
    assert actual == expected, (
        f'goldens were rendered with PlantUML {expected} but {jar} reports {actual}; '
        'renders differ across versions, so use the pinned jar (see Dockerfile) or '
        'regenerate the baselines intentionally'
    )


def test_baselines_come_from_the_skinparam_generator():
    """A CSS-generated baseline would bless the migration instead of testing it."""
    if UPDATE:
        pytest.skip('baseline refresh run')
    manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))
    assert manifest['generator'] == 'generateSkinparams', (
        f'baselines were rendered with {manifest["generator"]!r}; they must come from a '
        'pre-migration checkout so the golden files describe the old skinparam rendering'
    )


def test_golden_manifest_is_complete():
    if UPDATE:
        pytest.skip('baseline refresh run')
    if not MANIFEST.is_file():
        pytest.fail(
            f'missing baseline manifest {MANIFEST}; regenerate with '
            'scripts/regenerate-visual-baselines.sh'
        )
    manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))
    recorded = set(manifest['cases'])
    expected = {f'{theme}__{source}' for theme, source in CASES}
    assert not expected - recorded, f'no golden for {sorted(expected - recorded)}'
    assert not recorded - expected, f'golden without a case (stale): {sorted(recorded - expected)}'
    for case_id in expected:
        assert (GOLDEN_DIR / f'{case_id}.svg').is_file(), f'missing golden file for {case_id}'


def test_every_multi_rule_key_has_a_fixture():
    """Every class (b) item from the mapping spec is covered by a fixture."""
    multi_rule = THEMES.get('multiRuleKeys') or []
    if not multi_rule:
        pytest.skip('pre-migration source tree: no CSS rules to cover yet')

    distinct_block = THEME_BLOCKS['distinct-values']
    for entry in multi_rule:
        key = entry['key']
        for rule in entry['rules']:
            selector = rule.split('{value}')[0].strip()
            assert selector in distinct_block, (
                f'{key} rule {rule!r} missing from the generated sheet; the '
                'distinct-values theme must emit every rule of every ported key'
            )
        if key not in WIDGET_FIXTURES:
            pytest.fail(
                f'no visual fixture covers the multi-rule key {key!r}; add a diagram to '
                'backend/tests/fixtures/visual/sources that shows its widgets and '
                'register it in WIDGET_FIXTURES'
            )
        source, marker = WIDGET_FIXTURES[key]
        text = (SOURCES_DIR / f'{source}.puml').read_text(encoding='utf-8')
        assert marker in text, (
            f'fixture {source}.puml no longer exercises {key} (expected marker {marker!r})'
        )


def test_themes_actually_change_the_output():
    """Sanity: the fixtures are not vacuous — themes must visibly differ."""
    if UPDATE:
        pytest.skip('baseline refresh run')
    for source in CORE_SOURCES:
        default = (GOLDEN_DIR / f'studio-default__{source}.svg').read_text(encoding='utf-8')
        distinct = (GOLDEN_DIR / f'distinct-values__{source}.svg').read_text(encoding='utf-8')
        assert default != distinct, f'{source}.puml renders identically for both themes'


@pytest.mark.parametrize(
    'theme,source', CASES, ids=[f'{theme}__{source}' for theme, source in CASES]
)
def test_visual_regression(theme, source, render):
    """Rendered output must match the pre-migration golden, byte for byte."""
    case = f'{theme}__{source}'
    actual = render(theme, source)

    if UPDATE:
        GOLDEN_DIR.mkdir(parents=True, exist_ok=True)
        (GOLDEN_DIR / f'{case}.svg').write_text(actual, encoding='utf-8')
        return

    golden_path = GOLDEN_DIR / f'{case}.svg'
    if not golden_path.is_file():
        pytest.fail(
            f'missing golden {golden_path}; regenerate with '
            'scripts/regenerate-visual-baselines.sh'
        )

    expected = golden_path.read_text(encoding='utf-8')
    if actual == expected:
        return

    actual_path = render.results / f'{case}.actual.svg'
    actual_path.write_text(actual, encoding='utf-8')
    diff = list(
        difflib.unified_diff(
            expected.splitlines(), actual.splitlines(),
            fromfile=f'golden/{case}.svg', tofile=str(actual_path), lineterm='', n=3,
        )
    )
    pytest.fail(
        f'rendered output for {case} changed ({len(diff)} diff lines, first 80 shown).\n'
        f'PlantUML: {render.jar}\n'
        f'Actual SVG written to {actual_path}\n\n'
        + '\n'.join(diff[:80]),
        pytrace=False,
    )


# --------------------------------------------------------------------------- #
# Baseline refresh
# --------------------------------------------------------------------------- #
@pytest.fixture(scope='session', autouse=True)
def _refresh_manifest_when_updating():
    """Record provenance after a baseline run (`PLANTUML_VISUAL_UPDATE=1`)."""
    yield
    if not UPDATE or THEMES is None:
        return
    jar = _jar_path()
    manifest = {
        'generator': THEMES['generator'],
        'plantuml_version': _plantuml_version(jar) if jar.is_file() else 'unknown',
        'baseline_ref': os.environ.get('PLANTUML_VISUAL_BASELINE_REF', 'unknown'),
        'normalisers': [pattern.pattern for pattern, _ in _NORMALISERS],
        'cases': {f'{theme}__{source}': {'theme': theme, 'source': source}
                  for theme, source in CASES},
    }
    MANIFEST.write_text(json.dumps(manifest, indent=2, sort_keys=True) + '\n', encoding='utf-8')
