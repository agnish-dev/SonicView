import base64
import collections
import json
import logging
import os
import re
import tempfile
import time
import uuid
from typing import Optional

from fastapi import HTTPException, Request

_REQ_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")


def sanitize_request_id(raw: Optional[str]) -> str:
    if raw and _REQ_ID_RE.match(raw):
        return raw
    return uuid.uuid4().hex[:12]


def cleanup_tempfile(path: Optional[str]) -> None:
    if path and os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


def _configure_json_logger() -> logging.Logger:
    logger = logging.getLogger("sonicview.backend")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter("%(message)s"))
        logger.addHandler(handler)
        logger.setLevel(os.getenv("LOG_LEVEL", "INFO").upper())
        logger.propagate = False
    return logger


logger = _configure_json_logger()


def log_event(level: str, event: str, **fields) -> None:
    payload = {
        "ts": round(time.time(), 3),
        "level": level.upper(),
        "service": "sonicview-backend",
        "event": event,
        **fields,
    }
    line = json.dumps(payload, default=str, ensure_ascii=False)
    log_fn = getattr(logger, level.lower(), logger.info)
    log_fn(line)


def load_cookies_tempfile(cookies_b64: Optional[str]) -> Optional[str]:
    """Decode base64 cookies into a private 0600 temp file (never cwd)."""
    if not cookies_b64:
        return None
    try:
        decoded = base64.b64decode(cookies_b64).decode("utf-8")
        fd, path = tempfile.mkstemp(prefix="sv_cookies_", suffix=".txt")
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(decoded)
        log_event("info", "cookies_loaded", path_kind="tempfile")
        return path
    except Exception as exc:
        log_event("error", "cookies_load_failed", error_type=type(exc).__name__)
        return None


class SlidingWindowRateLimiter:
    """Bounded per-IP sliding-window rate limiter with zero external deps."""

    def __init__(self, max_clients: int = 5000):
        self._max_clients = max_clients
        self._buckets: "collections.OrderedDict[str, collections.deque[float]]" = collections.OrderedDict()

    def allow(self, key: str, limit: int, window_sec: float = 60.0) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - window_sec
        dq = self._buckets.get(key)
        if dq is None:
            if len(self._buckets) >= self._max_clients:
                self._buckets.popitem(last=False)
            dq = collections.deque()
            self._buckets[key] = dq
        else:
            self._buckets.move_to_end(key)

        while dq and dq[0] <= cutoff:
            dq.popleft()

        if len(dq) >= limit:
            retry_after = max(1, int(window_sec - (now - dq[0])))
            return False, retry_after

        dq.append(now)
        return True, 0


def client_ip_from_request(request: Request) -> str:
    """Resolve client IP without trusting spoofable leading X-Forwarded-For entries.
    Set TRUST_PROXY_HOPS=<n> (e.g. 1 behind Render/Nginx) to read the nth hop from the right.
    """
    try:
        hops = max(0, int(os.getenv("TRUST_PROXY_HOPS", "0")))
    except ValueError:
        hops = 0
    if hops > 0:
        xff = request.headers.get("x-forwarded-for", "")
        parts = [p.strip() for p in xff.split(",") if p.strip()]
        if len(parts) >= hops:
            return parts[-hops][:64]
    return (request.client.host if request.client else "unknown")[:64]


def validate_query_param(value: Optional[str], field: str, max_len: int = 120) -> str:
    cleaned = (value or "").strip()
    if len(cleaned) > max_len:
        raise HTTPException(
            status_code=400,
            detail=f"Parameter '{field}' exceeds maximum length ({max_len}).",
        )
    return cleaned


def raise_safe_internal_error(context: str, exc: Exception, request_id: Optional[str] = None) -> None:
    ref = request_id or uuid.uuid4().hex[:12]
    log_event(
        "error",
        "internal_error",
        context=context,
        request_id=ref,
        error_type=type(exc).__name__,
    )
    raise HTTPException(
        status_code=500,
        detail=f"Internal server error (ref={ref}).",
    )
