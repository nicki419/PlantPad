from app.config import settings


SPA_MARKER = 'plantpad-spa-index-marker'


def _write_spa_index(data_dir):
    static_dir = data_dir.parent / 'static'
    static_dir.mkdir(parents=True, exist_ok=True)
    (static_dir / 'index.html').write_text(
        f'<!doctype html><html><body><div id="root">{SPA_MARKER}</div></body></html>',
        encoding='utf-8',
    )
    return static_dir


def test_spa_docs_routes_return_spa_index(anonymous_client, data_dir, monkeypatch):
    static_dir = _write_spa_index(data_dir)
    monkeypatch.setattr(settings, 'static_dir', static_dir)

    for path in ('/docs', '/docs/some-slug'):
        response = anonymous_client.get(path)

        assert response.status_code == 200, path
        assert SPA_MARKER in response.text, path
        assert 'swagger' not in response.text.lower(), path


def test_fastapi_swagger_moved_to_api_docs(anonymous_client, data_dir, monkeypatch):
    static_dir = _write_spa_index(data_dir)
    monkeypatch.setattr(settings, 'static_dir', static_dir)

    response = anonymous_client.get('/api/docs')

    assert response.status_code == 200
    assert 'swagger' in response.text.lower()


def test_fastapi_redoc_moved_to_api_redoc(anonymous_client, data_dir, monkeypatch):
    static_dir = _write_spa_index(data_dir)
    monkeypatch.setattr(settings, 'static_dir', static_dir)

    response = anonymous_client.get('/api/redoc')

    assert response.status_code == 200
    assert 'redoc' in response.text.lower()
