from django.urls import path

from .api import api, csrf_token

urlpatterns = [
    path("api/v1/auth/csrf", csrf_token),
    path("api/v1/", api.urls),
]
