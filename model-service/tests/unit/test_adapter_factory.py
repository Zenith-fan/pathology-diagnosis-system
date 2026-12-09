from __future__ import annotations

import pytest

from app.adapters.factory import build_adapter
from tests.conftest import build_test_settings


def test_unknown_backend_fails_fast() -> None:
    with pytest.raises(RuntimeError, match="Unsupported MODEL_BACKEND"):
        build_adapter(build_test_settings(model_backend="unknown"))