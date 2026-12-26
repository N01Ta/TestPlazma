from __future__ import annotations

import logging
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .config import Settings
from .domain.errors import (
    DemoDisabledError,
    InvoiceNotIssuedError,
    OrderNotFoundError,
    StateNotFoundError,
)
from .domain.scenarios import OrderService
from .routers import config as config_router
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
    settings: Settings | None = None,
    materials_dir: Path | None = None,
    data_dir: Path | None = None,
) -> FastAPI:
    base = settings or Settings.from_env()
    cfg = base.with_overrides(materials_dir=materials_dir, data_dir=data_dir)

    service = OrderService(
        materials_dir=cfg.materials_dir,
        data_dir=cfg.data_dir,
        demo_mode=cfg.demo_mode,
        default_state_id=cfg.default_state_id,
    )

    app = FastAPI(
        title="Customer Order Cabinet API",
        description=(
            "Read-only API прототипа кабинета покупателя: заявка покупателя, статусы обработки, "
            "оплата, итоги и учебный PDF-счёт. Все данные и документы учебные."
        ),
        version="1.0.0",
        docs_url="/api/docs" if cfg.api_docs_enabled else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if cfg.api_docs_enabled else None,
    )
    app.state.settings = cfg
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

    @app.exception_handler(DemoDisabledError)
    async def _demo_disabled(_: Request, __: DemoDisabledError) -> JSONResponse:
        return _error(404, "demo_disabled", "Демо-режим отключён")

    @app.exception_handler(Exception)
    async def _unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return _error(500, "internal_error", "Внутренняя ошибка сервера")

    app.include_router(health.router)
    app.include_router(config_router.router)
    app.include_router(demo.router)
    app.include_router(orders.router)
    return app


app = create_app()
