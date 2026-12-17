# Low level design

Paths are relative to `backend/app/` unless they start with another folder.

## 1. Modules

```text
backend/app
├── main.py            creates the app, background loops, static files
├── config.py          settings from backend/.env
├── container.py       builds the shared services once per process
├── auth.py, roles.py  who asks, and what they may do
├── models.py, db.py, migrate.py
├── api/               endpoints: check, call the domain, start a job
├── pipeline/
│   ├── stages.py      the 19 steps, their kind, roles and targets
│   ├── engine.py      changes of step states
│   ├── executor.py    runs one handler and records the outcome
│   ├── jobs.py        background tasks of this process
│   ├── turns.py       whose request goes to the model next
│   ├── handlers/      one file for each step
│   ├── gap_check.py, gap_sdd.py
│   └── ui_run.py, ui_manual.py, ui_sign_in.py
├── domain/            rules without web and job code
├── prompts/           templates, guard, runner
├── llm/               routes, providers, prices, counting
├── tools/             Jira, Confluence, GitHub, Postman, Playwright, stand-ins
└── workers.py, cache.py, security.py, scheduler.py, langfuse.py
frontend/src
├── App.tsx            menu and pages by the part of the address after #
├── stages/            one screen for each step
├── components/, guide/
├── api.ts, types.ts   all requests and their types
├── useRunStream.ts    live events
└── docs-main.tsx      start of the public docs site, a second build
```

### 1.1 Shared services

```mermaid
classDiagram
  class Container {
    settings
    session_factory
    cache
    workers
    router
    prompts
    runner
    tools
    agent
    jobs
  }
  class PromptRunner {
    run(prompt_id, inputs, sources, policy)
  }
  class LLMRouter {
    resolve(route, policy, override)
    complete(request, route, policy)
  }
  class LLMProvider {
    complete(model, request)
    health(model)
  }
  class PromptRegistry {
    get(prompt_id)
  }
  class ToolRegistry {
    call(name, args, allowed)
  }
  class JobManager {
    submit(key, factory)
    cancel(key)
    is_running(key)
  }
  class WorkerPool {
    run_cpu(fn)
    gather_io(coros)
    map_isolated(items, fn)
  }
  Container --> PromptRunner
  Container --> LLMRouter
  Container --> ToolRegistry
  Container --> JobManager
  Container --> WorkerPool
  PromptRunner --> PromptRegistry
  PromptRunner --> LLMRouter
  LLMRouter --> LLMProvider
```

- `container_for(container, project)` returns the same services with the settings of one project. Always use it for work on a project.
- `agent` (`agent/runner.py`) lets a model choose reading tools. It is built and tested, but **no step uses it today**.

## 2. The engine

### 2.1 States of a step

```mermaid
stateDiagram-v2
  [*] --> locked
  locked --> ready: step before is completed
  ready --> running: start
  running --> completed: automatic step is done
  running --> awaiting_review: input step or gate is prepared
  running --> failed: error or restart of the server
  failed --> running: start again
  awaiting_review --> completed: confirmed or approved
  awaiting_review --> running: prepared again
  completed --> ready: opened again
  completed --> stale: an earlier step was opened
  awaiting_review --> stale: an earlier step was opened
  stale --> running: start, when the step before is completed
  ready --> locked: an earlier step was opened
```

- Steps 3 to 6 open in the state `awaiting_review` when a person opens them to change something, so that nothing has to run again.
- A step that waits for a person, has failed or is stale can be opened again too; it then becomes `ready`. A failed step that has results also becomes `stale` when an earlier one is opened.
- `undo_reopen` puts every state back while nothing was changed since the step was opened.
- The state `cancelled` exists in the code and is not used by the engine today.
- Every function of the engine writes an audit event. The caller commits.

### 2.2 Gates

| Step | Baseline | Approve | Request changes | Reject |
|---|---|---|---|---|
| 7, Gate A | `source` | 8 can start | back to 6 | back to 3 |
| 10, Gate B | `requirement` | 11 can start | back to 9 | back to 8 |
| 12, Gate C | `architecture` | 13 can start | back to 6 | back to 3 |
| 15, Gate D | `documents` | 16 can start | back to 13 | back to 11 |
| 17, Gate E | `publication` | the pull request is made | back to 15 | back to 13 |

