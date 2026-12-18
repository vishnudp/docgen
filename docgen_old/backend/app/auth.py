"""Who is asking, and what they may reach.

AUTH_MODE=local (default): for one person on their own computer. The name comes from the X-User header ("Acting as"), which
anybody can set. It is not a protection.
AUTH_MODE=password: for a server that others can reach. Everybody signs in with an account; a project can only be opened by its
people, and what they may do there follows from their roles (app/roles.py).

`guard` runs before every request of the API, so a new endpoint is protected without doing anything.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from datetime import timedelta
from urllib.parse import urlsplit

from fastapi import HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Account, ImportBatch, MasterFeature, PipelineRun, SignIn, Workspace, utcnow
from app.roles import EDIT_ROLES, roles_of

COOKIE = "docgen_session"
OPEN = ("/api/health", "/api/auth/me", "/api/auth/login", "/api/auth/logout")
# What a reader needs: the documentation site of the project, with approved documents only (checked where they are read)
READER = {"/api/workspaces/{workspace_id}", "/api/projects/{ws_id}/site", "/api/projects/{ws_id}/site/search", "/api/runs/{run_id}/documents/{vid}",
          "/api/runs/{run_id}/documents/{vid}/download", "/api/runs/{run_id}/diagrams/{name}"}
ANYONE = {("GET", "/api/workspaces"), ("GET", "/api/projects/overview"), ("GET", "/api/stages"), ("GET", "/api/roles"), ("POST", "/api/auth/password")}
MIN_PASSWORD = 10
TRIES, TRIES_S = 5, 600
_failed: dict[str, list[float]] = {}


# ------------------------------------------------------------------ passwords and sessions

def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1)
    return f"scrypt${salt.hex()}${key.hex()}"


def password_ok(password: str, stored: str) -> bool:
    salt = bytes.fromhex(stored.split("$")[1])
    return hmac.compare_digest(hash_password(password, salt), stored)


_NOBODY = hash_password(secrets.token_hex(16))     # an unknown name takes as long as a wrong password


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def sign_in(db: Session, user: str, password: str, hours: int) -> str:
    """A new session, or 401. After several wrong passwords for a name it has to wait."""
    now = time.monotonic()
    recent = _failed[user] = [t for t in _failed.get(user, []) if now - t < TRIES_S]
    if len(recent) >= TRIES:
        raise HTTPException(429, "Too many wrong passwords. Try again in 10 minutes.")
    a = db.get(Account, user)
    if not password_ok(password, a.password_hash if a else _NOBODY) or a is None or not a.active:
        recent.append(now)
        raise HTTPException(401, "The user name or the password is not right.")
    _failed.pop(user, None)
    db.execute(delete(SignIn).where(SignIn.expires_at < utcnow()))
    token = secrets.token_urlsafe(32)
    db.add(SignIn(token_hash=_digest(token), user=user, expires_at=utcnow() + timedelta(hours=hours)))
    return token


def sign_out(db: Session, token: str | None = None, user: str | None = None, keep: str | None = None) -> None:
    q = delete(SignIn)
    if user:
        q = q.where(SignIn.user == user)
        if keep:
            q = q.where(SignIn.token_hash != _digest(keep))
    else:
        q = q.where(SignIn.token_hash == _digest(token or ""))
    db.execute(q)


def account_of(db: Session, token: str | None) -> Account | None:
    s = db.get(SignIn, _digest(token)) if token else None
    a = db.get(Account, s.user) if s and s.expires_at > utcnow() else None
    return a if a and a.active else None


# ------------------------------------------------------------------ the check before every request

def project_of(db: Session, request: Request) -> str | None:
    """The project a request is about, from its address."""
    p = {**request.query_params, **request.path_params}
    if ws := p.get("ws_id") or p.get("workspace_id") or p.get("project_id"):
        return ws
    for key, model in (("run_id", PipelineRun), ("mid", MasterFeature), ("feature_id", MasterFeature), ("batch_id", ImportBatch)):
        if p.get(key):
            row = db.get(model, p[key])
            return row.workspace_id if row else None
    return None


def _same_site(request: Request, allowed: list[str]) -> bool:
    origin = request.headers.get("origin")
    return not origin or origin in allowed or urlsplit(origin).netloc == request.headers.get("host")


def guard(request: Request) -> None:
    c = request.app.state.container
    path = getattr(request.scope.get("route"), "path", request.url.path)
    local = c.settings.auth_mode == "local"
    request.state.user, request.state.reader = None, False
    request.state.projects = None      # None: all. Else the projects this person may open, and work in
    with c.session_factory() as db:
        if local:
            user = (request.headers.get("x-user") or "local-user").strip()[:120] or "local-user"
        else:
            if request.method not in ("GET", "HEAD") and not _same_site(request, c.settings.cors_origins):
                raise HTTPException(403, "This request comes from another site.")
            a = account_of(db, request.cookies.get(COOKIE))
            if a is None:
                if path in OPEN:
                    return
                raise HTTPException(401, "Sign in first.")
            user = a.user
        request.state.user = user
        if path in OPEN:
            return
        ws_id = project_of(db, request)
        ws = db.get(Workspace, ws_id) if ws_id else None
        if not local and not a.is_admin:
            mine = {w: roles_of(db, w, user) for w in db.scalars(select(Workspace.id))}
            request.state.projects = ({w for w, r in mine.items() if r}, {w for w, r in mine.items() if set(r) & EDIT_ROLES})
        if ws is not None:
            roles = roles_of(db, ws.id, user)
            db.commit()      # projects from before roles existed get their first member on the way
            if not roles and not local:
                raise HTTPException(404, "Project not found.")
            if roles and not set(roles) & EDIT_ROLES:
                request.state.reader = True
                if not local and (request.method != "GET" or path not in READER):
                    raise HTTPException(403, "Your role in this project is Reader: you can read its approved documents in the docs site.")
        elif request.state.projects is not None and not request.state.projects[1] and (request.method, path) not in ANYONE:
            raise HTTPException(403, "You can read approved documents in the docs site. For anything else, ask an administrator for a role in the project.")


def visible(request: Request) -> set[str] | None:
    """The projects this person may open. None: all."""
    return request.state.projects[0] if request.state.projects is not None else None


def workable(request: Request) -> set[str] | None:
    """The projects whose drafts and steps this person may see. None: all."""
    return request.state.projects[1] if request.state.projects is not None else None


def is_reader(request: Request) -> bool:
    return request.state.reader
