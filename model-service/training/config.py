from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

import yaml

SERVICE_ROOT = Path(__file__).resolve().parents[1]
ENV_PATTERN = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")


class ConfigError(ValueError):
    """Raised when a training configuration is malformed."""


@dataclass(frozen=True)
class AugmentationConfig:
    enabled: bool
    horizontal_flip: bool
    vertical_flip: bool
    rotation_degrees: float
    color_jitter: float


@dataclass(frozen=True)
class ClassBalanceConfig:
    enabled: bool
    strategy: str


@dataclass(frozen=True)
class DataConfig:
    root: Path
    splits: Mapping[str, str]
    class_to_index: Mapping[str, int]
    class_markers: Mapping[str, str]
    class_names: tuple[str, ...]
    image_size: int
    train_batch_size: int
    eval_batch_size: int
    num_workers: int
    pin_memory: bool
    class_balance: ClassBalanceConfig
    augmentation: AugmentationConfig
    normalization_mean: tuple[float, float, float]
    normalization_std: tuple[float, float, float]
    preprocessing_version: str


@dataclass(frozen=True)
class ModelConfig:
    base_model_id: str
    local_dir: Path
    checkpoint: Path | None
    task: str


@dataclass(frozen=True)
class OptimizationConfig:
    epochs: int
    learning_rate: float
    weight_decay: float
    mixed_precision: bool
    gradient_accumulation_steps: int
    gradient_clip_norm: float
    output_dir: Path


@dataclass(frozen=True)
class EvaluationConfig:
    threshold: float
    bootstrap_samples: int
    bootstrap_seed: int


@dataclass(frozen=True)
class TrainingConfig:
    seed: int
    data: DataConfig
    model: ModelConfig
    training: OptimizationConfig
    evaluation: EvaluationConfig


def _expand_env(value: Any) -> Any:
    if isinstance(value, str):
        def replace(match: re.Match[str]) -> str:
            name = match.group(1)
            resolved = os.getenv(name)
            if not resolved:
                raise ConfigError(f"Required environment variable is not set: {name}")
            return resolved

        return ENV_PATTERN.sub(replace, value)
    if isinstance(value, list):
        return [_expand_env(item) for item in value]
    if isinstance(value, dict):
        return {key: _expand_env(item) for key, item in value.items()}
    return value


def _mapping(value: Any, field_name: str) -> Mapping[str, Any]:
    if not isinstance(value, dict):
        raise ConfigError(f"{field_name} must be a mapping")
    return value