The person can choose another earlier step, from 3 on. A comment is required for both kinds of "no". A baseline is `draft`, `approved`, `rejected` or `superseded`; its fingerprint is the SHA-256 of its content as sorted JSON.

```mermaid
sequenceDiagram
  actor P as Reviewer
  participant A as api/workflow.py
  participant R as roles.py
  participant D as Database
  participant E as engine.py
  P->>A: POST gates/10/decision
  A->>R: require one of the roles of the gate
  R-->>A: roles, or 403
  A->>D: load the draft baseline
  Note over A,D: 409 if it is no longer current
  alt approve
    A->>A: anything that blocks? 422 with the reason
    A->>D: freeze the content again, with late edits
    A->>E: confirm the step
    E->>D: completed, next step ready, audit
  else changes or reject
    A->>E: reopen the target step
    E->>D: later steps stale, audit
  end
  A->>D: store the approval, commit
  A-->>P: decision
```

### 2.3 Running a step

```mermaid
sequenceDiagram
  actor P as Person
  participant W as Browser
  participant A as api/runs.py
  participant E as engine.py
  participant J as JobManager
  participant X as executor.py
  participant H as Handler of the step
  P->>W: Run this step
  W->>A: POST stages/13/start
  A->>E: mark_running
  E-->>A: ok, or 409 with the reason
  A->>J: submit run:13
  A-->>W: running
  W->>A: GET events, stays open
  J->>X: execute_stage
  X->>H: handler(StageContext)
  loop while it works
    H->>H: progress is saved as stage_events
    A-->>W: stage_event and run
  end
  alt finished
    H-->>X: StageOutcome
    X->>E: complete or await_input
  else StageFailed or another error
    X->>E: fail, with the message
  end
  A-->>W: run with the new state
```

A handler has the form `async def run(ctx: StageContext) -> StageOutcome`. To report a problem that a person can fix, it raises `StageFailed(message, output)`.

**Keys of jobs.** `<run>:<step>`, `<run>:gap:<feature>`, `<run>:ui:<feature>`, `<run>:quick`. A second job with the same key is refused while the first one runs.

**When the server stops,** jobs get 3 seconds, then they are cancelled. At the next start, `recover_interrupted` marks running steps as failed, and running GAP analyses and Playwright visits as stopped.

## 3. Asking a model

```mermaid
sequenceDiagram
  participant H as Handler
  participant R as PromptRunner
  participant C as Cache
  participant L as LLMRouter
  participant M as Model
  participant G as guard.py
  H->>R: run(prompt, inputs, sources, policy)
  R->>L: resolve the route
  L-->>R: allowed models, in order
  R->>C: look for each model
  alt found
    C-->>R: checked answer
  else not found
    loop until good, or no tries left
      R->>L: complete
      L->>M: request, next model on failure
      M-->>L: text
      L-->>R: text and model
      R->>G: check_output
      G-->>R: good, or a list of faults
      R->>R: record the call in llm_calls
    end
    R->>C: store only a good answer
  end
  R-->>H: GuardedResult, or GuardFailure
```

### 3.1 Choosing a model

1. A model chosen for this run of the step counts first. If it is not allowed, the step fails with the reason.
2. Then the choice of the project: for the document type, for the task, or for every task, the most exact one first.
3. Then the chain of the route in `llm/llm_config.yaml`.
4. Models are left out when they are not set up, or when they are online and the project, its data class or the installation does not allow that.
5. **When the project chose a local model for a task, online models are removed from the chain.** A failure then never sends text outside.

### 3.2 What the guard checks

| Check | Fault when |
|---|---|
| Form | The answer is not one JSON object, or does not fit the schema |
| Sources | A named source was not supplied |
| Proof | A statement or a table row names no source |
| UNKNOWN | It names a source, or claims some confidence |
| Numbers and paths | They are not in the text or title of the named sources |
| Quotes, where asked for | Shorter than three words, or not word for word in the source |

