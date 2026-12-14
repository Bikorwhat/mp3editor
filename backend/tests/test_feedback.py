import time
from backend import db
from backend.tests.test_flow import client


def payload(**changes):
    return {'category': 'suggestion', 'tool': 'merger', 'subject': 'Add crossfades', 'message': 'Please add a crossfade between two tracks in the merger.', 'email': 'listener@example.com', **changes}


def test_feedback_is_saved_with_reference_and_has_no_public_inbox(client):
    api, _ = client
    response = api.post('/feedback', json=payload())
    assert response.status_code == 201
    reference = response.json()['reference']
    with db.connection() as con:
        row = con.execute('SELECT * FROM feedback WHERE id=?', (reference,)).fetchone()
    assert row['subject'] == 'Add crossfades' and row['email'] == 'listener@example.com'
    assert row['category'] == 'suggestion' and row['tool'] == 'merger'
    assert api.get('/feedback').status_code == 405


def test_invalid_feedback_is_not_saved(client):
    api, _ = client
    assert api.post('/feedback', json=payload(message='short')).status_code == 422
    assert api.post('/feedback', json=payload(email='invalid-address')).status_code == 422
    assert api.post('/feedback', json=payload(website='spam.example')).status_code == 400
    with db.connection() as con:
        assert con.execute('SELECT count(*) FROM feedback').fetchone()[0] == 0


def test_optional_email_rate_limit_and_retention(client):
    api, _ = client
    for _ in range(5):
        assert api.post('/feedback', json=payload(email='')).status_code == 201
    assert api.post('/feedback', json=payload()).status_code == 429
    with db.connection() as con:
        con.execute('UPDATE feedback SET created=?', (time.time() - 31 * 86400,))
    db.cleanup()
    with db.connection() as con:
        assert con.execute('SELECT count(*) FROM feedback').fetchone()[0] == 0
