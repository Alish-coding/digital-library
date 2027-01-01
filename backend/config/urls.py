from django.urls import path

from catalog.auth_views import login_view, register_view

from .api import api, csrf_token

urlpatterns = [
    # Keep login and registration as ordinary Django views so CSRF middleware
    # validates anonymous write requests before any account logic runs.
    path("api/v1/auth/csrf", csrf_token),
    path("api/v1/auth/register", register_view),
    path("api/v1/auth/login", login_view),
    path("api/v1/", api.urls),
]
