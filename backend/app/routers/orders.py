from __future__ import annotations

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse

from ..schemas import OrderResponse

router = APIRouter(tags=["orders"])

PDF_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
}


@router.get("/api/orders/{number}", response_model=OrderResponse)
def get_order(
    number: str,
    request: Request,
    state: str | None = Query(default=None, description="Demo state id; defaults to the base state"),
) -> OrderResponse:
    return request.app.state.orders.get_order(number, state)


@router.get(
    "/api/orders/{number}/invoice.pdf",
    response_class=FileResponse,
    responses={
        200: {"content": {"application/pdf": {}}, "description": "PDF invoice"},
        404: {"description": "Order, state or invoice not found"},
    },
)
def download_invoice(
    number: str,
    request: Request,
    state: str | None = Query(default=None, description="Demo state id; defaults to the base state"),
) -> FileResponse:
    invoice = request.app.state.orders.get_invoice(number, state)
    return FileResponse(
        path=invoice.path,
        media_type="application/pdf",
        filename=invoice.download_name,
        headers=PDF_HEADERS,
    )
