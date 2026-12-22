from __future__ import annotations

import argparse
import io
import os
import sys

import httpx
from PIL import Image, ImageDraw


def make_png() -> bytes:
    image = Image.new("RGB", (96, 96), color=(245, 238, 228))
    draw = ImageDraw.Draw(image)
    draw.rectangle((16, 16, 80, 80), outline=(85, 55, 120), width=3)
    draw.ellipse((32, 32, 64, 64), fill=(115, 70, 150))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def check_equal(response: httpx.Response, expected_status: int, label: str) -> None:
    if response.status_code != expected_status:
        raise AssertionError(
            f"{label}: expected HTTP {expected_status}, got {response.status_code}: {response.text}"
        )
    print(f"[OK] {label}: HTTP {response.status_code}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Smoke test for the pathology model service")
    parser.add_argument(
        "--base-url",
        default=os.getenv("MODEL_SERVICE_BASE_URL", "http://127.0.0.1:8000"),
    )
    parser.add_argument(
        "--api-key",
        default=os.getenv("MODEL_SERVICE_API_KEY", "dev-model-service-key-change-me"),
    )
    args = parser.parse_args()
    base_url = args.base_url.rstrip("/")
    headers = {"Authorization": f"Bearer {args.api_key}"}
    png = make_png()

    try:
        with httpx.Client(base_url=base_url, timeout=15.0) as client:
            response = client.get("/healthz")
            check_equal(response, 200, "healthz")
            assert response.json()["status"] == "ok"

            response = client.get("/readyz")
            check_equal(response, 200, "readyz")
            ready_body = response.json()
            assert ready_body["model_loaded"] is True
            expected_backend = ready_body["backend"]

            response = client.get("/api/v1/model-info")
            check_equal(response, 401, "model-info without auth")

            response = client.get("/api/v1/model-info", headers=headers)
            check_equal(response, 200, "model-info with auth")
            body = response.json()
            assert body["success"] is True
            assert body["model"]["backend"] == expected_backend
            assert [label["label"] for label in body["labels"]] == ["benign", "malignant"]

            responses = []
            for index in range(2):
                response = client.post(
                    "/api/v1/inference",
                    headers=headers,
                    files={"image": ("patch.png", png, "image/png")},
                    data={"request_id": f"smoke-{index}"},
                )
                check_equal(response, 200, f"inference #{index + 1}")
                body = response.json()
                assert body["success"] is True
                assert body["request_id"] == f"smoke-{index}"
                assert body["model"]["backend"] == expected_backend
                assert body["input"]["sha256"]
                assert len(body["prediction"]["scores"]) == 2
                assert abs(
                    sum(item["probability"] for item in body["prediction"]["scores"]) - 1.0
                ) < 1e-9
                assert body["prediction"]["primary_label"] == max(
                    body["prediction"]["scores"], key=lambda item: item["probability"]
                )["label"]
                assert response.headers.get("X-Request-ID")
                responses.append(body)

            assert responses[0]["prediction"] == responses[1]["prediction"]
            assert responses[0]["inference_id"] != responses[1]["inference_id"]
            warnings = responses[0]["explanation"]["warnings"]
            if expected_backend == "mock":
                assert "Mock模型" in warnings[0]
            elif expected_backend == "baseline":
                assert "不是Prism2" in warnings[0]
            print("[OK] deterministic prediction and unique inference_id")

            response = client.post(
                "/api/v1/inference",
                headers=headers,
                files={"image": ("patch.gif", b"GIF89a", "image/gif")},
            )
            check_equal(response, 415, "unsupported image type")
            assert response.json()["error"]["code"] == "UNSUPPORTED_IMAGE_TYPE"

            response = client.post(
                "/api/v1/inference",
                headers=headers,
                files={"image": ("broken.png", b"not-an-image", "image/png")},
            )
            check_equal(response, 422, "invalid image bytes")
            assert response.json()["error"]["code"] == "INVALID_IMAGE"

        print("\nAll smoke checks passed.")
        return 0
    except Exception as exc:
        print(f"\nSmoke test failed: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
