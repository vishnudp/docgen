"""The public documentation site as plain files.

The public site is not this app with fewer buttons. It is a folder of files that any web server can show: the reading part of
the docs site, and a copy of the documents that a project released. It has no database, no login and no way back into this app,
so nothing else can leak from it. It changes only when a person presses "Update the public site".

    public_site/current -> releases/<time>     the newest one; the link is changed in one go
        index.html                             leads to the only project, or names nothing when there are several
        <address>/                             one project, complete in itself: it can be shown under its own domain
            index.html, assets/                from `npm run build:docs`
            data/site.json, search.json, docs/<id>.json, diagrams/*.svg

Each project has its own address, which is set in its settings. Its pages do not say that other projects exist.

Only approved versions of the chosen document types are copied. What is meant for the team is taken out of the text: the list of
sources, the note on how it was generated, Jira facts and columns, the gap analysis, open questions, and links to Jira, Confluence, GitHub and unpublished pages.
"""
from __future__ import annotations

import hashlib
import json
import os
import posixpath
import re
import shutil
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain.docbuild import UNKNOWN_TEXT
from app.domain.storage import run_dir
from app.models import DocumentVersion

DEFAULT = ["overview", "user_manual"]
NEVER = {"key_links"}                       # only links into the team's own tools
TEAM_SECTIONS = {"facts", "inventory", "trace", "documents", "questions", "decisions", "ui-gap"}      # keys in docspecs, of sections built from data
TEAM_WRITTEN = {"related", "gaps", "observations"}         # and of sections that were written: about Jira issues and open work
TEAM_HEADINGS = {"open questions", "sources"}
_lock = threading.Lock()


class NotBuilt(RuntimeError):
    pass


@dataclass
class Bundle:
    site: dict
    docs: dict[str, str] = field(default_factory=dict)          # id -> markdown
    diagrams: dict[str, Path] = field(default_factory=dict)     # file name -> source
    search: list[dict] = field(default_factory=list)

    @property
    def fingerprint(self) -> str:
        return hashlib.sha256(json.dumps([self.site, self.docs, sorted(self.diagrams)], sort_keys=True, default=str).encode()).hexdigest()

    @property
    def pages(self) -> int:
        return len(self.docs)


# ------------------------------------------------------------------ the text of a public page

def clean(md: str, content: dict, path: str, public_paths: set[str], hosts: set[str]) -> str:
    note = content.get("provenance")
    md = "\n".join(ln for ln in md.splitlines() if not re.match(r"^\[\^\d+\]:", ln) and not (note and ln.strip() == f"_{note}_")
                   and not re.match(r"^_(Generated from approved|Written with Rovo)\b.*_$", ln.strip()))
    md = without_team_columns(re.sub(r"\[\^\d+\]", "", md))

    def link(m: re.Match) -> str:
        text, target = m.group(1), m.group(2).split(" ")[0].strip("<>")
        if target.startswith("#") or re.match(r"mailto:", target):
            return m.group(0)
        if re.match(r"[a-z][a-z0-9+.-]*:", target, re.I):
            return text if urlsplit(target).hostname in hosts else m.group(0)
        to = posixpath.normpath(posixpath.join(posixpath.dirname(path), target.split("#")[0]))
        return m.group(0) if to in public_paths else text
    md = re.sub(r"(?<!!)\[((?:[^\[\]]|\\\[|\\\])*)\]\(([^()\s]*(?:\([^()]*\)[^()\s]*)*(?: \"[^\"]*\")?)\)", link, md)
    md = re.sub(r"<?https?://([^\s/<>)\]|:]+)[^\s<>)\]|]*>?", lambda m: "(internal link)" if m.group(1).lower() in hosts else m.group(0), md)

    titles = {s["title"].casefold() for s in content.get("sections", []) if s.get("key") in (TEAM_WRITTEN if s.get("llm") else TEAM_SECTIONS)} | TEAM_HEADINGS
    out = []
    for part in re.split(r"(?m)^(?=## )", md):
        head, _, body = part.partition("\n")
        if not head.startswith("## "):
            out.append(part)
            continue
        body = "\n".join(ln for ln in body.splitlines() if ln.strip().lstrip("-* ").strip() != UNKNOWN_TEXT)
        if head[3:].strip().casefold() not in titles and body.strip(" \n-"):
            out.append(f"{head}\n{body.rstrip()}\n\n")
    return re.sub(r"\n{3,}", "\n\n", "".join(out)).strip() + "\n"


