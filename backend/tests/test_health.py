from fastapi.testclient import TestClient
from app.main import app


def test_health_endpoint_returns_version_and_data_dir():
    client = TestClient(app)
    response = client.get('/api/health')

    assert response.status_code == 200
    payload = response.json()
    assert payload['ok'] == 'true'
    assert payload['version'] == '0.1.0'
    assert payload['data_dir']
