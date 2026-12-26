import hmac

from django.conf import settings
from django.http import JsonResponse

from .mailer import queued_in_request


class ProxyGateMiddleware:
    """Only the website's server may talk to /api.

    The Next.js proxy adds X-HS-Proxy-Secret and the real visitor IP. Anything
    arriving without the secret (someone calling the backend URL directly) is
    refused before it reaches a view. /api/health stays open for uptime checks.
    """

    def __init__(self, get_response):
        self.get_response = get_response
        self.secret = (settings.PROXY_SHARED_SECRET or "").encode()

    def __call__(self, request):
        request.hs_client_ip = request.META.get("REMOTE_ADDR", "")
        if request.path.startswith("/api/") and request.path != "/api/health":
            if self.secret:
                given = request.META.get("HTTP_X_HS_PROXY_SECRET", "").encode()
                if not hmac.compare_digest(given, self.secret):
                    return JsonResponse({"error": "Forbidden."}, status=403)
                forwarded_ip = request.META.get("HTTP_X_HS_CLIENT_IP", "").strip()
                if forwarded_ip and len(forwarded_ip) <= 45:
                    request.hs_client_ip = forwarded_ip
        return self.get_response(request)


class NoStoreApiMiddleware:
    """API answers carry personal data: never let a browser or CDN cache them. Also passes on "an email is waiting"."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        queued_in_request.flag = False
        response = self.get_response(request)
        if queued_in_request.flag:
            response["X-HS-Mail-Queued"] = "1"  # the website starts the mail worker, and hides this from the browser
        if request.path.startswith("/api/"):
            response["Cache-Control"] = "no-store, private"
            response["X-Robots-Tag"] = "noindex, nofollow"
        return response
