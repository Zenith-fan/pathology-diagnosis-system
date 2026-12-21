from __future__ import annotations

import pytest

from training.metrics import (
    aggregate_patient_predictions,
    binary_classification_metrics,
    bootstrap_patient_confidence_intervals,
)


def test_perfect_binary_metrics() -> None:
    metrics = binary_classification_metrics([0, 0, 1, 1], [0.1, 0.4, 0.6, 0.9])
    assert metrics["tp"] == 2
    assert metrics["tn"] == 2
    assert metrics["fp"] == 0
    assert metrics["fn"] == 0
    assert metrics["accuracy"] == 1.0
    assert metrics["sensitivity"] == 1.0
    assert metrics["specificity"] == 1.0
    assert metrics["f1"] == 1.0
    assert metrics["auroc"] == 1.0


def test_imperfect_binary_metrics_and_ties() -> None:
    metrics = binary_classification_metrics([0, 0, 1, 1], [0.6, 0.4, 0.3, 0.8])
    assert metrics["tp"] == 1
    assert metrics["tn"] == 1
    assert metrics["fp"] == 1
    assert metrics["fn"] == 1
    assert metrics["accuracy"] == 0.5
    assert metrics["auroc"] == 0.5


def test_patient_aggregation_averages_probabilities() -> None:
    rows = [
        {"patient_id": "1001", "label": 0, "positive_probability": 0.2},
        {"patient_id": "1001", "label": 0, "positive_probability": 0.4},
        {"patient_id": "1002", "label": 1, "positive_probability": 0.8},
    ]
    patients = aggregate_patient_predictions(rows)
    assert patients[0]["positive_probability"] == pytest.approx(0.3)
    assert patients[0]["image_count"] == 2
    assert patients[1]["positive_probability"] == pytest.approx(0.8)


def test_patient_aggregation_rejects_inconsistent_labels() -> None:
    rows = [
        {"patient_id": "1001", "label": 0, "positive_probability": 0.2},
        {"patient_id": "1001", "label": 1, "positive_probability": 0.8},
    ]
    with pytest.raises(ValueError, match="inconsistent labels"):
        aggregate_patient_predictions(rows)


def test_patient_bootstrap_returns_intervals() -> None:
    patients = [
        {"patient_id": "1001", "label": 0, "positive_probability": 0.1},
        {"patient_id": "1002", "label": 0, "positive_probability": 0.2},
        {"patient_id": "1003", "label": 1, "positive_probability": 0.8},
        {"patient_id": "1004", "label": 1, "positive_probability": 0.9},
    ]
    report = bootstrap_patient_confidence_intervals(patients, samples=50, seed=7)
    assert report["samples"] == 50
    assert "accuracy" in report["intervals"]
    lower = report["intervals"]["accuracy"]["lower"]
    upper = report["intervals"]["accuracy"]["upper"]
    assert lower <= upper