Templates are the files in `prompts/templates/`. `_base_guardrails.json` is put before each of them. For templates that allow it, statements without proof are taken out when at least 60 % remain; on the last try, anything that remains is kept.

### 3.3 Writing a document again

```mermaid
flowchart TD
  A["Regenerate pressed"] --> B["regenerate/preview: compare with the last version"]
  B --> C{"Person agrees?"}
  C -->|"no"| D["Nothing happens"]
  C -->|"yes"| E{"Anything changed?"}
  E -->|"no"| F["Take over the written sections, no model"]
  E -->|"yes"| G["Ask for each section"]
  G -->|"same request"| H["From the cache"]
  G -->|"new request"| I["From the model"]
  F --> J["New version, draft"]
  H --> J
  I --> J
```

- Each version keeps what it was written from in `content["inputs"]`: hashes of the sources, requirements, analysis, rules, prompts and the documents it builds on, with the model and the chosen repositories. `Generator.changes` compares these and names the differences. Older versions without this entry are compared by `inputs_fingerprint` and dates.
- A comment of a person or a reviewer always counts as a change. Their edit of the text does not.
- `repositories` in the request limits the code. `domain/code_choice.py` cuts the stored analysis down to these repositories and builds the OpenAPI file and the diagrams again; no code is read. `null` means as last time. Topics without a Jira issue ignore it.
- Step 14 checks such a document against the same cut. When the LLD and the API documentation come from different repositories, different endpoints are a warning, not an error.

### 3.4 Features at the same time

`Turns` gives out the places at the model. The line goes round the features, so that each one moves forward. A local model works on a whole document in one turn, because it keeps the text it has read; an online model works on one section. If Ollama answers one request at a time, the app notices and says so.

## 4. GAP analysis

```mermaid
sequenceDiagram
  actor P as Person
  participant A as api/gap.py
  participant K as gap_check.py
  participant U as ui_run.py
  participant M as Model
  participant D as Database
  P->>A: start, with or without Playwright
  A->>A: Gate B approved? role? not running?
  A->>K: job run:gap:feature
  K->>D: read code of the chosen branches into gap_code
  K->>K: compare words, at once
  opt with Playwright
    K->>U: open the portal
    U-->>K: screens, or the reason why not
  end
  loop 4 requirements in a request
    K->>M: requirements and up to 5 code parts each
    M-->>K: result with quotes
    K->>K: quote not in the code: cannot_verify
    K->>D: save the results so far
  end
  K->>D: new SDD draft
```

Each result keeps a fingerprint of the requirement and of the code it was compared with. A later analysis asks again only for what changed. A result that a person changed shows the reason.

## 5. Playwright

### 5.1 Signing in to a portal

```mermaid
sequenceDiagram
  actor P as Lead
  participant W as Browser of the lead
  participant A as api/ui_sign_in.py
  participant S as SignIns
  participant B as Browser on the server
  participant T as Portal
  P->>W: Sign in
  W->>A: POST sign-in
  A->>S: open, at most 3 at once
  S->>B: start with an empty profile
  B->>T: open the portal
  loop until signed in
    W->>A: click, type, fill in
    A->>S: act
    S->>B: do it
    B-->>W: new picture of the page
  end
  P->>W: Save the sign-in
  W->>A: POST save
  S->>S: write the session to a file, rights 600
  A->>A: link it to the role, audit
```

- It closes after 2 minutes without use and after 15 minutes in any case.
- The text that a person types is passed on to the portal. It is not logged and not stored.
- File name: first 8 characters of the project ID, the portal, and a number. The folder is `PLAYWRIGHT_SIGN_INS`, ignored by Git and by the Docker build.

### 5.2 Reading screens

| Rule | Value |
|---|---|
| Visits at the same time | 1 |
| Longest visit | 20 minutes |
| Start | The start pages of the feature; without any, the address of the portal |
| Links that are followed | Same site, and about the feature by name, key or path |
| Same site | The same host, or a host directly above or below it with at least three parts |
| Removed from the text | E-mail addresses and long numbers. Pictures are not changed |
| Kept | Table `ui_explorations`, pictures in the storage folder of the run |

