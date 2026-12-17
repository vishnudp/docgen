"""In-process background job runner with idempotent submission.

Swap for Celery/RQ/Arq when you run several API replicas; the engine already persists every transition,
so the job runner only needs to call execute_stage().
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable

from app.pipeline.turns import Turns

log = logging.getLogger("docgen.jobs")


class JobManager:
    def __init__(self) -> None:
        self._tasks: dict[str, asyncio.Task] = {}
        self.turns: dict[bool, Turns] = {}     # for GAP analysis, by "the model runs on this computer"
        self.turns_lock = asyncio.Lock()

    def is_running(self, key: str) -> bool:
        t = self._tasks.get(key)
        return t is not None and not t.done()

    def busy(self, run_ids: list[str]) -> bool:
        """Any work going on for these runs (keys start with the run id)."""
        return any(key.split(":")[0] in run_ids and not t.done() for key, t in self._tasks.items())

    def submit(self, key: str, factory: Callable[[], Awaitable[None]]) -> bool:
        if self.is_running(key):
            return False
        task = asyncio.create_task(factory(), name=key)
        task.add_done_callback(lambda t: self._done(key, t))
        self._tasks[key] = task
        return True

    async def cancel(self, key: str) -> bool:
        if not self.is_running(key):
            return False
        t = self._tasks[key]
        t.cancel()
        await asyncio.wait([t], timeout=5)
        return True

    def _done(self, key: str, task: asyncio.Task) -> None:
        if not task.cancelled() and task.exception():
            log.error("job %s crashed: %s", key, task.exception())

    async def stop(self, grace: float = 3) -> None:
        """Server stop or reload: let short work end, then cancel the rest. A step can otherwise hold the server up for
        hours. The next start marks it as interrupted, and it can be run again."""
        pending = [t for t in self._tasks.values() if not t.done()]
        if not pending:
            return
        _, late = await asyncio.wait(pending, timeout=grace)
        for t in late:
            log.warning("job %s is cancelled because the server stops", t.get_name())
            t.cancel()
        if late:
            await asyncio.wait(late, timeout=grace)
