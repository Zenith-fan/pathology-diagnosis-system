from __future__ import annotations

import secrets

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings
from app.core.errors import ServiceError

bearer_scheme = HTTPBearer(
    auto_error=False,
    scheme_name="ModelServiceBearer",
    description="Use the value from MODEL_SERVICE_API_KEY.",
)


def require_api_key(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> None:
    settings: Settings = request.app.state.settings
    expected = settings.model_service_api_key.get_secret_value()
    supplied = credentials.credentials if credentials and credentials.scheme.lower() == "bearer" else ""
    if not supplied or not secrets.compare_digest(supplied, expected):
        raise ServiceError(
            status_code=401,
            code="UNAUTHORIZED",
            message="服务认证失败",
            headers={"WWW-Authenticate": "Bearer"},
        )