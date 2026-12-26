from __future__ import annotations

import json
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app

STATE_IDS = ["partial", "partial_partial", "partial_paid"]
SNAKE_CASE_LEAKS = (
    "matched_count",
    "total_count",
    "pending_count",
    "evaluated_kopecks",
    "unit_price_kopecks",
    "line_total_kopecks",
    "shipping_eta",
    "download_url",
    "state_id",
    "is_default",
    "is_demo",
    "is_training",
    "is_final",
    "may_change",
    "client_name",
    "supplier_name",
    "supplier_sku",
    "is_fictional",
)

EXPECTED_SHAPES = {
    "partial": ("partial_offer", "unpaid", 9, 1),
    "partial_partial": ("partial_offer", "partial", 9, 1),
    "partial_paid": ("partial_offer", "paid", 9, 1),
}


def test_health(client: TestClient) -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_demo_states_catalog(client: TestClient) -> None:
    response = client.get("/api/demo/states")
    assert response.status_code == 200
    payload = response.json()
    assert payload["default"] == "partial"
    assert [state["id"] for state in payload["states"]] == STATE_IDS
    for state in payload["states"]:
        assert state["title"]
        assert state["description"]
        assert state["totalCount"] == 10
        assert state["hasInvoice"] is True
        assert state["isDefault"] is (state["id"] == "partial")
        processing, payment, matched, _pending = EXPECTED_SHAPES[state["id"]]
        assert state["processingStatus"] == processing
        assert state["paymentStatus"] == payment
        assert state["matchedCount"] == matched
    assert set(payload["states"][0]) == {
        "id",
        "title",
        "description",
        "processingStatus",
        "paymentStatus",
        "matchedCount",
        "totalCount",
        "hasInvoice",
        "isDefault",
    }


def test_default_order_response_is_camel_case_and_complete(
    client: TestClient, materials_dir: Path
) -> None:
    raw = json.loads((materials_dir / "order.json").read_text(encoding="utf-8"))
    response = client.get("/api/orders/853933")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/json")
    payload = response.json()

    assert not any(leak in response.text for leak in SNAKE_CASE_LEAKS)
    assert set(payload) == {
        "number",
        "currency",
        "isTraining",
        "payer",
        "processing",
        "payment",
        "items",
        "totals",
        "demo",
    }
    assert payload["number"] == "853933"
    assert payload["currency"] == "RUB"
    assert payload["isTraining"] is True
    assert payload["payer"] == raw["payer"]
    assert payload["processing"] == {
        "status": "partial_offer",
        "matchedCount": 9,
        "totalCount": 10,
        "pendingCount": 1,
    }
    assert payload["payment"] == {
        "status": "unpaid",
        "invoice": {
            "number": "DEMO-853933",
            "amountKopecks": 13_178_600,
            "paidKopecks": 0,
            "dueKopecks": 13_178_600,
            "isFinal": False,
            "isTraining": True,
            "note": "Учебный счёт. Не для реальных платежей.",
            "filename": "invoice-DEMO-853933.pdf",
            "downloadUrl": "/api/orders/853933/invoice.pdf?state=partial",
        },
    }
    assert payload["items"] == raw["items"]
    assert payload["totals"] == {
        "evaluatedKopecks": 13_178_600,
        "matchedCount": 9,
        "totalCount": 10,
        "pendingCount": 1,
        "isFinal": False,
        "mayChange": True,
    }
    assert payload["demo"] == {"stateId": "partial", "isDefault": True, "isDemo": True}


def test_explicit_base_state_matches_default(client: TestClient) -> None:
    default = client.get("/api/orders/853933")
    explicit = client.get("/api/orders/853933", params={"state": "partial"})
    assert explicit.status_code == 200
    assert explicit.json() == default.json()


@pytest.mark.parametrize("state_id", STATE_IDS)
def test_every_demo_state_is_served(client: TestClient, state_id: str) -> None:
    response = client.get("/api/orders/853933", params={"state": state_id})
    assert response.status_code == 200
    payload = response.json()
    processing, payment, matched, pending = EXPECTED_SHAPES[state_id]
    assert payload["demo"]["stateId"] == state_id
    assert payload["processing"]["status"] == processing
    assert payload["payment"]["status"] == payment
    assert payload["processing"]["matchedCount"] == matched
    assert payload["processing"]["pendingCount"] == pending
    assert payload["totals"]["matchedCount"] == matched
    assert payload["totals"]["pendingCount"] == pending
    assert len(payload["items"]) == 10
    assert sum(1 for item in payload["items"] if item["status"] == "pending") == pending
    assert sum(
        item["lineTotalKopecks"] or 0
        for item in payload["items"]
        if item["status"] == "matched"
    ) == payload["totals"]["evaluatedKopecks"]

    invoice = payload["payment"]["invoice"]
    assert invoice is not None
    assert invoice["downloadUrl"] == f"/api/orders/853933/invoice.pdf?state={state_id}"
    assert invoice["amountKopecks"] == payload["totals"]["evaluatedKopecks"] == 13_178_600
    assert invoice["dueKopecks"] == invoice["amountKopecks"] - invoice["paidKopecks"]
    assert invoice["isFinal"] is False


