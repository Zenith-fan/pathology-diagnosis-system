from __future__ import annotations

from app.adapters.base import BaseInferenceAdapter, ModelMetadata
from app.adapters.mock import MockAdapter
from app.core.config import Settings
from app.domain.tasks import TASK_BREAST_HISTOLOGY_BINARY

BASELINE_MODEL_NAME = "resnet50-breakhis-baseline"
BASELINE_MODEL_VERSION = "v2"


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

    if backend == "baseline":
        # Import lazily so Mock-only installations do not need PyTorch.
        from app.adapters.baseline import BaselineAdapter

        metadata = ModelMetadata(
            # Never inherit the PRISM2 name here: this is an explicitly
            # different, temporary ResNet50 baseline.
            name=BASELINE_MODEL_NAME,
            version=BASELINE_MODEL_VERSION,
            backend="baseline",
            task=TASK_BREAST_HISTOLOGY_BINARY,
            labelset_version=settings.labelset_version,
            status="ready",
        )
        return BaselineAdapter(
            metadata,
            model_path=settings.baseline_model_path,
            device=settings.baseline_device,
            num_threads=settings.baseline_num_threads,
            expected_sha256=settings.baseline_checkpoint_sha256,
        )

    # Unknown backends fail fast rather than silently returning Mock output.
    raise RuntimeError(
        f"Unsupported MODEL_BACKEND={settings.model_backend!r}; "
        "supported backends are 'mock' and 'baseline'"
    )
