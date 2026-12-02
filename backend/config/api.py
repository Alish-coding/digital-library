from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from ninja import NinjaAPI

from catalog.access import ManagementAccessError

api = NinjaAPI(title="Digital Library", docs_url=None, openapi_url=None)


@api.exception_handler(ManagementAccessError)
def management_access_failure(request, error):
    response = JsonResponse(
        {"error": {"code": error.code, "message": str(error)}},
        status=error.status,
    )
    response["Cache-Control"] = "private, no-store"
    return response


@api.get("/health")
def health(request):
    response = JsonResponse({"data": {"status": "ok"}})
    response["Cache-Control"] = "no-store"
    return response


@never_cache
@require_GET
def csrf_token(request):
    return JsonResponse({"data": {"csrf_token": get_token(request)}})


def csrf_failure(request, reason=""):
    return JsonResponse(
        {"error": {"code": "CSRF_FAILED", "message": "Refresh the security token and try again."}},
        status=403,
    )
