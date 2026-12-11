from __future__ import annotations

import warnings
from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import Settings
from app.core.errors import ServiceError
from app.utils.hashing import sanitize_filename, sha256_hex

CONTENT_TYPE_LIMIT_MESSAGE = "图片格式不受支持，仅接受 image/jpeg 和 image/png"
ALLOWED_DECLARED_CONTENT_TYPES = frozenset({"image/jpeg", "image/png"})
PIL_FORMAT_TO_CONTENT_TYPE = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
}


@dataclass(frozen=True)
class ValidatedImage:
    image: Image.Image
    filename: str
    content_type: str
    size_bytes: int
    width: int
    height: int
    sha256: str


def validate_image_bytes(
    payload: bytes,
    *,
    declared_content_type: str | None,
    filename: str | None,
    settings: Settings,
) -> ValidatedImage:
    """Validate an image without trusting its filename or declared MIME type."""

    normalized_content_type = (declared_content_type or "").split(";", 1)[0].strip().lower()
    if normalized_content_type not in ALLOWED_DECLARED_CONTENT_TYPES:
        raise ServiceError(
            status_code=415,
            code="UNSUPPORTED_IMAGE_TYPE",
            message=CONTENT_TYPE_LIMIT_MESSAGE,
            details={"declared_content_type": normalized_content_type or None},
        )
    if not payload:
        raise ServiceError(
            status_code=422,
            code="INVALID_IMAGE",
            message="上传图片为空",
        )

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(payload)) as probe:
                actual_format = (probe.format or "").upper()
                actual_content_type = PIL_FORMAT_TO_CONTENT_TYPE.get(actual_format)
                if actual_content_type is None:
                    raise ServiceError(
                        status_code=422,
                        code="INVALID_IMAGE",
                        message="图片实际格式不是 JPEG 或 PNG",
                        details={"actual_format": actual_format or "unknown"},
                    )
                if actual_content_type != normalized_content_type:
                    raise ServiceError(
                        status_code=422,
                        code="INVALID_IMAGE",
                        message="声明的内容类型与实际图片格式不一致",
                        details={
                            "declared_content_type": normalized_content_type,
                            "actual_content_type": actual_content_type,
                        },
                    )

                width, height = probe.size
                if width < settings.min_dimension or height < settings.min_dimension:
                    raise ServiceError(
                        status_code=422,
                        code="INVALID_IMAGE",
                        message="图片尺寸过小",
                        details={"minimum_dimension": settings.min_dimension},
                    )
                if width * height > settings.max_pixels:
                    raise ServiceError(
                        status_code=413,
                        code="IMAGE_TOO_LARGE",
                        message="图片像素总数超过限制",
                        details={"max_pixels": settings.max_pixels},
                    )
                if getattr(probe, "n_frames", 1) != 1:
                    raise ServiceError(
                        status_code=422,
                        code="INVALID_IMAGE",
                        message="不支持动画或多帧图片",
                    )
                probe.verify()

        with Image.open(BytesIO(payload)) as source:
            source.load()
            oriented = ImageOps.exif_transpose(source)
            rgb_image = oriented.convert("RGB")
        width, height = rgb_image.size
    except ServiceError:
        raise
    except (Image.DecompressionBombWarning, Image.DecompressionBombError) as exc:
        raise ServiceError(
            status_code=413,
            code="IMAGE_TOO_LARGE",
            message="图片像素总数超过限制",
            details={"max_pixels": settings.max_pixels},
        ) from exc
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as exc:
        raise ServiceError(
            status_code=422,
            code="INVALID_IMAGE",
            message="图片无法解码或文件已损坏",
        ) from exc

    return ValidatedImage(
        image=rgb_image,
        filename=sanitize_filename(filename),
        content_type=actual_content_type,
        size_bytes=len(payload),
        width=width,
        height=height,
        sha256=sha256_hex(payload),
    )
