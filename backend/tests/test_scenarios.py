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

STATE_ORDER = [
    "received",
    "sourcing",
    "partial",
    "partial_paid",
    "ready",
    "topup",
    "paid",
]

EXPECTED = {
    "received": {
        "processing": ProcessingStatus.RECEIVED,
        "payment": PaymentStatus.NOT_BILLED,
        "matched": 0,
        "pending": 10,
        "evaluated": 0,
        "invoice": None,
        "paid": 0,
        "due": 0,
        "final": False,
    },
    "sourcing": {
        "processing": ProcessingStatus.SOURCING,
        "payment": PaymentStatus.NOT_BILLED,
        "matched": 4,
        "pending": 6,
        "evaluated": 5_473_400,
        "invoice": None,
        "paid": 0,
        "due": 0,
        "final": False,
    },
    "partial": {
        "processing": ProcessingStatus.PARTIAL_OFFER,
        "payment": PaymentStatus.UNPAID,
        "matched": 9,
        "pending": 1,
        "evaluated": 13_178_600,
        "invoice": 13_178_600,
        "paid": 0,
        "due": 13_178_600,
        "final": False,
    },
    "partial_paid": {
        "processing": ProcessingStatus.PARTIAL_OFFER,
        "payment": PaymentStatus.PAID,
        "matched": 9,
        "pending": 1,
        "evaluated": 13_178_600,
        "invoice": 13_178_600,
        "paid": 13_178_600,
        "due": 0,
        "final": False,
    },
    "ready": {
        "processing": ProcessingStatus.OFFER_READY,
        "payment": PaymentStatus.UNPAID,
        "matched": 10,
        "pending": 0,
        "evaluated": 13_678_600,
        "invoice": 13_678_600,
        "paid": 0,
        "due": 13_678_600,
        "final": True,
    },
    "topup": {
        "processing": ProcessingStatus.OFFER_READY,
        "payment": PaymentStatus.PARTIAL,
        "matched": 10,
        "pending": 0,
        "evaluated": 13_678_600,
        "invoice": 13_678_600,
        "paid": 13_178_600,
        "due": 500_000,
        "final": True,
    },
    "paid": {
        "processing": ProcessingStatus.OFFER_READY,
        "payment": PaymentStatus.PAID,
        "matched": 10,
        "pending": 0,
        "evaluated": 13_678_600,
        "invoice": 13_678_600,
        "paid": 13_678_600,
        "due": 0,
        "final": True,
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

    by_id = {state.id: state for state in listing.states}
    assert by_id["received"].has_invoice is False
    assert by_id["sourcing"].has_invoice is False
    assert all(by_id[state_id].has_invoice for state_id in STATE_ORDER[2:])
    assert all(state.title and state.description for state in listing.states)
    assert by_id["sourcing"].matched_count == 4
    assert by_id["partial"].matched_count == 9
    assert by_id["ready"].matched_count == 10


@pytest.mark.parametrize("state_id", STATE_ORDER)
def test_every_state_satisfies_expected_invariants(service: OrderService, state_id: str) -> None:
    expected = EXPECTED[state_id]
    order = service.get_order("853933", state_id)

    assert order.processing.status == expected["processing"]
    assert order.payment.status == expected["payment"]
    assert order.processing.matched_count == expected["matched"]
    assert order.processing.pending_count == expected["pending"]
    assert order.totals.matched_count == expected["matched"]
    assert order.totals.pending_count == expected["pending"]
    assert order.totals.total_count == 10
    assert order.processing.total_count == 10
    assert order.totals.evaluated_kopecks == expected["evaluated"]
    assert order.totals.is_final is expected["final"]
    assert order.totals.may_change is (expected["pending"] > 0)

    # Totals are always derived from the visible rows.
    matched_sum = sum(
        item.line_total_kopecks or 0 for item in order.items if item.status == ItemStatus.MATCHED
    )
    assert matched_sum == order.totals.evaluated_kopecks

    # Pending rows never carry prices, sums or dates and are excluded from the total.
    pending_items = [item for item in order.items if item.status == ItemStatus.PENDING]
    assert len(pending_items) == expected["pending"]
    for item in pending_items:
        assert item.supplier_name is None
        assert item.supplier_sku is None
        assert item.unit_price_kopecks is None
        assert item.line_total_kopecks is None
        assert item.shipping_eta is None
        assert item.quantity > 0 and item.client_name

    invoice = order.payment.invoice
    if expected["invoice"] is None:
        assert invoice is None
    else:
        assert invoice is not None
        assert invoice.number == "DEMO-853933"
        assert invoice.amount_kopecks == expected["invoice"]
        assert invoice.paid_kopecks == expected["paid"]
        assert invoice.due_kopecks == expected["due"]
        assert invoice.is_final is expected["final"]
        assert invoice.is_training is True
        assert invoice.note == "Учебный счёт. Не для реальных платежей."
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


def test_sourcing_state_matches_only_first_four_positions(service: OrderService) -> None:
    order = service.get_order("853933", "sourcing")
    matched_ids = [item.id for item in order.items if item.status == ItemStatus.MATCHED]
    assert matched_ids == [1, 2, 3, 4]
    assert [item.id for item in order.items if item.status == ItemStatus.PENDING] == [
        5,
        6,
        7,
        8,
        9,
        10,
    ]
    assert order.totals.evaluated_kopecks == 5_473_400


def test_demo_match_is_used_only_in_final_states(service: OrderService) -> None:
    for state_id in STATE_ORDER:
        order = service.get_order("853933", state_id)
        item10 = order.items[9]
        assert item10.id == 10
        assert item10.client_name == "Тройник DN160/110 45°"
        assert item10.quantity == 4
        assert item10.unit == "шт."
        if state_id in {"ready", "topup", "paid"}:
            assert item10.status == ItemStatus.MATCHED
            assert item10.supplier_name == "Тройник ПВХ для наружной канализации DN160/110, 45°"
            assert item10.supplier_sku == "DEMO-010"
            assert item10.unit_price_kopecks == 125_000
            assert item10.line_total_kopecks == 500_000
            assert item10.shipping_eta == "5-7 рабочих дней после оплаты"
        else:
            assert item10.status == ItemStatus.PENDING
            assert item10.supplier_name is None
            assert item10.unit_price_kopecks is None


def test_final_total_is_base_plus_demo_position(service: OrderService) -> None:
    assert 13_178_600 + 500_000 == 13_678_600
    assert service.get_order("853933", "ready").totals.evaluated_kopecks == 13_678_600
    assert service.get_order("853933", "topup").payment.invoice is not None
    assert service.get_order("853933", "topup").payment.invoice.due_kopecks == 500_000


@pytest.mark.parametrize(
    ("state_id", "expected_path_parts", "download_name"),
    [
        ("partial", ("materials", "invoice-demo.pdf"), "invoice-DEMO-853933.pdf"),
        (
            "partial_paid",
            ("backend", "data", "demo-invoices", "invoice-DEMO-853933-partial-paid.pdf"),
            "invoice-DEMO-853933-partial-paid.pdf",
        ),
        (
            "ready",
            ("backend", "data", "demo-invoices", "invoice-DEMO-853933-final.pdf"),
            "invoice-DEMO-853933-final.pdf",
        ),
        (
            "paid",
            ("backend", "data", "demo-invoices", "invoice-DEMO-853933-final-paid.pdf"),
            "invoice-DEMO-853933-final-paid.pdf",
        ),
        (
            "topup",
            ("backend", "data", "demo-invoices", "invoice-DEMO-853933-topup.pdf"),
            "invoice-DEMO-853933-topup.pdf",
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


@pytest.mark.parametrize("state_id", ["received", "sourcing"])
def test_states_without_invoice_raise(service: OrderService, state_id: str) -> None:
    with pytest.raises(InvoiceNotIssuedError):
        service.get_invoice("853933", state_id)


def test_base_invoice_is_the_original_file(service: OrderService, materials_dir: Path) -> None:
    assert service.get_invoice("853933", "partial").path == materials_dir / "invoice-demo.pdf"
    assert len(service.get_invoice("853933", "partial").path.read_bytes()) == 79_481


def test_demo_invoice_text_matches_final_and_topup_states(data_dir: Path) -> None:
    final_text = _pdf_text(data_dir / "demo-invoices" / "invoice-DEMO-853933-final.pdf")
    for expected in (
        "УЧЕБНЫЙ СЧЁТ",
        "ДЕМО-СЦЕНАРИЙ",
        "DEMO-853933 / Заявка №853933",
        "Тройник ПВХ для наружной канализации DN160/110, 45°",
        "DEMO-010",
        "4 шт.",
        "1 250,00",
        "5 000,00",
        "Итого к оплате",
        "136 786,00 руб.",
        "Статус оплаты: не оплачено.",
    ):
        assert expected in final_text, expected
    assert "К доплате" not in final_text

    # Paid snapshots get their own PDFs so the document never contradicts the UI.
    partial_paid_text = _pdf_text(
        data_dir / "demo-invoices" / "invoice-DEMO-853933-partial-paid.pdf"
    )
    for expected in (
        "подобранные позиции (9 из 10)",
        "Оплачено полностью",
        "131 786,00 руб.",
        "Статус оплаты: оплачено полностью.",
    ):
        assert expected in partial_paid_text, expected
    assert "DEMO-010" not in partial_paid_text
    assert "К доплате" not in partial_paid_text

    final_paid_text = _pdf_text(
        data_dir / "demo-invoices" / "invoice-DEMO-853933-final-paid.pdf"
    )
    for expected in (
        "все 10 позиций подобраны",
        "Оплачено полностью",
        "136 786,00 руб.",
        "Статус оплаты: оплачено полностью.",
        "DEMO-010",
    ):
        assert expected in final_paid_text, expected
    assert "К доплате" not in final_paid_text

    topup_text = _pdf_text(data_dir / "demo-invoices" / "invoice-DEMO-853933-topup.pdf")
    for expected in (
        "Стоимость заявки: 136 786,00 руб.",
        "Оплачено: 131 786,00 руб.",
        "К доплате",
        "5 000,00 руб.",
        "оплачено частично",
    ):
        assert expected in topup_text, expected
    assert len(final_text) > 500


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
        "invoice-DEMO-853933-partial-paid.pdf",
        "invoice-DEMO-853933-final.pdf",
        "invoice-DEMO-853933-final-paid.pdf",
        "invoice-DEMO-853933-topup.pdf",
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
    with pytest.raises(InvoiceNotIssuedError):
        service.get_invoice("853933", "sourcing")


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


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: [s.update(isDefault=False) for s in d["states"]],
        lambda d: [s.update(isDefault=True) for s in d["states"] if s["id"] == "ready"],
        lambda d: next(s for s in d["states"] if s["id"] == "partial").update(paidKopecks=13_178_601),
        lambda d: next(s for s in d["states"] if s["id"] == "received").update(invoiceVariant="base"),
        lambda d: next(s for s in d["states"] if s["id"] == "ready").update(
            matchedItemIds=[1, 2, 3, 4, 5, 6, 7, 8, 9]
        ),
        lambda d: next(s for s in d["states"] if s["id"] == "sourcing").update(
            matchedItemIds=[1, 2, 3, 42]
        ),
        lambda d: next(s for s in d["states"] if s["id"] == "topup").update(paidKopecks=13_678_600),
        lambda d: next(s for s in d["states"] if s["id"] == "sourcing").update(
            matchedItemIds=[1, 1, 2, 3]
        ),
    ],
    ids=[
        "no-default-state",
        "two-default-states",
        "paid-more-than-invoice",
        "received-with-invoice",
        "ready-without-all-items",
        "unknown-item-id",
        "topup-must-be-partial",
        "duplicate-item-ids",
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
    (data_copy / "demo-invoices" / "invoice-DEMO-853933-final.pdf").unlink()
    with pytest.raises(ScenarioConfigError):
        OrderService(materials_dir=materials_dir, data_dir=data_copy)