_TEAM_COLUMN = re.compile(r"(?:sources|jira (?:issue|key)s?|epic or story)", re.I)


def _cells(line: str) -> list[str]:
    return [x.strip() for x in re.split(r"(?<!\\)\|", line.strip().removeprefix("|").removesuffix("|"))]


def without_team_columns(md: str) -> str:
    """Tables without the columns that only name Jira issues or sources."""
    out, drop, code = [], set(), False
    lines = md.splitlines()
    for i, ln in enumerate(lines):
        code ^= ln.startswith("```")
        if code or not ln.startswith("|"):
            drop = set()
            out.append(ln)
            continue
        if i == 0 or not lines[i - 1].startswith("|"):
            head = _cells(ln)
            drop = {n for n, h in enumerate(head) if _TEAM_COLUMN.fullmatch(h)}
            if len(drop) == len(head):
                drop = set()
        out.append("| " + " | ".join(x for n, x in enumerate(_cells(ln)) if n not in drop) + " |" if drop else ln)
    return "\n".join(out)


def internal_hosts(s: Settings) -> set[str]:
    hosts = {h for u in (s.jira_base_url, s.confluence_base_url) if u and (h := urlsplit(u).hostname)}
    return hosts | {"github.com", "raw.githubusercontent.com", "localhost", "127.0.0.1"}


# ------------------------------------------------------------------ what is on it

def build(db: Session, site: dict, keys: list[str], s: Settings) -> Bundle:
    """`site`: the docs site of the project with approved documents (app/api/site.py)."""
    from app.api.site import sections_of
    keys = set(keys) - NEVER
    feats = [{**f, "jira_key": None, "summary": f["summary"] if "overview" in keys else None, "documents": [dict(d) for d in f["documents"] if d["key"] in keys]}
             for f in site["features"]]
    feats = [f for f in feats if f["documents"]]
    for f in feats:
        f["updated_at"] = max(d["updated_at"] for d in f["documents"])
    parents = {f["id"]: f for f in [*site["features"], *site["empty"]]}
    above, shown = {}, {f["id"] for f in feats}
    for f in feats:       # a parent without public documents is a heading
        at = f.get("parent_id")
        while at in parents and at not in above:
            p = parents[at]
            if at not in shown:
                above[at] = {k: p.get(k) for k in ("id", "name", "category", "parent_id", "place")}
            at = p.get("parent_id")
    paths = {d["path"] for f in feats for d in f["documents"] if d["path"]}
    hosts = internal_hosts(s)
    b = Bundle(site={})
    rows = {v.id: v for v in db.scalars(select(DocumentVersion).where(DocumentVersion.id.in_([d["id"] for f in feats for d in f["documents"]])))}
    for f in feats:
        for d in f["documents"]:
            v = rows[d["id"]]
            md = clean(v.markdown, v.content or {}, d["path"] or "", paths, hosts)
            for g in v.diagrams or []:
                if g.get("svg") and f"diagrams/{g['svg']}" in md and (src := run_dir(v.run_id, "diagrams") / g["svg"]).exists():
                    name = f"{v.run_id[:8]}-{g['svg']}"
                    md = md.replace(f"](diagrams/{g['svg']})", f"](diagrams/{name})")
                    b.diagrams[name] = src
            d["run_id"], d["status"] = "", "approved"
            b.docs[d["id"]] = md
            b.search += [{"feature_id": f["id"], "key": d["key"], "heading": h, "text": t} for h, t in sections_of(md)]
    b.site = {"project": site["project"], "features": feats, "empty": list(above.values()),
              "totals": {"features": sum(f["category"] == "product" for f in feats), "topics": sum(f["category"] != "product" for f in feats),
                         "documents": len(b.docs), "diagrams": sum(d["diagrams"] for f in feats for d in f["documents"])}}
    return b


