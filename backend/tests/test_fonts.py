from __future__ import annotations

import os
import re
import shutil
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest

from app import fonts
from app.export import export_diagram
from app.models import ExportRequest
from app.renderer import render_svg


@pytest.fixture(autouse=True)
def clear_font_cache() -> Iterator[None]:
    fonts.resolve_font_family.cache_clear()
    yield
    fonts.resolve_font_family.cache_clear()


@pytest.fixture
def mock_fc_match(monkeypatch: pytest.MonkeyPatch):
    def install(*, stdout: str = 'DejaVu Serif', returncode: int = 0,
                error: BaseException | None = None) -> list[str]:
        calls: list[str] = []

        def fake_run(args: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
            assert args == ['fc-match', '--format=%{family}', '--', args[-1]]
            assert kwargs == dict(capture_output=True, text=True, timeout=2.0, check=False)
            calls.append(args[-1])
            if error is not None:
                raise error
            return subprocess.CompletedProcess(args, returncode, stdout=stdout, stderr='')

        monkeypatch.setattr(subprocess, 'run', fake_run)
        return calls

    return install


def test_quoted_font_names_are_rewritten_without_touching_other_source(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fake_run(args: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        match = {'Georgia': ' DejaVu Serif , alias', 'Courier New': 'DejaVu Sans Mono'}
        return subprocess.CompletedProcess(args, 0, stdout=match[args[-1]], stderr='')

    monkeypatch.setattr(subprocess, 'run', fake_run)
    source = ('@startuml\r\n\r\n\tskinparam defaultFontName "Georgia" \t\r\n'
              "skinparam classFontName 'Courier New'\r\nclass Example\r\n@enduml")
    assert fonts.align_font_families(source) == (
        '@startuml\r\n\r\n\tskinparam defaultFontName "DejaVu Serif" \t\r\n'
        "skinparam classFontName 'DejaVu Sans Mono'\r\nclass Example\r\n@enduml"
    )


def test_unquoted_font_names_and_mixed_case_are_supported(mock_fc_match) -> None:
    calls = mock_fc_match()
    assert fonts.align_font_families('SkInPaRaM DefaultFontName Georgia \t') == (
        'SkInPaRaM DefaultFontName DejaVu Serif \t'
    )
    assert calls == ['Georgia']


def test_other_skinparams_and_nonmatching_lines_are_untouched(mock_fc_match) -> None:
    calls = mock_fc_match()
    source = ('skinparam defaultFontSize 14\nskinparam defaultFontColor Georgia\n'
              "skinparam defaultFontName \"Georgia'\n"
              "' skinparam defaultFontName Georgia\n"
              'skinparam defaultFontName\nGeorgia')
    assert fonts.align_font_families(source) is source
    assert calls == []


def test_runtime_fonts_skip_fontconfig(mock_fc_match) -> None:
    calls = mock_fc_match()
    source = 'skinparam defaultFontName DejaVu Sans Mono'
    assert fonts.align_font_families(source) is source
    assert calls == []


@pytest.mark.parametrize('fc_result', [
    pytest.param({'stdout': 'Latin Modern Roman'}, id='family-not-in-jvm'),
    pytest.param({'error': FileNotFoundError()}, id='fc-match-missing'),
    pytest.param({'error': subprocess.TimeoutExpired('fc-match', 2.0)}, id='timeout'),
    pytest.param({'returncode': 1}, id='nonzero-exit'),
])
def test_failed_or_unsupported_font_resolution_keeps_family(mock_fc_match, fc_result) -> None:
    calls = mock_fc_match(**fc_result)
    source = 'skinparam defaultFontName "Georgia"'
    assert fonts.align_font_families(source) is source
    assert calls == ['Georgia']


def test_repeated_family_is_resolved_once(mock_fc_match) -> None:
    calls = mock_fc_match()
    source = 'skinparam defaultFontName "Georgia"\n' * 8
    assert fonts.align_font_families(source) == 'skinparam defaultFontName "DejaVu Serif"\n' * 8
    assert calls == ['Georgia']


@pytest.mark.parametrize(('rule', 'expected', 'family'), [
    ('element { class { FontName "Georgia" } }', 'element { class { FontName "DejaVu Serif" } }', 'Georgia'),
    ("  FontName 'Times New Roman' \t", "  FontName 'DejaVu Serif' \t", 'Times New Roman'),
    ('root { fOnTnAmE Georgia }', 'root { fOnTnAmE DejaVu Serif }', 'Georgia'),
    ('  FontName "Times New Roman"', '  FontName "DejaVu Serif"', 'Times New Roman'),
])
def test_style_font_names_preserve_quoting_and_layout(mock_fc_match, rule, expected, family) -> None:
    calls = mock_fc_match()
    assert fonts.align_font_families(f'<style>\r\n{rule}\r\n</style>') == f'<style>\r\n{expected}\r\n</style>'
    assert calls == [family]


def test_unresolved_style_font_name_is_untouched(mock_fc_match) -> None:
    calls = mock_fc_match(stdout='Latin Modern Roman')
    source = '<style>root { FontName "Mystery Family" }</style>'
    assert fonts.align_font_families(source) is source
    assert calls == ['Mystery Family']


def test_only_style_font_names_are_rewritten(mock_fc_match) -> None:
    calls = mock_fc_match()
    source = ('FontName Georgia\n<style>\nroot {\n  BackGroundColor #FFFFFF  \n'
              "  ' FontName Ignored\n"
              '  FontSize 13\n  FontName Georgia  \n}\n</style>\nFontName Georgia')
    assert fonts.align_font_families(source) == source.replace('  FontName Georgia  ', '  FontName DejaVu Serif  ')
    assert calls == ['Georgia']


def test_runtime_fontconfig_matches_the_image() -> None:
    config = os.environ.get('FONTCONFIG_FILE')
    if not config:
        pytest.skip('FONTCONFIG_FILE is not set')

    for family, expected in (
        ('Helvetica', 'DejaVu Sans'),
        ('Courier New', 'DejaVu Sans Mono'),
    ):
        result = subprocess.run(
            ['fc-match', '--format=%{family}', '--', family],
            capture_output=True, text=True, timeout=2.0, check=False,
        )
        assert result.returncode == 0 and result.stdout == expected, (
            f'FONTCONFIG_FILE={config}: expected {family!r} to resolve to {expected!r}, '
            f'got {result.stdout!r} (exit {result.returncode}, stderr: {result.stderr!r})'
        )


def test_preset_fonts_resolve_to_runtime_families() -> None:
    if shutil.which('fc-match') is None:
        pytest.skip('fc-match is not installed')
    presets = Path(__file__).resolve().parents[2] / 'frontend' / 'src' / 'editor' / 'styleBlocks.ts'
    if not presets.is_file():
        pytest.skip('Frontend style presets are not available')
    source = presets.read_text(encoding='utf-8')
    families = re.findall(r'\bskinparam[ \t]+defaultFontName[ \t]+"([^"\r\n]+)"',
                          source, re.IGNORECASE)
    for block in re.findall(r'<style>(.*?)</style>', source, re.IGNORECASE | re.DOTALL):
        families.extend(re.findall(r'\bFontName[ \t]+"([^"\r\n]+)"', block, re.IGNORECASE))
    assert families, 'No preset font declarations found'
    for family in set(families):
        assert fonts.resolve_font_family(family) in fonts.RUNTIME_FONT_FAMILIES, family


@pytest.mark.parametrize('path', ['export', 'render'])
@pytest.mark.parametrize('style', [
    'skinparam defaultFontName "Georgia"',
    '<style>\nroot { FontName "Georgia" }\n</style>',
])
def test_plantuml_receives_aligned_global_style(
    monkeypatch: pytest.MonkeyPatch, path: str, style: str,
) -> None:
    source = '@startuml\nclass Example\n@enduml'
    written_sources: list[str] = []

    def fake_run(args: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        if args[0] == 'fc-match':
            return subprocess.CompletedProcess(args, 0, stdout='DejaVu Serif', stderr='')
        input_path = Path(args[-1])
        written_sources.append(input_path.read_text(encoding='utf-8'))
        input_path.with_suffix('.svg').write_text('<svg/>', encoding='utf-8')
        return subprocess.CompletedProcess(args, 0, stdout='', stderr='')

    monkeypatch.setattr(subprocess, 'run', fake_run)
    if path == 'export':
        assert export_diagram(ExportRequest(source=source, global_style=style), 'svg').content
    else:
        assert render_svg(source, global_style=style).ok

    expected_style = style.replace('Georgia', 'DejaVu Serif')
    assert written_sources == [f'@startuml\n{expected_style}\nclass Example\n@enduml']
