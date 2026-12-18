from __future__ import annotations

import httpx


class HttpClient:
    """Thin authenticated client shared by live integrations. Credentials never leave this object."""

    def __init__(self, base_url: str, auth: httpx.Auth | tuple[str, str] | None = None,
                 headers: dict[str, str] | None = None, timeout: float = 30):
        self.base_url = base_url.rstrip("/")
        self._auth = auth
        self._headers = {"Accept": "application/json", **(headers or {})}
        self._timeout = timeout

    async def get(self, path: str, params: dict | None = None) -> httpx.Response:
        async with httpx.AsyncClient(timeout=self._timeout, auth=self._auth, headers=self._headers,
                                     follow_redirects=True) as c:
            r = await c.get(f"{self.base_url}{path}", params=params)
            r.raise_for_status()
            return r

    async def get_bytes(self, path: str, max_bytes: int = 20 * 1024 * 1024) -> tuple[bytes, str]:
        """Download a binary, refusing anything larger than max_bytes. Returns (content, content type)."""
        async with httpx.AsyncClient(timeout=self._timeout, auth=self._auth, headers=self._headers,
                                     follow_redirects=True) as c:
            async with c.stream("GET", f"{self.base_url}{path}") as r:
                r.raise_for_status()
                buf = bytearray()
                async for chunk in r.aiter_bytes():
                    buf.extend(chunk)
                    if len(buf) > max_bytes:
                        raise ValueError(f"file is larger than {max_bytes // (1024 * 1024)} MB")
                return bytes(buf), r.headers.get("content-type", "application/octet-stream")

    async def query(self, path: str, json: dict) -> httpx.Response:
        """A read request that is sent as POST (GraphQL)."""
        return await self.send("POST", path, json)

    async def upload(self, path: str, name: str, content: bytes, mime: str) -> httpx.Response:
        """Attach a file, or replace the one with this name. A write request like `send`."""
        async with httpx.AsyncClient(timeout=self._timeout, auth=self._auth, headers={**self._headers, "X-Atlassian-Token": "nocheck"}) as c:
            r = await c.put(f"{self.base_url}{path}", files={"file": (name, content, mime)}, data={"minorEdit": "true"})
            r.raise_for_status()
            return r

    async def send(self, method: str, path: str, json: dict | None = None) -> httpx.Response:
        """Write request (POST/PATCH/PUT). Only write tools call this, and only after an approval gate."""
        async with httpx.AsyncClient(timeout=self._timeout, auth=self._auth, headers=self._headers,
                                     follow_redirects=True) as c:
            r = await c.request(method, f"{self.base_url}{path}", json=json)
            r.raise_for_status()
            return r
