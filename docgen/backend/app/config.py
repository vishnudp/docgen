"""Application settings, from the environment. The tokens an organisation enters itself are in the database, encrypted (app/secret_box.py)."""
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

APP_DIR = Path(__file__).resolve().parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./docgen.db"
    cors_origins: list[str] = ["http://localhost:5173"]

    llm_config_path: Path = APP_DIR / "llm" / "llm_config.yaml"
    prompts_dir: Path = APP_DIR / "prompts" / "templates"

    redis_url: str | None = None
    cache_ttl_seconds: int = 86_400
    # Cache file used when REDIS_URL is empty, so the cache survives restarts. Empty = memory only.
    cache_path: str = "./cache.db"
    # Validated model answers are keyed on the model, prompt version and full input, so they can live long.
    llm_cache_ttl_seconds: int = 30 * 86_400

    process_workers: int = 4
    io_concurrency: int = 8

    use_mock_integrations: bool = False
    jira_base_url: str | None = None
    jira_email: str | None = None
    jira_api_token: str | None = None
    confluence_base_url: str | None = None
    confluence_email: str | None = None
    confluence_api_token: str | None = None
    github_token: str | None = None
    postman_api_key: str | None = None
    # Organisations (app/tenancy.py). The keys that encrypt the tokens they enter, separated by commas: the first one encrypts, all can
    # decrypt. Empty: one is made and kept in the file below. Without the key the tokens are lost, so back it up apart from the database.
    secrets_keys: str = ""
    secrets_key_file: str = "./secrets.key"
    jobs_at_once: int = 0                  # steps running at once in the whole installation; further ones wait, organisations take turns. 0: no limit
    public_hosts_only: bool = False        # set by the app for organisations that enter addresses themselves, never by hand

    # Step 6 opens Swagger links that people type. Hosts inside your own network that it may open, separated by commas.
    swagger_private_hosts: str = ""

    # Tickets from the GAP analysis in a tool other than Jira (app/tools/ticket_tool.py), optional. Jira uses the account above.
    ticket_tool_name: str = "Other tool"        # as people know it, for example NetOps
    ticket_tool_url: str | None = None          # a POST with JSON to this address creates a ticket
    ticket_tool_header: str = "Authorization"
    ticket_tool_token: str | None = None        # the whole value of that header, for example "Bearer …"
    ticket_tool_body: str = '{"title": "{title}", "description": "{description}"}'
    ticket_tool_key: str = "id"                 # where the answer has the number, for example result.number
    ticket_tool_link: str = "url"               # where the answer has the address, or an address with {key} in it

    # Playwright MCP (app/domain/ui_check.py), optional: the folder it is installed in, and where the signed-in sessions of its roles are.
    playwright_dir: str = str(APP_DIR.parent.parent / "playwright")
    playwright_sign_ins: str = "./playwright-sign-ins"
    playwright_private_hosts: str = ""     # portals inside your own network that it may open, separated by commas
    playwright_browser: str | None = None  # default: the Chrome or Chromium of this computer
    playwright_no_sandbox: bool = False    # needed in a container

    default_docs_site_url: str = "https://kb-igot.github.io/igot-docs/"

    # Step 2 "Browse Jira". Adjust to your Jira conventions; {release} is a quarter such as Q7.
    jira_feature_jql: str = "issuetype = Epic"
    jira_release_jql: str = 'fixVersion = "{release}"'
    # Tickets listed under each feature. Subtasks are always left out.
    jira_child_jql: str = "issuetype in (Story, Task, Improvement)"
    # Tickets listed even when they are not under a listed feature, for example hotfixes. Empty: none.
    jira_extra_jql: str = ""
    # Step 4: where existing feature documentation lives (the docs site's Git repository).
    docs_repo: str | None = None
    docs_features_path: str = "features"
    # Step 6: optional fixed branch to analyse in every repository (otherwise the latest relevant branch is chosen).
    analysis_branch_policy: str | None = None
    # Step 9: "quick" finds requirements by rules in seconds. "thorough" sends every source to the model, which takes
    # hours for a feature with hundreds of sources on a computer without a GPU.
    requirement_mode: Literal["quick", "thorough"] = "quick"
    requirement_limit: int = 1000           # quick: most requirements listed for a feature, the strongest first
    # Thorough: characters of source text sent to the model per request. Lower it for small local models.
    requirement_chunk_chars: int = 6000

    # Step 8: scanned pages are read on this computer (app/domain/ocr.py), when requirements-ocr.txt is installed.
    ocr: bool = True
    ocr_languages: str = "en,hi"            # en, hi (Devanagari), ta, te; the most usual first
    ocr_models_dir: str = "./ocr-models"    # filled by python -m app.ocr_setup
    ocr_max_pages: int = 300                # scanned pages read for one document

    # Steps 11-19
    analysis_max_files: int = 60           # files read per repository per feature
    system_max_files: int = 120            # the same for a platform topic, which looks at the whole repository
    architecture_review_required: bool = True   # False: Gate C (step 12) is skipped and recorded as not required
    document_source_chars: int = 14000     # evidence for one request: half of it for a local model, 1.5 times for an online one
    # Features a local model works on at once. Ollama needs OLLAMA_NUM_PARALLEL of at least the same number; if it answers
    # one request at a time, the features take turns and the step says so.
    local_llm_parallel: int = 2
    online_llm_parallel: int = 6
    storage_dir: str = "./storage"         # rendered diagrams and publication bundles
    mermaid_cli: str = "mmdc"
    mermaid_puppeteer_config: str | None = None   # e.g. a JSON file with {"args": ["--no-sandbox"]}
    render_concurrency: int = 2
    docs_base_branch: str | None = None    # default: the docs repository's default branch
    monitor_interval_minutes: int = 0      # 0: only check when someone presses the button in step 19

    # Who may use this installation (app/auth.py). "local": one person on their own computer, no sign-in.
    # "password": everybody signs in. Use it for every server that others can reach.
    auth_mode: Literal["local", "password"] = "local"
    session_hours: int = 12
    cookie_secure: bool = False            # true behind https: the browser then never sends the session over http
    # The built frontend (frontend/dist), to run the whole app from one address. Empty: it runs on its own, as with `npm run dev`.
    frontend_dir: str | None = None
    # The public documentation site (app/domain/public_site.py): where it is written, and its built reading part.
    public_site_dir: str = "./public_site"
    public_site_url: str = ""              # where its folder is shown, e.g. https://docs.example.com. Empty: beside this app, under /public
    public_frontend_dir: str = str(APP_DIR.parent.parent / "frontend" / "dist-docs")

    # Langfuse (app/langfuse.py): a record of every model request, without the text of prompts and answers. All three are needed.
    langfuse_host: str | None = None
    langfuse_project_id: str | None = None
    langfuse_secret_key: str | None = None

    # Imports with more named entries than this skip the similar-name check in the live preview only.
    preview_similarity_limit: int = 500


def _env_state() -> float | None:
    p = Path(".env")
    return p.stat().st_mtime if p.exists() else None


_loaded = _env_state()   # before reading, so a change made meanwhile is noticed
settings = Settings()


def env_changed() -> bool:
    """`.env` is read once, at the start. True when it was saved after that, so the running values are old."""
    return _env_state() != _loaded
