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

UNSUITABLE_IMAGE_MESSAGE = (
    "图片内容不像乳腺 H&E 染色病理切片（未检测到足够的粉红/紫红染色区域），"
    "已拒绝分析。请上传高倍镜下的代表性 H&E 切片视野，不要上传照片、截图或文档图片。"
)
TEXT_LIKE_IMAGE_MESSAGE = (
    "图片内容像文字截图或文档扫描件（检测到大量灰黑色文字像素），不是 H&E 染色病理切片，"
    "已拒绝分析。请上传高倍镜下的代表性 H&E 切片视野。"
)

# H&E 颜色特征启发式：缩略到 160px 后统计“染色像素”占比。
#   伊红（细胞质/间质，粉红）   色相 0–28° 与 327–360°
#   苏木精（细胞核，蓝紫）      色相 223–303°
# 黑白文字截图、风景照（绿/蓝为主）、图表等几乎不含这两种色调，占比接近 0；
# 真实 H&E 切片（含较苍白的脂肪/纤维组织）占比通常 ≥ 3%。
STAIN_ANALYSIS_MAX_DIMENSION = 160
STAIN_MIN_SATURATION = 12  # 约 0.05，允许较苍白的染色
STAIN_MIN_VALUE = 64  # 约 0.25，排除黑色文字/纯黑像素
EOSIN_HUE_RANGES = ((0, 20), (232, 255))
HEMATOXYLIN_HUE_RANGE = (158, 215)
# “墨迹”像素：低饱和 + 较暗（灰/黑文字、黑色背景）。H&E 中的深色像素是紫红色细胞核，
# 饱和度高，不会被计入；文字截图/文档扫描件（含彩色纸张底色）则含有大量此类像素。
INK_MAX_SATURATION = 38  # 约 0.15
INK_MAX_VALUE = 140  # 约 0.55


@dataclass(frozen=True)
class ColourProfile:
    """H&E 染色像素占比 与 灰黑墨迹像素占比（均在 160px 缩略图上统计）。"""

    stain_ratio: float
    ink_ratio: float


def analyse_image_colours(image: Image.Image) -> ColourProfile:
    with image.copy() as sample:
        sample.thumbnail((STAIN_ANALYSIS_MAX_DIMENSION, STAIN_ANALYSIS_MAX_DIMENSION))
        pixels = sample.convert("HSV").load()
        width, height = sample.size
        total = width * height
        stained = 0
        ink = 0
        for y in range(height):
            for x in range(width):
                hue, saturation, value = pixels[x, y]
                if saturation < INK_MAX_SATURATION and value < INK_MAX_VALUE:
                    ink += 1
                if saturation < STAIN_MIN_SATURATION or value < STAIN_MIN_VALUE:
                    continue
                is_eosin = any(low <= hue <= high for low, high in EOSIN_HUE_RANGES)
                is_hematoxylin = HEMATOXYLIN_HUE_RANGE[0] <= hue <= HEMATOXYLIN_HUE_RANGE[1]
                if is_eosin or is_hematoxylin:
                    stained += 1
    return ColourProfile(
        stain_ratio=stained / total if total else 0.0,
        ink_ratio=ink / total if total else 0.0,
    )


def estimate_he_stain_ratio(image: Image.Image) -> float:
    """Return the fraction of pixels whose colour looks like H&E stain (eosin / hematoxylin)."""

    return analyse_image_colours(image).stain_ratio


def assert_image_looks_like_he_stain(image: Image.Image, settings: Settings) -> ColourProfile:
    """Reject obvious non-pathology images (text screenshots, photos, charts).

    Two cheap colour heuristics, not a tissue classifier:
    1. stain ratio  — almost no eosin/hematoxylin colours → text on white, photos, charts;
    2. ink ratio    — many unsaturated dark pixels → text/document scans, even on tinted paper.
    Case-level scope checks (breast + routine/frozen specimen) remain the responsibility of the
    business server. Set HE_MIN_STAIN_RATIO=0 / HE_MAX_INK_RATIO=1 to disable either check.
    """

    profile = analyse_image_colours(image)
    if settings.he_min_stain_ratio > 0 and profile.stain_ratio < settings.he_min_stain_ratio:
        raise ServiceError(
            status_code=422,
            code="UNSUITABLE_IMAGE",
            message=UNSUITABLE_IMAGE_MESSAGE,
            details={
                "reason": "no_he_stain",
                "stain_ratio": round(profile.stain_ratio, 4),
                "min_stain_ratio": settings.he_min_stain_ratio,
            },
        )
    if settings.he_max_ink_ratio < 1 and profile.ink_ratio > settings.he_max_ink_ratio:
        raise ServiceError(
            status_code=422,
            code="UNSUITABLE_IMAGE",
            message=TEXT_LIKE_IMAGE_MESSAGE,
            details={
                "reason": "text_like",
                "ink_ratio": round(profile.ink_ratio, 4),
                "max_ink_ratio": settings.he_max_ink_ratio,
            },
        )
    return profile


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

    assert_image_looks_like_he_stain(rgb_image, settings)

    return ValidatedImage(
        image=rgb_image,
        filename=sanitize_filename(filename),
        content_type=actual_content_type,
        size_bytes=len(payload),
        width=width,
        height=height,
        sha256=sha256_hex(payload),
    )
