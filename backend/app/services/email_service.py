"""Email delivery for password-reset OTPs.

Uses only the Python standard library (smtplib + email.message), so no extra
dependency is needed. Credentials and the relay host come from ``.env``:

    SMTP_HOST=smtp.gmail.com
    SMTP_PORT=587
    SMTP_USER=you@example.com
    SMTP_PASSWORD=<app password>
    SMTP_FROM=you@example.com

If SMTP is not configured the caller falls back to development mode and shows
the OTP in the UI instead of pretending an email was sent.
"""

from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

from RapidDoc.backend.app.config import settings

logger = logging.getLogger(__name__)


def _clean_smtp_password(host: str, password: str) -> str:
    """Normalize SMTP password; strip visual spaces from Gmail App Passwords."""
    raw = (password or "").strip()
    if "gmail" in (host or "").lower():
        return "".join(raw.split())
    return raw


def smtp_is_configured() -> bool:
    """True when enough settings exist to attempt a real send."""
    host = (settings.SMTP_HOST or "").strip()
    user = (settings.SMTP_USER or "").strip()
    sender = (settings.SMTP_FROM or "").strip()
    password = _clean_smtp_password(host, settings.SMTP_PASSWORD)
    if not host or not (user or sender):
        return False
    if user and not password:
        return False
    return True


def _build_message(
    to_email: str,
    otp: str,
    name: str | None,
    expires_minutes: int,
    purpose: str = "password_reset",
) -> EmailMessage:
    sender = (settings.SMTP_FROM or settings.SMTP_USER).strip()
    greeting = f"Hi {name}," if name else "Hello,"

    if purpose == "email_verification":
        subject = f"RapidDoc email verification code: {otp}"
        subtitle = "Account email verification"
        intro = (
            "Thanks for signing up for RapidDoc! "
            "Enter the verification code below to confirm your email address and create your account:"
        )
        plain_intro = (
            "Thanks for signing up for RapidDoc!\n\n"
            "Enter this verification code to confirm your email address and complete your registration:"
        )
        ignore_note = "If you did not create a RapidDoc account, you can safely ignore this email."
    else:
        subject = f"RapidDoc password reset code: {otp}"
        subtitle = "Password reset verification"
        intro = (
            "We received a request to reset the password for your RapidDoc account. "
            "Enter the code below to continue:"
        )
        plain_intro = "We received a request to reset the password for your RapidDoc account."
        ignore_note = (
            "If you did not request a password reset, you can safely ignore this email "
            "- your password will not change."
        )

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = formataddr(("RapidDoc", sender))
    msg["To"] = to_email
    msg.set_content(
        f"""{greeting}

{plain_intro}

Your verification code is: {otp}

This code expires in {expires_minutes} minutes. {ignore_note}

- The RapidDoc Team
"""
    )
    msg.add_alternative(
        f"""\
<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f8fafc;font-family:Segoe UI,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                 style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:24px 28px;background:#2563eb;color:#ffffff;">
                <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;">RapidDoc</div>
                <div style="font-size:13px;opacity:.85;margin-top:2px;">{subtitle}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 12px;font-size:14px;color:#0f172a;">{greeting}</p>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;">
                  {intro}
                </p>
                <div style="margin:0 0 20px;padding:16px;background:#eff6ff;border:1px solid #bfdbfe;
                            border-radius:12px;text-align:center;">
                  <span style="font-size:30px;font-weight:700;letter-spacing:8px;color:#1d4ed8;">{otp}</span>
                </div>
                <p style="margin:0 0 8px;font-size:13px;color:#475569;">
                  This code expires in <strong>{expires_minutes} minutes</strong>.
                </p>
                <p style="margin:0;font-size:13px;color:#64748b;">
                  {ignore_note}
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;
                         font-size:12px;color:#94a3b8;">
                This is an automated message from RapidDoc. Please do not reply.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
""",
        subtype="html",
    )
    return msg


def send_otp_email(
    to_email: str,
    otp: str,
    name: str | None = None,
    purpose: str = "password_reset",
) -> bool:
    """Send an OTP email. Returns True on success, False on failure.

    Never raises: callers decide whether a failure is fatal. Secrets and the
    full SMTP traceback stay in the server log, never in the API response.
    """
    if not smtp_is_configured():
        logger.info(
            "SMTP is not configured; OTP for %s (%s) was not emailed (dev mode).",
            to_email,
            purpose,
        )
        return False

    host = (settings.SMTP_HOST or "").strip()
    user = (settings.SMTP_USER or "").strip()
    sender = (settings.SMTP_FROM or user).strip()
    password = _clean_smtp_password(host, settings.SMTP_PASSWORD)
    message = _build_message(to_email, otp, name, settings.OTP_EXPIRE_MINUTES, purpose=purpose)

    try:
        if settings.SMTP_USE_SSL:
            context = ssl.create_default_context()
            with smtplib.SMTP_SSL(
                host, settings.SMTP_PORT,
                timeout=settings.SMTP_TIMEOUT, context=context,
            ) as server:
                if user:
                    server.login(user, password)
                server.send_message(message, from_addr=sender, to_addrs=[to_email])
        else:
            with smtplib.SMTP(
                host, settings.SMTP_PORT,
                timeout=settings.SMTP_TIMEOUT,
            ) as server:
                server.ehlo()
                if settings.SMTP_USE_TLS:
                    server.starttls(context=ssl.create_default_context())
                    server.ehlo()
                if user:
                    server.login(user, password)
                server.send_message(message, from_addr=sender, to_addrs=[to_email])
    except Exception as exc:  # noqa: BLE001 - report failure without leaking details
        logger.error("Failed to send OTP email (%s) to %s: %s", purpose, to_email, exc)
        return False

    logger.info("OTP email (%s) sent to %s", purpose, to_email)
    return True
