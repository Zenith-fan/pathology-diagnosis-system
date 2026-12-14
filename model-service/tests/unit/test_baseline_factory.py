from __future__ import annotations

from app.adapters.factory import BASELINE_MODEL_NAME, BASELINE_MODEL_VERSION, build_adapter
from tests.conftest import build_test_settings

import pytest


def test_baseline_backend_is_explicit_and_not_mislabeled_as_prism2() -> None:
    pytest.importorskip("torch")
    pytest.importorskip("torchvision")

    adapter = build_adapter(
        build_test_settings(
            model_backend="baseline",
            baseline_model_path="does-not-exist.pth",
        )
    )

    assert adapter.metadata.backend == "baseline"
    assert adapter.metadata.name == BASELINE_MODEL_NAME == "resnet50-breakhis-baseline"
    assert adapter.metadata.version == BASELINE_MODEL_VERSION == "v2"
    assert adapter.metadata.task == "breast_histology_binary"
    assert "prism2" not in adapter.metadata.name.lower()