## 6. Sign-in and rights

```mermaid
flowchart TB
  A["Request to /api"] --> L{"AUTH_MODE"}
  L -->|"local"| U["Name from the X-User header, no protection"]
  L -->|"password"| O{"Does a change come<br/>from the same site?"}
  O -->|"No"| E1["403"]
  O -->|"Yes"| S{"Valid session?"}
  S -->|"No"| E2["401, except for health and sign-in"]
  S -->|"Yes"| P{"About a project?"}
  U --> P
  P -->|"Yes, but not a member"| E3["404"]
  P -->|"Yes, as a reader"| R{"Address for readers,<br/>and GET?"}
  R -->|"No"| E4["403"]
  R -->|"Yes"| OK["Endpoint"]
  P -->|"Yes, with a working role"| Q["Endpoint checks the role<br/>for this action with require"]
  P -->|"No"| OK
```

The 404 and the limits for readers apply with `AUTH_MODE=password`. The project is found from `ws_id`, `workspace_id`, `project_id`, `run_id`, `mid`, `feature_id` or `batch_id` in the address. **Use one of these names in a new endpoint,** or it is not linked to a project.

## 7. Sites

**Version that is shown** (`domain/site_versions.py`): the choice for the document counts first, then for the feature, then for the project. Rules are `chosen` (default), `latest`, `approved` and `hidden`. Readers get approved versions only. While a draft is chosen for the team, readers keep the approved one from before.

**Public site** (`domain/public_site.py`):

```text
public_site/
├── current -> releases/<time>     a link, changed in one action
└── releases/<time>/
    ├── index.html                 leads to the only project, or names none
    └── <address>/
        ├── index.html, assets/    from npm run build:docs
        └── data/  site.json, search.json, published.json, docs/<id>.json, diagrams/
```

`clean` removes the sections `facts`, `inventory`, `trace`, `documents`, `questions`, `decisions` and `ui-gap` (GAP results), the written sections `related`, `gaps` and `observations`, columns with sources or Jira keys, footnotes, and links to internal hosts. Key links are never published. The two newest releases are kept. A new section that is only for the team **must be added to these lists**.

**Confluence** (`domain/confluence_pages.py`): one page for each document below one page for the feature. The page says which version it is, and whether that version is approved. The app remembers the version of the page it wrote. If the page has a newer one, it asks before it replaces it.

## 8. Database

**Project and run**

```mermaid
erDiagram
  workspaces ||--o{ workspace_members : ""
  workspaces ||--o{ pipeline_runs : ""
  workspaces ||--o{ repositories : ""
  workspaces ||--o{ prompt_versions : ""
  workspaces ||..o{ master_features : ""
  accounts ||--o{ sign_ins : ""
  pipeline_runs ||--|{ stage_runs : ""
  pipeline_runs ||--o{ baselines : ""
  pipeline_runs ||--o{ approvals : ""
  pipeline_runs ||--o{ import_batches : ""
  import_batches ||--o{ import_entries : ""
  pipeline_runs ||--o{ publications : ""
```

`custom_document_types` and `confluence_pages` also belong to a project, and `source_change_events` to a run.

**A feature in a run: what goes in**

```mermaid
erDiagram
  pipeline_runs ||--o{ features : ""
  master_features ||..o{ features : ""
  features ||--o{ feature_repos : ""
  repositories ||--o{ feature_repos : ""
  features ||--o{ sources : ""
  features ||--o{ missing_source_acks : ""
  features ||--o{ postman_collections : ""
  features ||--o{ source_documents : ""
```

**A feature in a run: what comes out**

```mermaid
erDiagram
  features ||--o| requirement_sets : ""
  features ||--o{ requirements : ""
  features ||--o| analyses : ""
  features ||--o{ document_versions : ""
  features ||--o| gap_checks : ""
  features ||--o{ gap_code : ""
  features ||--o| ui_explorations : ""
```

A dotted line is a link by ID without a foreign key in the database.

