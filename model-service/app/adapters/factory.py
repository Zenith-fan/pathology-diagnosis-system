from __future__ import annotations

from app.adapters.base import BaseInferenceAdapter, ModelMetadata
from app.adapters.mock import MockAdapter
from app.core.config import Settings
from app.domain.tasks import TASK_BREAST_HISTOLOGY_BINARY


def build_adapter(settings: Settings) -> BaseInferenceAdapter:
    backend = settings.model_backend.strip().lower()
    if backend == "mock":
        metadata = ModelMetadata(
            name=settings.model_name,
            version=settings.model_version,
            backend="mock",
            task=TASK_BREAST_HISTOLOGY_BINARY,
            labelset_version=settings.labelset_version,
            status="ready",
        )
        return MockAdapter(metadata)

    # The PRISM2 adapter arrives in a later phase. Failing fast prevents a
    # production request from silently receiving mock output.
    raise RuntimeError(
        f"Unsupported MODEL_BACKEND={settings.model_backend!r}; phase 2 supports only 'mock'"
    )
