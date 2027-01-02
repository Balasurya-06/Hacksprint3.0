"""
HackSprint 3.0 — final-round payments backend.

Every value that differs between laptop and production comes from the
environment (or a local, git-ignored `.env` file). Production refuses to
start when a security-critical value is missing, instead of silently
falling back to an unsafe default.
"""

import os
from datetime import datetime, timedelta
from pathlib import Path

import dj_database_url
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv(path: Path) -> None:
    """Tiny .env reader (KEY=VALUE lines). Real environment variables win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(key, value)


_load_dotenv(BASE_DIR / ".env")


def env(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name)
    return value if value not in (None, "") else default


def env_bool(name: str, default: bool = False) -> bool:
    value = env(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    return [item.strip() for item in (env(name, default) or "").split(",") if item.strip()]


def env_int(name: str, default: int) -> int:
    value = env(name)
    return int(value) if value is not None else default


DEBUG = env_bool("DJANGO_DEBUG", False)

SECRET_KEY = env("DJANGO_SECRET_KEY")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set in production.")
    SECRET_KEY = "dev-only-insecure-key-never-use-in-production"
elif not DEBUG and len(SECRET_KEY) < 50:
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must be at least 50 random characters.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1" if DEBUG else "")
if not DEBUG and not ALLOWED_HOSTS:
    raise ImproperlyConfigured("DJANGO_ALLOWED_HOSTS must be set in production.")

# The Next.js site forwards every /api request with this secret. Requests that
# don't carry it are refused, so the backend can't be hit around the website.
PROXY_SHARED_SECRET = env("PROXY_SHARED_SECRET")
if not DEBUG and (not PROXY_SHARED_SECRET or len(PROXY_SHARED_SECRET) < 32):
    raise ImproperlyConfigured("PROXY_SHARED_SECRET (32+ characters) must be set in production.")

# Public URL of the website (used in emails).
SITE_URL = (env("SITE_URL", "http://localhost:3000") or "").rstrip("/")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "portal",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "portal.middleware.ProxyGateMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "portal.middleware.NoStoreApiMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

DATABASES = {
    "default": dj_database_url.config(
        default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}",
        conn_max_age=env_int("DB_CONN_MAX_AGE", 60),
        conn_health_checks=True,
        ssl_require=env_bool("DB_SSL_REQUIRE", not DEBUG and bool(env("DATABASE_URL"))),
    )
}
# Keep a few PostgreSQL connections open and share them. A serverless host answers each request
# in a new thread, so Django's per-thread connections were never reused and every request paid
# for a fresh TLS login to the database. DB_POOL=false goes back to the old behaviour.
if DATABASES["default"]["ENGINE"].endswith("postgresql") and env_bool("DB_POOL", True):
    DATABASES["default"]["CONN_MAX_AGE"] = 0  # the pool keeps them open instead
    DATABASES["default"]["DISABLE_SERVER_SIDE_CURSORS"] = True  # needed behind Supabase's shared pooler
    DATABASES["default"].setdefault("OPTIONS", {})["pool"] = {
        "min_size": 1,
        "max_size": env_int("DB_POOL_MAX", 3),
        "timeout": 15,
        "max_idle": 300,
    }
if not DEBUG and not env("DATABASE_URL"):
    raise ImproperlyConfigured("DATABASE_URL (PostgreSQL) must be set in production.")

# Shared across all workers, so rate limits hold no matter which worker answers.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "hs_cache",
    }
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-in"
TIME_ZONE = "Asia/Kolkata"
USE_I18N = False
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STORAGES = {
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# ── Sessions & CSRF ────────────────────────────────────────────────────
SESSION_COOKIE_NAME = "hs_session"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_AGE = int(timedelta(days=3).total_seconds())
SESSION_ENGINE = "django.contrib.sessions.backends.db"

CSRF_COOKIE_NAME = "hs_csrf"
CSRF_COOKIE_HTTPONLY = False  # the site reads it to send the X-CSRFToken header
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = not DEBUG
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000" if DEBUG else "")
CSRF_FAILURE_VIEW = "portal.views_common.csrf_failure"

# ── Transport security ────────────────────────────────────────────────
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", not DEBUG)
SECURE_REDIRECT_EXEMPT = [r"^api/health$"]
SECURE_HSTS_SECONDS = 0 if DEBUG else 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# Small request bodies only: JSON forms and CSV/XLSX uploads of a few hundred rows.
DATA_UPLOAD_MAX_MEMORY_SIZE = 3 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 3 * 1024 * 1024
DATA_UPLOAD_MAX_NUMBER_FIELDS = 200
APPEND_SLASH = False

# ── Email (invites, pass-ready notices) ─────────────────────
EMAIL_HOST = env("EMAIL_HOST")
if EMAIL_HOST:
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
    EMAIL_PORT = env_int("EMAIL_PORT", 587)
    EMAIL_HOST_USER = env("EMAIL_HOST_USER", "")
    EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", "")
    EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
    EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)
    EMAIL_TIMEOUT = 20
elif DEBUG:
    EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
else:
    raise ImproperlyConfigured("EMAIL_HOST must be set in production (invitations and pass notices are emailed).")
# The mail queue (portal/mailer.py) runs on Upstash Redis; Vercel's integration sets these two names.
# Without them emails still go out, straight from the database table.
HS_REDIS_URL = env("KV_REST_API_URL")
HS_REDIS_TOKEN = env("KV_REST_API_TOKEN")
# Brevo's free plan sends 300 emails a day. Invitations pause once this many emails (of any kind) went out in
# 24 hours, so login codes and pass notices can still be delivered. 0 = never pause (for a paid mail service).
HS_MAIL_BULK_STOP_AT = env_int("MAIL_BULK_STOP_AT", 120)
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", "HackSprint 3.0 <no-reply@hacksprint.tech>")
# no-reply@hacksprint.tech has no mailbox, and our emails invite people to reply: answers go here.
HS_REPLY_TO = env("EMAIL_REPLY_TO", "hacksprint.official@gmail.com")

# The built-in Django admin is OFF by default; the organiser dashboard on the
# website covers day-to-day work. Turn it on only for emergency data fixes.
ENABLE_DJANGO_ADMIN = env_bool("ENABLE_DJANGO_ADMIN", False)
DJANGO_ADMIN_PATH = (env("DJANGO_ADMIN_PATH", "hs-backoffice") or "hs-backoffice").strip("/")

# ── App behaviour ──────────────────────────────────────────────────────
HS_DEFAULT_FEE_INR = env_int("HS_FEE_INR", 500)
HS_MAX_TEAM_SIZE = 5
HS_PARTICIPANT_SESSION_SECONDS = int(timedelta(days=3).total_seconds())
HS_STAFF_SESSION_SECONDS = int(timedelta(hours=10).total_seconds())
# The password older invitation emails gave everyone. It no longer opens the portal: it only starts the one-time setup
# (emailed code, then their own password) for someone who hasn't done it. Optional; unset = "First time here?" only.
HS_PARTICIPANT_PASSWORD = " ".join((env("PARTICIPANT_COMMON_PASSWORD", "hacksprint-dev" if DEBUG else "") or "").split())
# Admins log in with one of these addresses (comma-separated) plus the shared admin password. Each gets full access.
HS_ADMIN_PASSWORD = (env("ADMIN_COMMON_PASSWORD", "hacksprint-admin-dev" if DEBUG else "") or "").strip()
if not DEBUG and len(HS_ADMIN_PASSWORD) < 12:
    raise ImproperlyConfigured("ADMIN_COMMON_PASSWORD (12+ characters) must be set in production.")
if not DEBUG and HS_ADMIN_PASSWORD == HS_PARTICIPANT_PASSWORD:
    raise ImproperlyConfigured("ADMIN_COMMON_PASSWORD must be different from PARTICIPANT_COMMON_PASSWORD.")
HS_ADMIN_EMAILS = [e.lower() for e in env_list("ADMIN_LOGIN_EMAILS")]
# Default announcement time, used until the admin picks one in the console (Overview → Results).
# Results stay hidden from the public until it passes, even after Publish. 2 Jan 2027, 1:00 PM IST.
HS_RESULTS_REVEAL_AT = datetime.fromisoformat(env("RESULTS_REVEAL_AT", "2027-01-02T13:00:00+05:30"))

# Who gets an email when the site breaks (at most one per problem every 15 minutes). Empty = nobody.
HS_ALERT_EMAILS = env_list("ERROR_ALERT_EMAILS") or HS_ADMIN_EMAILS

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {"class": "logging.StreamHandler"},
        "alert": {"class": "portal.alerts.AlertEmailHandler", "level": "ERROR"},
    },
    "root": {"handlers": ["console"], "level": "INFO"},
    "loggers": {
        "django.request": {"handlers": ["alert"], "level": "WARNING", "propagate": True},
        "httpx": {"level": "WARNING"},  # one line per Redis call otherwise
        "django.security": {"handlers": ["console"], "level": "WARNING", "propagate": False},
    },
}
