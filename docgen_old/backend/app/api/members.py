from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_actor, get_container, get_db
from app.container import Container
from app.models import Account, Workspace, WorkspaceMember
from app.pipeline import engine
from app.pipeline.stages import ROLES
from app.roles import ensure_members, require

router = APIRouter(prefix="/api/workspaces/{workspace_id}/members", tags=["members"])


class MemberIn(BaseModel):
    user: str = Field(min_length=2, max_length=120, pattern=r"^[A-Za-z0-9._@-]+$")
    display_name: str = Field(min_length=1, max_length=120)
    roles: list[str] = Field(min_length=1)

    @field_validator("roles")
    @classmethod
    def _roles(cls, v):
        bad = set(v) - set(ROLES)
        if bad:
            raise ValueError(f"unknown roles {sorted(bad)}")
        return sorted(set(v), key=ROLES.index)


def _out(m: WorkspaceMember) -> dict:
    return {"user": m.user, "display_name": m.display_name, "roles": m.roles}


@router.get("")
def list_members(workspace_id: str, db: Session = Depends(get_db)):
    ws = db.get(Workspace, workspace_id)
    if ws is None:
        raise HTTPException(404, "Project not found.")
    ensure_members(db, ws)
    db.commit()
    rows = db.scalars(select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id)
                      .order_by(WorkspaceMember.created_at)).all()
    return {"roles": ROLES, "members": [_out(m) for m in rows]}


@router.put("")
def upsert_member(workspace_id: str, body: MemberIn, db: Session = Depends(get_db), c: Container = Depends(get_container), actor: str = Depends(get_actor)):
    if db.get(Workspace, workspace_id) is None:
        raise HTTPException(404, "Project not found.")
    require(db, workspace_id, actor, {"admin"}, "manage members")
    if c.settings.auth_mode == "password":
        body.user = body.user.lower()
        if (a := db.get(Account, body.user)) is None:
            raise HTTPException(422, f"There is no account '{body.user}'. An administrator of this installation creates it first.")
        body.display_name = a.display_name
    m = db.scalar(select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id,
                                                WorkspaceMember.user == body.user))
    if m is None:
        m = WorkspaceMember(workspace_id=workspace_id, user=body.user)
        db.add(m)
    m.display_name, m.roles = body.display_name, body.roles
    _keep_admin(db, workspace_id)
    engine.audit(db, "member.saved", workspace_id=workspace_id, actor=actor, user=body.user, roles=body.roles)
    db.commit()
    return _out(m)


def _keep_admin(db: Session, ws_id: str) -> None:
    db.flush()
    if not any("admin" in r for r in db.scalars(select(WorkspaceMember.roles).where(WorkspaceMember.workspace_id == ws_id))):
        raise HTTPException(409, "Keep at least one administrator in the project.")


@router.delete("/{user}")
def remove_member(workspace_id: str, user: str, db: Session = Depends(get_db), actor: str = Depends(get_actor)):
    """Take somebody out of the project. What they approved stays recorded under their name."""
    if db.get(Workspace, workspace_id) is None:
        raise HTTPException(404, "Project not found.")
    require(db, workspace_id, actor, {"admin"}, "manage members")
    m = db.scalar(select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user == user))
    if m is None:
        raise HTTPException(404, "This person is not in the project.")
    db.delete(m)
    _keep_admin(db, workspace_id)
    engine.audit(db, "member.removed", workspace_id=workspace_id, actor=actor, user=user)
    db.commit()
    return {"removed": user}
