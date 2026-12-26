from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

from pydantic import ValidationError

from ..schemas import (
    DemoDTO,
    DemoStatesFile,
    DemoStateSource,
    DemoStatesResponse,
    DemoStateSummary,
    InvoiceDTO,
    ItemDTO,
    ItemStatus,
    OrderResponse,
    PayerDTO,
    PaymentDTO,
    PaymentStatus,
    ProcessingDTO,
    ProcessingStatus,
    TotalsDTO,
)
from .errors import (
    InvoiceNotIssuedError,
    MaterialError,
    OrderNotFoundError,
    ScenarioConfigError,
    StateNotFoundError,
)
from .materials import Materials, load_materials

STATE_ID_PATTERN = re.compile(r"^[a-z][a-z0-9_]*$")


@dataclass(frozen=True)
class InvoiceFile:
    """A PDF file ready to be sent to the buyer."""

    path: Path
    download_name: str
    variant: str


@dataclass(frozen=True)
class InvoiceVariantSpec:
    source: str  # "materials" | "data"
    relative_path: str
    download_name: str


INVOICE_VARIANTS: dict[str, InvoiceVariantSpec] = {
    "base": InvoiceVariantSpec(
        source="materials",
        relative_path="",
        download_name="invoice-DEMO-853933.pdf",
    ),
    "final": InvoiceVariantSpec(
        source="data",
        relative_path="demo-invoices/invoice-DEMO-853933-final.pdf",
        download_name="invoice-DEMO-853933-final.pdf",
    ),
    "final_topup": InvoiceVariantSpec(
        source="data",
        relative_path="demo-invoices/invoice-DEMO-853933-topup.pdf",
        download_name="invoice-DEMO-853933-topup.pdf",
    ),
}


@dataclass(frozen=True)
class BuiltOrder:
    order: OrderResponse
    invoice_file: InvoiceFile | None


