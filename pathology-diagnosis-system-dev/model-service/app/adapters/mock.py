from __future__ import annotations

import logging

from PIL import Image

from app.adapters.base import AdapterPrediction, AdapterScore, BaseInferenceAdapter, ModelMetadata
from app.domain.labels import LABEL_BENIGN, LABEL_MALIGNANT

logger = logging.getLogger(__name__)


class MockAdapter(BaseInferenceAdapter):
    """Deterministic mock that depends only on the image SHA-256."""

    def __init__(self, metadata: ModelMetadata) -> None:
        self.metadata = metadata
        self._loaded = False

    def load(self) -> None:
        self._loaded = True
        logger.info("mock_adapter_loaded")

    def close(self) -> None:
        self._loaded = False

    def predict(self, image: Image.Image, image_sha256: str) -> AdapterPrediction:
        if not self._loaded:
            raise RuntimeError("Mock adapter is not loaded")

        seed = int(image_sha256[:16], 16)
        probability = round(0.55 + (seed % 401) / 1000, 3)
        opposite = round(1.0 - probability, 3)

        if seed % 2 == 0:
            scores = (
                AdapterScore(label=LABEL_BENIGN, probability=probability),
                AdapterScore(label=LABEL_MALIGNANT, probability=opposite),
            )
        else:
            scores = (
                AdapterScore(label=LABEL_MALIGNANT, probability=probability),
                AdapterScore(label=LABEL_BENIGN, probability=opposite),
            )

        return AdapterPrediction(
            scores=scores,
            summary="Mock推理结果，仅用于接口与业务联调",
            warnings=("当前为Mock模型，结果不可用于诊断",),
        )
