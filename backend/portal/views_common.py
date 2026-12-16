from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie

from .models import SiteConfig
from .security import api_view
from .services import config_public, results_payload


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
    """Hands the browser its CSRF cookie and the public switches."""
    return JsonResponse({"config": config_public(SiteConfig.load())})


@api_view(["GET"])
def results(request):
    return JsonResponse(results_payload(SiteConfig.load()))
