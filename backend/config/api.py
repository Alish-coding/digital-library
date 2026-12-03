from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET
from ninja import NinjaAPI
from ninja.errors import AuthenticationError, HttpError, Throttled, ValidationError

from catalog.public_api import router as public_router
from catalog.draft_api import router as draft_router

from catalog.access import ManagementAccessError

api = NinjaAPI(title="Digital Library", docs_url=None, openapi_url=None)


api.add_router("/admin", draft_router)
api.add_router("", public_router)


@api.exception_handler(AuthenticationError)
def session_required(request, error):
    return JsonResponse({"error": {"code": "AUTH_REQUIRED", "message": "Sign in first."}}, status=401)


@api.exception_handler(Throttled)
def rate_limited(request, error):
    response = JsonResponse({"error": {"code": "RATE_LIMITED", "message": "Try again later."}}, status=429)
    if error.wait:
        response["Retry-After"] = str(error.wait)
    return response


@api.exception_handler(HttpError)
def http_failure(request, error):
    if error.status_code == 403 and error.message == "CSRF check Failed":
        return csrf_failure(request)
    return JsonResponse({"error": {"code": "INVALID_INPUT", "message": "Invalid request."}},
                        status=error.status_code)


@api.exception_handler(ValidationError)
def invalid_input(request, error):
    fields = {str(item["loc"][-1]): item["msg"] for item in error.errors}
    return JsonResponse({"error": {"code": "INVALID_INPUT", "message": "Check the highlighted fields.",
                                   "fields": fields}}, status=422)


@api.exception_handler(ManagementAccessError)
def management_access_failure(request, error):
    body = {"code": error.code, "message": str(error)}
    if hasattr(error, "fields"):
        body["fields"] = error.fields
    return JsonResponse({"error": body}, status=error.status)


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
