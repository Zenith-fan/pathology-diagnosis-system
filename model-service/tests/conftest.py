from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.core.config import Settings
from app.main import create_app

TEST_API_KEY = "test-model-service-key"


def build_test_settings(**overrides: object) -> Settings:
    values = {
        "app_env": "test",
        "service_name": "pathology-model-service",
        "service_version": "0.1.0",
        "model_backend": "mock",
        "model_name": "prism2-breakhis-binary",
        "model_version": "0.1.0-mock",
        "labelset_version": "breakhis-binary-v1",
        "model_service_api_key": TEST_API_KEY,
        "cors_origins": "http://localhost:5173",
        "max_upload_bytes": 10_485_760,
        "max_pixels": 20_000_000,
        "min_dimension": 32,
        "docs_enabled": True,
        "log_level": "WARNING",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


def make_png(width: int = 96, height: int = 96, color: tuple[int, int, int] = (235, 190, 205)) -> bytes:
    image = Image.new("RGB", (width, height), color=color)
    draw = ImageDraw.Draw(image)
    draw.rectangle((12, 12, width - 12, height - 12), outline=(90, 50, 120), width=2)
    # 模拟细胞核（蓝紫色），使测试图片通过 H&E 颜色特征校验
    for cx in range(24, width - 12, 16):
        for cy in range(24, height - 12, 16):
            draw.ellipse((cx, cy, cx + 6, cy + 6), fill=(95, 55, 130))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


@pytest.fixture
def settings() -> Settings:
    return build_test_settings()


@pytest.fixture
def client(settings: Settings):
    with TestClient(create_app(settings)) as test_client:
        yield test_client


@pytest.fixture
def auth_headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {TEST_API_KEY}"}


@pytest.fixture
def png_bytes() -> bytes:
    return make_png()