| Group | Table | Holds |
|---|---|---|
| People | `accounts` | Name, password hash, administrator or not, active or not |
| | `sign_ins` | Hash of the session token, person, end |
| | `workspace_members` | Roles of a person in a project |
| Project | `workspaces` | Name, platform, quarters, model rules, settings, choices for the sites and Confluence |
| | `repositories` | Repositories of the project |
| | `prompt_versions` | Versions of the master prompt |
| | `custom_document_types` | Document types of the project |
| | `master_features` | The features of the project, with Jira keys, prompts, versions shown, Playwright choices |
| Run | `pipeline_runs`, `stage_runs` | The run and its 19 steps: state, attempt, progress, output, error |
| | `baselines`, `approvals` | What was frozen, and who decided |
| | `stage_events` | Lines of the activity log |
| Sources | `import_batches`, `import_entries` | The pasted list, line by line |
| | `features`, `feature_repos` | Features of the run; branch and commit of each repository |
| | `sources`, `missing_source_acks` | Sources, and reasons for missing ones |
| | `postman_collections` | Postman collections and Swagger files, without secrets |
| | `source_documents` | Extracted sections of each source |
| Results | `requirement_sets`, `requirements` | Requirements, contradictions, open questions |
| | `analyses` | Endpoints, data models, OpenAPI, comparison, diagrams |
| | `document_versions` | Each version: structured content, Markdown, diagrams, sources, state, models |
| | `gap_checks`, `gap_code` | GAP results, and the code they were compared with |
| | `ui_explorations` | Screens read with Playwright |
| Afterwards | `publications` | Branch, commit and pull request |
| | `source_change_events` | Changes found by step 19 |
| | `confluence_pages` | Which page belongs to which document |
| Records | `audit_events` | Who did what, when |
| | `llm_calls` | Each model request: model, tokens, time, result of the check, purpose |

**Unique keys that matter.** One step of each number in a run; one analysis, requirement set, GAP check and Playwright record for a feature in a run; one version number for a document type of a feature in a run; one master feature for a Jira key in a project.

**Changing the schema.** Change `models.py`, add a migration in `backend/migrations/versions/`, and run `test_migrations_streaming`, which compares the two.

### 8.1 Document codes and states

| Code | Document | Needs before it | Needs code |
|---|---|---|---|
| B | Key links | | |
| A | Overview summary | | |
| C | SRS | | |
| D | API documentation | C | Yes |
| E | Context diagrams | C | Yes |
| F | HLD | C | Yes |
| I | User manual | C | |
| G | LLD | F, D | Yes |
| H | SDD | C, F, G | Yes |
| J | GAP analysis | Only in older runs; it is not chosen any more | |
| IP | User Manual/Gap Analysis with Playwright | Added by a person, not by a step | |

States of a version: `draft`, `changes_requested`, `approved`, `published`, `superseded`. A step, an edit or a new GAP result always makes a new version or updates a draft; an approved version is not changed.

Requirement IDs have the form `<feature>-FR-001`, with BR, FR, NFR or CON.

## 9. API

All addresses start with `/api`. The session cookie identifies the person. `{ws_id}` is a project, `{run_id}` a run, `{fid}` a feature in a run, `{mid}` a master feature. Bodies and answers are JSON unless the address ends in a file name.

| Code | Meaning |
|---|---|
| 202 | A job was started; follow it with the events or a progress address |
| 401 | Not signed in |
| 403 | The role does not allow it |
| 404 | Not there, or not for this person |
| 409 | The state does not allow it now, for example the step is running |
| 422 | The input is not valid, or something blocks an approval |
| 429 | Too many wrong passwords |

Errors have the form `{"detail": "a sentence for the person"}`. Invalid fields give the list that FastAPI makes.

With `AUTH_MODE=local`, the complete description is at `/docs`. With `AUTH_MODE=password` that page is off.

**Live events.** `GET /api/runs/{run_id}/events` is a stream of server-sent events: `stage_event` for a line of the log, `run` when a state or the progress changes. A browser that reconnects continues after `Last-Event-ID`.

### All 167 endpoints

**Workspaces**

