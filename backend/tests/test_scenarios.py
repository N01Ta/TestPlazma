from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
from pypdf import PdfReader

from app.config import REPO_ROOT
from app.domain.errors import (
    InvoiceNotIssuedError,
    OrderNotFoundError,
    ScenarioConfigError,
    StateNotFoundError,
)
from app.domain.scenarios import OrderService
from app.schemas import ItemStatus, PaymentStatus, ProcessingStatus

STATE_ORDER = ["partial", "partial_partial", "partial_paid"]
BASE_ITEMS = [1, 2, 3, 4, 5, 6, 7, 8, 9]

EXPECTED = {
    "partial": {
        "payment": PaymentStatus.UNPAID,
        "paid": 0,
        "due": 13_178_600,
        "filename": "invoice-DEMO-853933.pdf",
    },
    "partial_partial": {
        "payment": PaymentStatus.PARTIAL,
        "paid": 5_000_000,
        "due": 8_178_600,
        "filename": "invoice-DEMO-853933-partial.pdf",
    },
    "partial_paid": {
        "payment": PaymentStatus.PAID,
        "paid": 13_178_600,
        "due": 0,
        "filename": "invoice-DEMO-853933-paid.pdf",
    },
}


def _normalize(text: str) -> str:
    return " ".join(text.split())


def _pdf_text(path: Path) -> str:
    reader = PdfReader(str(path))
    assert len(reader.pages) == 1
    return _normalize(reader.pages[0].extract_text() or "")


def test_demo_state_catalog(service: OrderService) -> None:
    listing = service.list_states()
    assert listing.default == "partial"
    assert [state.id for state in listing.states] == STATE_ORDER
    assert [state.id for state in listing.states if state.is_default] == ["partial"]

    for state in listing.states:
        assert state.title and state.description
        assert state.has_invoice is True
        assert state.processing_status == ProcessingStatus.PARTIAL_OFFER
        assert state.matched_count == 9
        assert state.total_count == 10


@pytest.mark.parametrize("state_id", STATE_ORDER)
def test_every_state_satisfies_expected_invariants(service: OrderService, state_id: str) -> None:
    expected = EXPECTED[state_id]
    order = service.get_order("853933", state_id)

    assert order.processing.status == ProcessingStatus.PARTIAL_OFFER
    assert order.payment.status == expected["payment"]
    assert order.processing.matched_count == 9
    assert order.processing.pending_count == 1
    assert order.processing.total_count == 10
    assert order.totals.matched_count == 9
    assert order.totals.pending_count == 1
    assert order.totals.total_count == 10
    assert order.totals.evaluated_kopecks == 13_178_600
    assert order.totals.is_final is False
    assert order.totals.may_change is True

    # Totals are always derived from the visible rows.
    matched_sum = sum(
        item.line_total_kopecks or 0 for item in order.items if item.status == ItemStatus.MATCHED
    )
    assert matched_sum == order.totals.evaluated_kopecks

    # Pending rows never carry prices, sums or dates and are excluded from the total.
    pending_items = [item for item in order.items if item.status == ItemStatus.PENDING]
    assert [item.id for item in pending_items] == [10]
    for item in pending_items:
        assert item.client_name == "Тройник DN160/110 45°"
        assert item.quantity == 4
        assert item.unit == "шт."
        assert item.supplier_name is None
        assert item.supplier_sku is None
        assert item.unit_price_kopecks is None
        assert item.line_total_kopecks is None
        assert item.shipping_eta is None

    invoice = order.payment.invoice
    assert invoice is not None
    assert invoice.number == "DEMO-853933"
    assert invoice.amount_kopecks == 13_178_600
    assert invoice.paid_kopecks == expected["paid"]
    assert invoice.due_kopecks == expected["due"]
    assert invoice.is_final is False
    assert invoice.is_training is True
    assert invoice.note == "Учебный счёт. Не для реальных платежей."
    assert invoice.filename == expected["filename"]
    assert invoice.download_url == f"/api/orders/853933/invoice.pdf?state={state_id}"

    assert order.demo.state_id == state_id
    assert order.demo.is_demo is True
    assert order.demo.is_default is (state_id == "partial")
    assert order.is_training is True
    assert order.number == "853933"
    assert order.currency == "RUB"


def test_base_state_repeats_source_materials_exactly(
    service: OrderService, materials_dir: Path
) -> None:
    raw = json.loads((materials_dir / "order.json").read_text(encoding="utf-8"))
    default_order = service.get_order("853933")
    explicit = service.get_order("853933", "partial")
    assert default_order == explicit

    payload = default_order.model_dump(by_alias=True, mode="json")
    assert payload["items"] == raw["items"]
    assert payload["payer"] == raw["payer"]
    assert payload["processing"] == {
        "status": "partial_offer",
        "matchedCount": 9,
        "totalCount": 10,
        "pendingCount": 1,
    }
    assert payload["totals"] == {
        "evaluatedKopecks": raw["totalKopecks"],
        "matchedCount": raw["processedCount"],
        "totalCount": raw["totalCount"],
        "pendingCount": 1,
        "isFinal": False,
        "mayChange": True,
    }
    assert raw["paymentStatus"] == "unpaid"
    assert payload["payment"]["status"] == "unpaid"
    assert payload["payment"]["invoice"]["amountKopecks"] == raw["totalKopecks"]


