from __future__ import annotations

import base64

from app.domain.links import document_links, long_text
from app.tools.base import HealthResult, Integration, Tool, ToolResult, ToolSpec
from app.tools.http import HttpClient

ISSUE_FIELDS = "summary,status,issuetype,parent,issuelinks,fixVersions,labels,updated,description,attachment"
KEY = {"type": "string", "pattern": "^[A-Z][A-Z0-9]+-\\d+$"}


def obj(required: list[str], **props) -> dict:
    return {"type": "object", "additionalProperties": False, "required": required, "properties": props}


class JiraIntegration(Integration):
    """Jira Cloud REST v3 (read-only)."""

    name = "jira"

    def __init__(self, base_url: str, email: str, token: str):
        self.base_url = base_url.rstrip("/")
        self.http = HttpClient(self.base_url, auth=(email, token))
        self._extra: list[dict] | None = None

    async def health(self) -> HealthResult:
        r = await self.http.get("/rest/api/3/myself")
        who = r.json().get("displayName", "authenticated user")
        return HealthResult(integration=self.name, ok=True, mode="live", detail=f"connected as {who}",
                            checked_scopes=["read:jira-work"])

    async def extra_fields(self) -> list[dict]:
        """The site's own link fields (for example "Business Requirements Document") and long text fields."""
        if self._extra is None:
            try:
                rows = (await self.http.get("/rest/api/3/field")).json()
            except Exception:
                return []   # the issue is still useful without them; tried again on the next call
            self._extra = [{"id": f["id"], "name": f["name"], "kind": kind} for f in rows
                           for kind in ("url", "textarea")
                           if ((f.get("schema") or {}).get("custom") or "").endswith(f":{kind}")]
        return self._extra

    @staticmethod
    def _with_documents(issue: dict, extra: list[dict]) -> dict:
        """Adds document_links and long_text, and drops the raw fields they were made from."""
        issue["document_links"], issue["long_text"] = document_links(issue, extra), long_text(issue, extra)
        for k in ["comment", *(x["id"] for x in extra)]:
            issue.get("fields", {}).pop(k, None)
        return issue

    async def get_issue(self, key: str) -> ToolResult:
        extra = await self.extra_fields()
        fields = ",".join([ISSUE_FIELDS, "comment", *(x["id"] for x in extra)])
        r = await self.http.get(f"/rest/api/3/issue/{key}", params={"fields": fields})
        return ToolResult(ok=True, data=self._with_documents(r.json(), extra), source_ref=f"JIRA:{key}")

    async def search(self, jql: str, max_results: int = 50, page_token: str | None = None,
                     fields: str = ISSUE_FIELDS, documents: bool = False) -> ToolResult:
        extra = await self.extra_fields() if documents else []
        if documents:
            fields = ",".join([fields, "comment", *(x["id"] for x in extra)])
        params = {"jql": jql, "maxResults": max_results, "fields": fields}
        if page_token:
            params["nextPageToken"] = page_token
        r = await self.http.get("/rest/api/3/search/jql", params=params)
        data = r.json()
        if documents:
            data["issues"] = [self._with_documents(i, extra) for i in data.get("issues", [])]
        # under a neutral name: secret redaction blanks every value whose key contains "token"
        data["next_page"] = data.pop("nextPageToken", None)
        return ToolResult(ok=True, data=data, source_ref=f"JIRA-JQL:{jql}")

    async def get_remote_links(self, key: str) -> ToolResult:
        r = await self.http.get(f"/rest/api/3/issue/{key}/remotelink")
        return ToolResult(ok=True, data={"links": r.json()}, source_ref=f"JIRA:{key}/remotelink")

    async def download_attachment(self, attachment_id: str) -> ToolResult:
        content, mime = await self.http.get_bytes(f"/rest/api/3/attachment/content/{attachment_id}")
        return ToolResult(ok=True, source_ref=f"JIRA-ATTACHMENT:{attachment_id}",
                          data={"mime": mime, "size": len(content), "base64": base64.b64encode(content).decode()})

    def tools(self) -> list[Tool]:
        return [
            Tool(ToolSpec(name="jira.get_issue", integration=self.name,
                          description="Fetch one Jira issue by key, including links, parent, fix versions, attachments.",
                          input_schema=obj(["key"], key=KEY)), self.get_issue),
            Tool(ToolSpec(name="jira.search", integration=self.name, description="Search Jira issues with JQL. Read-only.",
                          input_schema=obj(["jql"], jql={"type": "string", "minLength": 3},
                                           max_results={"type": "integer", "minimum": 1, "maximum": 100},
                                           page_token={"type": "string"}, fields={"type": "string"}, documents={"type": "boolean"})), self.search),
            Tool(ToolSpec(name="jira.get_remote_links", integration=self.name,
                          description="Links from a Jira issue to other systems, such as Confluence pages.",
                          input_schema=obj(["key"], key=KEY)), self.get_remote_links),
            Tool(ToolSpec(name="jira.download_attachment", integration=self.name,
                          description="Download a Jira attachment (max 20 MB) as base64.",
                          input_schema=obj(["attachment_id"], attachment_id={"type": "string", "pattern": "^\\d+$"})),
                 self.download_attachment, cache_ttl=0),
        ]