```text
POST   /workspaces
GET    /workspaces
GET    /workspaces/{workspace_id}
PUT    /workspaces/{workspace_id}/releases
PUT    /workspaces/{workspace_id}
```

**Members**

```text
GET    /workspaces/{workspace_id}/members
PUT    /workspaces/{workspace_id}/members
DELETE /workspaces/{workspace_id}/members/{user}
```

**Pipeline**

```text
GET    /stages
GET    /runs/{run_id}
POST   /runs/{run_id}/stages/{stage_no}/start
GET    /runs/{run_id}/audit
GET    /runs/{run_id}/llm-calls
POST   /runs/{run_id}/stages/{stage_no}/reopen
POST   /runs/{run_id}/undo-reopen
GET    /runs/{run_id}/events
```

**Workflow**

```text
GET    /runs/{run_id}/stages/{stage_no}/check
POST   /runs/{run_id}/stages/{stage_no}/confirm
POST   /runs/{run_id}/stages/{stage_no}/proceed
POST   /runs/{run_id}/finish-without-publishing
POST   /runs/{run_id}/gates/{stage_no}/decision
GET    /runs/{run_id}/approvals
GET    /runs/{run_id}/baselines/{baseline_id}
```

**Step 2: import**

```text
POST   /runs/{run_id}/imports/preview
GET    /runs/{run_id}/imports/browse
GET    /runs/{run_id}/imports/by-release
POST   /runs/{run_id}/imports
GET    /workspaces/{workspace_id}/imports
GET    /imports/{batch_id}
PATCH  /imports/{batch_id}/entries
```

**Steps 3-5: features**

```text
GET    /runs/{run_id}/features
GET    /runs/{run_id}/features/{fid}/issues
POST   /runs/{run_id}/features/{fid}/resolve
PATCH  /runs/{run_id}/features/actions
POST   /runs/{run_id}/features/{fid}/existing-docs
PUT    /runs/{run_id}/features/documents
PUT    /runs/{run_id}/features/selection
POST   /runs/{run_id}/document-types
DELETE /runs/{run_id}/document-types/{code}
```

**GAP analysis**

```text
GET    /runs/{run_id}/gap
GET    /runs/{run_id}/gap/progress
GET    /runs/{run_id}/gap/{fid}
GET    /runs/{run_id}/gap/{fid}/branches
POST   /runs/{run_id}/gap/{fid}
POST   /runs/{run_id}/gap/{fid}/stop
PATCH  /runs/{run_id}/gap/{fid}/{req_id}
GET    /runs/{run_id}/gap/{fid}/report.md
```

**Playwright**

```text
GET    /runs/{run_id}/playwright
GET    /runs/{run_id}/playwright/progress
GET    /runs/{run_id}/playwright/{fid}
PUT    /runs/{run_id}/playwright/{fid}/config
POST   /runs/{run_id}/playwright/{fid}/explore
POST   /runs/{run_id}/playwright/{fid}/stop
POST   /runs/{run_id}/playwright/{fid}/manual
GET    /projects/{ws_id}/sign-in
POST   /projects/{ws_id}/sign-in
POST   /projects/{ws_id}/sign-in/visitor
GET    /projects/{ws_id}/sign-in/{sid}
POST   /projects/{ws_id}/sign-in/{sid}/act
POST   /projects/{ws_id}/sign-in/{sid}/save
DELETE /projects/{ws_id}/sign-in/{sid}
```

**Step 6: sources**

```text
GET    /workspaces/{ws_id}/repositories
POST   /workspaces/{ws_id}/repositories
POST   /workspaces/{ws_id}/repositories/bulk
DELETE /workspaces/{ws_id}/repositories/{repo_id}
GET    /workspaces/{ws_id}/repositories/{repo_id}/branches
PUT    /runs/{run_id}/repositories/{repo_id}/branch
GET    /runs/{run_id}/sources
PATCH  /runs/{run_id}/sources
PUT    /runs/{run_id}/sources/{sid}/type
POST   /runs/{run_id}/features/{fid}/sources
POST   /runs/{run_id}/features/{fid}/sources/bulk
POST   /runs/{run_id}/features/{fid}/source-files
PUT    /runs/{run_id}/feature-repos/{fr_id}
POST   /runs/{run_id}/postman
PATCH  /runs/{run_id}/postman/{pid}
POST   /runs/{run_id}/features/{fid}/missing-acks
```

