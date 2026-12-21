from __future__ import annotations

import argparse
import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from training.config import DataConfig, TrainingConfig, load_training_config

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg"}
PATIENT_ID_PATTERN = re.compile(r"^(?P<patient_id>\d+)_")


class ManifestError(ValueError):
    """Raised when the dataset cannot produce a valid patient-isolated manifest."""


@dataclass(frozen=True)
class ManifestRecord:
    relative_path: str
    split: str
    class_name: str
    label: int
    patient_id: str


def build_manifest(data: DataConfig) -> tuple[list[ManifestRecord], dict[str, Any]]:
    records: list[ManifestRecord] = []
    split_counts: dict[str, dict[str, int]] = {}
    patients_by_split: dict[str, set[str]] = {split: set() for split in ("train", "val", "test")}

    for split in ("train", "val", "test"):
        split_dir = data.root / data.splits[split]
        if not split_dir.is_dir():
            raise ManifestError(f"Split directory does not exist: {split_dir}")
        split_counts[split] = {}

        for class_name in data.class_names:
            class_dir = split_dir / class_name
            if not class_dir.is_dir():
                raise ManifestError(f"Class directory does not exist: {class_dir}")
            image_paths = sorted(
                path
                for path in class_dir.iterdir()
                if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
            )
            if not image_paths:
                raise ManifestError(f"No images found in: {class_dir}")
            split_counts[split][class_name] = len(image_paths)

            marker = data.class_markers[class_name]
            for image_path in image_paths:
                if marker not in image_path.stem:
                    raise ManifestError(
                        f"Filename class marker {marker!r} missing from {image_path.name}"
                    )
                match = PATIENT_ID_PATTERN.match(image_path.stem)
                if not match:
                    raise ManifestError(
                        f"Cannot extract numeric patient ID from {image_path.name}"
                    )
                patient_id = match.group("patient_id")
                patients_by_split[split].add(patient_id)
                records.append(
                    ManifestRecord(
                        relative_path=image_path.relative_to(data.root).as_posix(),
                        split=split,
                        class_name=class_name,
                        label=data.class_to_index[class_name],
                        patient_id=patient_id,
                    )
                )

    for left, right in (("train", "val"), ("train", "test"), ("val", "test")):
        overlap = patients_by_split[left] & patients_by_split[right]
        if overlap:
            raise ManifestError(
                f"Patient overlap between {left} and {right}: {sorted(overlap)}"
            )

    summary = {
        "data_root_name": data.root.name,
        "split_counts": split_counts,
        "class_totals": {
            class_name: sum(split_counts[split][class_name] for split in ("train", "val", "test"))
            for class_name in data.class_names
        },
        "patient_counts": {
            split: len(patients) for split, patients in patients_by_split.items()
        },
        "patient_overlap_counts": {"train-val": 0, "train-test": 0, "val-test": 0},
        "total_images": len(records),
    }
    return records, summary


def manifest_to_json(
    config: TrainingConfig, records: list[ManifestRecord], summary: dict[str, Any]
) -> dict[str, Any]:
    return {
        "dataset_version": config.data.preprocessing_version,
        "data_root_name": summary["data_root_name"],
        "summary": summary,
        "records": [asdict(record) for record in records],
    }


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build a patient-isolated BreakHis dataset manifest.")
    parser.add_argument("--config", required=True, help="Path to the training YAML config.")
    parser.add_argument(
        "--json-out",
        default="artifacts/dataset_manifest.json",
        help="Path for the JSON manifest.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    config = load_training_config(args.config)
    records, summary = build_manifest(config.data)
    output_path = Path(args.json_out).expanduser()
    if not output_path.is_absolute():
        output_path = config.training.output_dir.parent.parent / output_path
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as handle:
        json.dump(manifest_to_json(config, records, summary), handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    print("Dataset manifest PASSED")
    print(f"images={summary['total_images']}")
    print(
        "patients="
        + ", ".join(f"{split}:{summary['patient_counts'][split]}" for split in ("train", "val", "test"))
    )
    print(f"report={output_path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
