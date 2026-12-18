"""Builds the tool registry from settings: live adapters when credentials exist and mocks are off, otherwise labelled mocks."""
from __future__ import annotations

from app.cache import CacheBackend
from app.config import Settings
from app.tools.base import ToolRegistry
from app.tools.confluence import ConfluenceIntegration
from app.tools.github import GitHubIntegration
from app.tools.jira import JiraIntegration
from app.tools.mock import MockIntegration
from app.tools.postman import PostmanIntegration

SUPPORTED_INTEGRATIONS = ["jira", "confluence", "github", "postman"]


def _live(name: str, s: Settings):
    if name == "jira" and s.jira_base_url and s.jira_email and s.jira_api_token:
        return JiraIntegration(s.jira_base_url, s.jira_email, s.jira_api_token)
    if name == "confluence" and s.confluence_base_url and s.confluence_email and s.confluence_api_token:
        return ConfluenceIntegration(s.confluence_base_url, s.confluence_email, s.confluence_api_token)
    if name == "github" and s.github_token:
        return GitHubIntegration(s.github_token)
    if name == "postman" and s.postman_api_key:
        return PostmanIntegration(s.postman_api_key)
    return None


# Specs are shared so mock and live adapters expose an identical tool surface.
_SPEC_SOURCES = {
    "jira": lambda: JiraIntegration("https://example.invalid", "x", "x").tools(),
    "confluence": lambda: ConfluenceIntegration("https://example.invalid", "x", "x").tools(),
    "github": lambda: GitHubIntegration("x").tools(),
    "postman": lambda: PostmanIntegration("x").tools(),
}


def build_tool_registry(s: Settings, cache: CacheBackend) -> ToolRegistry:
    reg = ToolRegistry(cache)
    for name in SUPPORTED_INTEGRATIONS:
        live = None if s.use_mock_integrations else _live(name, s)
        if live is not None:
            reg.register(live)
        else:
            reason = "USE_MOCK_INTEGRATIONS=true" if s.use_mock_integrations else "credentials not configured"
            reg.register(MockIntegration(name, reason, [t.spec for t in _SPEC_SOURCES[name]()]))
    return reg
