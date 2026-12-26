from __future__ import annotations

from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    """Base model: snake_case in Python, camelCase in JSON/OpenAPI."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class ProcessingStatus(StrEnum):
    RECEIVED = "received"
    SOURCING = "sourcing"
    PARTIAL_OFFER = "partial_offer"
    OFFER_READY = "offer_ready"


class PaymentStatus(StrEnum):
    NOT_BILLED = "not_billed"
    UNPAID = "unpaid"
    PARTIAL = "partial"
    PAID = "paid"


class ItemStatus(StrEnum):
    MATCHED = "matched"
    PENDING = "pending"


# --------------------------------------------------------------------------
# Invoice variants (backend/data/invoice_variants.json)
# --------------------------------------------------------------------------


class InvoiceVariantSource(CamelModel):
    source: Literal["materials", "data"]
    file: str = ""
    download_name: str
    requires_base_items: bool = False
    require_paid_equals_base: bool = False


class InvoiceVariantsFile(CamelModel):
    variants: dict[str, InvoiceVariantSource]


# --------------------------------------------------------------------------
# Source materials (materials/order.json)
# --------------------------------------------------------------------------


class Payer(CamelModel):
    name: str
    inn: str
    kpp: str
    address: str
    email: str
    is_fictional: bool
    note: str


class InvoiceMeta(CamelModel):
    number: str
    filename: str
    url: str
    is_training: bool
    note: str


class ItemSource(CamelModel):
    id: int
    client_name: str
    supplier_name: str | None
    supplier_sku: str | None
    quantity: int
    unit: str
    unit_price_kopecks: int | None
    line_total_kopecks: int | None
    shipping_eta: str | None
    status: ItemStatus


class OrderSource(CamelModel):
    number: str
    payment_status: str
    processed_count: int
    total_count: int
    currency: str
    total_kopecks: int
    payer: Payer
    invoice: InvoiceMeta
    items: list[ItemSource]
    processing_note: str | None = None


# --------------------------------------------------------------------------
# Demo scenario definitions (backend/data/demo_states.json)
# --------------------------------------------------------------------------


class DemoMatch(CamelModel):
    item_id: int
    supplier_name: str
    supplier_sku: str
    unit_price_kopecks: int
    shipping_eta: str


class DemoStateSource(CamelModel):
    id: str
    title: str
    description: str
    is_default: bool = False
    processing_status: ProcessingStatus
    matched_item_ids: list[int]
    # "none" or a key from backend/data/invoice_variants.json (validated at startup).
    invoice_variant: str = "none"
    paid_kopecks: int = 0


class DemoStatesFile(CamelModel):
    demo_match: DemoMatch
    states: list[DemoStateSource]


# --------------------------------------------------------------------------
# API response models
# --------------------------------------------------------------------------


class PayerDTO(CamelModel):
    name: str
    inn: str
    kpp: str
    address: str
    email: str
    is_fictional: bool
    note: str


class ProcessingDTO(CamelModel):
    status: ProcessingStatus
    matched_count: int
    total_count: int
    pending_count: int


class InvoiceDTO(CamelModel):
    number: str
    amount_kopecks: int
    paid_kopecks: int
    due_kopecks: int
    is_final: bool
    is_training: bool
    note: str
    filename: str
    download_url: str


class PaymentDTO(CamelModel):
    status: PaymentStatus
    invoice: InvoiceDTO | None


class ItemDTO(CamelModel):
    id: int
    status: ItemStatus
    client_name: str
    supplier_name: str | None
    supplier_sku: str | None
    quantity: int
    unit: str
    unit_price_kopecks: int | None
    line_total_kopecks: int | None
    shipping_eta: str | None


class TotalsDTO(CamelModel):
    evaluated_kopecks: int
    matched_count: int
    total_count: int
    pending_count: int
    is_final: bool
    may_change: bool


class DemoDTO(CamelModel):
    state_id: str
    is_default: bool
    is_demo: bool = True


class OrderResponse(CamelModel):
    number: str
    currency: str
    is_training: bool
    payer: PayerDTO
    processing: ProcessingDTO
    payment: PaymentDTO
    items: list[ItemDTO]
    totals: TotalsDTO
    demo: DemoDTO


class DemoStateSummary(CamelModel):
    id: str
    title: str
    description: str
    processing_status: ProcessingStatus
    payment_status: PaymentStatus
    matched_count: int
    total_count: int
    has_invoice: bool
    is_default: bool


class DemoStatesResponse(CamelModel):
    default: str = Field(description="Default demo state id")
    states: list[DemoStateSummary]


class AppConfigResponse(CamelModel):
    """Public runtime configuration for the SPA (feature flags included)."""

    app_name: str
    order_number: str
    demo_mode: bool
    default_state_id: str
    repo_url: str
    is_training: bool
