from __future__ import annotations

import csv
import io
import json
import shutil
from pathlib import Path

import pytest
from pypdf import PdfReader

from app.domain.errors import MaterialError
from app.domain.materials import load_materials
from app.schemas import ItemStatus


def _normalize(text: str) -> str:
    return " ".join(text.split())


def test_order_matches_educational_source(materials_dir: Path) -> None:
    materials = load_materials(materials_dir)
    order = materials.order

    assert order.number == "853933"
    assert order.currency == "RUB"
    assert order.payment_status == "unpaid"
    assert order.processed_count == 9
    assert order.total_count == 10
    assert order.total_kopecks == 13_178_600
    assert len(order.items) == 10

    matched = [item for item in order.items if item.status == ItemStatus.MATCHED]
    pending = [item for item in order.items if item.status == ItemStatus.PENDING]
    assert [item.id for item in matched] == [1, 2, 3, 4, 5, 6, 7, 8, 9]
    assert [item.id for item in pending] == [10]

    pending_item = pending[0]
    assert pending_item.client_name == "Тройник DN160/110 45°"
    assert pending_item.quantity == 4
    assert pending_item.unit == "шт."
    assert pending_item.supplier_name is None
    assert pending_item.supplier_sku is None
    assert pending_item.unit_price_kopecks is None
    assert pending_item.line_total_kopecks is None
    assert pending_item.shipping_eta is None

    assert order.invoice.number == "DEMO-853933"
    assert order.invoice.filename == "invoice-demo.pdf"
    assert order.invoice.is_training is True
    assert order.payer.name == "ООО Учебный покупатель"
    assert order.payer.inn == "0000000000"
    assert order.payer.kpp == "000000000"
    assert order.payer.is_fictional is True


def test_every_line_total_is_quantity_times_price(materials_dir: Path) -> None:
    order = load_materials(materials_dir).order
    total = 0
    for item in order.items:
        if item.status != ItemStatus.MATCHED:
            continue
        assert item.unit_price_kopecks is not None and item.line_total_kopecks is not None
        assert item.line_total_kopecks == item.quantity * item.unit_price_kopecks, item.id
        total += item.line_total_kopecks
    assert total == 13_178_600 == order.total_kopecks


def test_positions_csv_matches_order_json(materials_dir: Path) -> None:
    raw_bytes = (materials_dir / "positions.csv").read_bytes()
    assert raw_bytes.startswith(b"\xef\xbb\xbf"), "positions.csv must stay UTF-8 with BOM"

    rows = list(csv.DictReader(io.StringIO(raw_bytes.decode("utf-8-sig"))))
    order = json.loads((materials_dir / "order.json").read_text(encoding="utf-8"))
    assert len(rows) == 10

    def norm(value: object) -> str:
        return "" if value is None else str(value)

    for row, item in zip(rows, order["items"], strict=True):
        assert int(row["id"]) == item["id"]
        for key in (
            "clientName",
            "supplierName",
            "supplierSku",
            "quantity",
            "unit",
            "unitPriceKopecks",
            "lineTotalKopecks",
            "shippingEta",
            "status",
        ):
            assert row[key] == norm(item[key]), (item["id"], key)


def test_attached_invoice_pdf_is_intact_and_consistent(materials_dir: Path) -> None:
    invoice_path = materials_dir / "invoice-demo.pdf"
    payload = invoice_path.read_bytes()
    assert payload.startswith(b"%PDF-")
    assert len(payload) == 79_481

    reader = PdfReader(str(invoice_path))
    assert len(reader.pages) == 1
    text = _normalize(reader.pages[0].extract_text() or "")

    for expected in (
        "УЧЕБНЫЙ СЧЁТ",
        "DEMO-853933 / Заявка №853933",
        "ООО Учебный покупатель",
        "Итого к оплате: 131 786,00 руб.",
        "Позиция 10: Тройник DN160/110 45°, 4 шт. - ожидает подбора, в счёт и итог не включена.",
        "В счёт включены только 9 подобранных позиций.",
        "Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм",
        "Клапан обратный канализационный DN110",
    ):
        assert expected in text, expected
    assert "Позиция 10" in text
    # The demo match of item 10 and its price must never leak into the base invoice.
    for demo_only in ("DEMO-010", "1 250,00", "136 786,00", "5 000,00"):
        assert demo_only not in text, demo_only


def _copy_materials(materials_dir: Path, tmp_path: Path) -> Path:
    target = tmp_path / "materials"
    shutil.copytree(materials_dir, target)
    return target


def _mutate_order(path: Path, mutate) -> None:  # type: ignore[no-untyped-def]
    data = json.loads(path.read_text(encoding="utf-8"))
    mutate(data)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


@pytest.mark.parametrize(
    ("description", "mutate"),
    [
        ("line total mismatch", lambda d: d["items"][0].update(lineTotalKopecks=1_630_401)),
        ("total mismatch", lambda d: d.update(totalKopecks=13_178_601)),
        ("pending item has price", lambda d: d["items"][9].update(unitPriceKopecks=100)),
        ("processed count mismatch", lambda d: d.update(processedCount=8)),
        ("bad order number format", lambda d: d.update(number="12-34")),
        ("bad currency format", lambda d: d.update(currency="US")),
        ("missing invoice meta", lambda d: d["invoice"].update(filename="missing.pdf")),
    ],
)
def test_load_materials_rejects_broken_data(
    materials_dir: Path, tmp_path: Path, description: str, mutate
) -> None:  # type: ignore[no-untyped-def]
    broken = _copy_materials(materials_dir, tmp_path)
    _mutate_order(broken / "order.json", mutate)
    with pytest.raises(MaterialError):
        load_materials(broken)


def test_load_materials_rejects_non_pdf_invoice(materials_dir: Path, tmp_path: Path) -> None:
    broken = _copy_materials(materials_dir, tmp_path)
    (broken / "invoice-demo.pdf").write_bytes(b"not a pdf")
    with pytest.raises(MaterialError):
        load_materials(broken)


def test_loader_does_not_hardcode_order_number_or_currency(
    materials_dir: Path, tmp_path: Path
) -> None:
    """Any valid order.json should load: the concrete numbers are data, not code."""

    copy = _copy_materials(materials_dir, tmp_path)
    _mutate_order(
        copy / "order.json",
        lambda d: d.update(number="123456", currency="EUR"),
    )
    materials = load_materials(copy)
    assert materials.order.number == "123456"
    assert materials.order.currency == "EUR"
    # Invariants still hold for the untouched educational data.
    assert materials.order.total_kopecks == 13_178_600
