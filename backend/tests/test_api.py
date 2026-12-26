from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

STATE_IDS = ["received", "sourcing", "partial", "partial_paid", "ready", "topup", "paid"]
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
    "received": ("received", "not_billed", 0, 10),
    "sourcing": ("sourcing", "not_billed", 4, 6),
    "partial": ("partial_offer", "unpaid", 9, 1),
    "partial_paid": ("partial_offer", "paid", 9, 1),
    "ready": ("offer_ready", "unpaid", 10, 0),
    "topup": ("offer_ready", "partial", 10, 0),
    "paid": ("offer_ready", "paid", 10, 0),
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
        assert state["hasInvoice"] is (state["id"] not in {"received", "sourcing"})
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
    if state_id in {"received", "sourcing"}:
        assert invoice is None
    else:
        assert invoice is not None
        assert invoice["downloadUrl"] == f"/api/orders/853933/invoice.pdf?state={state_id}"
        assert invoice["amountKopecks"] == payload["totals"]["evaluatedKopecks"]
        assert invoice["dueKopecks"] == invoice["amountKopecks"] - invoice["paidKopecks"]


def test_topup_figures_via_api(client: TestClient) -> None:
    payload = client.get("/api/orders/853933", params={"state": "topup"}).json()
    invoice = payload["payment"]["invoice"]
    assert payload["payment"]["status"] == "partial"
    assert invoice["amountKopecks"] == 13_678_600
    assert invoice["paidKopecks"] == 13_178_600
    assert invoice["dueKopecks"] == 500_000
    assert invoice["isFinal"] is True
    assert invoice["filename"] == "invoice-DEMO-853933-topup.pdf"
    assert payload["totals"]["isFinal"] is True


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
        ("partial_paid", "invoice-DEMO-853933-partial-paid.pdf"),
        ("ready", "invoice-DEMO-853933-final.pdf"),
        ("paid", "invoice-DEMO-853933-final-paid.pdf"),
        ("topup", "invoice-DEMO-853933-topup.pdf"),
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


@pytest.mark.parametrize("state_id", ["received", "sourcing"])
def test_invoice_not_issued_returns_structured_404(client: TestClient, state_id: str) -> None:
    response = client.get("/api/orders/853933/invoice.pdf", params={"state": state_id})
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
