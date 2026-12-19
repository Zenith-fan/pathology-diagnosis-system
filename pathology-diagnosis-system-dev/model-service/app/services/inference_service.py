from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import UploadFile
from starlette.concurrency import run_in_threadpool

from app.adapters.base import BaseInferenceAdapter
from app.core.config import Settings
from app.core.errors import ServiceError
from app.domain.labels import LABELS_BY_CODE
from app.domain.tasks import DEFAULT_TASK, DISCLAIMER, SUPPORTED_TASKS
from app.schemas.inference import (
    Explanation,
    InferenceResponse,
    InputMetadata,
    ModelReference,
    Prediction,
    Score,
    Timing,
)
from app.services.image_validation import validate_image_bytes
from app.utils.hashing import generate_inference_id, generate_request_id, utc_now_iso

logger = logging.getLogger(__name__)


def normalize_request_id(request_id: str | None) -> str:
    if request_id is None or not request_id.strip():
        return generate_request_id()
    normalized = request_id.strip()
    if len(normalized) > 128:
        raise ServiceError(
            status_code=400,
            code="INVALID_REQUEST",
            message="request_id 长度不能超过 128 个字符",
            details={"field": "request_id"},
        )
    if any(not character.isprintable() for character in normalized):
        raise ServiceError(
            status_code=400,
            code="INVALID_REQUEST",
            message="request_id 只能包含可打印字符",
            details={"field": "request_id"},
        )
    return normalized


def normalize_task(task: str | None) -> str:
    normalized = (task or DEFAULT_TASK).strip()
    if normalized not in SUPPORTED_TASKS:
        raise ServiceError(
            status_code=400,
            code="INVALID_REQUEST",
            message="不支持的推理任务",
            details={"field": "task", "supported": sorted(SUPPORTED_TASKS)},
        )
    return normalized


class InferenceService:
    def __init__(self, settings: Settings, adapter: BaseInferenceAdapter) -> None:
        self.settings = settings
        self.adapter = adapter

    async def infer(
        self,
        *,
        upload: UploadFile,
        request_id: str,
        task: str,
    ) -> InferenceResponse:
        received_at = utc_now_iso()
        started = datetime.now(timezone.utc)

        payload = await upload.read(self.settings.max_upload_bytes + 1)
        if len(payload) > self.settings.max_upload_bytes:
            raise ServiceError(
                status_code=413,
                code="IMAGE_TOO_LARGE",
                message="上传文件大小超过限制",
                details={"max_size_bytes": self.settings.max_upload_bytes},
            )

        validated = await run_in_threadpool(
            validate_image_bytes,
            payload,
            declared_content_type=upload.content_type,
            filename=upload.filename,
            settings=self.settings,
        )

        try:
            try:
                adapter_result = await run_in_threadpool(
                    self.adapter.predict,
                    validated.image,
                    validated.sha256,
                )
            except Exception as exc:
                logger.exception(
                    "adapter_inference_failed",
                    extra={"request_id": request_id},
                )
                raise ServiceError(
                    status_code=500,
                    code="INFERENCE_FAILED",
                    message="模型推理失败",
                ) from exc
        finally:
            validated.image.close()

        if len(adapter_result.scores) != 2:
            raise ServiceError(
                status_code=500,
                code="INFERENCE_FAILED",
                message="模型返回的标签数量不符合契约",
            )
        observed_labels = {score.label for score in adapter_result.scores}
        if observed_labels != set(LABELS_BY_CODE):
            raise ServiceError(
                status_code=500,
                code="INFERENCE_FAILED",
                message="模型返回了未定义的标签",
            )

        probability_sum = sum(score.probability for score in adapter_result.scores)
        if abs(probability_sum - 1.0) > 1e-6:
            raise ServiceError(
                status_code=500,
                code="INFERENCE_FAILED",
                message="模型返回的概率之和不为 1",
            )

        scores = [
            Score(
                label=score.label,  # type: ignore[arg-type]
                display=LABELS_BY_CODE[score.label].display,
                category=LABELS_BY_CODE[score.label].category,
                probability=score.probability,
            )
            for score in adapter_result.scores
        ]
        primary = max(scores, key=lambda score: score.probability)

        completed_at = utc_now_iso()
        latency_ms = max(0, int((datetime.now(timezone.utc) - started).total_seconds() * 1000))

        return InferenceResponse(
            success=True,
            request_id=request_id,
            inference_id=generate_inference_id(),
            model=ModelReference(
                name=self.adapter.metadata.name,
                version=self.adapter.metadata.version,
                backend=self.adapter.metadata.backend,
                task=task,  # type: ignore[arg-type]
                labelset_version=self.adapter.metadata.labelset_version,  # type: ignore[arg-type]
            ),
            input=InputMetadata(
                filename=validated.filename,
                content_type=validated.content_type,  # type: ignore[arg-type]
                size_bytes=validated.size_bytes,
                width=validated.width,
                height=validated.height,
                sha256=validated.sha256,
            ),
            prediction=Prediction(
                primary_label=primary.label,  # type: ignore[arg-type]
                primary_display=primary.display,
                category=primary.category,
                confidence=primary.probability,
                scores=scores,
            ),
            explanation=Explanation(
                summary=adapter_result.summary,
                warnings=list(adapter_result.warnings),
            ),
            timing=Timing(
                received_at=received_at,
                completed_at=completed_at,
                latency_ms=latency_ms,
            ),
            disclaimer=DISCLAIMER,
        )
