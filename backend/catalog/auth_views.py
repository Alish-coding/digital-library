"""Ordinary Django JSON views for unauthenticated account bootstrap routes."""

from __future__ import annotations

import json
import logging

from django.http import HttpRequest, JsonResponse
from django.views.decorators.csrf import csrf_protect

from catalog.authentication import (
    DuplicateUsernameError,
    RegistrationValidationError,
    login_user,
    register_user,
    serialize_user,
)
from catalog.rate_limits import is_rate_limited


logger = logging.getLogger(__name__)
_REGISTER_FIELDS = {"username", "email", "password", "first_name", "last_name"}
_LOGIN_FIELDS = {"username", "password"}


def _error(
    status: int,
    code: str,
    message: str,
    fields: dict[str, str] | None = None,
) -> JsonResponse:
    error: dict[str, object] = {"code": code, "message": message}
    if fields:
        error["fields"] = fields
    response = JsonResponse({"error": error}, status=status)
    response["Cache-Control"] = "private, no-store"
    if status == 429:
        response["Retry-After"] = "60"
    return response


def _success(data: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse({"data": data}, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _method_error(request: HttpRequest, expected: str) -> JsonResponse | None:
    if request.method == expected:
        return None
    response = _error(405, "METHOD_NOT_ALLOWED", f"Use {expected} for this endpoint.")
    response["Allow"] = expected
    return response


def _json_object(
    request: HttpRequest,
    *,
    allowed_fields: set[str],
    required_fields: set[str],
) -> tuple[dict | None, JsonResponse | None]:
    if request.content_type != "application/json":
        return None, _error(
            422,
            "INVALID_INPUT",
            "Send a JSON object.",
            {"body": "Content-Type must be application/json."},
        )

    try:
        payload = json.loads(request.body)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None, _error(
            422,
            "INVALID_INPUT",
            "Send a valid JSON object.",
            {"body": "The request body is not valid JSON."},
        )

    if not isinstance(payload, dict):
        return None, _error(
            422,
            "INVALID_INPUT",
            "Send a JSON object.",
            {"body": "The request body must be an object."},
        )

    fields: dict[str, str] = {}
    for name in sorted(payload.keys() - allowed_fields):
        fields[name] = "This field is not allowed."
    for name in sorted(required_fields - payload.keys()):
        fields[name] = "This field is required."
    for name, value in payload.items():
        if name in allowed_fields and not isinstance(value, str):
            fields[name] = "Enter a string value."
    if fields:
        return None, _error(
            422,
            "INVALID_INPUT",
            "Check the highlighted fields.",
            fields,
        )
    return payload, None


def _rate_limit(request: HttpRequest, action: str) -> JsonResponse | None:
    try:
        limited = is_rate_limited(request, action)
    except Exception:
        logger.exception("Account rate-limit backend failed")
        return _error(500, "SERVER_ERROR", "The request could not be completed.")
    if limited:
        return _error(
            429,
            "RATE_LIMITED",
            "Too many requests. Wait a moment and try again.",
        )
    return None


@csrf_protect
def register_view(request: HttpRequest):
    method_response = _method_error(request, "POST")
    if method_response:
        return method_response

    rate_response = _rate_limit(request, "auth_register")
    if rate_response:
        return rate_response

    payload, input_error = _json_object(
        request,
        allowed_fields=_REGISTER_FIELDS,
        required_fields={"username", "email", "password"},
    )
    if input_error:
        return input_error

    payload.setdefault("first_name", "")
    payload.setdefault("last_name", "")
    try:
        user = register_user(payload)
        user_payload = serialize_user(user)
    except DuplicateUsernameError:
        return _error(409, "DUPLICATE_USERNAME", "This username is already taken.")
    except RegistrationValidationError as error:
        return _error(
            422,
            "INVALID_INPUT",
            "Check the highlighted fields.",
            error.fields,
        )
    except Exception:
        logger.exception("Account registration failed")
        return _error(500, "SERVER_ERROR", "The request could not be completed.")

    return _success(user_payload, status=201)


@csrf_protect
def login_view(request: HttpRequest):
    method_response = _method_error(request, "POST")
    if method_response:
        return method_response

    rate_response = _rate_limit(request, "auth_login")
    if rate_response:
        return rate_response

    payload, input_error = _json_object(
        request,
        allowed_fields=_LOGIN_FIELDS,
        required_fields=_LOGIN_FIELDS,
    )
    if input_error:
        return input_error

    username = payload["username"]
    password = payload["password"]
    if not username or not password:
        fields = {}
        if not username:
            fields["username"] = "Enter a username."
        if not password:
            fields["password"] = "Enter a password."
        return _error(422, "INVALID_INPUT", "Check the highlighted fields.", fields)

    try:
        user = login_user(request, username, password)
        if user is None:
            return _error(
                401,
                "INVALID_CREDENTIALS",
                "The username or password is incorrect.",
            )
        user_payload = serialize_user(user)
    except Exception:
        logger.exception("Account login failed")
        return _error(500, "SERVER_ERROR", "The request could not be completed.")
    return _success(user_payload)
