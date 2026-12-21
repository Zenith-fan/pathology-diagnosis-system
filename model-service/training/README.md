# Training Package

This package prepares the BreakHis data pipeline while Prism2 access is pending.

| Module | Purpose |
|---|---|
| `config.py` | Load and validate `configs/training.example.yaml`. |
| `manifest.py` | Build a patient-isolated image manifest from external data. |
| `dataset.py` | PyTorch Dataset, transforms, DataLoader, weighted sampler. |
| `metrics.py` | Image/patient metrics and patient-level bootstrap intervals. |
| `evaluate.py` | Evaluate a prediction CSV without loading the model. |

Run commands from `model-service/`.

```powershell
$env:BREAKHIS_DATA_ROOT = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2"

.\.venv\Scripts\python.exe -m training.manifest --config configs\training.example.yaml --json-out artifacts\dataset_manifest.json
.\.venv\Scripts\python.exe -m training.evaluate --predictions artifacts\predictions.csv --output artifacts\evaluation.json
```

`training/dataset.py` requires PyTorch and torchvision from `requirements-train.txt`.

The current `image_size`, normalization, augmentation, and preprocessing version are
explicit placeholders. They must be reviewed against the official authorized Prism2 code
and model card before real training.