# ------------------------------------------------------------------ files

def folder(s: Settings) -> Path:
    return Path(s.public_site_dir).resolve()


def frontend(s: Settings) -> Path | None:
    p = Path(s.public_frontend_dir).resolve()
    return p if (p / "docs.html").exists() else None


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60].strip("-") or "docs"


def _place(root: Path, ws_id: str) -> Path | None:
    """The folder of a project in a release."""
    for p in root.glob("*/data/published.json"):
        if json.loads(p.read_text(encoding="utf-8")).get("project") == ws_id:
            return p.parent.parent
    return None


def published(s: Settings, ws_id: str) -> dict | None:
    p = _place(folder(s) / "current", ws_id)
    return {**json.loads((p / "data" / "published.json").read_text(encoding="utf-8")), "address": p.name} if p else None


def _json(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(data, ensure_ascii=False, default=lambda x: x.isoformat()), encoding="utf-8")


def remove(s: Settings, ws_id: str) -> None:
    """The project was deleted: it leaves the public site, even when the reading part cannot be built again now."""
    write(s, ws_id, None)


_PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">{head}<title>Documentation</title>
<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:15vh auto;padding:0 1rem"><h1>Documentation</h1><p>{text}</p>"""


def front_page(addresses: list[str]) -> str:
    """Above the projects. It never lists them."""
    if len(addresses) == 1:
        return _PAGE.format(head=f'<meta http-equiv="refresh" content="0; url={addresses[0]}/">', text=f'<a href="{addresses[0]}/">Open the documentation</a>')
    return _PAGE.format(head="", text="Each project has its own address. Please use the link you were given." if addresses else "No documents have been released yet.")


def write(s: Settings, ws_id: str, b: Bundle | None, address: str = "") -> None:
    """Replace one project in the public site. None: take it off. Readers see the old site or the new one, never half of each."""
    root, web = folder(s), frontend(s)
    now = root / "current"
    if b is None and _place(now, ws_id) is None:
        return
    if web is None and b is not None:
        raise NotBuilt("The reading part of the public site is not built yet. Run `npm run build:docs` in the frontend folder once.")
    with _lock:
        stamp = datetime.now(timezone.utc)
        new = root / "releases" / stamp.strftime("%Y%m%d-%H%M%S-%f")
        new.mkdir(parents=True)

        def program(to: Path) -> None:
            shutil.copytree(web, to)
            (to / "docs.html").rename(to / "index.html")
        mine = _place(now, ws_id)
        for p in now.glob("*/data/published.json"):      # the other projects stay as they were released
            old = p.parent.parent
            if mine and old.name == mine.name:
                continue
            if web is None:
                shutil.copytree(old, new / old.name)
            else:
                program(new / old.name)
                shutil.copytree(old / "data", new / old.name / "data")
        if b:
            program(new / address)
            data = new / address / "data"
            _json(data / "site.json", b.site)
            _json(data / "search.json", b.search)
            _json(data / "published.json", {"at": stamp, "fingerprint": b.fingerprint, "project": ws_id})
            for vid, md in b.docs.items():
                _json(data / "docs" / f"{vid}.json", {"markdown": md})
            (data / "diagrams").mkdir(exist_ok=True)
            for name, src in b.diagrams.items():
                shutil.copyfile(src, data / "diagrams" / name)
        (new / "index.html").write_text(front_page(sorted(p.parent.parent.name for p in new.glob("*/data/published.json"))), encoding="utf-8")
        link = root / f".next-{new.name}"
        link.symlink_to(Path("releases") / new.name)
        os.replace(link, now)
        for old in sorted((root / "releases").iterdir())[:-2]:
            shutil.rmtree(old, ignore_errors=True)
