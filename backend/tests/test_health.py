def test_health_endpoint_returns_version_and_data_dir(anonymous_client, data_dir):
    response = anonymous_client.get('/api/health')

    assert response.status_code == 200
    assert response.json() == {'ok': 'true', 'version': '0.1.0', 'data_dir': str(data_dir)}
