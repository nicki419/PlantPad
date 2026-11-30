def test_create_and_list_styles(user_client):
    style = {'name': 'My Style', 'source': 'skinparam shadowing false', 'description': 'test'}
    created = user_client.post('/api/styles', json=style)
    assert created.status_code == 201
    record = created.json()
    assert {key: record[key] for key in style} == style

    listed = user_client.get('/api/styles')
    assert listed.status_code == 200
    assert listed.json() == [record]


def test_style_requires_auth(anonymous_client):
    assert anonymous_client.get('/api/styles').status_code == 401
