from contextlib import contextmanager
import os
from pathlib import Path
import re
import shutil
from subprocess import CompletedProcess
import tempfile
from xml.etree import ElementTree
import zipfile
import zlib

import pytest

from app.config import settings
from app.database import get_db, init_db


@pytest.fixture(autouse=True)
def plantuml_jar(data_dir, tmp_path, monkeypatch):
    jar_dir = tmp_path / 'jars'
    jar_dir.mkdir(exist_ok=True)
    jar = jar_dir / 'plantuml-pdf-1.2026.3.jar'
    jar.write_bytes(b'')
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(jar))
    return jar


def _fake_run_writing(expected_suffix: str, content: bytes):
    def fake_run(args, **kwargs):
        input_path = args[-1]
        output_path = input_path.rsplit('.', 1)[0] + expected_suffix
        mode = 'wb'
        with open(output_path, mode) as handle:
            handle.write(content)
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')
    return fake_run


def test_export_svg_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg>ok</svg>'))

    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.content == b'<svg>ok</svg>'
    assert response.headers['content-type'].startswith('image/svg+xml')
    assert 'attachment; filename="demo.svg"' in response.headers['content-disposition']


def test_export_png_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg width="100" height="50">ok</svg>'))
    monkeypatch.setattr('app.export.cairosvg.svg2png', lambda bytestring, scale=1.0: b'\x89PNG\r\n')

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml'},
    )

    assert response.status_code == 200
    assert response.content == b'\x89PNG\r\n'
    assert response.headers['content-type'].startswith('image/png')
    assert 'attachment; filename="demo.png"' in response.headers['content-disposition']


def test_export_png_2x_uses_cairosvg_scale(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg width="100" height="50">ok</svg>'))
    calls = []

    def fake_svg2png(bytestring, scale=1.0):
        calls.append({'bytestring': bytestring, 'scale': scale})
        return b'\x89PNG\r\nscaled'

    monkeypatch.setattr('app.export.cairosvg.svg2png', fake_svg2png)

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml', 'options': {'scale': 2}},
    )

    assert response.status_code == 200
    assert response.content == b'\x89PNG\r\nscaled'
    assert calls == [{'bytestring': b'<svg width="100" height="50">ok</svg>', 'scale': 2.0}]


def test_export_rejects_invalid_png_scale(admin_client, project_id, monkeypatch):

    response = admin_client.post(
        '/api/export/png',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml', 'options': {'scale': 3}},
    )

    assert response.status_code == 422


def test_export_pdf_returns_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', b'<svg>ok</svg>'))
    monkeypatch.setattr('app.export.cairosvg.svg2pdf', lambda bytestring: b'%PDF-1.4')

    response = admin_client.post(
        '/api/export/pdf',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.content == b'%PDF-1.4'
    assert response.headers['content-type'].startswith('application/pdf')
    assert 'attachment; filename="demo.pdf"' in response.headers['content-disposition']


def test_export_tex_returns_tikz_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.tex', b'\\begin{tikzpicture}'))

    response = admin_client.post(
        '/api/export/tex',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.content == b'\\begin{tikzpicture}'
    assert response.headers['content-type'].startswith('text/x-tex')
    assert 'attachment; filename="demo.tex"' in response.headers['content-disposition']


def test_export_zero_byte_file_returns_error(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.tex', b''))

    response = admin_client.post(
        '/api/export/tex',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'empty'},
    )

    assert response.status_code == 422
    assert response.json()['detail']['error'] == 'PlantUML export failed'
    assert 'non-empty export file' in response.json()['detail']['details']


def test_export_failure_returns_structured_error(admin_client, project_id, monkeypatch):

    def fake_run(args, **kwargs):
        return CompletedProcess(args=args, returncode=1, stdout='', stderr='Syntax Error? line 3')

    monkeypatch.setattr('subprocess.run', fake_run)
    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\nbad', 'filename': 'bad'},
    )

    assert response.status_code == 422
    assert response.json()['detail']['line'] == 3
    assert 'Syntax Error' in response.json()['detail']['details']


def _ship_versions(data_dir):
    root = data_dir.parent / 'jars'
    root.mkdir(exist_ok=True)
    for name in ('plantuml-pdf-1.2026.3.jar', 'plantuml-1.2026.10.jar'):
        with zipfile.ZipFile(root / name, 'w') as archive:
            archive.writestr('META-INF/MANIFEST.MF', b'x')
    init_db()
    return root / 'plantuml-1.2026.10.jar'


def test_export_uses_explicit_plantuml_version(admin_client, project_id, data_dir, monkeypatch):
    current = _ship_versions(data_dir)
    commands = []

    def fake_run(args, **kwargs):
        commands.append(args)
        input_path = Path(args[-1])
        input_path.with_suffix('.svg').write_bytes(b'<svg>ok</svg>')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr('subprocess.run', fake_run)

    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo', 'plantuml_version': '1.2026.10'},
    )

    assert response.status_code == 200
    assert response.headers['x-plantuml-version'] == '1.2026.10'
    assert commands[0][3] == str(current)


