from app import email as mail
from app.config import settings


class PlainRelaySMTP:
    sent_messages = []
    starttls_called = False

    def __init__(self, host, port, timeout):
        self.host = host
        self.port = port
        self.timeout = timeout

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def ehlo(self):
        return None

    def starttls(self):
        PlainRelaySMTP.starttls_called = True
        raise AssertionError('STARTTLS should not be attempted for a plaintext local relay')

    def login(self, user, password):
        self.login_args = (user, password)

    def sendmail(self, sender, recipients, message):
        PlainRelaySMTP.sent_messages.append((sender, recipients, message))


def test_send_can_use_plaintext_authenticated_relay_when_starttls_disabled(monkeypatch):
    PlainRelaySMTP.sent_messages = []
    PlainRelaySMTP.starttls_called = False
    monkeypatch.setattr(settings, 'smtp_host', 'smtp-relay')
    monkeypatch.setattr(settings, 'smtp_port', 587)
    monkeypatch.setattr(settings, 'smtp_user', 'noreply@tokushiro.com')
    monkeypatch.setattr(settings, 'smtp_pass', 'secret')
    monkeypatch.setattr(settings, 'smtp_from', 'noreply@tokushiro.com')
    monkeypatch.setattr(settings, 'smtp_starttls', False, raising=False)
    monkeypatch.setattr(mail.smtplib, 'SMTP', PlainRelaySMTP)

    mail._send('user@example.com', 'Subject', '<p>Hello</p>')

    assert PlainRelaySMTP.starttls_called is False
    assert PlainRelaySMTP.sent_messages
