from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile, status

from app.core.auth import require_api_key
from app.core.errors import ServiceError
from app.domain.labels import LABELS
from app.domain.tasks import DEFAULT_TASK
from app.schemas.common import ServiceInfo
from app.schemas.inference import (
    InferenceResponse,
    InputPolicy,
    LabelItem,
    ModelInfo,
    ModelInfoResponse,
    TaskCode,
)
from app.services.inference_service import (
    InferenceService,
    normalize_request_id,
    normalize_task,
)

router = APIRouter(tags=["inference"])


@router.get(
    "/model-info",
    response_model=ModelInfoResponse,
    summary="查询模型元信息",
    dependencies=[Depends(require_api_key)],
)
def model_info(request: Request) -> ModelInfoResponse:
    settings = request.app.state.settings
    adapter = getattr(request.app.state, "adapter", None)
    if adapter is None or not getattr(request.app.state, "model_loaded", False):
        raise ServiceError(
            status_code=503,
            code="MODEL_NOT_READY",
            message="模型尚未加载完成",
        )
    metadata = adapter.metadata
    return ModelInfoResponse(
        success=True,
        service=ServiceInfo(name=settings.service_name, version=settings.service_version),
        model=ModelInfo(
            name=metadata.name,
            version=metadata.version,
            backend=metadata.backend,
            status=metadata.status,
            task=metadata.task,  # type: ignore[arg-type]
            labelset_version=metadata.labelset_version,  # type: ignore[arg-type]
        ),
        labels=[
            LabelItem(label=label.label, display=label.display, category=label.category)
            for label in LABELS
        ],
        input=InputPolicy(
            scope="single_image",
            content_types=["image/jpeg", "image/png"],
            max_size_bytes=settings.max_upload_bytes,
            max_pixels=settings.max_pixels,
            min_dimension=settings.min_dimension,
        ),
        disclaimer="AI结果仅供辅助，必须由病理医师复核。",
    )


@router.post(
    "/inference",
    response_model=InferenceResponse,
    summary="单张病理图推理",
    dependencies=[Depends(require_api_key)],
    responses={
        400: {"description": "请求参数错误"},
        401: {"description": "服务认证失败"},
        413: {"description": "文件或像素数超过限制"},
        415: {"description": "图片类型不受支持"},
        422: {"description": "图片无法解码 / 图片内容不是 H&E 病理切片（UNSUITABLE_IMAGE）"},
        500: {"description": "模型推理失败"},
        503: {"description": "模型尚未就绪"},
    },
)
async def inference(
    request: Request,
    image: Annotated[UploadFile, File(description="单张 JPEG/PNG 病理图像")],
    request_id: Annotated[str | None, Form(description="业务关联号，可省略")] = None,
    task: Annotated[str, Form(description="推理任务")] = DEFAULT_TASK,
) -> InferenceResponse:
    settings = request.app.state.settings
    adapter = getattr(request.app.state, "adapter", None)
    if adapter is None or not getattr(request.app.state, "model_loaded", False):
        raise ServiceError(
            status_code=503,
            code="MODEL_NOT_READY",
            message="模型尚未加载完成",
        )

    normalized_request_id = normalize_request_id(request_id)
    request.state.request_id = normalized_request_id
    normalized_task = normalize_task(task)
    service = InferenceService(settings=settings, adapter=adapter)
    try:
        return await service.infer(
            upload=image,
            request_id=normalized_request_id,
            task=normalized_task,
        )
    finally:
        await image.close()