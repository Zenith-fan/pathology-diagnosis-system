from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Any

from training.metrics import (
    aggregate_patient_predictions,
    binary_classification_metrics,
    bootstrap_patient_confidence_intervals,
)

REQUIRED_COLUMNS = {"patient_id", "label", "positive_probability"}
LABEL_NAMES = {"0": 0, "benign": 0, "1": 1, "malignant": 1}


def load_predictions(path: str | Path) -> list[dict[str, Any]]:
    input_path = Path(path).expanduser().resolve()
    if not input_path.is_file():
        raise ValueError(f"Prediction CSV does not exist: {input_path}")
    with input_path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = REQUIRED_COLUMNS - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"Prediction CSV is missing columns: {sorted(missing)}")
        rows: list[dict[str, Any]] = []
        for line_number, row in enumerate(reader, start=2):
            label_text = str(row.get("label", "")).strip().lower()
            if label_text not in LABEL_NAMES:
                raise ValueError(f"row {line_number}: unsupported label {label_text!r}")
            score_text = str(row.get("positive_probability", "")).strip()
            try:
                score = float(score_text)
            except ValueError as exc:
                raise ValueError(
                    f"row {line_number}: positive_probability is not numeric"
                ) from exc
            rows.append(
                {
                    "patient_id": str(row.get("patient_id", "")).strip(),
                    "label": LABEL_NAMES[label_text],
                    "positive_probability": score,
                    "path": str(row.get("path", "")).strip(),
                }
            )
    if not rows:
        raise ValueError("Prediction CSV contains no data rows")
    return rows


def evaluate_predictions(
    rows: list[dict[str, Any]],
    threshold: float = 0.5,
    bootstrap_samples: int = 2000,
    bootstrap_seed: int = 20261211,
) -> dict[str, Any]:
    patient_rows = aggregate_patient_predictions(rows)
    labels = [int(row["label"]) for row in rows]
    scores = [float(row["positive_probability"]) for row in rows]

    report: dict[str, Any] = {
        "threshold": threshold,
        "image_level": binary_classification_metrics(labels, scores, threshold),
        "patient_level": binary_classification_metrics(
            [int(row["label"]) for row in patient_rows],
            [float(row["positive_probability"]) for row in patient_rows],
            threshold,
        ),
        "patient_bootstrap_95ci": bootstrap_patient_confidence_intervals(
            patient_rows,
            samples=bootstrap_samples,
            seed=bootstrap_seed,
            threshold=threshold,
        ),
        "patient_rows": patient_rows,
    }

    warnings: list[str] = []
    patient_count = len(patient_rows)
    if patient_count < 30:
        warnings.append(
            f"Only {patient_count} patients are available; confidence intervals are unstable."
        )
    positive_patients = sum(int(row["label"]) for row in patient_rows)
    negative_patients = patient_count - positive_patients
    if positive_patients < 5 or negative_patients < 5:
        warnings.append(
            "Fewer than five patients are available in one class; classification metrics are fragile."
        )
    report["warnings"] = warnings
    return report


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evaluate image-level and patient-level BreakHis predictions."
    )
    parser.add_argument("--predictions", required=True, help="CSV prediction file.")
    parser.add_argument("--output", required=True, help="JSON output path.")
    parser.add_argument("--threshold", type=float, default=0.5)
    parser.add_argument("--bootstrap-samples", type=int, default=2000)
    parser.add_argument("--bootstrap-seed", type=int, default=20261211)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    rows = load_predictions(args.predictions)
    report = evaluate_predictions(
        rows,
        threshold=args.threshold,
        bootstrap_samples=args.bootstrap_samples,
        bootstrap_seed=args.bootstrap_seed,
    )
    output_path = Path(args.output).expanduser().resolve()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=2)
        handle.write("\n")

    image_metrics = report["image_level"]
    patient_metrics = report["patient_level"]
    print("Evaluation complete")
    print(f"images={image_metrics['n']} patients={patient_metrics['n']}")
    print(f"image_accuracy={image_metrics['accuracy']}")
    print(f"patient_accuracy={patient_metrics['accuracy']}")
    print(f"patient_sensitivity={patient_metrics['sensitivity']}")
    print(f"patient_specificity={patient_metrics['specificity']}")
    print(f"patient_auroc={patient_metrics['auroc']}")
    print(f"report={output_path.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