def test_partial_payment_figures_via_api(client: TestClient) -> None:
    payload = client.get("/api/orders/853933", params={"state": "partial_partial"}).json()
    invoice = payload["payment"]["invoice"]
    assert payload["payment"]["status"] == "partial"
    assert invoice["amountKopecks"] == 13_178_600
    assert invoice["paidKopecks"] == 5_000_000
    assert invoice["dueKopecks"] == 8_178_600
    assert invoice["isFinal"] is False
    assert invoice["filename"] == "invoice-DEMO-853933-partial.pdf"
    assert payload["totals"]["isFinal"] is False
    assert payload["totals"]["mayChange"] is True


def test_unknown_order_returns_structured_404(client: TestClient) -> None:
    response = client.get("/api/orders/000000")
    assert response.status_code == 404
    assert response.json() == {"detail": {"code": "order_not_found", "message": "Заявка не найдена"}}

    response = client.get("/api/orders/not-a-number")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "order_not_found"

    response = client.get("/api/orders/000000/invoice.pdf")
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "order_not_found"


def test_unknown_state_returns_structured_404(client: TestClient) -> None:
    for url in ("/api/orders/853933?state=nope", "/api/orders/853933/invoice.pdf?state=nope"):
        response = client.get(url)
        assert response.status_code == 404
        assert response.json() == {
            "detail": {"code": "state_not_found", "message": "Демо-состояние не найдено"}
        }


def test_base_invoice_download_is_exact_original_pdf(
    client: TestClient, materials_dir: Path
) -> None:
    original = (materials_dir / "invoice-demo.pdf").read_bytes()
    for params in (None, {"state": "partial"}):
        response = client.get("/api/orders/853933/invoice.pdf", params=params)
        assert response.status_code == 200
        assert response.headers["content-type"] == "application/pdf"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["content-disposition"] == (
            'attachment; filename="invoice-DEMO-853933.pdf"'
        )
        assert response.content == original
        assert len(response.content) == 79_481
        assert response.content.startswith(b"%PDF-")


@pytest.mark.parametrize(
    ("state_id", "filename"),
    [
        ("partial_partial", "invoice-DEMO-853933-partial.pdf"),
        ("partial_paid", "invoice-DEMO-853933-paid.pdf"),
    ],
)
def test_demo_invoice_download_returns_matching_pdf(
    client: TestClient, data_dir: Path, state_id: str, filename: str
) -> None:
    expected = (data_dir / "demo-invoices" / filename).read_bytes()
    response = client.get("/api/orders/853933/invoice.pdf", params={"state": state_id})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"] == f'attachment; filename="{filename}"'
    assert response.content == expected
    assert response.content.startswith(b"%PDF-")


def test_invoice_not_issued_returns_structured_404(
    materials_dir: Path, data_dir: Path, tmp_path: Path
) -> None:
    """Early states without an invoice are supported by data, even though demo data has none."""

    data_copy = tmp_path / "data"
    shutil.copytree(data_dir, data_copy)
    path = data_copy / "demo_states.json"
    raw = json.loads(path.read_text(encoding="utf-8"))
    raw["states"].append(
        {
            "id": "received",
            "title": "Заявка получена",
            "description": "Заявка поступила в обработку, подбор ещё не начался.",
            "isDefault": False,
            "processingStatus": "received",
            "matchedItemIds": [],
            "invoiceVariant": "none",
            "paidKopecks": 0,
        }
    )
    path.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")

    app = create_app(materials_dir=materials_dir, data_dir=data_copy)
    with TestClient(app) as custom_client:
        order = custom_client.get("/api/orders/853933", params={"state": "received"})
        assert order.status_code == 200
        assert order.json()["payment"] == {"status": "not_billed", "invoice": None}
        response = custom_client.get("/api/orders/853933/invoice.pdf", params={"state": "received"})
        assert response.status_code == 404
        assert response.json() == {
            "detail": {"code": "invoice_not_issued", "message": "Счёт ещё не выставлен"}
        }


def test_openapi_and_docs_are_available(client: TestClient) -> None:
    schema = client.get("/api/openapi.json")
    assert schema.status_code == 200
    paths = schema.json()["paths"]
    assert "/api/orders/{number}" in paths
    assert "/api/orders/{number}/invoice.pdf" in paths
    assert "/api/demo/states" in paths
    assert "/api/health" in paths
    assert client.get("/api/docs").status_code == 200
