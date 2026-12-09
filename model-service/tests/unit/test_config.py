from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import DEFAULT_DEV_API_KEY, Settings


def test_production_rejects_default_api_key() -> None:
    with pytest.raises(ValidationError, match="MODEL_SERVICE_API_KEY must be changed"):
        Settings(
            _env_file=None,
            app_env="prod",
            model_service_api_key=DEFAULT_DEV_API_KEY,
        )


def test_production_accepts_non_default_api_key() -> None:
    settings = Settings(
        _env_file=None,
        app_env="prod",
        model_service_api_key="production-only-test-key",
    )
    assert settings.app_env == "prod"
    assert settings.model_service_api_key.get_secret_value() == "production-only-test-key"