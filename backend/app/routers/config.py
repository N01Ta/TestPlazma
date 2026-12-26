from __future__ import annotations

from fastapi import APIRouter, Request

from ..schemas import AppConfigResponse

router = APIRouter(tags=["config"])


@router.get("/api/config", response_model=AppConfigResponse)
def app_config(request: Request) -> AppConfigResponse:
    """Runtime flags and identifiers consumed by the SPA (no rebuild needed)."""

    service = request.app.state.orders
    settings = request.app.state.settings
    return AppConfigResponse(
        app_name=settings.app_name,
        order_number=service.order_number,
        demo_mode=service.demo_mode,
        default_state_id=service.default_state_id,
        repo_url=settings.repo_url,
        is_training=service.is_training,
    )
