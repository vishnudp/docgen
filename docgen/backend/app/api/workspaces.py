from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.llm import known_route
from app.auth import visible
from app.api.deps import get_actor, get_container, get_db
from app.api.schemas import ReleasesIn, WorkspaceCreate, WorkspaceOut
from app.container import Container
from app.domain import master
from app.models import PipelineRun, Workspace, WorkspaceMember
from app.pipeline.stages import ROLES
from app.pipeline import engine
from app.roles import require
from app.tenancy import room_for

router = APIRouter(prefix="/api/workspaces", tags=["workspaces"])


def _out(db: Session, ws: Workspace) -> WorkspaceOut:
    # documents created without Jira run beside the pipeline and do not take its place
    run_id = db.scalar(select(PipelineRun.id).where(PipelineRun.workspace_id == ws.id, PipelineRun.quick.is_(None))
                       .order_by(PipelineRun.created_at.desc()).limit(1))
    return WorkspaceOut.model_validate(ws).model_copy(update={"latest_run_id": run_id})


def _check(body: WorkspaceCreate, db: Session, c: Container, ws_id: str | None = None) -> None:
    if db.scalar(select(Workspace.id).where(Workspace.tenant_id == c.tenant_id, Workspace.name == body.name, Workspace.id != (ws_id or ""))):
        raise HTTPException(409, f"A project named '{body.name}' already exists. Choose another name.")
    for route, alias in body.llm_policy.route_overrides.items():
        if route not in c.router.config.routes and not known_route(route):
            raise HTTPException(422, f"Unknown route '{route}' in route_overrides.")
        if alias not in c.router.config.models:
            raise HTTPException(422, f"Unknown model alias '{alias}' in route_overrides.")


@router.post("", response_model=WorkspaceOut, status_code=201)
def create_workspace(body: WorkspaceCreate, request: Request, db: Session = Depends(get_db), c: Container = Depends(get_container),
                     actor: str = Depends(get_actor)):
    if not request.state.tenant_admin:
        raise HTTPException(403, "Only an administrator of your organisation can create projects.")
    if why := room_for(db, request.state.tenant_id, "projects"):
        raise HTTPException(409, why)
    _check(body, db, c)
    ws = Workspace(**body.model_dump(exclude={"llm_policy"}), llm_policy=body.llm_policy.model_dump(),
                   created_by=actor, tenant_id=request.state.tenant_id)
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user=actor, display_name=actor,
                           roles=[r for r in ROLES if r != "read_only"]))
    engine.audit(db, "workspace.created", workspace_id=ws.id, actor=ws.created_by, name=ws.name,
                 releases=ws.releases, integrations=ws.enabled_integrations, llm_policy=ws.llm_policy)
    engine.create_run(db, ws.id)
    master.seed(db, ws.id)
    db.commit()
    return _out(db, ws)


@router.get("", response_model=list[WorkspaceOut])
def list_workspaces(request: Request, db: Session = Depends(get_db)):
    mine = visible(request)
    return [_out(db, w) for w in db.scalars(select(Workspace).order_by(Workspace.created_at.desc())).all() if w.id in mine]


@router.get("/{workspace_id}", response_model=WorkspaceOut)
def get_workspace(workspace_id: str, db: Session = Depends(get_db)):
    ws = db.get(Workspace, workspace_id)
    if ws is None:
        raise HTTPException(404, "Project not found.")
    return _out(db, ws)


@router.put("/{workspace_id}/releases", response_model=WorkspaceOut)
def set_releases(workspace_id: str, body: ReleasesIn, db: Session = Depends(get_db), actor: str = Depends(get_actor)):
    """Change the quarters in scope, for example when a new quarter starts. Imports already made are not touched."""
    ws = db.get(Workspace, workspace_id)
    if ws is None:
        raise HTTPException(404, "Project not found.")
    require(db, workspace_id, actor, "settings", "change the releases in scope")
    before, ws.releases = ws.releases, body.releases
    engine.audit(db, "workspace.releases", workspace_id=ws.id, actor=actor, before=before, after=ws.releases)
    db.commit()
    return _out(db, ws)


@router.put("/{workspace_id}", response_model=WorkspaceOut)
def update_workspace(workspace_id: str, body: WorkspaceCreate, db: Session = Depends(get_db), c: Container = Depends(get_container),
                     actor: str = Depends(get_actor)):
    """Change what was entered when the project was created. Used from the next step on; finished steps are not touched."""
    ws = db.get(Workspace, workspace_id)
    if ws is None:
        raise HTTPException(404, "Project not found.")
    require(db, workspace_id, actor, "settings", "change the project")
    _check(body, db, c, workspace_id)
    new = body.model_dump()
    changed = [k for k, v in new.items() if getattr(ws, k) != v]
    for k in changed:
        setattr(ws, k, new[k])
    if changed:
        engine.audit(db, "workspace.updated", workspace_id=ws.id, actor=actor, changed=changed)
    db.commit()
    return _out(db, ws)
