from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.common import StrictModel


class HealthResponse(StrictModel):
    status: Literal["ok"]
    service: str
    version: str


class ReadyResponse(StrictModel):
    status: Literal["ready", "not_ready"]
    backend: str
    model_loaded: bool
    reason: str | None = None