def test_no_invented_goods_in_any_state(service: OrderService) -> None:
    """Every matched row in every demo state must come verbatim from materials/order.json."""

    raw_items = {item.id: item for item in service.materials.order.items}
    for state_id in STATE_ORDER:
        order = service.get_order("853933", state_id)
        matched = [item for item in order.items if item.status == ItemStatus.MATCHED]
        assert [item.id for item in matched] == BASE_ITEMS
        for item in matched:
            source = raw_items[item.id]
            assert item.client_name == source.client_name
            assert item.supplier_name == source.supplier_name
            assert item.supplier_sku == source.supplier_sku
            assert item.unit_price_kopecks == source.unit_price_kopecks
            assert item.line_total_kopecks == source.line_total_kopecks
            assert item.shipping_eta == source.shipping_eta
        # The pending position is never turned into a "matched" one with made-up data.
        assert order.items[9].status == ItemStatus.PENDING
        assert order.items[9].supplier_name is None
        assert order.totals.evaluated_kopecks == 13_178_600


@pytest.mark.parametrize(
    ("state_id", "expected_path_parts", "download_name"),
    [
        ("partial", ("materials", "invoice-demo.pdf"), "invoice-DEMO-853933.pdf"),
        (
            "partial_partial",
            ("backend", "data", "demo-invoices", "invoice-DEMO-853933-partial.pdf"),
            "invoice-DEMO-853933-partial.pdf",
        ),
        (
            "partial_paid",
            ("backend", "data", "demo-invoices", "invoice-DEMO-853933-paid.pdf"),
            "invoice-DEMO-853933-paid.pdf",
        ),
    ],
)
def test_invoice_file_mapping(
    service: OrderService, state_id: str, expected_path_parts: tuple[str, ...], download_name: str
) -> None:
    invoice = service.get_invoice("853933", state_id)
    assert invoice.download_name == download_name
    assert invoice.path.parts[-len(expected_path_parts) :] == expected_path_parts
    assert invoice.path.read_bytes().startswith(b"%PDF-")


def test_base_invoice_is_the_original_file(service: OrderService, materials_dir: Path) -> None:
    assert service.get_invoice("853933", "partial").path == materials_dir / "invoice-demo.pdf"
    assert len(service.get_invoice("853933", "partial").path.read_bytes()) == 79_481


def test_demo_invoice_text_matches_payment_status(data_dir: Path) -> None:
    partial_text = _pdf_text(data_dir / "demo-invoices" / "invoice-DEMO-853933-partial.pdf")
    for expected in (
        "УЧЕБНЫЙ СЧЁТ",
        "ДЕМО-СЦЕНАРИЙ",
        "DEMO-853933 / Заявка №853933",
        "подобранные позиции (9 из 10)",
        "Демо-сценарий: счёт на подобранные позиции (9 из 10)",
        "Стоимость заявки: 131 786,00 руб.",
        "Оплачено: 50 000,00 руб.",
        "К доплате",
        "81 786,00 руб.",
        "оплачено 50 000,00 руб., осталось доплатить 81 786,00 руб.",
        "Клапан обратный канализационный DN110",
    ):
        assert expected in partial_text, expected
    assert "DEMO-010" not in partial_text
    assert "Итого к оплате" not in partial_text
    assert "Оплачено полностью" not in partial_text

    paid_text = _pdf_text(data_dir / "demo-invoices" / "invoice-DEMO-853933-paid.pdf")
    for expected in (
        "подобранные позиции (9 из 10)",
        "Оплачено полностью",
        "131 786,00 руб.",
        "Статус оплаты: оплачено полностью.",
        "Клапан обратный канализационный DN110",
    ):
        assert expected in paid_text, expected
    assert "DEMO-010" not in paid_text
    assert "К доплате" not in paid_text
    assert "не оплачено" not in paid_text


