from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.schemas.common import ErrorBody, ErrorResponse
from app.utils.hashing import generate_request_id, utc_now_iso

logger = logging.getLogger(__name__)


class ServiceError(Exception):
    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}
        self.headers = headers


def request_id_for(request: Request) -> str:
    request_id = getattr(request.state, "request_id", None)
    if request_id:
        return str(request_id)
    generated = generate_request_id()
    request.state.request_id = generated
    return generated


def build_error_response(
    request: Request,
    *,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    response = ErrorResponse(
        success=False,
        request_id=request_id_for(request),
        error=ErrorBody(code=code, message=message, details=details or {}),
        timestamp=utc_now_iso(),
    )
    return JSONResponse(
        status_code=status_code,
        content=response.model_dump(mode="json"),
        headers=headers,
    )


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ServiceError)
    async def service_error_handler(request: Request, exc: ServiceError) -> JSONResponse:
        logger.warning(
            "service_error",
            extra={
                "request_id": request_id_for(request),
                "method": request.method,
                "path": request.url.path,
                "status_code": exc.status_code,
            },
        )
        return build_error_response(
            request,
            status_code=exc.status_code,
            code=exc.code,
            message=exc.message,
            details=exc.details,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {
                "loc": ".".join(str(part) for part in error.get("loc", ())),
                "msg": str(error.get("msg", "validation error")),
                "type": str(error.get("type", "validation_error")),
            }
            for error in exc.errors()
        ]
        return build_error_response(
            request,
            status_code=400,
            code="INVALID_REQUEST",
            message="请求参数校验失败",
            details={"errors": errors},
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        if exc.status_code == 404:
            code = "NOT_FOUND"
            message = "接口不存在"
        else:
            code = "INVALID_REQUEST"
            message = str(exc.detail) if isinstance(exc.detail, str) else "HTTP请求失败"
        return build_error_response(
            request,
            status_code=exc.status_code,
            code=code,
            message=message,
            headers=exc.headers,
        )

    @app.exception_handler(Exception)
    async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "unhandled_exception",
            extra={
                "request_id": request_id_for(request),
                "method": request.method,
                "path": request.url.path,
                "status_code": 500,
            },
        )
        return build_error_response(
            request,
            status_code=500,
            code="INTERNAL_ERROR",
            message="服务内部错误",
        )