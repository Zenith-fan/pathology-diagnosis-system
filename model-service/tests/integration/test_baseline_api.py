from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

pytest.importorskip("torch")
pytest.importorskip("torchvision")

from app.adapters.baseline import BASELINE_WARNING
from app.main import create_app
from tests.conftest import TEST_API_KEY, build_test_settings


def _required_env_path(name: str) -> Path:
    value = os.getenv(name, "").strip()
    if not value:
        pytest.skip(f"Set {name} to run the real Baseline integration test")
    path = Path(value).expanduser()
    if not path.is_file():
        pytest.fail(f"{name} does not point to an existing file: {path}")
    return path


def test_real_baseline_checkpoint_through_frozen_http_contract() -> None:
    checkpoint = _required_env_path("BASELINE_MODEL_PATH")
    image_path = _required_env_path("BASELINE_TEST_IMAGE")
    settings = build_test_settings(
        model_backend="baseline",
        baseline_model_path=str(checkpoint),
        baseline_device="cpu",
        baseline_num_threads=4,
        baseline_checkpoint_sha256=os.getenv("BASELINE_CHECKPOINT_SHA256", ""),
    )

    with TestClient(create_app(settings)) as client:
        headers = {"Authorization": f"Bearer {TEST_API_KEY}"}

        ready = client.get("/readyz")
        assert ready.status_code == 200
        assert ready.json() == {
            "status": "ready",
            "backend": "baseline",
            "model_loaded": True,
            "reason": None,
        }

        info = client.get("/api/v1/model-info", headers=headers)
        assert info.status_code == 200
        model = info.json()["model"]
        assert model["name"] == "resnet50-breakhis-baseline"
        assert model["version"] == "v2"
        assert model["backend"] == "baseline"
        assert model["task"] == "breast_histology_binary"

        content_type = "image/png" if image_path.suffix.lower() == ".png" else "image/jpeg"
        with image_path.open("rb") as image_file:
            response = client.post(
                "/api/v1/inference",
                headers=headers,
                files={"image": (image_path.name, image_file, content_type)},
                data={"request_id": "baseline-real-image-check"},
            )

        assert response.status_code == 200
        body = response.json()
        assert body["request_id"] == "baseline-real-image-check"
        assert body["model"]["backend"] == "baseline"
        assert body["model"]["name"] == "resnet50-breakhis-baseline"
        assert body["model"]["version"] == "v2"
        assert BASELINE_WARNING in body["explanation"]["warnings"]
        assert [score["label"] for score in body["prediction"]["scores"]] == [
            "benign",
            "malignant",
        ]
        assert sum(score["probability"] for score in body["prediction"]["scores"]) == pytest.approx(
            1.0
        )
        assert body["prediction"]["primary_label"] in {"benign", "malignant"}
