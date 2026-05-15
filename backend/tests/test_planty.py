import pytest
from fastapi.testclient import TestClient


def test_models_endpoint_returns_list(monkeypatch):
    import httpx

    async def mock_get(url, *args, **kwargs):
        class Resp:
            status_code = 200
            def json(self):
                return {'models': [{'name': 'qwen2.5-coder:7b'}, {'name': 'pumlGenV2:Q4_K_M'}]}
        return Resp()

    monkeypatch.setattr(httpx.AsyncClient, 'get', mock_get)

    from app.main import app
    client = TestClient(app)
    resp = client.get('/api/planty/models')
    assert resp.status_code == 200
    data = resp.json()
    assert 'models' in data
    assert isinstance(data['models'], list)