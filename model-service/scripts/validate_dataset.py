from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from PIL import Image, UnidentifiedImageError

SPLITS = ("train", "val", "test")
CLASSES = ("benign", "malignant")
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg"}
PATIENT_ID_PATTERN = re.compile(r"^(?P<patient_id>\d+)_")
MAGNIFICATION_PATTERN = re.compile(r"-(?P<magnification>\d+(?:\.\d+)?)-[0-9]+$")
SERVICE_ROOT = Path(__file__).resolve().parents[1]


def sha256_file(path: Path, chunk_size: int = 1024 * 1024) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def inspect_image(path: Path) -> tuple[str, tuple[int, int]]:
    with Image.open(path) as image:
        image.verify()
    with Image.open(path) as image:
        return image.mode, image.size


def append_unique(items: list[str], message: str) -> None:
    if message not in items:
        items.append(message)


def validate(data_root: Path) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []
    images: list[dict[str, Any]] = []
    split_counts: dict[str, dict[str, int]] = {}
    patients_by_split: dict[str, set[str]] = {split: set() for split in SPLITS}
    hashes: defaultdict[str, list[str]] = defaultdict(list)
    filenames: defaultdict[str, list[str]] = defaultdict(list)
    dimensions = Counter()
    modes = Counter()
    magnifications = Counter()

    for split in SPLITS:
        split_dir = data_root / split
        if not split_dir.is_dir():
            append_unique(errors, f"Missing split directory: {split}")
            continue

        split_counts[split] = {}
        for class_name in CLASSES:
            class_dir = split_dir / class_name
            if not class_dir.is_dir():
                append_unique(errors, f"Missing class directory: {split}/{class_name}")
                split_counts[split][class_name] = 0
                continue

            image_paths = sorted(
                path
                for path in class_dir.iterdir()
                if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
            )
            split_counts[split][class_name] = len(image_paths)
            if not image_paths:
                append_unique(errors, f"No images found in: {split}/{class_name}")

            for path in image_paths:
                relative_path = path.relative_to(data_root).as_posix()
                stem = path.stem
                patient_match = PATIENT_ID_PATTERN.match(stem)
                if not patient_match:
                    append_unique(errors, f"Cannot extract patient ID: {relative_path}")
                    patient_id = ""
                else:
                    patient_id = patient_match.group("patient_id")
                    patients_by_split[split].add(patient_id)

                expected_class_token = f"_{class_name[0].upper()}_"
                if expected_class_token not in stem:
                    append_unique(
                        errors,
                        f"Filename class marker does not match {class_name}: {relative_path}",
                    )

                magnification_match = MAGNIFICATION_PATTERN.search(stem)
                magnification = (
                    magnification_match.group("magnification")
                    if magnification_match
                    else None
                )
                if magnification is None:
                    append_unique(warnings, f"Cannot extract magnification: {relative_path}")
                else:
                    magnifications[magnification] += 1

                try:
                    mode, size = inspect_image(path)
                except (UnidentifiedImageError, OSError, ValueError) as exc:
                    append_unique(errors, f"Invalid image {relative_path}: {exc}")
                    continue

                width, height = size
                if width <= 0 or height <= 0:
                    append_unique(errors, f"Invalid image dimensions: {relative_path}")
                    continue

                try:
                    digest = sha256_file(path)
                except OSError as exc:
                    append_unique(errors, f"Cannot hash {relative_path}: {exc}")
                    continue

                dimensions[f"{width}x{height}"] += 1
                modes[mode] += 1
                hashes[digest].append(relative_path)
                filenames[path.name].append(relative_path)
                images.append(
                    {
                        "relative_path": relative_path,
                        "split": split,
                        "class": class_name,
                        "patient_id": patient_id,
                        "sha256": digest,
                        "width": width,
                        "height": height,
                        "mode": mode,
                        "magnification": magnification,
                    }
                )

    overlap_counts: dict[str, int] = {}
    for left, right in (("train", "val"), ("train", "test"), ("val", "test")):
        overlap = patients_by_split[left] & patients_by_split[right]
        overlap_counts[f"{left}-{right}"] = len(overlap)
        if overlap:
            append_unique(
                errors,
                f"Patient overlap between {left} and {right}: {sorted(overlap)}",
            )

    duplicate_groups = [paths for paths in hashes.values() if len(paths) > 1]
    if duplicate_groups:
        append_unique(
            errors,
            f"Duplicate image content groups: {len(duplicate_groups)}",
        )

    duplicate_filename_groups = [paths for paths in filenames.values() if len(paths) > 1]
    if duplicate_filename_groups:
        append_unique(
            errors,
            f"Duplicate filename groups: {len(duplicate_filename_groups)}",
        )

    class_totals = {
        class_name: sum(split_counts.get(split, {}).get(class_name, 0) for split in SPLITS)
        for class_name in CLASSES
    }
    total_images = sum(class_totals.values())
    if total_images != len(images):
        append_unique(
            errors,
            f"Image count mismatch: counted={total_images}, decoded={len(images)}",
        )

    report = {
        "success": not errors,
        "data_root_name": data_root.name,
        "total_images": total_images,
        "class_totals": class_totals,
        "split_counts": split_counts,
        "patient_counts": {
            split: len(patients) for split, patients in patients_by_split.items()
        },
        "patient_overlap_counts": overlap_counts,
        "duplicate_image_content_groups": len(duplicate_groups),
        "duplicate_filename_groups": len(duplicate_filename_groups),
        "dimensions": dict(dimensions),
        "modes": dict(modes),
        "magnifications": dict(magnifications),
        "errors": errors,
        "warnings": warnings,
        "images": images,
    }
    return report


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Validate the BreakHis train/val/test dataset and write a JSON report."
    )
    parser.add_argument(
        "--data-root",
        default=os.getenv("BREAKHIS_DATA_ROOT"),
        help="Dataset root. Can also be set with BREAKHIS_DATA_ROOT.",
    )
    parser.add_argument(
        "--json-out",
        default=str(SERVICE_ROOT / "artifacts" / "dataset_validation.json"),
        help="Path for the JSON validation report.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if not args.data_root:
        print("ERROR: --data-root or BREAKHIS_DATA_ROOT is required", file=sys.stderr)
        return 2

    data_root = Path(args.data_root).expanduser().resolve()
    if not data_root.is_dir():
        print(f"ERROR: Dataset root does not exist: {data_root}", file=sys.stderr)
        return 2

    report = validate(data_root)
    output_path = Path(args.json_out).expanduser().resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    print(f"Dataset validation {'PASSED' if report['success'] else 'FAILED'}")
    print(f"images={report['total_images']}")
    print(
        "patients="
        + ", ".join(
            f"{split}:{report['patient_counts'][split]}" for split in SPLITS
        )
    )
    print(
        "overlap="
        + ", ".join(
            f"{pair}:{count}"
            for pair, count in report["patient_overlap_counts"].items()
        )
    )
    print(f"errors={len(report['errors'])}, warnings={len(report['warnings'])}")
    if output_path.is_relative_to(SERVICE_ROOT):
        report_display = output_path.relative_to(SERVICE_ROOT).as_posix()
    else:
        report_display = str(output_path).encode("ascii", "backslashreplace").decode("ascii")
    print(f"report={report_display}")

    for error in report["errors"]:
        print(f"ERROR: {error}", file=sys.stderr)
    for warning in report["warnings"][:20]:
        print(f"WARNING: {warning}", file=sys.stderr)
    if len(report["warnings"]) > 20:
        print(
            f"WARNING: {len(report['warnings']) - 20} additional warning(s) omitted",
            file=sys.stderr,
        )

    return 0 if report["success"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
