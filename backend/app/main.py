from __future__ import annotations

import logging
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .config import Settings
from .domain.errors import (
    InvoiceNotIssuedError,
    OrderNotFoundError,
    StateNotFoundError,
)
from .domain.scenarios import OrderService
from .routers import demo, health, orders
from .schemas import CamelModel

logger = logging.getLogger("order_cabinet")


class ErrorDetail(CamelModel):
    code: str
    message: str


class ErrorResponse(CamelModel):
    detail: ErrorDetail


def _error(status_code: int, code: str, message: str) -> JSONResponse:
    body = ErrorResponse(detail=ErrorDetail(code=code, message=message))
    return JSONResponse(
        status_code=status_code,
        content=body.model_dump(by_alias=True),
    )


def create_app(
    materials_dir: Path | None = None,
    data_dir: Path | None = None,
) -> FastAPI:
    settings = Settings.from_env()
    service = OrderService(
        materials_dir=materials_dir or settings.materials_dir,
        data_dir=data_dir or settings.data_dir,
    )

    app = FastAPI(
        title="Customer Order Cabinet API",
        description=(
            "Read-only API прототипа кабинета покупателя: заявка №853933, статусы обработки, "
            "оплата, итоги и учебный PDF-счёт. Все данные и документы учебные."
        ),
        version="1.0.0",
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
    )
    app.state.orders = service

    @app.exception_handler(OrderNotFoundError)
    async def _order_not_found(_: Request, __: OrderNotFoundError) -> JSONResponse:
        return _error(404, "order_not_found", "Заявка не найдена")

    @app.exception_handler(StateNotFoundError)
    async def _state_not_found(_: Request, __: StateNotFoundError) -> JSONResponse:
        return _error(404, "state_not_found", "Демо-состояние не найдено")

    @app.exception_handler(InvoiceNotIssuedError)
    async def _invoice_not_issued(_: Request, __: InvoiceNotIssuedError) -> JSONResponse:
        return _error(404, "invoice_not_issued", "Счёт ещё не выставлен")

    @app.exception_handler(Exception)
    async def _unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return _error(500, "internal_error", "Внутренняя ошибка сервера")

    app.include_router(health.router)
    app.include_router(demo.router)
    app.include_router(orders.router)
    return app


app = create_app()
