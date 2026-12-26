from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.domain.errors import ScenarioConfigError
from app.domain.scenarios import OrderService
from app.main import create_app


def _settings(materials_dir: Path, data_dir: Path, **overrides: object) -> Settings:
    base = Settings(
        materials_dir=materials_dir,
        data_dir=data_dir,
        demo_mode=True,
        api_docs_enabled=True,
        default_state_id=None,
        app_name="Кабинет покупателя",
        repo_url="https://github.com/N01Ta/TestPlazma",
    )
    return base.with_overrides(**overrides)


def test_public_config_matches_defaults(client: TestClient) -> None:
    response = client.get("/api/config")
    assert response.status_code == 200
    assert response.json() == {
        "appName": "Кабинет покупателя",
        "orderNumber": "853933",
        "demoMode": True,
        "defaultStateId": "partial",
        "repoUrl": "https://github.com/N01Ta/TestPlazma",
        "isTraining": True,
    }


def test_demo_mode_flag_off(materials_dir: Path, data_dir: Path) -> None:
    settings = _settings(
        materials_dir,
        data_dir,
        demo_mode=False,
        api_docs_enabled=False,
        app_name="Кабинет компании",
        repo_url="",
    )
    with TestClient(create_app(settings=settings)) as client:
        config = client.get("/api/config").json()
        assert config["demoMode"] is False
        assert config["defaultStateId"] == "partial"
        assert config["appName"] == "Кабинет компании"
        assert config["repoUrl"] == ""

        # Demo catalogue and docs are switched off.
        states = client.get("/api/demo/states")
        assert states.status_code == 404
        assert states.json()["detail"]["code"] == "demo_disabled"
        assert client.get("/api/docs").status_code == 404
        assert client.get("/api/openapi.json").status_code == 404

        # Only the default state is served; explicit default is allowed.
        default_order = client.get("/api/orders/853933")
        assert default_order.status_code == 200
        assert default_order.json()["demo"]["stateId"] == "partial"
        assert client.get("/api/orders/853933", params={"state": "partial"}).status_code == 200

        for state_id in ("partial_partial", "partial_paid"):
            response = client.get("/api/orders/853933", params={"state": state_id})
            assert response.status_code == 404
            assert response.json()["detail"]["code"] == "demo_disabled"

        invoice = client.get("/api/orders/853933/invoice.pdf", params={"state": "partial_paid"})
        assert invoice.status_code == 404
        assert invoice.json()["detail"]["code"] == "demo_disabled"

        # The base invoice still works without demo mode.
        pdf = client.get("/api/orders/853933/invoice.pdf")
        assert pdf.status_code == 200
        assert pdf.content.startswith(b"%PDF-")


def test_default_state_override(materials_dir: Path, data_dir: Path) -> None:
    settings = _settings(materials_dir, data_dir, default_state_id="partial_paid")
    with TestClient(create_app(settings=settings)) as client:
        config = client.get("/api/config").json()
        assert config["defaultStateId"] == "partial_paid"
        assert config["demoMode"] is True

        order = client.get("/api/orders/853933").json()
        assert order["processing"]["status"] == "partial_offer"
        assert order["payment"]["status"] == "paid"
        assert order["totals"]["evaluatedKopecks"] == 13_178_600
        assert order["demo"] == {
            "stateId": "partial_paid",
            "isDefault": True,
            "isDemo": True,
        }

        states = client.get("/api/demo/states").json()
        assert states["default"] == "partial_paid"
        assert [state["id"] for state in states["states"] if state["isDefault"]] == [
            "partial_paid"
        ]
        assert states["states"][0]["isDefault"] is False


def test_unknown_default_state_override_fails_fast(materials_dir: Path, data_dir: Path) -> None:
    settings = _settings(materials_dir, data_dir, default_state_id="nope")
    with pytest.raises(ScenarioConfigError):
        create_app(settings=settings)


def test_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEMO_MODE", "false")
    monkeypatch.setenv("API_DOCS_ENABLED", "0")
    monkeypatch.setenv("DEFAULT_STATE_ID", "partial_paid")
    monkeypatch.setenv("APP_NAME", "  Кабинет покупателя  ")
    monkeypatch.setenv("APP_REPO_URL", "https://example.com/repo")
    settings = Settings.from_env()
    assert settings.demo_mode is False
    assert settings.api_docs_enabled is False
    assert settings.default_state_id == "partial_paid"
    assert settings.app_name == "Кабинет покупателя"
    assert settings.repo_url == "https://example.com/repo"


def test_settings_from_env_defaults(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("DEMO_MODE", "API_DOCS_ENABLED", "DEFAULT_STATE_ID", "APP_NAME", "APP_REPO_URL"):
        monkeypatch.delenv(name, raising=False)
    settings = Settings.from_env()
    assert settings.demo_mode is True
    assert settings.api_docs_enabled is True
    assert settings.default_state_id is None
    assert settings.app_name == "Кабинет покупателя"
    assert settings.repo_url == "https://github.com/N01Ta/TestPlazma"


def test_settings_from_env_rejects_bad_boolean(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DEMO_MODE", "maybe")
    with pytest.raises(ValueError, match="DEMO_MODE"):
        Settings.from_env()


def test_empty_repo_url_hides_link(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_REPO_URL", "")
    assert Settings.from_env().repo_url == ""


def test_invoice_variants_are_data_driven(
    materials_dir: Path, data_dir: Path, tmp_path: Path
) -> None:
    data_copy = tmp_path / "data"
    shutil.copytree(data_dir, data_copy)

    variants_path = data_copy / "invoice_variants.json"
    variants = json.loads(variants_path.read_text(encoding="utf-8"))
    base_variant = variants["variants"].pop("base")
    base_variant["downloadName"] = "schet-{orderNumber}.pdf"
    variants["variants"]["primary"] = base_variant
    variants_path.write_text(json.dumps(variants, ensure_ascii=False, indent=2), encoding="utf-8")

    states_path = data_copy / "demo_states.json"
    states = json.loads(states_path.read_text(encoding="utf-8"))
    for state in states["states"]:
        if state["invoiceVariant"] == "base":
            state["invoiceVariant"] = "primary"
    states_path.write_text(json.dumps(states, ensure_ascii=False, indent=2), encoding="utf-8")

    service = OrderService(materials_dir=materials_dir, data_dir=data_copy)
    invoice = service.get_invoice("853933", "partial")
    assert invoice.download_name == "schet-853933.pdf"
    assert invoice.variant == "primary"
    assert invoice.path == materials_dir / "invoice-demo.pdf"


def test_unknown_invoice_variant_in_state_fails_fast(
    materials_dir: Path, data_dir: Path, tmp_path: Path
) -> None:
    data_copy = tmp_path / "data"
    shutil.copytree(data_dir, data_copy)
    states_path = data_copy / "demo_states.json"
    states = json.loads(states_path.read_text(encoding="utf-8"))
    next(s for s in states["states"] if s["id"] == "partial")["invoiceVariant"] = "missing"
    states_path.write_text(json.dumps(states, ensure_ascii=False, indent=2), encoding="utf-8")
    with pytest.raises(ScenarioConfigError, match="missing"):
        OrderService(materials_dir=materials_dir, data_dir=data_copy)
