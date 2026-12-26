from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent


@dataclass(frozen=True)
class Settings:
    """Paths to read-only educational materials and demo scenario data."""

    materials_dir: Path
    data_dir: Path

    @classmethod
    def from_env(cls) -> Settings:
        materials = os.environ.get("MATERIALS_DIR")
        data = os.environ.get("DATA_DIR")
        return cls(
            materials_dir=Path(materials) if materials else REPO_ROOT / "materials",
            data_dir=Path(data) if data else BACKEND_DIR / "data",
        )