def load_demo_states(path: Path) -> DemoStatesFile:
    if not path.is_file():
        raise ScenarioConfigError(f"Не найден файл демо-состояний: {path}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ScenarioConfigError(f"{path.name}: некорректный JSON: {exc}") from exc
    try:
        demo = DemoStatesFile.model_validate(raw)
    except ValidationError as exc:
        raise ScenarioConfigError(f"{path.name} не соответствует схеме: {exc}") from exc

    if not demo.states:
        raise ScenarioConfigError(f"{path.name}: список states пуст")

    ids = [state.id for state in demo.states]
    if len(set(ids)) != len(ids):
        raise ScenarioConfigError(f"{path.name}: id состояний должны быть уникальны")
    for state in demo.states:
        if not STATE_ID_PATTERN.fullmatch(state.id):
            raise ScenarioConfigError(f"{path.name}: недопустимый id состояния {state.id!r}")
        if not state.title.strip() or not state.description.strip():
            raise ScenarioConfigError(f"{path.name}: у состояния {state.id} пустой title/description")

    defaults = [state for state in demo.states if state.is_default]
    if len(defaults) != 1:
        raise ScenarioConfigError(
            f"{path.name}: ровно одно состояние должно быть isDefault=true, найдено {len(defaults)}"
        )
    return demo


class OrderService:
    """Read-only order service: validates materials and builds every demo snapshot at startup."""

    def __init__(self, materials_dir: Path, data_dir: Path) -> None:
        self.materials: Materials = load_materials(materials_dir)
        self.data_dir = data_dir
        self.demo = load_demo_states(data_dir / "demo_states.json")
        self._base_items = {item.id: item for item in self.materials.order.items}
        self._validate_demo_match()

        self._default_state_id = next(
            state.id for state in self.demo.states if state.is_default
        )
        self._orders: dict[str, BuiltOrder] = {}
        for state in self.demo.states:
            self._orders[state.id] = self._build_order(state)
        self._summaries = [
            self._summary(state, self._orders[state.id]) for state in self.demo.states
        ]

    # ------------------------------------------------------------------ public

    @property
    def default_state_id(self) -> str:
        return self._default_state_id

    def list_states(self) -> DemoStatesResponse:
        return DemoStatesResponse(
            default=self._default_state_id,
            states=list(self._summaries),
        )

    def get_order(self, number: str, state_id: str | None = None) -> OrderResponse:
        self._ensure_number(number)
        built = self._get_built(state_id)
        return built.order

    def get_invoice(self, number: str, state_id: str | None = None) -> InvoiceFile:
        self._ensure_number(number)
        built = self._get_built(state_id)
        if built.invoice_file is None:
            raise InvoiceNotIssuedError()
        return built.invoice_file

    # ----------------------------------------------------------------- helpers

    def _ensure_number(self, number: str) -> None:
        if number != self.materials.order.number:
            raise OrderNotFoundError()

    def _get_built(self, state_id: str | None) -> BuiltOrder:
        resolved = self._default_state_id if state_id is None else state_id
        try:
            return self._orders[resolved]
        except KeyError as exc:
            raise StateNotFoundError() from exc

    def _validate_demo_match(self) -> None:
        match = self.demo.demo_match
        source = self._base_items.get(match.item_id)
        if source is None:
            raise ScenarioConfigError(
                f"demoMatch.itemId={match.item_id}: такой позиции нет в materials/order.json"
            )
        if source.status != ItemStatus.PENDING:
            raise ScenarioConfigError(
                f"demoMatch.itemId={match.item_id}: позиция уже подобрана в базовых материалах"
            )
        if match.unit_price_kopecks <= 0:
            raise ScenarioConfigError("demoMatch.unitPriceKopecks должен быть больше 0")
        for field_name in ("supplier_name", "supplier_sku", "shipping_eta"):
            if not getattr(match, field_name).strip():
                raise ScenarioConfigError(f"demoMatch.{field_name} не должен быть пустым")

    def _invoice_path(self, variant: str) -> Path:
        spec = INVOICE_VARIANTS[variant]
        if spec.source == "materials":
            return self.materials.invoice_path
        return self.data_dir / spec.relative_path

    def _expected_final_total_kopecks(self) -> int:
        match = self.demo.demo_match
        source = self._base_items[match.item_id]
        return (
            self.materials.order.total_kopecks
            + source.quantity * match.unit_price_kopecks
        )

    def _build_items(self, state: DemoStateSource, matched_ids: set[int]) -> list[ItemDTO]:
        match = self.demo.demo_match
        items: list[ItemDTO] = []
        for source in self.materials.order.items:
            if source.id in matched_ids:
                if source.status == ItemStatus.MATCHED:
                    items.append(
                        ItemDTO(
                            id=source.id,
                            status=ItemStatus.MATCHED,
                            client_name=source.client_name,
                            supplier_name=source.supplier_name,
                            supplier_sku=source.supplier_sku,
                            quantity=source.quantity,
                            unit=source.unit,
                            unit_price_kopecks=source.unit_price_kopecks,
                            line_total_kopecks=source.line_total_kopecks,
                            shipping_eta=source.shipping_eta,
                        )
                    )
                elif source.id == match.item_id:
                    items.append(
                        ItemDTO(
                            id=source.id,
                            status=ItemStatus.MATCHED,
                            client_name=source.client_name,
                            supplier_name=match.supplier_name,
                            supplier_sku=match.supplier_sku,
                            quantity=source.quantity,
                            unit=source.unit,
                            unit_price_kopecks=match.unit_price_kopecks,
                            line_total_kopecks=source.quantity * match.unit_price_kopecks,
                            shipping_eta=match.shipping_eta,
                        )
                    )
                else:
                    raise ScenarioConfigError(
                        f"{state.id}: для позиции {source.id} нет данных подбора"
                    )
            else:
                items.append(
                    ItemDTO(
                        id=source.id,
                        status=ItemStatus.PENDING,
                        client_name=source.client_name,
                        supplier_name=None,
                        supplier_sku=None,
                        quantity=source.quantity,
                        unit=source.unit,
                        unit_price_kopecks=None,
                        line_total_kopecks=None,
                        shipping_eta=None,
                    )
                )
        return items

    def _build_order(self, state: DemoStateSource) -> BuiltOrder:
        where = f"Состояние {state.id!r}"

        matched_list = list(state.matched_item_ids)
        if len(set(matched_list)) != len(matched_list):
            raise ScenarioConfigError(f"{where}: повторяющиеся matchedItemIds")
        unknown = sorted(set(matched_list) - set(self._base_items))
        if unknown:
            raise ScenarioConfigError(f"{where}: неизвестные позиции {unknown}")
        matched_ids = set(matched_list)

        items = self._build_items(state, matched_ids)
        total_count = len(items)
        matched_count = sum(1 for item in items if item.status == ItemStatus.MATCHED)
        pending_count = total_count - matched_count
        evaluated = sum(
            item.line_total_kopecks or 0
            for item in items
            if item.status == ItemStatus.MATCHED
        )

        status = state.processing_status
        variant = state.invoice_variant

        if status == ProcessingStatus.RECEIVED:
            if matched_count != 0:
                raise ScenarioConfigError(f"{where}: received требует 0 подобранных позиций")
            if variant != "none":
                raise ScenarioConfigError(f"{where}: received не может иметь счёт")
        elif status == ProcessingStatus.SOURCING:
            if not (0 < matched_count < total_count):
                raise ScenarioConfigError(
                    f"{where}: sourcing требует часть подобранных позиций"
                )
            if variant != "none":
                raise ScenarioConfigError(f"{where}: sourcing не может иметь счёт")
        elif status == ProcessingStatus.PARTIAL_OFFER:
            if matched_count == 0 or pending_count == 0:
                raise ScenarioConfigError(
                    f"{where}: partial_offer требует и подобранные, и ожидающие позиции"
                )
            if variant == "none":
                raise ScenarioConfigError(f"{where}: partial_offer требует выставленный счёт")
        elif status == ProcessingStatus.OFFER_READY:
            if pending_count != 0:
                raise ScenarioConfigError(
                    f"{where}: offer_ready требует, чтобы все позиции были подобраны"
                )
            if variant == "none":
                raise ScenarioConfigError(f"{where}: offer_ready требует выставленный счёт")

        invoice_dto: InvoiceDTO | None = None
        invoice_file: InvoiceFile | None = None
        if variant == "none":
            if state.paid_kopecks != 0:
                raise ScenarioConfigError(f"{where}: без счёта paidKopecks должен быть 0")
            payment_status = PaymentStatus.NOT_BILLED
        else:
            spec = INVOICE_VARIANTS[variant]
            if variant == "base":
                base_matched_ids = {
                    item.id
                    for item in self.materials.order.items
                    if item.status == ItemStatus.MATCHED
                }
                if matched_ids != base_matched_ids:
                    raise ScenarioConfigError(
                        f"{where}: base-счёт допустим только для исходного набора позиций 1–9"
                    )
                if evaluated != self.materials.order.total_kopecks:
                    raise ScenarioConfigError(
                        f"{where}: сумма base-счёта {evaluated} != {self.materials.order.total_kopecks}"
                    )
            else:
                expected_total = self._expected_final_total_kopecks()
                if evaluated != expected_total:
                    raise ScenarioConfigError(
                        f"{where}: итог {evaluated} != ожидаемого финального {expected_total}"
                    )

            amount = evaluated
            paid = state.paid_kopecks
            if not (0 <= paid <= amount):
                raise ScenarioConfigError(
                    f"{where}: paidKopecks={paid} вне диапазона 0..{amount}"
                )
            if variant == "final_topup":
                if paid != self.materials.order.total_kopecks:
                    raise ScenarioConfigError(
                        f"{where}: final_topup ожидает оплату "
                        f"{self.materials.order.total_kopecks}, получено {paid}"
                    )
                if paid >= amount:
                    raise ScenarioConfigError(
                        f"{where}: final_topup требует неполной оплаты (доплаты)"
                    )

            if paid == 0:
                payment_status = PaymentStatus.UNPAID
            elif paid == amount:
                payment_status = PaymentStatus.PAID
            else:
                payment_status = PaymentStatus.PARTIAL

            path = self._invoice_path(variant)
            if not path.is_file():
                raise ScenarioConfigError(f"{where}: файл счёта не найден: {path}")
            payload = path.read_bytes()
            if not payload.startswith(b"%PDF-"):
                raise ScenarioConfigError(f"{where}: файл счёта не является PDF: {path}")

            invoice_dto = InvoiceDTO(
                number=self.materials.order.invoice.number,
                amount_kopecks=amount,
                paid_kopecks=paid,
                due_kopecks=amount - paid,
                is_final=pending_count == 0,
                is_training=self.materials.order.invoice.is_training,
                note=self.materials.order.invoice.note,
                filename=spec.download_name,
                download_url=(
                    f"/api/orders/{self.materials.order.number}/invoice.pdf?state={state.id}"
                ),
            )
            invoice_file = InvoiceFile(
                path=path, download_name=spec.download_name, variant=variant
            )

        payer_source = self.materials.order.payer
        payer = PayerDTO(
            name=payer_source.name,
            inn=payer_source.inn,
            kpp=payer_source.kpp,
            address=payer_source.address,
            email=payer_source.email,
            is_fictional=payer_source.is_fictional,
            note=payer_source.note,
        )
        order = OrderResponse(
            number=self.materials.order.number,
            currency=self.materials.order.currency,
            is_training=self.materials.order.invoice.is_training,
            payer=payer,
            processing=ProcessingDTO(
                status=status,
                matched_count=matched_count,
                total_count=total_count,
                pending_count=pending_count,
            ),
            payment=PaymentDTO(status=payment_status, invoice=invoice_dto),
            items=items,
            totals=TotalsDTO(
                evaluated_kopecks=evaluated,
                matched_count=matched_count,
                total_count=total_count,
                pending_count=pending_count,
                is_final=pending_count == 0 and status == ProcessingStatus.OFFER_READY,
                may_change=pending_count > 0,
            ),
            demo=DemoDTO(state_id=state.id, is_default=state.is_default),
        )
        return BuiltOrder(order=order, invoice_file=invoice_file)

    def _summary(self, state: DemoStateSource, built: BuiltOrder) -> DemoStateSummary:
        order = built.order
        return DemoStateSummary(
            id=state.id,
            title=state.title,
            description=state.description,
            processing_status=order.processing.status,
            payment_status=order.payment.status,
            matched_count=order.processing.matched_count,
            total_count=order.processing.total_count,
            has_invoice=order.payment.invoice is not None,
            is_default=state.is_default,
        )


__all__ = [
    "BuiltOrder",
    "InvoiceFile",
    "INVOICE_VARIANTS",
    "MaterialError",
    "OrderService",
    "load_demo_states",
]
