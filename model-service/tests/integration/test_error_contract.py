from __future__ import annotations

from fastapi.testclient import TestClient


def test_not_found_uses_unified_error_contract(client: TestClient) -> None:
    response = client.get("/api/v1/not-exist")

    assert response.status_code == 404
    body = response.json()
    assert set(body) == {"success", "request_id", "error", "timestamp"}
    assert body["success"] is False
    assert body["error"]["code"] == "NOT_FOUND"
    assert body["error"]["message"] == "接口不存在"
    assert response.headers["X-Request-ID"] == body["request_id"]