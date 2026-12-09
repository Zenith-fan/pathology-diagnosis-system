from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass

from PIL import Image


@dataclass(frozen=True)
class ModelMetadata:
    name: str
    version: str
    backend: str
    task: str
    labelset_version: str
    status: str


@dataclass(frozen=True)
class AdapterScore:
    label: str
    probability: float


@dataclass(frozen=True)
class AdapterPrediction:
    scores: tuple[AdapterScore, ...]
    summary: str
    warnings: tuple[str, ...]


class BaseInferenceAdapter(ABC):
    """Contract implemented by Mock and future PRISM2 adapters."""

    metadata: ModelMetadata

    @abstractmethod
    def load(self) -> None:
        """Load or warm up model resources."""

    @abstractmethod
    def close(self) -> None:
        """Release model resources."""

    @abstractmethod
    def predict(self, image: Image.Image, image_sha256: str) -> AdapterPrediction:
        """Run inference on a decoded RGB image."""
