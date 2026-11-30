import httpx


def test_models_endpoint_returns_ollama_model_names(anonymous_client, monkeypatch):
    models = ['test-model:7b', 'another-test-model:latest']

    async def mock_get(_client, url, *args, **kwargs):
        return httpx.Response(
            200,
            json={'models': [{'name': name} for name in models]},
            request=httpx.Request('GET', url),
        )

    monkeypatch.setattr(httpx.AsyncClient, 'get', mock_get)

    response = anonymous_client.get('/api/planty/models', params={'provider': 'ollama'})

    assert response.status_code == 200
    assert response.json() == {'models': models}
