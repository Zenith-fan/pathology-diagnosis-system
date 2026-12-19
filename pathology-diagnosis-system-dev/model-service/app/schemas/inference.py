from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.domain.labels import LABEL_BENIGN, LABEL_MALIGNANT
from app.domain.tasks import TASK_BREAST_HISTOLOGY_BINARY
from app.schemas.common import ServiceInfo, StrictModel

LabelCode = Literal["benign", "malignant"]
TaskCode = Literal["breast_histology_binary"]
LabelsetCode = Literal["breakhis-binary-v1"]
ModelStatus = Literal["ready", "loading", "failed"]


class ModelReference(StrictModel):
    name: str
    version: str
    backend: str
    task: TaskCode
    labelset_version: LabelsetCode


class ModelInfo(ModelReference):
    status: ModelStatus


class LabelItem(StrictModel):
    label: LabelCode
    display: str
    category: str


class InputPolicy(StrictModel):
    scope: Literal["single_image"]
    content_types: list[Literal["image/jpeg", "image/png"]]
    max_size_bytes: int = Field(ge=1)
    max_pixels: int = Field(ge=1)
    min_dimension: int = Field(ge=1)


class ModelInfoResponse(StrictModel):
    success: Literal[True]
    service: ServiceInfo
    model: ModelInfo
    labels: list[LabelItem]
    input: InputPolicy
    disclaimer: str


class InputMetadata(StrictModel):
    filename: str
    content_type: Literal["image/jpeg", "image/png"]
    size_bytes: int = Field(ge=1)
    width: int = Field(ge=1)
    height: int = Field(ge=1)
    sha256: str = Field(pattern=r"^[0-9a-f]{64}$")


class Score(StrictModel):
    label: LabelCode
    display: str
    category: str
    probability: float = Field(ge=0.0, le=1.0)


class Prediction(StrictModel):
    primary_label: LabelCode
    primary_display: str
    category: str
    confidence: float = Field(ge=0.0, le=1.0)
    scores: list[Score] = Field(min_length=2, max_length=2)


class Explanation(StrictModel):
    summary: str
    warnings: list[str]


class Timing(StrictModel):
    received_at: str
    completed_at: str
    latency_ms: int = Field(ge=0)


class InferenceResponse(StrictModel):
    success: Literal[True]
    request_id: str
    inference_id: str
    model: ModelReference
    input: InputMetadata
    prediction: Prediction
    explanation: Explanation
    timing: Timing
    disclaimer: str


EXPECTED_LABEL_CODES = (LABEL_BENIGN, LABEL_MALIGNANT)
EXPECTED_TASK = TASK_BREAST_HISTOLOGY_BINARY