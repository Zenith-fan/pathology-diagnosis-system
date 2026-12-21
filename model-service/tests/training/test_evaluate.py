from __future__ import annotations

import csv
from pathlib import Path

from training.evaluate import evaluate_predictions, load_predictions


def write_predictions(path: Path) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=["path", "patient_id", "label", "positive_probability"],
        )
        writer.writeheader()
        writer.writerows(
            [
                {
                    "path": "train/benign/one.png",
                    "patient_id": "1001",
                    "label": "benign",
                    "positive_probability": "0.2",
                },
                {
                    "path": "train/benign/two.png",
                    "patient_id": "1001",
                    "label": "0",
                    "positive_probability": "0.4",
                },
                {
                    "path": "train/malignant/three.png",
                    "patient_id": "1002",
                    "label": "malignant",
                    "positive_probability": "0.8",
                },
                {
                    "path": "train/malignant/four.png",
                    "patient_id": "1002",
                    "label": "1",
                    "positive_probability": "0.9",
                },
            ]
        )


def test_evaluate_predictions_image_and_patient_level(tmp_path: Path) -> None:
    path = tmp_path / "predictions.csv"
    write_predictions(path)
    rows = load_predictions(path)
    report = evaluate_predictions(rows, bootstrap_samples=20, bootstrap_seed=3)

    assert report["image_level"]["n"] == 4
    assert report["image_level"]["accuracy"] == 1.0
    assert report["patient_level"]["n"] == 2
    assert report["patient_level"]["accuracy"] == 1.0
    assert "patient_bootstrap_95ci" in report
    assert any("Only 2 patients" in warning for warning in report["warnings"])
