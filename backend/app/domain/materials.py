from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

from pydantic import ValidationError

from ..schemas import ItemSource, ItemStatus, OrderSource
from .errors import MaterialError

ORDER_NUMBER_PATTERN = re.compile(r"^\d{4,12}$")
CURRENCY_PATTERN = re.compile(r"^[A-Z]{3}$")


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
    if not item.unit.strip():
        raise MaterialError(f"{where}: пустая единица измерения")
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
    """Checks data invariants only; concrete order numbers and amounts come from the data."""

    if not ORDER_NUMBER_PATTERN.fullmatch(order.number):
        raise MaterialError(f"order.number={order.number!r}: ожидается последовательность цифр (4–12)")
    if not CURRENCY_PATTERN.fullmatch(order.currency):
        raise MaterialError(f"currency={order.currency!r}: ожидается код валюты из трёх заглавных букв")
    if not order.payment_status.strip():
        raise MaterialError("paymentStatus не должен быть пустым")
    if not order.items:
        raise MaterialError("В заявке должна быть хотя бы одна позиция")

    ids = [item.id for item in order.items]
    expected_ids = list(range(1, len(order.items) + 1))
    if ids != expected_ids:
        raise MaterialError(f"Позиции должны идти по порядку 1..{len(order.items)}, получено {ids}")

    for item in order.items:
        _validate_item(item)

    matched = [item for item in order.items if item.status == ItemStatus.MATCHED]
    if not matched:
        raise MaterialError("В материалах нет ни одной подобранной позиции")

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

    if not order.invoice.filename.strip():
        raise MaterialError("invoice.filename не должен быть пустым")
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
