from __future__ import annotations

from pathlib import Path

import pytest

from training.config import ConfigError, load_training_config


CONFIG_TEMPLATE = '''
seed: 42
data:
  root: "${BREAKHIS_DATA_ROOT}"
  splits:
    train: train
    val: val
    test: test
  class_to_index:
    benign: 0
    malignant: 1
  class_markers:
    benign: "_B_"
    malignant: "_M_"
  image_size: 224
  batch_size:
    train: 2
    eval: 4
  num_workers: 0
  pin_memory: false
  class_balance:
    enabled: true
    strategy: weighted_sampler
  augmentation:
    enabled: true
    horizontal_flip: true
    vertical_flip: true
    rotation_degrees: 15
    color_jitter: 0.15
  normalization:
    mean: [0.485, 0.456, 0.406]
    std: [0.229, 0.224, 0.225]
  preprocessing_version: "breakhis-rgb-v1-placeholder"
model:
  base_model_id: "paige-ai/Prism2-survival"
  local_dir: "models/Prism2-survival"
  checkpoint: null
  task: "breast_histology_binary"
training:
  epochs: 2
  learning_rate: 0.0001
  weight_decay: 0.01
  mixed_precision: false
  gradient_accumulation_steps: 1
  gradient_clip_norm: 1.0
  output_dir: "artifacts/prism2-breakhis-test"
evaluation:
  threshold: 0.5
  bootstrap_samples: 20
  bootstrap_seed: 99
'''


def write_config(tmp_path: Path) -> Path:
    path = tmp_path / "training.yaml"
    path.write_text(CONFIG_TEMPLATE, encoding="utf-8")
    return path


def test_load_config_expands_environment(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data_root = tmp_path / "dataset"
    data_root.mkdir()
    monkeypatch.setenv("BREAKHIS_DATA_ROOT", str(data_root))

    config = load_training_config(write_config(tmp_path))

    assert config.data.root == data_root.resolve()
    assert config.data.class_names == ("benign", "malignant")
    assert config.data.class_to_index == {"benign": 0, "malignant": 1}
    assert config.data.image_size == 224
    assert config.data.class_balance.strategy == "weighted_sampler"
    assert config.evaluation.threshold == 0.5


def test_load_config_requires_data_root(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("BREAKHIS_DATA_ROOT", raising=False)
    with pytest.raises(ConfigError, match="BREAKHIS_DATA_ROOT"):
        load_training_config(write_config(tmp_path))


def test_load_config_rejects_invalid_threshold(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    data_root = tmp_path / "dataset"
    data_root.mkdir()
    monkeypatch.setenv("BREAKHIS_DATA_ROOT", str(data_root))
    config_path = write_config(tmp_path)
    text = config_path.read_text(encoding="utf-8").replace(
        "threshold: 0.5", "threshold: 1.5"
    )
    config_path.write_text(text, encoding="utf-8")
    with pytest.raises(ConfigError, match="threshold"):
        load_training_config(config_path)