def _string(value: Any, field_name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ConfigError(f"{field_name} must be a non-empty string")
    return value.strip()


def _integer(value: Any, field_name: str, minimum: int | None = None) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ConfigError(f"{field_name} must be an integer")
    if minimum is not None and value < minimum:
        raise ConfigError(f"{field_name} must be >= {minimum}")
    return value


def _number(value: Any, field_name: str, minimum: float | None = None) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ConfigError(f"{field_name} must be a number")
    result = float(value)
    if minimum is not None and result < minimum:
        raise ConfigError(f"{field_name} must be >= {minimum}")
    return result


def _boolean(value: Any, field_name: str) -> bool:
    if not isinstance(value, bool):
        raise ConfigError(f"{field_name} must be a boolean")
    return value


def _relative_path(value: str, field_name: str) -> str:
    path = Path(value)
    if path.is_absolute() or ".." in path.parts:
        raise ConfigError(f"{field_name} must be a safe relative path")
    return path.as_posix()


def _resolve_service_path(value: str) -> Path:
    path = Path(value).expanduser()
    if not path.is_absolute():
        path = SERVICE_ROOT / path
    return path.resolve()


def load_training_config(path: str | Path) -> TrainingConfig:
    config_path = Path(path).expanduser().resolve()
    if not config_path.is_file():
        raise ConfigError(f"Training config does not exist: {config_path}")

    try:
        with config_path.open("r", encoding="utf-8") as handle:
            raw = yaml.safe_load(handle)
    except yaml.YAMLError as exc:
        raise ConfigError(f"Invalid YAML in {config_path.name}: {exc}") from exc
    if not isinstance(raw, dict):
        raise ConfigError("Training config root must be a mapping")

    expanded = _expand_env(raw)
    data_raw = _mapping(expanded.get("data"), "data")
    model_raw = _mapping(expanded.get("model"), "model")
    training_raw = _mapping(expanded.get("training"), "training")
    evaluation_raw = _mapping(expanded.get("evaluation"), "evaluation")

    data_root_text = _string(data_raw.get("root"), "data.root")
    data_root = Path(data_root_text).expanduser()
    if not data_root.is_absolute():
        data_root = (config_path.parent / data_root).resolve()
    else:
        data_root = data_root.resolve()

    splits_raw = _mapping(data_raw.get("splits"), "data.splits")
    splits = {
        split: _relative_path(_string(splits_raw.get(split), f"data.splits.{split}"), f"data.splits.{split}")
        for split in ("train", "val", "test")
    }

    class_to_index_raw = _mapping(data_raw.get("class_to_index"), "data.class_to_index")
    class_to_index = {
        _string(name, "data.class_to_index.name"): _integer(index, f"data.class_to_index.{name}")
        for name, index in class_to_index_raw.items()
    }
    if set(class_to_index.values()) != {0, 1}:
        raise ConfigError("data.class_to_index must contain exactly labels 0 and 1")
    class_names = tuple(name for name, _ in sorted(class_to_index.items(), key=lambda item: item[1]))

    class_markers_raw = _mapping(data_raw.get("class_markers"), "data.class_markers")
    class_markers = {
        name: _string(class_markers_raw.get(name), f"data.class_markers.{name}")
        for name in class_names
    }

    class_balance_raw = _mapping(data_raw.get("class_balance"), "data.class_balance")
    class_balance = ClassBalanceConfig(
        enabled=_boolean(class_balance_raw.get("enabled"), "data.class_balance.enabled"),
        strategy=_string(class_balance_raw.get("strategy"), "data.class_balance.strategy"),
    )
    if class_balance.strategy not in {"none", "weighted_sampler", "class_weight"}:
        raise ConfigError("data.class_balance.strategy must be none, weighted_sampler, or class_weight")

    augmentation_raw = _mapping(data_raw.get("augmentation"), "data.augmentation")
    augmentation = AugmentationConfig(
        enabled=_boolean(augmentation_raw.get("enabled"), "data.augmentation.enabled"),
        horizontal_flip=_boolean(
            augmentation_raw.get("horizontal_flip"), "data.augmentation.horizontal_flip"
        ),
        vertical_flip=_boolean(
            augmentation_raw.get("vertical_flip"), "data.augmentation.vertical_flip"
        ),
        rotation_degrees=_number(
            augmentation_raw.get("rotation_degrees"), "data.augmentation.rotation_degrees", 0
        ),
        color_jitter=_number(
            augmentation_raw.get("color_jitter"), "data.augmentation.color_jitter", 0
        ),
    )

    normalization_raw = _mapping(data_raw.get("normalization"), "data.normalization")
    mean_raw = normalization_raw.get("mean")
    std_raw = normalization_raw.get("std")
    if not isinstance(mean_raw, list) or len(mean_raw) != 3:
        raise ConfigError("data.normalization.mean must contain three numbers")
    if not isinstance(std_raw, list) or len(std_raw) != 3:
        raise ConfigError("data.normalization.std must contain three numbers")
    mean = tuple(_number(item, "data.normalization.mean[]") for item in mean_raw)
    std = tuple(_number(item, "data.normalization.std[]", 0.000001) for item in std_raw)

    data = DataConfig(
        root=data_root,
        splits=splits,
        class_to_index=class_to_index,
        class_markers=class_markers,
        class_names=class_names,
        image_size=_integer(data_raw.get("image_size"), "data.image_size", 1),
        train_batch_size=_integer(
            _mapping(data_raw.get("batch_size"), "data.batch_size").get("train"),
            "data.batch_size.train",
            1,
        ),
        eval_batch_size=_integer(
            _mapping(data_raw.get("batch_size"), "data.batch_size").get("eval"),
            "data.batch_size.eval",
            1,
        ),
        num_workers=_integer(data_raw.get("num_workers"), "data.num_workers", 0),
        pin_memory=_boolean(data_raw.get("pin_memory"), "data.pin_memory"),
        class_balance=class_balance,
        augmentation=augmentation,
        normalization_mean=mean,
        normalization_std=std,
        preprocessing_version=_string(
            data_raw.get("preprocessing_version"), "data.preprocessing_version"
        ),
    )

    checkpoint_value = model_raw.get("checkpoint")
    checkpoint = None
    if checkpoint_value is not None:
        checkpoint = _resolve_service_path(_string(checkpoint_value, "model.checkpoint"))

    model = ModelConfig(
        base_model_id=_string(model_raw.get("base_model_id"), "model.base_model_id"),
        local_dir=_resolve_service_path(
            _string(model_raw.get("local_dir"), "model.local_dir")
        ),
        checkpoint=checkpoint,
        task=_string(model_raw.get("task"), "model.task"),
    )
    if model.task != "breast_histology_binary":
        raise ConfigError("model.task must be breast_histology_binary")

    training = OptimizationConfig(
        epochs=_integer(training_raw.get("epochs"), "training.epochs", 1),
        learning_rate=_number(training_raw.get("learning_rate"), "training.learning_rate", 0.000000001),
        weight_decay=_number(training_raw.get("weight_decay"), "training.weight_decay", 0),
        mixed_precision=_boolean(training_raw.get("mixed_precision"), "training.mixed_precision"),
        gradient_accumulation_steps=_integer(
            training_raw.get("gradient_accumulation_steps"),
            "training.gradient_accumulation_steps",
            1,
        ),
        gradient_clip_norm=_number(
            training_raw.get("gradient_clip_norm"), "training.gradient_clip_norm", 0
        ),
        output_dir=_resolve_service_path(
            _string(training_raw.get("output_dir"), "training.output_dir")
        ),
    )

    threshold = _number(evaluation_raw.get("threshold"), "evaluation.threshold", 0)
    if threshold > 1:
        raise ConfigError("evaluation.threshold must be <= 1")
    evaluation = EvaluationConfig(
        threshold=threshold,
        bootstrap_samples=_integer(
            evaluation_raw.get("bootstrap_samples"), "evaluation.bootstrap_samples", 1
        ),
        bootstrap_seed=_integer(evaluation_raw.get("bootstrap_seed"), "evaluation.bootstrap_seed", 0),
    )

    return TrainingConfig(
        seed=_integer(expanded.get("seed"), "seed", 0),
        data=data,
        model=model,
        training=training,
        evaluation=evaluation,
    )