def test_export_rejects_unknown_plantuml_version(admin_client, project_id):
    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'plantuml_version': '9.9'},
    )

    assert (response.status_code, response.json()['detail']) == (422, 'Unknown PlantUML version')


def test_export_uses_project_default(admin_client, project_id, data_dir, monkeypatch):
    current = _ship_versions(data_dir)
    with get_db() as conn:
        conn.execute(
            'UPDATE projects SET default_plantuml_version = ? WHERE id = ?',
            ('1.2026.10', project_id),
        )
    commands = []

    def fake_run(args, **kwargs):
        commands.append(args)
        Path(args[-1]).with_suffix('.svg').write_bytes(b'<svg>ok</svg>')
        return CompletedProcess(args=args, returncode=0, stdout='', stderr='')

    monkeypatch.setattr('subprocess.run', fake_run)

    response = admin_client.post(
        '/api/export/svg',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    assert response.headers['x-plantuml-version'] == '1.2026.10'
    assert commands[0][3] == str(current)


_PDF_TEST_SVG = (
    b'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150" viewBox="0 0 300 150">'
    b'<rect width="300" height="150" fill="white"/>'
    b'<text x="20" y="40">hello</text></svg>'
)


def _pdf_bytes(response):
    assert response.content
    return response.content


def _pdf_object_text(pdf):
    assert pdf.startswith(b'%PDF-1.')
    trailer = re.search(rb'startxref\s+(\d+)\s+%%EOF$', pdf.rstrip())
    assert trailer is not None
    xref = pdf[int(trailer[1]):]
    assert re.match(rb'xref\s', xref) or re.match(
        rb'\d+\s+\d+\s+obj\s*<<(?:(?!\bendobj\b|\bstream\b).)*?/Type\s*/XRef\b',
        xref,
        re.DOTALL,
    )

    # The page dictionaries can be inside Flate-compressed object streams.
    objects = []
    for stream in re.findall(rb'\bstream\r?\n(.*?)\r?\nendstream\b', pdf, re.DOTALL):
        try:
            objects.append(zlib.decompress(stream))
        except zlib.error:
            continue
    return b'\n'.join(objects)


def _pdf_page_boxes(pdf):
    return [
        tuple(float(value) for value in box.split())
        for box in re.findall(rb'/MediaBox\s*\[([^\]]+)\]', _pdf_object_text(pdf))
    ]


def _pdf_page_count(pdf):
    counts = re.findall(rb'/Type\s*/Pages\b[^>]*?/Count\s+(\d+)\b', _pdf_object_text(pdf))
    assert len(counts) == 1
    return int(counts[0])


def _svg_dimensions(svg):
    root = ElementTree.fromstring(svg)
    return tuple(float(root.attrib[axis].removesuffix('px')) for axis in ('width', 'height'))


def _pdf_page_dimensions(pdf):
    [(x0, y0, x1, y1)] = _pdf_page_boxes(pdf)
    return x1 - x0, y1 - y0


def test_export_pdf_1to1_returns_diagram_sized_attachment(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', _PDF_TEST_SVG))
    response = admin_client.post(
        '/api/export/pdf-1to1',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo.puml'},
    )

    assert response.status_code == 200
    assert response.headers['content-type'].startswith('application/pdf')
    assert 'attachment; filename="demo.pdf"' in response.headers['content-disposition']
    pdf = _pdf_bytes(response)
    assert _pdf_page_count(pdf) == 1
    assert _pdf_page_boxes(pdf) == [(0, 0, 300, 150)]


def test_export_pdf_1to1_keeps_creole_text_highlights(admin_client, project_id, monkeypatch):
    svg = (Path(__file__).parent / 'fixtures/svg_highlight/creole-back-mixed.svg').read_bytes()
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', svg))
    response = admin_client.post(
        '/api/export/pdf-1to1',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'highlights'},
    )

    assert response.status_code == 200, response.text
    pdf = _pdf_bytes(response)
    assert _pdf_page_count(pdf) == 1
    assert _pdf_page_boxes(pdf) == [(0, 0, *_svg_dimensions(svg))]

    streams = _pdf_object_text(pdf)
    floods = ElementTree.fromstring(svg).findall('.//{*}feFlood')
    assert len(floods) == 2
    for flood in floods:
        rgb = bytes.fromhex(flood.attrib['flood-color'].removeprefix('#'))
        operands = ' '.join(f'{channel / 255:.6f}'.rstrip('0').rstrip('.') for channel in rgb)
        assert re.search(rb'(?<!\S)' + re.escape(operands.encode()) + rb' rg\b', streams)


def test_export_pdf_1to1_matches_svg_dimensions(admin_client, project_id, monkeypatch):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', _PDF_TEST_SVG))
    params = {'project': project_id}
    payload = {'source': '@startuml\n@enduml', 'filename': 'demo'}
    svg = admin_client.post('/api/export/svg', params=params, json=payload)
    assert svg.status_code == 200
    expected = _svg_dimensions(svg.content)

    response = admin_client.post('/api/export/pdf-1to1', params=params, json=payload)
    assert response.status_code == 200
    size = _pdf_page_dimensions(_pdf_bytes(response))
    assert size == pytest.approx(expected, abs=0.05)
    assert size != pytest.approx((595, 842), abs=0.05)
    assert size != pytest.approx((612, 792), abs=0.05)


@pytest.mark.parametrize(
    ('attributes', 'box'),
    [
        (b'viewBox="0 0 400 200"', (0, 0, 400, 200)),
        (b'width="100%" height="100%" viewBox="0 0 250 125"', (0, 0, 250, 125)),
    ],
    ids=['missing-dimensions', 'percentage-dimensions'],
)
def test_export_pdf_1to1_falls_back_to_viewbox(admin_client, project_id, monkeypatch, attributes, box):
    svg = b'<svg xmlns="http://www.w3.org/2000/svg" ' + attributes + b'><rect width="20" height="10"/></svg>'
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', svg))
    response = admin_client.post(
        '/api/export/pdf-1to1',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'demo'},
    )

    assert response.status_code == 200
    pdf = _pdf_bytes(response)
    assert _pdf_page_count(pdf) == 1
    assert _pdf_page_boxes(pdf) == [box]


