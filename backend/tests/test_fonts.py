from __future__ import annotations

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


def test_preset_fonts_resolve_to_runtime_families() -> None:
    if shutil.which('fc-match') is None:
        pytest.skip('fc-match is not installed')
    presets = Path(__file__).resolve().parents[2] / 'frontend' / 'src' / 'editor' / 'styleBlocks.ts'
    if not presets.is_file():
        pytest.skip('Frontend style presets are not available')
    families = re.findall(r'^\s*skinparam\s+defaultFontName\s+"([^"\r\n]+)"',
                          presets.read_text(encoding='utf-8'), re.IGNORECASE | re.MULTILINE)
    assert families, 'No preset font declarations found'
    for family in set(families):
        assert fonts.resolve_font_family(family) in fonts.RUNTIME_FONT_FAMILIES, family


@pytest.mark.parametrize('path', ['export', 'render'])
def test_plantuml_receives_aligned_global_style(
    monkeypatch: pytest.MonkeyPatch, path: str,
) -> None:
    source = '@startuml\nclass Example\n@enduml'
    style = 'skinparam defaultFontName "Georgia"'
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

    assert written_sources == ['@startuml\nskinparam defaultFontName "DejaVu Serif"\n'
                               'class Example\n@enduml']
