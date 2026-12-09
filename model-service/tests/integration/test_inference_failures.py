from __future__ import annotations

from fastapi.testclient import TestClient
import pytest

from app.adapters.base import AdapterPrediction, AdapterScore
from app.domain.labels import LABEL_BENIGN, LABEL_MALIGNANT


def _post_image(client: TestClient, auth_headers: dict[str, str], png_bytes: bytes):
    return client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.png", png_bytes, "image/png")},
        data={"request_id": "adapter-contract-check"},
    )


def test_adapter_exception_maps_to_inference_failed(
    client: TestClient,
    auth_headers: dict[str, str],
    png_bytes: bytes,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def fail_predict(image, image_sha256: str):  # type: ignore[no-untyped-def]
        raise RuntimeError("simulated backend failure")

    monkeypatch.setattr(client.app.state.adapter, "predict", fail_predict)
    response = _post_image(client, auth_headers, png_bytes)

    assert response.status_code == 500
    body = response.json()
    assert body["success"] is False
    assert body["request_id"] == "adapter-contract-check"
    assert body["error"]["code"] == "INFERENCE_FAILED"


def test_invalid_probability_sum_is_rejected(
    client: TestClient,
    auth_headers: dict[str, str],
    png_bytes: bytes,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    invalid_prediction = AdapterPrediction(
        scores=(
            AdapterScore(label=LABEL_BENIGN, probability=0.8),
            AdapterScore(label=LABEL_MALIGNANT, probability=0.1),
        ),
        summary="invalid probability test",
        warnings=(),
    )
    monkeypatch.setattr(
        client.app.state.adapter,
        "predict",
        lambda image, image_sha256: invalid_prediction,
    )
    response = _post_image(client, auth_headers, png_bytes)

    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INFERENCE_FAILED"
    assert "概率之和" in response.json()["error"]["message"]