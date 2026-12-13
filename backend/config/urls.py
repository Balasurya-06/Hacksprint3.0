from django.conf import settings
from django.contrib import admin
from django.urls import include, path

urlpatterns = [path("api/", include("portal.urls"))]

if settings.ENABLE_DJANGO_ADMIN:
    urlpatterns.append(path(f"{settings.DJANGO_ADMIN_PATH}/", admin.site.urls))

handler400 = "portal.views_common.bad_request"
handler403 = "portal.views_common.forbidden"
handler404 = "portal.views_common.not_found"
handler500 = "portal.views_common.server_error"
