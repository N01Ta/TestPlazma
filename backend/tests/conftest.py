from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import BACKEND_DIR, REPO_ROOT
from app.domain.scenarios import OrderService
from app.main import create_app


@pytest.fixture(scope="session")
def materials_dir() -> Path:
    return REPO_ROOT / "materials"


@pytest.fixture(scope="session")
def data_dir() -> Path:
    return BACKEND_DIR / "data"


@pytest.fixture(scope="session")
def service(materials_dir: Path, data_dir: Path) -> OrderService:
    return OrderService(materials_dir=materials_dir, data_dir=data_dir)


@pytest.fixture(scope="session")
def client(service: OrderService) -> TestClient:
    app = create_app(materials_dir=service.materials.materials_dir, data_dir=service.data_dir)
    with TestClient(app) as test_client:
        yield test_client
