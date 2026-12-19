from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import torch
from PIL import Image
from torch import nn
from torchvision import models, transforms

from app.adapters.base import AdapterPrediction, AdapterScore, BaseInferenceAdapter, ModelMetadata
from app.domain.labels import LABEL_BENIGN, LABEL_MALIGNANT

logger = logging.getLogger(__name__)

BASELINE_WARNING = "当前为Baseline模型（ResNet50），不是Prism2；结果不可用于诊断"
BASELINE_SUMMARY = "Baseline ResNet50 推理结果，仅供研发和联调参考"


class BaselineAdapter(BaseInferenceAdapter):
    """BreakHis fine-tuned ResNet50 baseline adapter.

    The checkpoint is a plain ``state_dict`` produced by the existing
    ``train_v2.py`` script. The architecture is intentionally reconstructed
    without downloading ImageNet weights so startup is fully offline and
    deterministic once the checkpoint is present locally.
    """

    def __init__(
        self,
        metadata: ModelMetadata,
        *,
        model_path: str | Path,
        device: str = "cpu",
        num_threads: int = 8,
        expected_sha256: str = "",
    ) -> None:
        self.metadata = metadata
        self.model_path = Path(model_path).expanduser().resolve()
        self.configured_device = device.strip().lower()
        self.num_threads = num_threads
        self.expected_sha256 = expected_sha256.strip().lower()
        self._device = torch.device("cpu")
        self._model: nn.Module | None = None
        self._loaded = False
        self._transform = transforms.Compose(
            [
                transforms.Resize((224, 224), antialias=True),
                transforms.ToTensor(),
                transforms.Normalize(
                    mean=(0.485, 0.456, 0.406),
                    std=(0.229, 0.224, 0.225),
                ),
            ]
        )

    def _resolve_device(self) -> torch.device:
        if self.configured_device == "cpu":
            return torch.device("cpu")
        if self.configured_device == "cuda":
            if not torch.cuda.is_available():
                raise RuntimeError("BASELINE_DEVICE=cuda but CUDA is not available")
            return torch.device("cuda")
        raise RuntimeError(
            f"Unsupported BASELINE_DEVICE={self.configured_device!r}; expected cpu or cuda"
        )

    def _verify_checkpoint_sha256(self) -> None:
        if not self.expected_sha256:
            return
        if len(self.expected_sha256) != 64 or any(
            character not in "0123456789abcdef" for character in self.expected_sha256
        ):
            raise RuntimeError("BASELINE_CHECKPOINT_SHA256 must be 64 lowercase hex characters")

        import hashlib

        digest = hashlib.sha256()
        with self.model_path.open("rb") as checkpoint_file:
            for chunk in iter(lambda: checkpoint_file.read(1024 * 1024), b""):
                digest.update(chunk)
        actual = digest.hexdigest()
        if actual != self.expected_sha256:
            raise RuntimeError(
                "Baseline checkpoint SHA256 mismatch: "
                f"expected {self.expected_sha256}, got {actual}"
            )

    def _build_model(self) -> nn.Module:
        model = models.resnet50(weights=None)
        in_features = model.fc.in_features
        model.fc = nn.Sequential(
            nn.Dropout(0.4),
            nn.Linear(in_features, 2),
        )
        return model

    def load(self) -> None:
        if self._loaded:
            return

        if not self.model_path.is_file():
            raise RuntimeError(f"Baseline checkpoint not found: {self.model_path}")

        self._verify_checkpoint_sha256()
        if self.num_threads < 1:
            raise RuntimeError("BASELINE_NUM_THREADS must be at least 1")
        torch.set_num_threads(self.num_threads)

        device = self._resolve_device()
        try:
            state_dict: Any = torch.load(
                self.model_path,
                map_location=device,
                weights_only=True,
            )
            model = self._build_model()
            model.load_state_dict(state_dict, strict=True)
            model.to(device)
            model.eval()
        except Exception as exc:
            logger.exception("baseline_checkpoint_load_failed", extra={"request_id": None})
            raise RuntimeError(
                f"Failed to load Baseline ResNet50 checkpoint from {self.model_path}"
            ) from exc

        self._model = model
        self._device = device
        self._loaded = True
        logger.info(
            "baseline_adapter_loaded",
            extra={
                "request_id": None,
                "model_path": str(self.model_path),
                "device": str(device),
                "num_threads": self.num_threads,
            },
        )

    def close(self) -> None:
        self._model = None
        self._loaded = False

    def predict(self, image: Image.Image, image_sha256: str) -> AdapterPrediction:
        if not self._loaded or self._model is None:
            raise RuntimeError("Baseline adapter is not loaded")

        if image.mode != "RGB":
            image = image.convert("RGB")
        tensor = self._transform(image).unsqueeze(0).to(self._device)
        with torch.inference_mode():
            logits = self._model(tensor)
            if logits.ndim != 2 or logits.shape[1] != 2:
                raise RuntimeError(f"Unexpected Baseline output shape: {tuple(logits.shape)}")
            malignant_probability = float(torch.softmax(logits, dim=1)[0, 1].item())

        # Derive benign from malignant so the two values always sum to one,
        # including after any float-to-Python conversion.
        benign_probability = 1.0 - malignant_probability
        return AdapterPrediction(
            scores=(
                AdapterScore(label=LABEL_BENIGN, probability=benign_probability),
                AdapterScore(label=LABEL_MALIGNANT, probability=malignant_probability),
            ),
            summary=BASELINE_SUMMARY,
            warnings=(BASELINE_WARNING,),
        )
