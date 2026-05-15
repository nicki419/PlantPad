"""Transactional email helpers. All sends are fire-and-forget background threads."""
import logging
import smtplib
import threading
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from .config import settings

log = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# HTML shell
# ---------------------------------------------------------------------------

_SHELL = """\
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>{subject}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;padding:48px 20px;">
    <tr>
      <td align="center">
        <table width="560" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;">

          <!-- Logo -->
          <tr>
            <td align="center" style="padding-bottom:28px;">
              <table cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="width:46px;height:46px;background:#22c55e;border-radius:10px;text-align:center;vertical-align:middle;">
                    <span style="color:#ffffff;font-size:22px;font-weight:800;line-height:46px;display:block;letter-spacing:-1px;">P</span>
                  </td>
                  <td style="padding-left:10px;vertical-align:middle;">
                    <span style="font-size:19px;font-weight:700;color:#111827;letter-spacing:-0.3px;">PlantPad</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Card -->
          <tr>
            <td style="background:#ffffff;border-radius:14px;padding:40px 44px;box-shadow:0 1px 4px rgba(0,0,0,0.08);">
              {body}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding-top:24px;">
              <p style="color:#9ca3af;font-size:12px;margin:0;line-height:1.6;">
                PlantPad &nbsp;&middot;&nbsp;
                <a href="{app_url}" style="color:#9ca3af;text-decoration:none;">{app_url}</a>
                <br>You received this email because an action was taken on your account.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

_H2 = '<h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#111827;line-height:1.3;">{text}</h2>'
_P = '<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151;">{text}</p>'
_BTN = (
    '<table cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 8px;">'
    '<tr><td style="background:#22c55e;border-radius:8px;">'
    '<a href="{url}" style="display:inline-block;padding:13px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;letter-spacing:-0.2px;">{label}</a>'
    '</td></tr></table>'
)
_PILL = (
    '<p style="margin:0 0 16px;">'
    '<span style="display:inline-block;background:#f3f4f6;border:1px solid #e5e7eb;border-radius:6px;'
    'padding:8px 14px;font-family:monospace;font-size:14px;color:#111827;letter-spacing:0.3px;">{value}</span>'
    '</p>'
)
_DIVIDER = '<hr style="border:none;border-top:1px solid #e5e7eb;margin:28px 0;">'
_SMALL = '<p style="margin:0 0 16px;font-size:13px;color:#6b7280;line-height:1.6;">{text}</p>'


# ---------------------------------------------------------------------------
# Low-level sender
# ---------------------------------------------------------------------------

def _send(to: str, subject: str, html: str) -> None:
    if not settings.smtp_host:
        log.debug('SMTP not configured, skipping email to %s', to)
        return
    msg = MIMEMultipart('alternative')
    msg['Subject'] = subject
    msg['From'] = settings.smtp_from
    msg['To'] = to
    msg.attach(MIMEText(html, 'html', 'utf-8'))
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as s:
            s.ehlo()
            if settings.smtp_starttls:
                s.starttls()
            if settings.smtp_user:
                s.login(settings.smtp_user, settings.smtp_pass)
            s.sendmail(settings.smtp_from, [to], msg.as_string())
        log.info('Email sent to %s: %s', to, subject)
    except Exception:
        log.exception('Failed to send email to %s', to)


def _bg(to: str, subject: str, html: str) -> None:
    threading.Thread(target=_send, args=(to, subject, html), daemon=True).start()


def _render(subject: str, body: str) -> str:
    return _SHELL.format(subject=subject, body=body, app_url=settings.app_url)


# ---------------------------------------------------------------------------
# Email: welcome (password account created by admin)
# ---------------------------------------------------------------------------

def send_welcome_password(to: str, temp_password: str) -> None:
    subject = 'Your PlantPad account is ready'
    body = (
        _H2.format(text='Welcome to PlantPad! 🌱')
        + _P.format(text='An administrator has created an account for you. Use the credentials below to log in:')
        + _P.format(text='<strong>Email:</strong> ' + to)
        + _P.format(text='<strong>Temporary password:</strong>')
        + _PILL.format(value=temp_password)
        + _BTN.format(url=settings.app_url, label='Log in to PlantPad')
        + _DIVIDER
        + _SMALL.format(text='Please change your password after your first login via the profile menu (your name in the top-right corner).')
    )
    _bg(to, subject, _render(subject, body))


# ---------------------------------------------------------------------------
# Email: welcome (Google-only account created by admin)
# ---------------------------------------------------------------------------

def send_welcome_google_only(to: str, accept_token: str | None = None) -> None:
    subject = 'Your PlantPad account is ready'
    accept_url = f'{settings.app_url.rstrip("/")}/accept-invite?token={accept_token}' if accept_token else None
    body = (
        _H2.format(text='Welcome to PlantPad! 🌱')
        + _P.format(text='An administrator has created a PlantPad account for <strong>' + to + '</strong>.')
        + _P.format(text='The easiest way to sign in is with your Google account using this email.')
        + _BTN.format(url=settings.app_url, label='Sign in with Google')
    )
    if accept_url:
        body += (
            _DIVIDER
            + _P.format(text="Prefer a password? Use this one-time link to set one up:")
            + _BTN.format(url=accept_url, label='Set a password instead')
        )
    body += (
        _DIVIDER
        + _SMALL.format(text='Whichever you choose, this account is tied to your email — you can link both later from your profile.')
    )
    _bg(to, subject, _render(subject, body))


# ---------------------------------------------------------------------------
# Email: project invite
# ---------------------------------------------------------------------------

def send_project_invite(to: str, inviter_name: str, project_name: str, role: str) -> None:
    subject = f"You've been added to \"{project_name}\" on PlantPad"
    role_desc = 'view diagrams' if role == 'viewer' else 'view and edit diagrams'
    body = (
        _H2.format(text="You've been added to a project")
        + _P.format(text=(
            f'<strong>{inviter_name}</strong> added you to '
            f'<strong>{project_name}</strong> as a <strong>{role}</strong>. '
            f'You can {role_desc} in this project.'
        ))
        + _BTN.format(url=settings.app_url, label=f'Open {project_name}')
        + _DIVIDER
        + _SMALL.format(text=f'Invited to: {project_name} &nbsp;&middot;&nbsp; Role: {role}')
    )
    _bg(to, subject, _render(subject, body))


# ---------------------------------------------------------------------------
# Email: Google account linked to existing account
# ---------------------------------------------------------------------------

def send_google_linked(to: str) -> None:
    subject = 'Google sign-in enabled for your PlantPad account'
    body = (
        _H2.format(text='Google sign-in is now enabled')
        + _P.format(text=(
            f'Your Google account (<strong>{to}</strong>) has been linked to your PlantPad account. '
            'You can now sign in using either your password or the Google button.'
        ))
        + _BTN.format(url=settings.app_url, label='Sign in to PlantPad')
        + _DIVIDER
        + _SMALL.format(text='If you didn\'t expect this, contact your PlantPad administrator.')
    )
    _bg(to, subject, _render(subject, body))


# ---------------------------------------------------------------------------
# Email: new Google user (first sign-in via Google — account auto-created)
# ---------------------------------------------------------------------------

def send_password_reset(to: str, reset_url: str) -> None:
    subject = 'Reset your PlantPad password'
    body = (
        _H2.format(text='Password reset')
        + _P.format(text='Click the button below to set a new password. The link expires in 30 minutes.')
        + _BTN.format(url=reset_url, label='Reset password')
        + _DIVIDER
        + _SMALL.format(text="If you didn't request this, you can safely ignore this email.")
    )
    _bg(to, subject, _render(subject, body))


def send_google_welcome(to: str) -> None:
    subject = 'Welcome to PlantPad'
    body = (
        _H2.format(text='Welcome to PlantPad! 🌱')
        + _P.format(text=(
            f'A PlantPad account has been created for <strong>{to}</strong> via Google sign-in.'
        ))
        + _P.format(text='Start creating and sharing PlantUML diagrams right away.')
        + _BTN.format(url=settings.app_url, label='Open PlantPad')
    )
    _bg(to, subject, _render(subject, body))
