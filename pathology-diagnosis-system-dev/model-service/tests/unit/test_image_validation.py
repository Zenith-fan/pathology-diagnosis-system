from __future__ import annotations

import pytest

from app.core.errors import ServiceError
from app.services.image_validation import validate_image_bytes
from tests.conftest import build_test_settings, make_png


def test_valid_png_is_decoded_to_rgb() -> None:
    settings = build_test_settings()
    validated = validate_image_bytes(
        make_png(),
        declared_content_type="image/png",
        filename="../../patch.png",
        settings=settings,
    )
    assert validated.filename == "patch.png"
    assert validated.content_type == "image/png"
    assert validated.image.mode == "RGB"
    assert validated.width >= 32
    assert validated.height >= 32
    validated.image.close()


def test_declared_mime_must_match_actual_format() -> None:
    with pytest.raises(ServiceError) as raised:
        validate_image_bytes(
            make_png(),
            declared_content_type="image/jpeg",
            filename="patch.png",
            settings=build_test_settings(),
        )
    assert raised.value.status_code == 422
    assert raised.value.code == "INVALID_IMAGE"


def test_pixel_limit_is_enforced() -> None:
    with pytest.raises(ServiceError) as raised:
        validate_image_bytes(
            make_png(),
            declared_content_type="image/png",
            filename="patch.png",
            settings=build_test_settings(max_pixels=100),
        )
    assert raised.value.status_code == 413
    assert raised.value.code == "IMAGE_TOO_LARGE"


def test_corrupt_image_is_rejected() -> None:
    with pytest.raises(ServiceError) as raised:
        validate_image_bytes(
            b"not-an-image",
            declared_content_type="image/png",
            filename="patch.png",
            settings=build_test_settings(),
        )
    assert raised.value.status_code == 422
    assert raised.value.code == "INVALID_IMAGE"