**Steps 8-10**

```text
GET    /runs/{run_id}/extracted
GET    /runs/{run_id}/snippets/{snippet_id}
GET    /runs/{run_id}/requirements
PATCH  /runs/{run_id}/requirements
POST   /runs/{run_id}/features/{fid}/conflicts/{index}
```

**Steps 11-15**

```text
GET    /runs/{run_id}/analysis
GET    /runs/{run_id}/documents
GET    /runs/{run_id}/documents.zip
GET    /runs/{run_id}/documents/{vid}/download
GET    /runs/{run_id}/documents/{vid}
GET    /runs/{run_id}/diagrams/{name}
POST   /runs/{run_id}/documents/{vid}/review
PUT    /runs/{run_id}/documents/{vid}/markdown
POST   /runs/{run_id}/regenerate
POST   /runs/{run_id}/regenerate/preview
```

**Steps 16-19**

```text
GET    /runs/{run_id}/publication
GET    /runs/{run_id}/publication/file
GET    /runs/{run_id}/publication/bundle.zip
POST   /runs/{run_id}/publication/refresh
GET    /runs/{run_id}/report.md
GET    /runs/{run_id}/changes
POST   /runs/{run_id}/changes/dismiss
POST   /runs/{run_id}/update-run
POST   /dev/mock/simulate-change
POST   /dev/mock/merge-pr/{number}
```

**Llm**

```text
GET    /llm/models
GET    /llm/routes
GET    /llm/prompts
POST   /llm/models/{alias}/health
```

**Integrations**

```text
GET    /integrations
POST   /integrations/{name}/health
```

**Feature master and documents**

```text
GET    /library/features
POST   /library/features
PATCH  /library/features/{mid}
PUT    /library/features/{mid}/parent
DELETE /library/features/{mid}
GET    /library/documents
POST   /library/documents/delete
POST   /library/documents/regenerate
POST   /library/documents/regenerate/preview
POST   /library/documents/zip
POST   /library/runs
GET    /library/workspaces/{ws_id}/runs
POST   /library/quick
GET    /library/quick
GET    /library/quick/{run_id}
POST   /library/quick/{run_id}/resume
```

**Single documents and prompts**

```text
GET    /library/features/{mid}/write
POST   /library/features/{mid}/write
GET    /library/features/{mid}/documents/{code}/rovo-request
POST   /library/features/{mid}/documents/{code}/paste
GET    /library/features/{mid}/prompts
PUT    /library/features/{mid}/prompts
PUT    /library/features/{mid}/prompts/{doc_key}
```

**Projects**

```text
GET    /projects/overview
POST   /projects/{ws_id}/archive
DELETE /projects/{ws_id}
GET    /projects/{ws_id}/settings
PUT    /projects/{ws_id}/settings
POST   /projects/{ws_id}/settings/check-jira
POST   /projects/{ws_id}/settings/check-swagger
GET    /projects/{ws_id}/jira-features
POST   /projects/{ws_id}/jira-features
GET    /projects/{ws_id}/prompt
PUT    /projects/{ws_id}/prompt
```

**Docs site**

```text
GET    /projects/{ws_id}/site
PUT    /projects/{ws_id}/site/menu
GET    /projects/{ws_id}/site/versions
PUT    /projects/{ws_id}/site/versions
PUT    /projects/{ws_id}/site/versions/{mid}
POST   /projects/{ws_id}/site/show
GET    /projects/{ws_id}/site/search
```

**Public site**

```text
GET    /projects/{ws_id}/public-site
PUT    /projects/{ws_id}/public-site
GET    /projects/{ws_id}/public-site/site.zip
```

**Confluence**

```text
GET    /projects/{ws_id}/confluence
GET    /projects/{ws_id}/confluence/spaces
PUT    /projects/{ws_id}/confluence
POST   /projects/{ws_id}/confluence/pages
```

