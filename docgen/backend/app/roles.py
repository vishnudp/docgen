"""Roles in a project, and what each may do. Members are created with the project; the creator gets every role.

Who a person is comes from app/auth.py. An administrator of the installation has every role in every project."""
from __future__ import annotations

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Account, PipelineRun, Workspace, WorkspaceMember
from app.pipeline.stages import ROLES, STAGE_BY_NO

EDIT_ROLES = {"admin", "documentation_lead", "technical_reviewer", "product_reviewer"}

ROLE_TITLES = {"admin": "Administrator", "documentation_lead": "Documentation lead", "technical_reviewer": "Technical reviewer",
               "product_reviewer": "Product reviewer", "read_only": "Reader"}
_LEADS = {"admin", "documentation_lead"}
_CAN = [   # the same sets that the endpoints check
    ("Read approved documents in the docs site", set(ROLES)),
    ("See drafts and steps, choose sources and documents, run steps, write documents again", EDIT_ROLES),
    ("Approve the sources (step 7)", set(STAGE_BY_NO[7].gate_roles)),
    ("Approve the requirements (step 10)", set(STAGE_BY_NO[10].gate_roles)),
    ("Approve the architecture and APIs (step 12)", set(STAGE_BY_NO[12].gate_roles)),
    ("Approve documents (step 15)", set(STAGE_BY_NO[15].gate_roles)),
    ("Publish to GitHub (step 17)", set(STAGE_BY_NO[17].gate_roles)),
    ("Change settings, models and the master prompt, delete documents, choose the versions of the docs site, update the public site, allow Confluence and write documents to it", _LEADS),
    ("Add people, delete the project", {"admin"}),
]
ROLE_INFO = {"roles": [{"role": r, "title": ROLE_TITLES[r]} for r in ROLES], "can": [{"what": w, "roles": [r for r in ROLES if r in s]} for w, s in _CAN]}


def ensure_members(db: Session, ws: Workspace) -> None:
    """Workspaces created before roles existed get their creator as admin."""
    if db.scalar(select(WorkspaceMember.id).where(WorkspaceMember.workspace_id == ws.id).limit(1)) is None:
        db.add(WorkspaceMember(workspace_id=ws.id, user=ws.created_by, display_name=ws.created_by,
                               roles=[r for r in ROLES if r != "read_only"]))
        db.flush()


def roles_of(db: Session, workspace_id: str, user: str) -> list[str]:
    ws = db.get(Workspace, workspace_id)
    if ws is None:
        return []
    ensure_members(db, ws)
    a = db.get(Account, user)
    if a and a.is_admin and a.active:
        return [r for r in ROLES if r != "read_only"]
    m = db.scalar(select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id,
                                                WorkspaceMember.user == user))
    return list(m.roles) if m else []


def require(db: Session, run_or_ws_id: str, user: str, allowed: set[str] | list[str], action: str) -> list[str]:
    run = db.get(PipelineRun, run_or_ws_id)
    ws_id = run.workspace_id if run else run_or_ws_id
    roles = roles_of(db, ws_id, user)
    if not set(roles) & set(allowed):
        have = ", ".join(roles) or "no role in this project"
        need = " or ".join(sorted(r.replace("_", " ") for r in allowed))
        raise HTTPException(403, f"{user} ({have}) cannot {action}. This needs {need}.")
    return roles
