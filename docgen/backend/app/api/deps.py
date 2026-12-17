from collections.abc import Iterator

from fastapi import Request
from sqlalchemy.orm import Session

from app.container import Container


def get_container(request: Request) -> Container:
    return request.app.state.container


def get_db(request: Request) -> Iterator[Session]:
    db = request.app.state.container.session_factory()
    try:
        yield db
    finally:
        db.close()


def get_actor(request: Request) -> str:
    """The person who asks, as found by app/auth.py."""
    return request.state.user
