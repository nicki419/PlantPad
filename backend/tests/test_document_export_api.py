from urllib.parse import quote

import pytest

from app.document_export import (
    MIME_TYPES,
    DocumentExportError,
    ExportNotImplementedError,
    ExportResult,
    ExportTooLargeError,
    InvalidDocumentError,
    UnsupportedFormatError,
)


URL = '/api/documents/export'


def test_export_requires_authentication(anonymous_client):
    response = anonymous_client.post(URL, json={'source': '# Notes', 'format': 'pdf'})

    assert response.status_code == 401


@pytest.mark.parametrize('format', ['pdf', 'docx', 'odp'])
def test_export_returns_attachment(admin_client, monkeypatch, format):
    payload = {'source': '# Notes', 'title': 'My notes', 'filename': 'docs/notes.md'}
    content = b'\x00exported document\xff'
    filename = f'My-notes.{format}'
    calls = []

    def fake_export(doc, requested_format):
        calls.append((doc, requested_format))
        return ExportResult(content, filename, MIME_TYPES[format], format)

    monkeypatch.setattr('app.document_export_api.exportDocument', fake_export)
    response = admin_client.post(URL, json={**payload, 'format': format})

    assert response.status_code == 200
    assert response.content == content
    assert response.headers['Content-Type'] == MIME_TYPES[format]
    assert response.headers['Content-Disposition'] == f'attachment; filename="{filename}"'
    assert calls == [(payload, format)]


@pytest.mark.parametrize(('filename', 'fallback'), [
    ('Årsrapport-ø.docx', 'Arsrapport.docx'),
    ('日本語.odp', 'document.odp'),
])
def test_export_supports_unicode_filename_without_a_project(user_client, monkeypatch, filename, fallback):
    format = filename.rsplit('.', 1)[1]

    def fake_export(doc, requested_format):
        assert doc == {'source': '', 'title': None, 'filename': None}
        assert requested_format == format
        return ExportResult(b'export', filename, MIME_TYPES[format], format)

    monkeypatch.setattr('app.document_export_api.exportDocument', fake_export)
    response = user_client.post(URL, json={'source': '', 'format': format})

    assert response.status_code == 200
    assert response.headers['Content-Disposition'] == (
        f'attachment; filename="{fallback}"; filename*=UTF-8\'\'{quote(filename, safe="")}'
    )


@pytest.mark.parametrize(('error_type', 'status'), [
    (ExportNotImplementedError, 501),
    (ExportTooLargeError, 413),
    (UnsupportedFormatError, 400),
    (InvalidDocumentError, 400),
    (DocumentExportError, 400),
])
def test_export_maps_document_errors(admin_client, monkeypatch, error_type, status):
    def fake_export(_doc, _format):
        raise error_type('Export error from core')

    monkeypatch.setattr('app.document_export_api.exportDocument', fake_export)
    response = admin_client.post(URL, json={'source': '# Notes', 'format': 'pdf'})

    assert response.status_code == status
    assert response.json() == {'detail': 'Export error from core'}


def test_unexpected_error_is_logged_but_not_exposed(admin_client, monkeypatch, caplog):
    def fake_export(_doc, _format):
        raise RuntimeError('Internal renderer failure')

    monkeypatch.setattr('app.document_export_api.exportDocument', fake_export)
    response = admin_client.post(URL, json={'source': '# Notes', 'format': 'pdf'})

    assert response.status_code == 500
    assert response.json() == {'detail': 'Document export failed'}
    assert any(
        record.name == 'app.document_export_api' and record.exc_info
        and str(record.exc_info[1]) == 'Internal renderer failure'
        for record in caplog.records
    )


@pytest.mark.parametrize(('payload', 'missing'), [
    ({'format': 'pdf'}, 'source'),
    ({'source': '# Notes'}, 'format'),
])
def test_export_validates_request_body(admin_client, payload, missing):
    response = admin_client.post(URL, json=payload)

    assert response.status_code == 422
    assert response.json()['detail'][0]['loc'] == ['body', missing]


def test_cookie_authenticated_export_requires_csrf(admin_client):
    del admin_client.headers['X-CSRF-Token']
    response = admin_client.post(URL, json={'source': '# Notes', 'format': 'pdf'})

    assert response.status_code == 403
    assert response.json() == {'detail': 'CSRF token missing or invalid'}
