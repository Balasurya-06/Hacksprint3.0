import hmac

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt, ensure_csrf_cookie

from . import mailer
from .models import SiteConfig
from .security import api_view
from .services import results_payload


def csrf_failure(request, reason=""):
    return JsonResponse({"error": "Your session expired. Refresh the page and try again."}, status=403)


def bad_request(request, exception=None):
    return JsonResponse({"error": "Bad request."}, status=400)


def forbidden(request, exception=None):
    return JsonResponse({"error": "Forbidden."}, status=403)


def not_found(request, exception=None):
    return JsonResponse({"error": "Not found."}, status=404)


def server_error(request):
    return JsonResponse({"error": "Something went wrong on our side. Please try again."}, status=500)


@api_view(["GET"])
def health(request):
    return JsonResponse({"ok": True})


@api_view(["GET"])
@ensure_csrf_cookie
def session_init(request):
    """Hands the browser its CSRF cookie. Deliberately no database work: every visit waits for this."""
    return JsonResponse({"ok": True})


@api_view(["GET"])
def results(request):
    return JsonResponse(results_payload(SiteConfig.load()))


@csrf_exempt  # called by the website's server, which has no cookies
@api_view(["POST"])
def mail_worker(request):
    """Send queued emails for a few seconds. The website adds X-HS-Worker only to its own calls, never to a visitor's."""
    secret = (settings.PROXY_SHARED_SECRET or "").encode()
    if secret and not hmac.compare_digest(request.META.get("HTTP_X_HS_WORKER", "").encode(), secret):
        return JsonResponse({"error": "Not found."}, status=404)
    return JsonResponse(mailer.run())
