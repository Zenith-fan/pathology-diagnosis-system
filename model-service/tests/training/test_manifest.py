from __future__ import annotations

from pathlib import Path

import pytest

from training.config import load_training_config
from training.manifest import ManifestError, build_manifest


BASE_CONFIG = '''
seed: 42
data:
  root: "{data_root}"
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
    eval: 2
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


def create_config(tmp_path: Path, data_root: Path) -> Path:
    config_path = tmp_path / "training.yaml"
    config_path.write_text(BASE_CONFIG.format(data_root=data_root.as_posix()), encoding="utf-8")
    return config_path


def touch_image(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.touch()


def create_valid_class_dirs(data_root: Path) -> None:
    touch_image(data_root / "train" / "benign" / "10001_SOB_B_F-14-10001-40-001.png")
    touch_image(data_root / "train" / "malignant" / "10002_SOB_M_F-14-10002-40-001.png")
    touch_image(data_root / "val" / "benign" / "20001_SOB_B_F-14-20001-40-001.png")
    touch_image(data_root / "val" / "malignant" / "20002_SOB_M_F-14-20002-40-001.png")
    touch_image(data_root / "test" / "benign" / "30002_SOB_B_F-14-30002-40-001.png")
    touch_image(data_root / "test" / "malignant" / "30001_SOB_M_F-14-30001-40-001.png")


def test_manifest_counts_and_patient_isolation(tmp_path: Path) -> None:
    data_root = tmp_path / "dataset"
    create_valid_class_dirs(data_root)

    config = load_training_config(create_config(tmp_path, data_root))
    records, summary = build_manifest(config.data)

    assert summary["total_images"] == 6
    assert summary["split_counts"] == {
        "train": {"benign": 1, "malignant": 1},
        "val": {"benign": 1, "malignant": 1},
        "test": {"benign": 1, "malignant": 1},
    }
    assert summary["patient_counts"] == {"train": 2, "val": 2, "test": 2}
    assert summary["patient_overlap_counts"] == {
        "train-val": 0,
        "train-test": 0,
        "val-test": 0,
    }
    assert len(records) == 6


def test_manifest_rejects_patient_overlap(tmp_path: Path) -> None:
    data_root = tmp_path / "dataset"
    create_valid_class_dirs(data_root)
    touch_image(data_root / "val" / "benign" / "10001_SOB_B_F-14-10001-40-002.png")

    config = load_training_config(create_config(tmp_path, data_root))
    with pytest.raises(ManifestError, match="Patient overlap"):
        build_manifest(config.data)