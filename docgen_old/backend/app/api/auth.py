"""Signing in, accounts, and what every role may do."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import auth
from app.api.deps import get_actor, get_container, get_db
from app.container import Container
from app.models import Account, Workspace
from app.pipeline import engine
from app.roles import ROLE_INFO, roles_of

router = APIRouter(prefix="/api", tags=["people and sign-in"])
NAME = r"^[A-Za-z0-9._@-]+$"


@router.get("/auth/me")
def me(request: Request, db: Session = Depends(get_db), c: Container = Depends(get_container)):
    """Who is signed in, and their roles in every project. `user` null: nobody yet."""
    mode, user = c.settings.auth_mode, request.state.user
    if mode == "local":
        return {"mode": mode, "user": user, "display_name": user, "is_admin": True, "roles": {w: roles_of(db, w, user) for w in db.scalars(select(Workspace.id))}}
    a = db.get(Account, user) if user else None
    if a is None:
        return {"mode": mode, "user": None, "display_name": None, "is_admin": False, "roles": {},
                "no_accounts": not db.scalar(select(func.count()).select_from(Account))}
    return {"mode": mode, "user": a.user, "display_name": a.display_name, "is_admin": a.is_admin,
            "roles": {w: r for w in db.scalars(select(Workspace.id)) if (r := roles_of(db, w, a.user))}}


class SignInIn(BaseModel):
    user: str = Field(max_length=120)
    password: str = Field(max_length=200)


@router.post("/auth/login")
def login(body: SignInIn, response: Response, db: Session = Depends(get_db), c: Container = Depends(get_container)):
    s = c.settings
    if s.auth_mode != "password":
        raise HTTPException(409, "This installation has no sign-in.")
    token = auth.sign_in(db, body.user.strip().lower(), body.password, s.session_hours)
    db.commit()
    response.set_cookie(auth.COOKIE, token, max_age=s.session_hours * 3600, httponly=True, samesite="lax", secure=s.cookie_secure, path="/")
    return {"ok": True}


@router.post("/auth/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    auth.sign_out(db, token=request.cookies.get(auth.COOKIE))
    db.commit()
    response.delete_cookie(auth.COOKIE, path="/")
    return {"ok": True}


class PasswordIn(BaseModel):
    old: str = Field(max_length=200)
    new: str = Field(min_length=auth.MIN_PASSWORD, max_length=200)


@router.post("/auth/password")
def change_password(body: PasswordIn, request: Request, db: Session = Depends(get_db), actor: str = Depends(get_actor)):
    a = db.get(Account, actor)
    if a is None or not auth.password_ok(body.old, a.password_hash):
        raise HTTPException(422, "The present password is not right.")
    a.password_hash = auth.hash_password(body.new)
    auth.sign_out(db, user=actor, keep=request.cookies.get(auth.COOKIE))      # everywhere else
    engine.audit(db, "account.password", actor=actor, user=actor)
    db.commit()
    return {"ok": True}


@router.get("/roles")
def roles():
    return {"roles": ROLE_INFO}


# ------------------------------------------------------------------ accounts

def _admin(request: Request, db: Session, c: Container) -> str:
    a = db.get(Account, request.state.user) if c.settings.auth_mode == "password" else None
    if a is None or not a.is_admin:
        raise HTTPException(403 if c.settings.auth_mode == "password" else 409,
                            "Only an administrator of this installation can manage accounts." if c.settings.auth_mode == "password"
                            else "Accounts are used when AUTH_MODE=password is set in backend/.env.")
    return a.user


def _out(a: Account) -> dict:
    return {k: getattr(a, k) for k in ("user", "display_name", "is_admin", "active", "created_at")}


@router.get("/accounts")
def accounts(request: Request, db: Session = Depends(get_db), c: Container = Depends(get_container)):
    _admin(request, db, c)
    return {"accounts": [_out(a) for a in db.scalars(select(Account).order_by(Account.user))]}


class AccountIn(BaseModel):
    user: str = Field(min_length=2, max_length=120, pattern=NAME)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=auth.MIN_PASSWORD, max_length=200)
    is_admin: bool = False


def create(db: Session, user: str, display_name: str, password: str, is_admin: bool, actor: str) -> Account:
    user = user.lower()
    if db.get(Account, user):
        raise HTTPException(409, f"There is an account '{user}' already.")
    a = Account(user=user, display_name=display_name, password_hash=auth.hash_password(password), is_admin=is_admin, active=True)
    db.add(a)
    engine.audit(db, "account.created", actor=actor, user=user, is_admin=is_admin)
    db.commit()
    return a


@router.post("/accounts", status_code=201)
def add_account(body: AccountIn, request: Request, db: Session = Depends(get_db), c: Container = Depends(get_container)):
    return _out(create(db, body.user, body.display_name, body.password, body.is_admin, _admin(request, db, c)))


class AccountPatch(BaseModel):
    password: str | None = Field(default=None, min_length=auth.MIN_PASSWORD, max_length=200)
    active: bool | None = None
    is_admin: bool | None = None


@router.patch("/accounts/{user}")
def change_account(user: str, body: AccountPatch, request: Request, db: Session = Depends(get_db), c: Container = Depends(get_container)):
    actor = _admin(request, db, c)
    a = db.get(Account, user)
    if a is None:
        raise HTTPException(404, "Account not found.")
    if body.active is not None:
        a.active = body.active
    if body.is_admin is not None:
        a.is_admin = body.is_admin
    db.flush()
    if not db.scalar(select(func.count()).select_from(Account).where(Account.is_admin.is_(True), Account.active.is_(True))):
        raise HTTPException(409, "Keep at least one active administrator.")
    if body.password:
        a.password_hash = auth.hash_password(body.password)
    if body.password or not a.active:
        auth.sign_out(db, user=user)
    engine.audit(db, "account.changed", actor=actor, user=user, changed=[k for k, v in body.model_dump().items() if v is not None])
    db.commit()
    return _out(a)
