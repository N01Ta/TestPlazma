from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from pydantic import ValidationError

from ..schemas import ItemSource, ItemStatus, OrderSource
from .errors import MaterialError

EXPECTED_ORDER_NUMBER = "853933"
EXPECTED_CURRENCY = "RUB"
EXPECTED_ITEMS_COUNT = 10
EXPECTED_TOTAL_KOPECKS = 13_178_600  # 131 786,00 ₽


@dataclass(frozen=True)
class Materials:
    """Validated, read-only educational materials."""

    order: OrderSource
    materials_dir: Path
    invoice_path: Path


def _validate_item(item: ItemSource) -> None:
    where = f"Позиция {item.id}"
    if item.quantity <= 0:
        raise MaterialError(f"{where}: quantity должно быть больше 0")
    if not item.client_name.strip():
        raise MaterialError(f"{where}: пустое clientName")
    if item.status == ItemStatus.MATCHED:
        if not (item.supplier_name and item.supplier_name.strip()):
            raise MaterialError(f"{where}: у подобранной позиции пустое supplierName")
        if not (item.supplier_sku and item.supplier_sku.strip()):
            raise MaterialError(f"{where}: у подобранной позиции пустой supplierSku")
        if item.unit_price_kopecks is None or item.unit_price_kopecks <= 0:
            raise MaterialError(f"{where}: unitPriceKopecks должен быть больше 0")
        if item.line_total_kopecks is None:
            raise MaterialError(f"{where}: у подобранной позиции нет lineTotalKopecks")
        expected = item.quantity * item.unit_price_kopecks
        if item.line_total_kopecks != expected:
            raise MaterialError(
                f"{where}: lineTotalKopecks={item.line_total_kopecks} != "
                f"quantity × unitPriceKopecks={expected}"
            )
        if not (item.shipping_eta and item.shipping_eta.strip()):
            raise MaterialError(f"{where}: у подобранной позиции пустой shippingEta")
    elif item.status == ItemStatus.PENDING:
        offer_fields = {
            "supplierName": item.supplier_name,
            "supplierSku": item.supplier_sku,
            "unitPriceKopecks": item.unit_price_kopecks,
            "lineTotalKopecks": item.line_total_kopecks,
            "shippingEta": item.shipping_eta,
        }
        filled = [name for name, value in offer_fields.items() if value is not None]
        if filled:
            raise MaterialError(
                f"{where}: позиция ожидает подбора, но заполнены поля {filled}"
            )


def _validate_order(order: OrderSource, materials_dir: Path) -> Path:
    if order.number != EXPECTED_ORDER_NUMBER:
        raise MaterialError(
            f"order.number={order.number!r}, ожидалось {EXPECTED_ORDER_NUMBER!r}"
        )
    if order.currency != EXPECTED_CURRENCY:
        raise MaterialError(f"currency={order.currency!r}, ожидалось 'RUB'")
    if order.payment_status != "unpaid":
        raise MaterialError("Базовые материалы должны быть в статусе paymentStatus='unpaid'")
    if len(order.items) != EXPECTED_ITEMS_COUNT:
        raise MaterialError(
            f"Ожидалось {EXPECTED_ITEMS_COUNT} позиций, получено {len(order.items)}"
        )

    ids = [item.id for item in order.items]
    if ids != list(range(1, EXPECTED_ITEMS_COUNT + 1)):
        raise MaterialError(f"Позиции должны идти по порядку 1..10, получено {ids}")

    for item in order.items:
        _validate_item(item)

    matched = [item for item in order.items if item.status == ItemStatus.MATCHED]
    pending = [item for item in order.items if item.status == ItemStatus.PENDING]

    if order.processed_count != len(matched):
        raise MaterialError(
            f"processedCount={order.processed_count}, а подобранных позиций {len(matched)}"
        )
    if order.total_count != len(order.items):
        raise MaterialError(
            f"totalCount={order.total_count}, а позиций {len(order.items)}"
        )

    matched_sum = sum(item.line_total_kopecks or 0 for item in matched)
    if matched_sum != order.total_kopecks:
        raise MaterialError(
            f"Сумма подобранных позиций {matched_sum} != totalKopecks={order.total_kopecks}"
        )
    if order.total_kopecks != EXPECTED_TOTAL_KOPECKS:
        raise MaterialError(
            f"totalKopecks={order.total_kopecks}, ожидалось {EXPECTED_TOTAL_KOPECKS}"
        )
    if not pending:
        raise MaterialError("В учебных материалах должна быть позиция, ожидающая подбора")

    invoice_path = materials_dir / order.invoice.filename
    if not invoice_path.is_file():
        raise MaterialError(f"Файл счёта не найден: {invoice_path}")
    payload = invoice_path.read_bytes()
    if not payload.startswith(b"%PDF-") or len(payload) < 1_000:
        raise MaterialError(f"Файл счёта повреждён или не является PDF: {invoice_path}")
    return invoice_path


def load_materials(materials_dir: Path) -> Materials:
    """Load materials/order.json, validate every invariant and check the PDF."""

    order_path = materials_dir / "order.json"
    if not order_path.is_file():
        raise MaterialError(f"Не найден файл материалов: {order_path}")

    try:
        raw = json.loads(order_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise MaterialError(f"order.json не является корректным JSON: {exc}") from exc

    try:
        order = OrderSource.model_validate(raw)
    except ValidationError as exc:
        raise MaterialError(f"order.json не соответствует схеме: {exc}") from exc

    invoice_path = _validate_order(order, materials_dir)
    return Materials(order=order, materials_dir=materials_dir, invoice_path=invoice_path)
