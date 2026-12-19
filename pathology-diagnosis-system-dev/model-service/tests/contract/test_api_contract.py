from __future__ import annotations

from fastapi.testclient import TestClient


def test_inference_success_contract_shape(
    client: TestClient,
    auth_headers: dict[str, str],
    png_bytes: bytes,
) -> None:
    response = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.png", png_bytes, "image/png")},
        data={"request_id": "contract-request"},
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "success",
        "request_id",
        "inference_id",
        "model",
        "input",
        "prediction",
        "explanation",
        "timing",
        "disclaimer",
    }
    assert set(body["model"]) == {"name", "version", "backend", "task", "labelset_version"}
    assert set(body["input"]) == {"filename", "content_type", "size_bytes", "width", "height", "sha256"}
    assert set(body["prediction"]) == {
        "primary_label",
        "primary_display",
        "category",
        "confidence",
        "scores",
    }
    assert set(body["prediction"]["scores"][0]) == {"label", "display", "category", "probability"}
    assert set(body["explanation"]) == {"summary", "warnings"}
    assert set(body["timing"]) == {"received_at", "completed_at", "latency_ms"}


def test_error_contract_shape(
    client: TestClient,
    auth_headers: dict[str, str],
) -> None:
    response = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.gif", b"GIF89a", "image/gif")},
        data={"request_id": "contract-error"},
    )
    assert response.status_code == 415
    body = response.json()
    assert set(body) == {"success", "request_id", "error", "timestamp"}
    assert body["success"] is False
    assert body["request_id"] == "contract-error"
    assert set(body["error"]) == {"code", "message", "details"}
    assert body["error"]["code"] == "UNSUPPORTED_IMAGE_TYPE"


def test_openapi_declares_bearer_security(client: TestClient) -> None:
    schema = client.get("/openapi.json").json()
    operation = schema["paths"]["/api/v1/inference"]["post"]
    assert operation["security"] == [{"ModelServiceBearer": []}]
    assert schema["components"]["securitySchemes"]["ModelServiceBearer"]["scheme"] == "bearer"