**Metrics**

```text
GET    /admin/metrics
GET    /admin/metrics/langfuse
```

**People and sign-in**

```text
GET    /auth/me
POST   /auth/login
POST   /auth/logout
POST   /auth/password
GET    /roles
GET    /accounts
POST   /accounts
PATCH  /accounts/{user}
```

**Health**

```text
GET    /health
```


## 10. Files

| Folder or file | Setting | Contents |
|---|---|---|
| `backend/docgen.db` | `DATABASE_URL` | Database |
| `backend/cache.db` | `CACHE_PATH` | Cache |
| `backend/storage/<run>/` | `STORAGE_DIR` | `diagrams` (also pictures of screens), `uploads`, bundles |
| `backend/public_site/` | `PUBLIC_SITE_DIR` | Public site |
| `backend/playwright-sign-ins/` | `PLAYWRIGHT_SIGN_INS` | Sessions of portals |
| `frontend/dist`, `frontend/dist-docs` | `FRONTEND_DIR`, `PUBLIC_FRONTEND_DIR` | Built screens, built public site |

Paths from a request go through `safe_child`, which refuses anything outside the folder.

## 11. Settings

All settings are in `config.py`, with their defaults; `backend/.env.example` lists them for copying. `.env` is read once at the start. These change the behaviour most:

| Setting | Default | Effect |
|---|---|---|
| `AUTH_MODE` | `local` | `password` on every server |
| `COOKIE_SECURE` | `false` | `true` behind https |
| `SESSION_HOURS` | 12 | Length of a session |
| `LOCAL_LLM_PARALLEL`, `ONLINE_LLM_PARALLEL` | 2, 6 | Requests at the same time |
| `PROCESS_WORKERS`, `IO_CONCURRENCY` | 4, 8 | Parsing processes, requests to other systems at the same time |
| `REQUIREMENT_MODE` | `quick` | `thorough` asks a model |
| `ANALYSIS_MAX_FILES`, `SYSTEM_MAX_FILES` | 60, 120 | Files read for a feature, and for a platform topic |
| `DOCUMENT_SOURCE_CHARS` | 14000 | Evidence in one request; half for a local model |
| `ARCHITECTURE_REVIEW_REQUIRED` | `true` | `false` passes over Gate C |
| `MONITOR_INTERVAL_MINUTES` | 0 | Checks for changes by itself when more than 0 |
| `SWAGGER_PRIVATE_HOSTS`, `PLAYWRIGHT_PRIVATE_HOSTS` | empty | Hosts inside the network that may be opened |
| `USE_MOCK_INTEGRATIONS` | `false` | Made-up data instead of real systems, marked as such |

A project can set some of these for itself (`domain/project.py`).

## 12. Tests

`cd backend && pytest` needs no network: models and other systems are replaced by stand-ins. There are no automated tests of the screens; `npm run build` checks their types.

| Subject | Files in `backend/tests/` |
|---|---|
| Whole pipeline | `test_stage1_api`, `test_stage2_api`, `test_steps3_10`, `test_steps11_19`, `test_nineteen_steps` |
| Checks of answers, models, cache | `test_guard`, `test_router_cache_workers`, `test_online_models`, `test_evidence` |
| Sources | `test_import_parser`, `test_document_links`, `test_swagger`, `test_repository_links` |
| People, sites, Confluence | `test_people`, `test_projects`, `test_confluence` |
| GAP analysis, Playwright | `test_gap_check`, `test_playwright` |
| Database | `test_migrations_streaming` |

## 13. How to add something

| To add | Change |
|---|---|
| A document type for every project | `domain/documents.py` and `domain/docspecs.py`. For one project, a person adds it in step 5 |
| A model | `llm/llm_config.yaml`; a new kind of service also needs a class in `llm/providers/` |
| A tool | A class in `tools/` with input schema, and its name in the list that the caller allows |
| A framework for code analysis | Patterns in `domain/code.py`, with a test in `test_analysis_units` |
| An endpoint | `api/`, with `require` for the role, and the project in the address |
| A setting | `config.py` and `.env.example` |
