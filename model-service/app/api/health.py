from __future__ import annotations

from fastapi import APIRouter, Request, Response, status

from app.schemas.health import HealthResponse, ReadyResponse

router = APIRouter(tags=["health"])


@router.get("/healthz", response_model=HealthResponse, summary="进程存活检查")
def healthz(request: Request) -> HealthResponse:
    settings = request.app.state.settings
    return HealthResponse(
        status="ok",
        service=settings.service_name,
        version=settings.service_version,
    )


@router.get(
    "/readyz",
    response_model=ReadyResponse,
    summary="模型可用性检查",
    responses={503: {"model": ReadyResponse, "description": "模型尚未就绪"}},
)
def readyz(request: Request, response: Response) -> ReadyResponse:
    adapter = getattr(request.app.state, "adapter", None)
    model_loaded = bool(getattr(request.app.state, "model_loaded", False)) and adapter is not None
    backend = adapter.metadata.backend if adapter is not None else request.app.state.settings.model_backend
    if not model_loaded:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        reason = "MODEL_LOAD_FAILED" if adapter is None else "MODEL_LOADING"
        return ReadyResponse(
            status="not_ready",
            backend=backend,
            model_loaded=False,
            reason=reason,
        )
    return ReadyResponse(
        status="ready",
        backend=backend,
        model_loaded=True,
    )