from __future__ import annotations

import math
import random
from collections import defaultdict
from typing import Any, Iterable, Mapping, Sequence


def _safe_divide(numerator: int | float, denominator: int | float) -> float | None:
    return float(numerator / denominator) if denominator else None


def _validate_predictions(
    labels: Sequence[int], scores: Sequence[float], threshold: float
) -> None:
    if len(labels) != len(scores):
        raise ValueError("labels and scores must have the same length")
    if not 0 <= threshold <= 1:
        raise ValueError("threshold must be between 0 and 1")
    for label in labels:
        if label not in (0, 1):
            raise ValueError("labels must contain only 0 and 1")
    for score in scores:
        if not math.isfinite(score) or not 0 <= score <= 1:
            raise ValueError("scores must be finite probabilities between 0 and 1")


def _auroc(labels: Sequence[int], scores: Sequence[float]) -> float | None:
    positives = [score for label, score in zip(labels, scores) if label == 1]
    negatives = [score for label, score in zip(labels, scores) if label == 0]
    if not positives or not negatives:
        return None
    wins = 0.0
    for positive_score in positives:
        for negative_score in negatives:
            if positive_score > negative_score:
                wins += 1.0
            elif positive_score == negative_score:
                wins += 0.5
    return wins / (len(positives) * len(negatives))


def binary_classification_metrics(
    labels: Sequence[int], scores: Sequence[float], threshold: float = 0.5
) -> dict[str, Any]:
    _validate_predictions(labels, scores, threshold)
    predictions = [1 if score >= threshold else 0 for score in scores]
    tp = sum(label == 1 and prediction == 1 for label, prediction in zip(labels, predictions))
    tn = sum(label == 0 and prediction == 0 for label, prediction in zip(labels, predictions))
    fp = sum(label == 0 and prediction == 1 for label, prediction in zip(labels, predictions))
    fn = sum(label == 1 and prediction == 0 for label, prediction in zip(labels, predictions))

    accuracy = _safe_divide(tp + tn, len(labels))
    sensitivity = _safe_divide(tp, tp + fn)
    specificity = _safe_divide(tn, tn + fp)
    precision = _safe_divide(tp, tp + fp)
    f1 = (
        2 * precision * sensitivity / (precision + sensitivity)
        if precision is not None and sensitivity is not None and precision + sensitivity
        else None
    )
    balanced_accuracy = (
        (sensitivity + specificity) / 2
        if sensitivity is not None and specificity is not None
        else None
    )

    return {
        "threshold": threshold,
        "n": len(labels),
        "positive_count": sum(labels),
        "negative_count": len(labels) - sum(labels),
        "tp": tp,
        "tn": tn,
        "fp": fp,
        "fn": fn,
        "accuracy": accuracy,
        "sensitivity": sensitivity,
        "specificity": specificity,
        "precision": precision,
        "f1": f1,
        "balanced_accuracy": balanced_accuracy,
        "auroc": _auroc(labels, scores),
        "prevalence": _safe_divide(sum(labels), len(labels)),
        "predicted_positive_rate": _safe_divide(tp + fp, len(labels)),
    }


def aggregate_patient_predictions(
    rows: Iterable[Mapping[str, Any]],
) -> list[dict[str, Any]]:
    grouped_scores: defaultdict[str, list[float]] = defaultdict(list)
    grouped_labels: dict[str, int] = {}

    for index, row in enumerate(rows, start=2):
        patient_id = str(row.get("patient_id", "")).strip()
        if not patient_id:
            raise ValueError(f"row {index}: patient_id must not be empty")
        try:
            label = int(row["label"])
            score = float(row["positive_probability"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"row {index}: invalid label or positive_probability") from exc
        if label not in (0, 1):
            raise ValueError(f"row {index}: label must be 0 or 1")
        if not math.isfinite(score) or not 0 <= score <= 1:
            raise ValueError(f"row {index}: positive_probability must be between 0 and 1")
        if patient_id in grouped_labels and grouped_labels[patient_id] != label:
            raise ValueError(f"patient {patient_id} has inconsistent labels")
        grouped_labels[patient_id] = label
        grouped_scores[patient_id].append(score)

    patient_rows = [
        {
            "patient_id": patient_id,
            "label": grouped_labels[patient_id],
            "positive_probability": sum(scores) / len(scores),
            "image_count": len(scores),
        }
        for patient_id, scores in sorted(grouped_scores.items())
    ]
    return patient_rows


def _percentile(values: Sequence[float], fraction: float) -> float:
    ordered = sorted(values)
    if not ordered:
        raise ValueError("cannot calculate a percentile from an empty sequence")
    position = (len(ordered) - 1) * fraction
    low = math.floor(position)
    high = math.ceil(position)
    if low == high:
        return ordered[low]
    weight = position - low
    return ordered[low] * (1.0 - weight) + ordered[high] * weight


def bootstrap_patient_confidence_intervals(
    patient_rows: Sequence[Mapping[str, Any]],
    samples: int,
    seed: int,
    threshold: float = 0.5,
) -> dict[str, Any]:
    if samples < 1:
        raise ValueError("samples must be >= 1")
    if not patient_rows:
        return {"method": "patient-level percentile bootstrap", "samples": 0, "intervals": {}}

    rng = random.Random(seed)
    metric_values: defaultdict[str, list[float]] = defaultdict(list)
    metric_names = (
        "accuracy",
        "sensitivity",
        "specificity",
        "precision",
        "f1",
        "balanced_accuracy",
        "auroc",
    )

    for _ in range(samples):
        sampled = [patient_rows[rng.randrange(len(patient_rows))] for _ in patient_rows]
        metrics = binary_classification_metrics(
            [int(row["label"]) for row in sampled],
            [float(row["positive_probability"]) for row in sampled],
            threshold=threshold,
        )
        for name in metric_names:
            value = metrics[name]
            if value is not None:
                metric_values[name].append(float(value))

    intervals = {
        name: {
            "lower": _percentile(values, 0.025),
            "upper": _percentile(values, 0.975),
        }
        for name, values in metric_values.items()
        if values
    }
    return {
        "method": "patient-level percentile bootstrap",
        "samples": samples,
        "intervals": intervals,
    }
