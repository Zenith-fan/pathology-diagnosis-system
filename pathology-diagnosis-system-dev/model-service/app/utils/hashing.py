from __future__ import annotations

import hashlib
import re
import uuid


def utc_now_iso() -> str:
    """Return a UTC ISO-8601 timestamp with millisecond precision."""

    from datetime import datetime, timezone

    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def sha256_hex(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def generate_request_id() -> str:
    return f"req_{uuid.uuid4().hex}"


def generate_inference_id() -> str:
    return f"inf_{uuid.uuid4().hex}"


def sanitize_filename(filename: str | None) -> str:
    """Keep only a bounded basename; never trust an uploaded path."""

    if not filename:
        return "upload"
    normalized = filename.replace("\\", "/")
    basename = normalized.rsplit("/", 1)[-1].strip()
    if not basename:
        return "upload"
    basename = re.sub(r"[\x00-\x1f\x7f]", "_", basename)
    return basename[:255]