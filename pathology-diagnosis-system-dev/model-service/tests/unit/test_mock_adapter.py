from __future__ import annotations

from app.adapters.base import ModelMetadata
from app.adapters.mock import MockAdapter
from app.domain.labels import LABEL_BENIGN, LABEL_MALIGNANT


def build_adapter() -> MockAdapter:
    adapter = MockAdapter(
        ModelMetadata(
            name="prism2-breakhis-binary",
            version="0.1.0-mock",
            backend="mock",
            task="breast_histology_binary",
            labelset_version="breakhis-binary-v1",
            status="ready",
        )
    )
    adapter.load()
    return adapter


def test_mock_is_deterministic_for_same_hash() -> None:
    adapter = build_adapter()
    first = adapter.predict(None, "0" * 64)  # type: ignore[arg-type]
    second = adapter.predict(None, "0" * 64)  # type: ignore[arg-type]
    assert first == second
    assert sum(score.probability for score in first.scores) == 1.0


def test_mock_can_return_both_binary_labels() -> None:
    adapter = build_adapter()
    even_result = adapter.predict(None, "0" * 64)  # type: ignore[arg-type]
    odd_result = adapter.predict(None, "1" * 64)  # type: ignore[arg-type]
    assert even_result.scores[0].label == LABEL_BENIGN
    assert odd_result.scores[0].label == LABEL_MALIGNANT
    assert {score.label for score in even_result.scores} == {LABEL_BENIGN, LABEL_MALIGNANT}
    assert {score.label for score in odd_result.scores} == {LABEL_BENIGN, LABEL_MALIGNANT}