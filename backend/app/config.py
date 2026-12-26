from __future__ import annotations

import os
from dataclasses import dataclass, replace
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent

DEFAULT_APP_NAME = "Кабинет покупателя"
DEFAULT_REPO_URL = "https://github.com/N01Ta/TestPlazma"


def _env_bool(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    value = raw.strip().lower()
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"{name}: ожидается булево значение (true/false), получено {raw!r}")


@dataclass(frozen=True)
class Settings:
    """Runtime configuration. Everything deployment-specific is an env variable."""

    materials_dir: Path
    data_dir: Path
    demo_mode: bool = True
    api_docs_enabled: bool = True
    default_state_id: str | None = None
    app_name: str = DEFAULT_APP_NAME
    repo_url: str = DEFAULT_REPO_URL

    @classmethod
    def from_env(cls) -> Settings:
        materials = os.environ.get("MATERIALS_DIR")
        data = os.environ.get("DATA_DIR")
        default_state = (os.environ.get("DEFAULT_STATE_ID") or "").strip() or None
        app_name = (os.environ.get("APP_NAME") or "").strip() or DEFAULT_APP_NAME
        # An explicitly empty APP_REPO_URL hides the GitHub link in the UI.
        if "APP_REPO_URL" in os.environ:
            repo_url = os.environ["APP_REPO_URL"].strip()
        else:
            repo_url = DEFAULT_REPO_URL
        return cls(
            materials_dir=Path(materials) if materials else REPO_ROOT / "materials",
            data_dir=Path(data) if data else BACKEND_DIR / "data",
            demo_mode=_env_bool("DEMO_MODE", True),
            api_docs_enabled=_env_bool("API_DOCS_ENABLED", True),
            default_state_id=default_state,
            app_name=app_name,
            repo_url=repo_url,
        )

    def with_overrides(self, **overrides: object) -> Settings:
        clean = {key: value for key, value in overrides.items() if value is not None}
        return replace(self, **clean) if clean else self
