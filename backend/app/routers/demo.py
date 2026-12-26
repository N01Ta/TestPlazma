from __future__ import annotations

from fastapi import APIRouter, Request

from ..schemas import DemoStatesResponse

router = APIRouter(tags=["demo"])


@router.get("/api/demo/states", response_model=DemoStatesResponse)
def demo_states(request: Request) -> DemoStatesResponse:
    return request.app.state.orders.list_states()
