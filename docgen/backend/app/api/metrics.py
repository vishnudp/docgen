"""Usage and cost of an organisation, for its administrators."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app import langfuse
from app.api.deps import get_container, get_db, get_tenant_id, organisation_admin, platform_admin
from app.container import Container
from app.domain import metrics
from app.llm.prices import price_list


router = APIRouter(prefix="/api/admin/metrics", tags=["metrics"], dependencies=[Depends(organisation_admin)])


@router.get("")
def usage(project: str | None = None, feature: str | None = None, document: str | None = None, days: int | None = Query(None, ge=1, le=3660),
          db: Session = Depends(get_db), tenant: str = Depends(get_tenant_id)):
    return metrics.page(db, price_list(), tenant, project, feature, document, days)


@router.get("/langfuse", dependencies=[Depends(platform_admin)])
async def langfuse_state(days: int | None = Query(None, ge=1, le=3660), c: Container = Depends(get_container)):
    return await langfuse.state(c, days)
