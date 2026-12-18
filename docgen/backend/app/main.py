"""FastAPI entrypoint: `uvicorn app.main:app --reload` from the backend directory."""
from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from app.api import (added_models, auth, confluence, documents, features, gap, gap_actions, imports, integrations, library, llm, members, metrics, organisations, outputs, projects, public_site, publication, roles, runs,
                     site, sources, ui, ui_sign_in, workflow, workspaces, writing)
from app import langfuse, shutdown
from app.auth import guard
from app.config import env_changed, settings
from app.container import Container, build_container
from app.domain import public_site as domain_public_site
from app.pipeline import engine
from app.pipeline.ui_sign_in import SignIns
from app.scheduler import monitor_loop

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


class PublicFiles(StaticFiles):
    """The folder appears when the public site is written for the first time. Until then every address is simply not found."""

    async def check_config(self) -> None:
        return

    async def get_response(self, path: str, scope):
        if path == "." and not (Path(self.directory) / "index.html").exists():
            return HTMLResponse(domain_public_site.front_page([]))
        return await super().get_response(path, scope)


def create_app(container: Container | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        c = container or build_container(settings)
        app.state.container = c
        app.state.sign_ins = SignIns()
        shutdown.watch()
        with c.session_factory() as db:
            n = engine.recover_interrupted(db)
            db.commit()
        if n:
            logging.getLogger("docgen").warning("marked %d interrupted step(s) as failed", n)
        loops = [asyncio.create_task(monitor_loop(c)), asyncio.create_task(langfuse.loop(c))]
        yield
        for t in loops:
            t.cancel()
        await app.state.sign_ins.stop()
        await c.jobs.stop()
        c.workers.shutdown()

    s = container.settings if container else settings
    closed = {"docs_url": None, "redoc_url": None, "openapi_url": None} if s.auth_mode == "password" else {}
    app = FastAPI(title="Documentation Pipeline", version="1.0.0", lifespan=lifespan, dependencies=[Depends(guard)], **closed)
    app.add_middleware(CORSMiddleware, allow_origins=s.cors_origins, allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])
    for r in (workspaces.router, members.router, runs.router, workflow.router, imports.router, features.router,
              gap.router, gap_actions.router, ui.router, ui_sign_in.router, sources.router, outputs.router, documents.router, publication.router, llm.router,
              integrations.router, library.router, writing.router, projects.router, site.router, public_site.router, confluence.router, metrics.router, auth.router,
              organisations.router, organisations.platform, roles.organisation, roles.project, added_models.platform, added_models.organisation):
        app.include_router(r)

    @app.get("/api/health")
    def health():
        return {"ok": True, "env_changed": env_changed()}

    # Files that everybody may read: the public site as it was last written, and the program of the app itself
    app.mount("/public", PublicFiles(directory=domain_public_site.folder(s) / "current", html=True, check_dir=False), name="public")
    if s.frontend_dir:
        app.mount("/", StaticFiles(directory=s.frontend_dir, html=True), name="app")

    return app


app = create_app()
