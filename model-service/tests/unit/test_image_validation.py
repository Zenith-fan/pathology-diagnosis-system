from __future__ import annotations

import io

import pytest
from PIL import Image, ImageDraw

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
def _png(width: int, height: int, color: tuple[int, int, int]) -> bytes:
    import io

    buffer = io.BytesIO()
    Image.new("RGB", (width, height), color=color).save(buffer, format="PNG")
    return buffer.getvalue()


def test_text_screenshot_is_rejected_as_unsuitable() -> None:
    """白底黑字的文字截图几乎不含 H&E 染色像素，必须被内容校验拦截。"""
    image = Image.new("RGB", (640, 480), color=(255, 255, 255))
    draw = ImageDraw.Draw(image)
    for y in range(40, 440, 30):
        draw.rectangle((60, y, 580, y + 12), fill=(0, 0, 0))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")

    with pytest.raises(ServiceError) as raised:
        validate_image_bytes(
            buffer.getvalue(),
            declared_content_type="image/png",
            filename="notes.png",
            settings=build_test_settings(),
        )
    assert raised.value.status_code == 422
    assert raised.value.code == "UNSUITABLE_IMAGE"
    assert raised.value.details["stain_ratio"] < 0.03


def test_landscape_photo_is_rejected_as_unsuitable() -> None:
    """蓝天草地的风景照以绿/蓝为主，应被拦截。"""
    image = Image.new("RGB", (640, 480), color=(120, 170, 230))
    ImageDraw.Draw(image).rectangle((0, 240, 640, 480), fill=(60, 130, 50))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")

    with pytest.raises(ServiceError) as raised:
        validate_image_bytes(
            buffer.getvalue(),
            declared_content_type="image/png",
            filename="view.png",
            settings=build_test_settings(),
        )
    assert raised.value.code == "UNSUITABLE_IMAGE"


def test_he_like_image_passes_content_check() -> None:
    """粉红背景 + 蓝紫细胞核的 H&E 风格图片应通过内容校验。"""
    image = Image.new("RGB", (640, 480), color=(235, 190, 205))
    draw = ImageDraw.Draw(image)
    for cx in range(20, 620, 24):
        for cy in range(20, 460, 24):
            draw.ellipse((cx, cy, cx + 8, cy + 8), fill=(95, 55, 130))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")

    validated = validate_image_bytes(
        buffer.getvalue(),
        declared_content_type="image/png",
        filename="he.png",
        settings=build_test_settings(),
    )
    assert validated.image.mode == "RGB"
    validated.image.close()


def test_content_check_can_be_disabled() -> None:
    """HE_MIN_STAIN_RATIO=0 时关闭内容校验，兼容旧配置。"""
    validated = validate_image_bytes(
        _png(64, 64, (255, 255, 255)),
        declared_content_type="image/png",
        filename="blank.png",
        settings=build_test_settings(he_min_stain_ratio=0),
    )
    validated.image.close()



def test_text_screenshot_on_tinted_paper_is_rejected() -> None:
    """粉纸底色的 PDF 文字截图染色占比很高，但含大量灰黑墨迹像素，仍应被拦截。"""
    image = Image.new("RGB", (640, 480), color=(232, 205, 196))
    draw = ImageDraw.Draw(image)
    for y in range(30, 450, 24):
        for x in range(40, 600, 18):
            draw.rectangle((x, y, x + 10, y + 10), fill=(40, 40, 40))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")

    with pytest.raises(ServiceError) as raised:
        validate_image_bytes(
            buffer.getvalue(),
            declared_content_type="image/png",
            filename="page.png",
            settings=build_test_settings(),
        )
    assert raised.value.code == "UNSUITABLE_IMAGE"
    assert raised.value.details["reason"] == "text_like"
    assert raised.value.details["ink_ratio"] > 0.035
