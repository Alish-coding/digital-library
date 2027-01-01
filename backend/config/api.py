import logging

from django.conf import settings
from django.http import Http404, HttpRequest, HttpResponse, JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.cache import never_cache
from ninja import NinjaAPI
from ninja.errors import HttpError, Throttled, ValidationError as NinjaValidationError
from ninja.security import django_auth

from catalog.access import ManagementAccessError, require_management
from catalog.authentication import logout_user, serialize_user
from catalog.draft_api import router as draft_router
from catalog.public_api import router as public_router
from catalog.rate_limits import is_rate_limited
from catalog.uploads import (
    SUPPORTED_FILE_TYPES,
    UploadError,
    upload_resource_file as create_resource_upload,
)

logger = logging.getLogger(__name__)
api = NinjaAPI(title="Digital Library", docs_url=None, openapi_url=None)


api.add_router("/admin", draft_router)
api.add_router("", public_router)


def _error_response(status, code, message, fields=None):
    error = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    response = JsonResponse({"error": error}, status=status)
    response["Cache-Control"] = "private, no-store"
    if status == 429:
        response["Retry-After"] = "60"
    return response


@api.exception_handler(ManagementAccessError)
def management_access_failure(request, error):
    return _error_response(error.status, error.code, str(error), getattr(error, "fields", None))


@api.exception_handler(Throttled)
def rate_limited(request, error):
    response = _error_response(429, "RATE_LIMITED", "Try again later.")
    if error.wait:
        response["Retry-After"] = str(error.wait)
    return response


@api.exception_handler(UploadError)
def upload_failure(request, error):
    return _error_response(error.status, error.code, error.message, error.fields)


@api.exception_handler(HttpError)
def http_error_failure(request, error):
    status = error.status_code
    if status == 401:
        return _error_response(401, "AUTH_REQUIRED", "Sign in first.")
    if status == 403 and "csrf" in error.message.lower():
        return _error_response(
            403, "CSRF_FAILED", "Get a fresh security token and try again."
        )
    if status == 403:
        return _error_response(403, "FORBIDDEN", "You do not have permission to do this.")
    if status == 404:
        return _error_response(404, "NOT_FOUND", "The requested item was not found.")
    if status == 422:
        return _error_response(422, "INVALID_INPUT", "Check the highlighted fields.")
    if status == 429:
        return _error_response(429, "RATE_LIMITED", "Too many requests. Wait a moment and try again.")
    return _error_response(500, "SERVER_ERROR", "The request could not be completed.")


@api.exception_handler(NinjaValidationError)
def validation_failure(request, error):
    fields = {}
    for detail in error.errors:
        location = detail.get("loc", ())
        field = next(
            (
                str(part)
                for part in reversed(location)
                if isinstance(part, (str, int))
                and str(part) not in {"body", "query", "header", "path", "cookie"}
            ),
            "body",
        )
        fields[field] = detail.get("msg", "Enter a valid value.")
    return _error_response(422, "INVALID_INPUT", "Check the highlighted fields.", fields or None)


@api.exception_handler(Http404)
def not_found_failure(request, error):
    return _error_response(404, "NOT_FOUND", "The requested item was not found.")


@api.exception_handler(Exception)
def unhandled_api_failure(request, error):
    logger.exception("Unhandled API operation failure")
    return _error_response(500, "SERVER_ERROR", "The request could not be completed.")


@api.get("/health")
def health(request):
    response = JsonResponse({"data": {"status": "ok"}})
    response["Cache-Control"] = "private, no-store"
    return response


@api.get("/users/me", auth=django_auth)
def current_user(request: HttpRequest):
    if not request.user.is_active:
        return _error_response(401, "AUTH_REQUIRED", "Sign in first.")
    response = JsonResponse({"data": serialize_user(request.user)})
    response["Cache-Control"] = "private, no-store"
    return response


@api.post("/auth/logout", auth=django_auth)
def logout_current_user(request: HttpRequest):
    if not request.user.is_active:
        return _error_response(401, "AUTH_REQUIRED", "Sign in first.")
    logout_user(request)
    response = HttpResponse(status=204)
    response["Cache-Control"] = "private, no-store"
    return response


@api.get("/admin/upload-limits", auth=django_auth)
def upload_limits(request: HttpRequest):
    require_management(request.user, "resources.upload_file")
    response = JsonResponse(
        {
            "data": {
                "max_file_bytes": int(settings.MAX_UPLOAD_BYTES),
                "file_types": list(SUPPORTED_FILE_TYPES),
            }
        }
    )
    response["Cache-Control"] = "private, no-store"
    return response


@api.post("/admin/resources/{resource_id}/files", auth=django_auth)
def upload_file(request: HttpRequest, resource_id: int):
    require_management(request.user, "resources.upload_file")
    if is_rate_limited(request, "upload"):
        return _error_response(
            429, "RATE_LIMITED", "Too many requests. Wait a moment and try again."
        )
    if request.content_type != "multipart/form-data":
        return _error_response(
            422,
            "INVALID_INPUT",
            "Send the file as multipart form data.",
            {"file": "Content-Type must be multipart/form-data."},
        )

    files = request.FILES.getlist("file")
    if set(request.FILES.keys()) != {"file"} or len(files) != 1 or request.POST:
        return _error_response(
            422,
            "INVALID_INPUT",
            "Send exactly one file in the file field.",
            {"file": "This endpoint accepts only one multipart file field."},
        )

    result = create_resource_upload(request.user, resource_id, files[0])
    response = JsonResponse({"data": result}, status=201)
    response["Cache-Control"] = "private, no-store"
    return response


@never_cache
def csrf_token(request):
    if request.method != "GET":
        response = _error_response(
            405, "METHOD_NOT_ALLOWED", "Use GET for this endpoint."
        )
        response["Allow"] = "GET"
        return response
    response = JsonResponse({"data": {"csrf_token": get_token(request)}})
    response["Cache-Control"] = "private, no-store"
    return response


def csrf_failure(request, reason=""):
    return _error_response(
        403, "CSRF_FAILED", "Get a fresh security token and try again."
    )
