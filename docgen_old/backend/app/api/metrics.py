"""Usage and cost, for administrators of the installation."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from app import langfuse
from app.api.deps import get_container, get_db
from app.container import Container
from app.domain import metrics
from app.llm.prices import price_list
from app.models import Account


def admin(request: Request, db: Session = Depends(get_db), c: Container = Depends(get_container)) -> None:
    if c.settings.auth_mode == "password":
        a = db.get(Account, request.state.user)
        if a is None or not a.is_admin:
            raise HTTPException(403, "Only an administrator of this installation can see usage and cost.")


router = APIRouter(prefix="/api/admin/metrics", tags=["metrics"], dependencies=[Depends(admin)])


@router.get("")
def usage(project: str | None = None, feature: str | None = None, document: str | None = None, days: int | None = Query(None, ge=1, le=3660),
          db: Session = Depends(get_db)):
    return metrics.page(db, price_list(), project, feature, document, days)


@router.get("/langfuse")
async def langfuse_state(days: int | None = Query(None, ge=1, le=3660), c: Container = Depends(get_container)):
    return await langfuse.state(c, days)
