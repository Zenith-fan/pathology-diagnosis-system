from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import build_test_settings, make_png


def test_health_and_readiness(client: TestClient) -> None:
    health = client.get("/healthz")
    assert health.status_code == 200
    assert health.json() == {
        "status": "ok",
        "service": "pathology-model-service",
        "version": "0.1.0",
    }

    ready = client.get("/readyz")
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready", "backend": "mock", "model_loaded": True, "reason": None}


def test_swagger_is_available(client: TestClient) -> None:
    assert client.get("/docs").status_code == 200
    openapi = client.get("/openapi.json")
    assert openapi.status_code == 200
    schema = openapi.json()
    assert "/api/v1/inference" in schema["paths"]
    assert "/api/v1/model-info" in schema["paths"]


def test_model_info_requires_auth(client: TestClient, auth_headers: dict[str, str]) -> None:
    missing = client.get("/api/v1/model-info")
    assert missing.status_code == 401
    assert missing.json()["error"]["code"] == "UNAUTHORIZED"
    assert missing.headers["WWW-Authenticate"] == "Bearer"

    wrong = client.get("/api/v1/model-info", headers={"Authorization": "Bearer wrong"})
    assert wrong.status_code == 401

    response = client.get("/api/v1/model-info", headers=auth_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["model"]["backend"] == "mock"
    assert [label["label"] for label in body["labels"]] == ["benign", "malignant"]
    assert body["input"]["content_types"] == ["image/jpeg", "image/png"]


def test_inference_success_is_deterministic(
    client: TestClient,
    auth_headers: dict[str, str],
    png_bytes: bytes,
) -> None:
    first = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.png", png_bytes, "image/png")},
        data={"request_id": "business-request-1"},
    )
    second = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.png", png_bytes, "image/png")},
        data={"request_id": "business-request-2"},
    )

    assert first.status_code == 200
    assert second.status_code == 200
    first_body = first.json()
    second_body = second.json()
    assert first_body["request_id"] == "business-request-1"
    assert first_body["prediction"] == second_body["prediction"]
    assert first_body["inference_id"] != second_body["inference_id"]
    assert abs(sum(item["probability"] for item in first_body["prediction"]["scores"]) - 1.0) < 1e-9
    assert first_body["prediction"]["primary_label"] == max(
        first_body["prediction"]["scores"], key=lambda item: item["probability"]
    )["label"]
    assert first.headers["X-Request-ID"]
    assert second.headers["X-Request-ID"]


def test_inference_generates_request_id_when_omitted(
    client: TestClient, auth_headers: dict[str, str], png_bytes: bytes
) -> None:
    response = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.png", png_bytes, "image/png")},
    )
    assert response.status_code == 200
    assert response.json()["request_id"].startswith("req_")


def test_inference_validation_errors(
    client: TestClient, auth_headers: dict[str, str], png_bytes: bytes
) -> None:
    missing_auth = client.post(
        "/api/v1/inference",
        files={"image": ("patch.png", png_bytes, "image/png")},
    )
    assert missing_auth.status_code == 401
    assert missing_auth.json()["error"]["code"] == "UNAUTHORIZED"

    missing_file = client.post("/api/v1/inference", headers=auth_headers, data={"request_id": "x"})
    assert missing_file.status_code == 400
    assert missing_file.json()["error"]["code"] == "INVALID_REQUEST"

    bad_task = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.png", png_bytes, "image/png")},
        data={"request_id": "bad-task", "task": "unknown"},
    )
    assert bad_task.status_code == 400
    assert bad_task.json()["error"]["code"] == "INVALID_REQUEST"
    assert bad_task.json()["request_id"] == "bad-task"

    unsupported = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("patch.gif", b"GIF89a", "image/gif")},
    )
    assert unsupported.status_code == 415
    assert unsupported.json()["error"]["code"] == "UNSUPPORTED_IMAGE_TYPE"

    invalid = client.post(
        "/api/v1/inference",
        headers=auth_headers,
        files={"image": ("broken.png", b"not-an-image", "image/png")},
        data={"request_id": "broken-image"},
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "INVALID_IMAGE"
    assert invalid.json()["request_id"] == "broken-image"


def test_file_size_limit_returns_413() -> None:
    settings = build_test_settings(max_upload_bytes=32)
    with TestClient(create_app(settings)) as client:
        response = client.post(
            "/api/v1/inference",
            headers={"Authorization": "Bearer test-model-service-key"},
            files={"image": ("patch.png", make_png(), "image/png")},
            data={"request_id": "too-large"},
        )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "IMAGE_TOO_LARGE"
    assert response.json()["request_id"] == "too-large"


def test_not_ready_returns_503(client: TestClient, auth_headers: dict[str, str]) -> None:
    client.app.state.model_loaded = False
    response = client.get("/api/v1/model-info", headers=auth_headers)
    client.app.state.model_loaded = True
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "MODEL_NOT_READY"