@pytest.fixture
def export_temp_contents(tmp_path, monkeypatch):
    entries_at_exit = []
    temporary_directory = tempfile.TemporaryDirectory

    @contextmanager
    def record_temp_contents(*args, **kwargs):
        if kwargs.get('prefix') != 'plantpad-export-':
            with temporary_directory(*args, **kwargs) as directory:
                yield directory
            return
        with temporary_directory(*args, **kwargs, dir=tmp_path) as directory:
            try:
                yield directory
            finally:
                entries_at_exit.append(list(Path(directory).rglob('*')))

    monkeypatch.setattr('app.export.tempfile.TemporaryDirectory', record_temp_contents)
    return entries_at_exit


@pytest.mark.parametrize(
    ('svg', 'error', 'message'),
    [
        (
            b'<svg width="100" height="50"><text fill="#33FF02">PlantUML</text>'
            b'<text fill="#FF0000">Syntax Error?</text></svg>',
            'PDF export failed',
            'Syntax Error?',
        ),
        (b'<svg width="100" height="50"><oops', 'PDF export failed', 'Malformed'),
        (b'', 'PlantUML export failed', 'non-empty export file'),
        (b'<svg xmlns="http://www.w3.org/2000/svg"/>', 'PDF export failed', 'intrinsic size'),
    ],
    ids=['plantuml-error-svg', 'malformed-svg', 'empty-svg', 'sizeless-svg'],
)
def test_export_pdf_1to1_rejects_bad_svg_without_partial_output(
    admin_client, project_id, monkeypatch, export_temp_contents, svg, error, message,
):
    monkeypatch.setattr('subprocess.run', _fake_run_writing('.svg', svg))
    response = admin_client.post(
        '/api/export/pdf-1to1',
        params={'project': project_id},
        json={'source': '@startuml\n@enduml', 'filename': 'bad'},
    )

    assert response.status_code == 422
    detail = response.json()['detail']
    assert detail['error'] == error
    assert detail['line'] is None
    assert message in detail['details']
    assert not response.content.startswith(b'%PDF')
    [entries] = export_temp_contents
    assert not any(path.suffix.lower() == '.pdf' for path in entries)


def _resolve_jar() -> Path | None:
    candidate = Path(os.environ.get('PLANTPAD_TEST_PLANTUML_JAR', settings.plantuml_jar_path))
    if candidate.is_file() and shutil.which(settings.java_binary):
        return candidate
    return None


_REAL_PLANTUML_JAR = _resolve_jar()


@pytest.mark.skipif(_REAL_PLANTUML_JAR is None, reason='PlantUML jar (PLANTPAD_TEST_PLANTUML_JAR) not available')
def test_export_pdf_1to1_matches_real_plantuml_svg(admin_client, project_id, monkeypatch, plantuml_jar):
    # The registry prefers the dummy jar seeded at startup over the settings fallback.
    plantuml_jar.unlink()
    monkeypatch.setattr(settings, 'plantuml_jar_path', str(_REAL_PLANTUML_JAR))
    params = {'project': project_id}
    payload = {'source': '@startuml\nAlice -> Bob: hello\n@enduml', 'filename': 'demo'}
    svg = admin_client.post('/api/export/svg', params=params, json=payload)
    assert svg.status_code == 200, svg.text
    expected = _svg_dimensions(svg.content)

    response = admin_client.post('/api/export/pdf-1to1', params=params, json=payload)
    assert response.status_code == 200, response.text
    pdf = _pdf_bytes(response)
    assert _pdf_page_count(pdf) == 1
    assert _pdf_page_dimensions(pdf) == pytest.approx(expected, abs=0.05)

