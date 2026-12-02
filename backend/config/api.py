from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from ninja import NinjaAPI

from catalog.access import ManagementAccessError

api = NinjaAPI(title="Digital Library", docs_url=None, openapi_url=None)


@api.exception_handler(ManagementAccessError)
def management_access_failure(request, error):
    return JsonResponse(
        {"error": {"code": error.code, "message": str(error)}},
        status=error.status,
    )


@api.get("/health")
def health(request):
    return JsonResponse({"data": {"status": "ok"}})


@never_cache
@require_GET
def csrf_token(request):
    return JsonResponse({"data": {"csrf_token": get_token(request)}})


def csrf_failure(request, reason=""):
    return JsonResponse(
        {"error": {"code": "CSRF_FAILED", "message": "Refresh the security token and try again."}},
        status=403,
    )
