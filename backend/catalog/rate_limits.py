"""Small fixed-window API throttles backed by Django's configured cache.

For multi-worker or deployed use, configure Django's CACHES with a shared backend.
The default local-memory cache is suitable only for development and tests.
"""

from __future__ import annotations

import hashlib

from django.conf import settings
from django.core.cache import cache


DEFAULT_RATE_LIMITS = {
    "auth_login": {"limit": 10, "window_seconds": 60},
    "auth_register": {"limit": 5, "window_seconds": 60},
    "upload": {"limit": 10, "window_seconds": 60},
}


def is_rate_limited(request, action: str) -> bool:
    """Count requests by action and direct peer IP; never trust arbitrary XFF."""
    limits = getattr(settings, "API_RATE_LIMITS", DEFAULT_RATE_LIMITS)
    config = limits.get(action, DEFAULT_RATE_LIMITS.get(action))
    if config is None:
        raise ValueError(f"No rate limit is configured for {action!r}.")

    limit = int(config["limit"])
    window_seconds = int(config["window_seconds"])
    if limit < 1 or window_seconds < 1:
        raise ValueError("Rate limits and windows must be positive integers.")

    peer_ip = request.META.get("REMOTE_ADDR", "unknown")
    ip_digest = hashlib.sha256(peer_ip.encode("utf-8")).hexdigest()
    key = f"digital-library:rate-limit:v1:{action}:{ip_digest}"

    if cache.add(key, 1, timeout=window_seconds):
        return False
    try:
        count = cache.incr(key)
    except ValueError:
        # The key expired between add() and incr(). Recreate it, failing closed
        # only if another request wins that narrow race.
        if cache.add(key, 1, timeout=window_seconds):
            return False
        return True
    return count > limit
