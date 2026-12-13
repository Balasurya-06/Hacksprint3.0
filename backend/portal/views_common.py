from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie

from .models import SiteConfig, Team
from .security import api_view, clean_text, client_ip, enforce_limit, read_json
from .services import config_public, team_verdict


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
    cfg = SiteConfig.load()
    if not cfg.results_live():
        return JsonResponse({"published": False, "shortlisted": [], "waitlist": []})
    teams = Team.objects.exclude(status=Team.Status.WITHDRAWN).order_by("code")
    shortlisted = [{"code": t.code, "name": t.name, "track": t.track} for t in teams if t.status == Team.Status.SHORTLISTED]
    waitlist = [{"code": t.code, "name": t.name, "track": t.track} for t in teams if t.status == Team.Status.WAITLIST]
    return JsonResponse({"published": True, "shortlisted": shortlisted, "waitlist": waitlist, "config": config_public(cfg)})


@api_view(["POST"])
def results_check(request):
    """One team's verdict by team name (or code), for the reveal on the home page."""
    enforce_limit(f"results-check:{client_ip(request)}", 40, 600, "Too many checks. Wait a few minutes and try again.")
    query = clean_text(read_json(request).get("team"), "Team name", max_len=80, min_len=2)
    if not SiteConfig.load().results_live():
        return JsonResponse({"published": False})
    return JsonResponse({"published": True, **team_verdict(query)})
