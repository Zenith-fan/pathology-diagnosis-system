# Scripts

## `validate_dataset.py`

Validates the external BreakHis dataset without copying it into the repository.

```powershell
cd D:\ai‑assisted_programming\pathology_diagnosis_system\pathology-diagnosis-system\model-service
$env:BREAKHIS_DATA_ROOT = "D:\ai‑assisted_programming\pathological_image_intelligent_diagnosis_system\datasets\breakhis\breakhis_processed_v2"
.\.venv\Scripts\python.exe scripts\validate_dataset.py
```

The report is written to `artifacts/dataset_validation.json`. The script checks:

- train/val/test directory and class structure;
- image count and class distribution;
- patient-ID extraction and cross-split patient leakage;
- filename class markers and magnification metadata;
- image decoding, mode, and dimensions;
- duplicate filenames and duplicate image SHA-256 values.

Exit code `0` means validation passed; exit code `1` means validation issues were found;
exit code `2` means the command-line arguments or dataset path are invalid.

## `check_training_environment.py`

Reports CPU, memory, GPU driver names, disk space, PyTorch version, CUDA/ROCm
availability, and a training recommendation:

```powershell
.\.venv\Scripts\python.exe scripts\check_training_environment.py
```

This script is read-only and does not install or download anything.