def test_demo_invoice_pdfs_are_reproducible(data_dir: Path, tmp_path: Path) -> None:
    script = REPO_ROOT / "scripts" / "generate_demo_invoices.py"
    result = subprocess.run(
        [sys.executable, str(script), "--out-dir", str(tmp_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    for name in (
        "invoice-DEMO-853933-partial.pdf",
        "invoice-DEMO-853933-paid.pdf",
    ):
        assert (tmp_path / name).read_bytes() == (data_dir / "demo-invoices" / name).read_bytes()


def test_unknown_order_state_and_invoice_errors(service: OrderService) -> None:
    with pytest.raises(OrderNotFoundError):
        service.get_order("000000")
    with pytest.raises(OrderNotFoundError):
        service.get_invoice("000000")
    with pytest.raises(StateNotFoundError):
        service.get_order("853933", "nope")
    with pytest.raises(StateNotFoundError):
        service.get_invoice("853933", "")


def test_early_state_can_be_added_without_code_and_has_no_invoice(
    materials_dir: Path, data_dir: Path, tmp_path: Path
) -> None:
    """received/sourcing are supported by the model: adding data is enough, no invented goods."""

    data_copy = tmp_path / "data"
    shutil.copytree(data_dir, data_copy)
    path = data_copy / "demo_states.json"
    raw = json.loads(path.read_text(encoding="utf-8"))
    raw["states"].insert(
        0,
        {
            "id": "received",
            "title": "Заявка получена",
            "description": "Заявка поступила в обработку, подбор ещё не начался.",
            "isDefault": False,
            "processingStatus": "received",
            "matchedItemIds": [],
            "invoiceVariant": "none",
            "paidKopecks": 0,
        },
    )
    path.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")

    service = OrderService(materials_dir=materials_dir, data_dir=data_copy)
    order = service.get_order("853933", "received")
    assert order.processing.status == ProcessingStatus.RECEIVED
    assert order.payment.status == PaymentStatus.NOT_BILLED
    assert order.payment.invoice is None
    assert order.totals.evaluated_kopecks == 0
    assert all(item.status == ItemStatus.PENDING for item in order.items)
    with pytest.raises(InvoiceNotIssuedError):
        service.get_invoice("853933", "received")


def _service_with_mutated_states(
    materials_dir: Path, data_dir: Path, tmp_path: Path, mutate
) -> OrderService:  # type: ignore[no-untyped-def]
    data_copy = tmp_path / "data"
    shutil.copytree(data_dir, data_copy)
    path = data_copy / "demo_states.json"
    raw = json.loads(path.read_text(encoding="utf-8"))
    mutate(raw)
    path.write_text(json.dumps(raw, ensure_ascii=False, indent=2), encoding="utf-8")
    return OrderService(materials_dir=materials_dir, data_dir=data_copy)


def _state(raw: dict, state_id: str) -> dict:  # type: ignore[type-arg]
    return next(s for s in raw["states"] if s["id"] == state_id)


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: [s.update(isDefault=False) for s in d["states"]],
        lambda d: _state(d, "partial_paid").update(isDefault=True),
        lambda d: _state(d, "partial_partial").update(paidKopecks=13_178_601),
        lambda d: _state(d, "partial").update(invoiceVariant="none"),
        lambda d: _state(d, "partial_partial").update(matchedItemIds=[1, 2, 3, 4, 5, 6, 7, 8]),
        lambda d: _state(d, "partial_partial").update(matchedItemIds=[1, 2, 3, 4, 5, 6, 7, 8, 9, 42]),
        lambda d: _state(d, "partial_partial").update(
            matchedItemIds=[1, 1, 2, 3, 4, 5, 6, 7, 8, 9]
        ),
        # Trying to "match" the pending position 10 without real data must fail.
        lambda d: d["states"][0].update(matchedItemIds=[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
        lambda d: d["states"].append(
            {
                "id": "received_bad",
                "title": "Заявка получена",
                "description": "Некорректное состояние для теста.",
                "isDefault": False,
                "processingStatus": "received",
                "matchedItemIds": [1],
                "invoiceVariant": "base_partial",
                "paidKopecks": 0,
            }
        ),
        lambda d: d["states"].append(
            {
                "id": "sourcing_bad",
                "title": "Подбираем товары",
                "description": "Некорректное состояние для теста.",
                "isDefault": False,
                "processingStatus": "sourcing",
                "matchedItemIds": [1, 2, 3, 4],
                "invoiceVariant": "base_partial",
                "paidKopecks": 0,
            }
        ),
        lambda d: d["states"].append(
            {
                "id": "offer_bad",
                "title": "Предложение готово",
                "description": "Некорректное состояние для теста.",
                "isDefault": False,
                "processingStatus": "offer_ready",
                "matchedItemIds": [1, 2, 3, 4, 5, 6, 7, 8, 9],
                "invoiceVariant": "base_paid",
                "paidKopecks": 0,
            }
        ),
    ],
    ids=[
        "no-default-state",
        "two-default-states",
        "paid-more-than-invoice",
        "partial-offer-without-invoice",
        "invoice-for-subset-of-base-items",
        "unknown-item-id",
        "duplicate-item-ids",
        "matching-pending-item-without-data",
        "received-with-matched-items",
        "sourcing-with-invoice",
        "offer-ready-with-pending-items",
    ],
)
def test_invalid_demo_config_is_rejected_at_startup(
    materials_dir: Path, data_dir: Path, tmp_path: Path, mutate
) -> None:  # type: ignore[no-untyped-def]
    with pytest.raises(ScenarioConfigError):
        _service_with_mutated_states(materials_dir, data_dir, tmp_path, mutate)


def test_missing_demo_invoice_file_is_rejected_at_startup(
    materials_dir: Path, data_dir: Path, tmp_path: Path
) -> None:
    data_copy = tmp_path / "data"
    shutil.copytree(data_dir, data_copy)
    (data_copy / "demo-invoices" / "invoice-DEMO-853933-partial.pdf").unlink()
    with pytest.raises(ScenarioConfigError):
        OrderService(materials_dir=materials_dir, data_dir=data_copy)
