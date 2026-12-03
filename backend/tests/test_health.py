import logging


def test_health_endpoint_returns_version_and_data_dir(anonymous_client, data_dir):
    response = anonymous_client.get('/api/health')

    assert response.status_code == 200
    assert response.json() == {'ok': 'true', 'version': '0.1.0', 'data_dir': str(data_dir)}


def test_app_logging_is_configured_once(api_app):
    logger = logging.getLogger('app')
    assert logger.level == logging.INFO
    assert logger.propagate is False
    handler_count = len(logger.handlers)
    assert handler_count == 1

    from app.main import _configure_app_logging

    _configure_app_logging()
    assert len(logger.handlers) == handler_count
