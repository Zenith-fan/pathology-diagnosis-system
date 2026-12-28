from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DEV_API_KEY = "dev-model-service-key-change-me"


class Settings(BaseSettings):
    """Environment-driven application settings."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_env: Literal["dev", "test", "prod"] = "dev"
    service_name: str = "pathology-model-service"
    service_version: str = "0.1.0"
    model_backend: str = "mock"
    model_name: str = "prism2-breakhis-binary"
    model_version: str = "0.1.0-mock"
    labelset_version: str = "breakhis-binary-v1"
    baseline_model_path: str = "models/baseline/best_model.pth"
    baseline_device: Literal["cpu", "cuda"] = "cpu"
    baseline_num_threads: int = Field(default=8, ge=1, le=128)
    baseline_checkpoint_sha256: str = ""
    model_service_api_key: SecretStr = SecretStr(DEFAULT_DEV_API_KEY)
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    max_upload_bytes: int = Field(default=10_485_760, gt=0)
    max_pixels: int = Field(default=20_000_000, gt=0)
    min_dimension: int = Field(default=32, gt=0)
    he_min_stain_ratio: float = Field(default=0.03, ge=0.0, le=1.0)
    he_max_ink_ratio: float = Field(default=0.035, ge=0.0, le=1.0)
    docs_enabled: bool = True
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @model_validator(mode="after")
    def validate_production_secret(self) -> "Settings":
        if (
            self.app_env == "prod"
            and self.model_service_api_key.get_secret_value() == DEFAULT_DEV_API_KEY
        ):
            raise ValueError("MODEL_SERVICE_API_KEY must be changed when APP_ENV=prod")
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
