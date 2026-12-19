from __future__ import annotations

from pathlib import Path

import pytest

pytest.importorskip("torch")
pytest.importorskip("torchvision")

import torch
from fastapi.testclient import TestClient
from PIL import Image

from app.adapters.baseline import BASELINE_WARNING, BaselineAdapter
from app.adapters.base import ModelMetadata
from app.main import create_app
from app.domain.labels import LABEL_BENIGN, LABEL_MALIGNANT
from tests.conftest import build_test_settings


def make_metadata() -> ModelMetadata:
    return ModelMetadata(
        name="resnet50-breakhis-baseline",
        version="v2",
        backend="baseline",
        task="breast_histology_binary",
        labelset_version="breakhis-binary-v1",
        status="ready",
    )


class FixedLogitModel(torch.nn.Module):
    def forward(self, tensor: torch.Tensor) -> torch.Tensor:
        logits = torch.tensor([0.0, 1.0], dtype=tensor.dtype, device=tensor.device)
        return logits.unsqueeze(0).repeat(tensor.shape[0], 1)


def test_missing_checkpoint_fails_fast(tmp_path: Path) -> None:
    adapter = BaselineAdapter(
        make_metadata(),
        model_path=tmp_path / "missing.pth",
    )
    with pytest.raises(RuntimeError, match="Baseline checkpoint not found"):
        adapter.load()


def test_invalid_checkpoint_structure_fails_strictly(tmp_path: Path) -> None:
    checkpoint = tmp_path / "invalid.pth"
    torch.save({"fc.1.weight": torch.ones(1)}, checkpoint)
    adapter = BaselineAdapter(make_metadata(), model_path=checkpoint)

    with pytest.raises(RuntimeError, match="Failed to load Baseline ResNet50 checkpoint"):
        adapter.load()


def test_app_startup_does_not_fall_back_to_mock(tmp_path: Path) -> None:
    settings = build_test_settings(
        model_backend="baseline",
        baseline_model_path=str(tmp_path / "missing.pth"),
    )
    with pytest.raises(RuntimeError, match="Baseline checkpoint not found"):
        with TestClient(create_app(settings)):
            pass


def test_prediction_contract_uses_malignant_index_and_explicit_warning() -> None:
    adapter = BaselineAdapter(make_metadata(), model_path="unused.pth")
    adapter._model = FixedLogitModel()  # type: ignore[assignment]
    adapter._device = torch.device("cpu")
    adapter._loaded = True

    image = Image.new("RGB", (96, 96), color=(220, 210, 230))
    prediction = adapter.predict(image, "0" * 64)

    assert prediction.summary
    assert prediction.warnings == (BASELINE_WARNING,)
    assert "Prism2" in prediction.warnings[0]
    assert prediction.scores[0].label == LABEL_BENIGN
    assert prediction.scores[1].label == LABEL_MALIGNANT
    assert prediction.scores[1].probability > 0.5
    assert sum(score.probability for score in prediction.scores) == pytest.approx(1.0)
