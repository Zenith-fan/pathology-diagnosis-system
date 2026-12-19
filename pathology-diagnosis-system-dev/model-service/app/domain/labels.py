from dataclasses import dataclass

TASK_BREAST_HISTOLOGY_BINARY = "breast_histology_binary"
SUPPORTED_TASKS = frozenset({TASK_BREAST_HISTOLOGY_BINARY})

LABEL_BENIGN = "benign"
LABEL_MALIGNANT = "malignant"


@dataclass(frozen=True)
class LabelDefinition:
    label: str
    display: str
    category: str


LABELS = (
    LabelDefinition(label=LABEL_BENIGN, display="良性", category="良性"),
    LabelDefinition(label=LABEL_MALIGNANT, display="恶性", category="恶性"),
)
LABELS_BY_CODE = {label.label: label for label in LABELS}