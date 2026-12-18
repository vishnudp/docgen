"""The 19-step corrected workflow. Single source of truth for the UI stepper and the engine.

Steps are strictly sequential: each step depends on the previous one. Parallelism happens *inside* a step
(per feature, per repository, per document), never by skipping ahead.
"""
from __future__ import annotations

import re

from pydantic import BaseModel

RELEASES = [f"Q{n}" for n in range(1, 15)]  # offered by default; a workspace can add any quarter Q1 to Q99


def release_list(values) -> list[str]:
    """Normalised, unique quarters in order. Raises ValueError for anything that is not Q1 to Q99."""
    norm = {str(v).strip().upper() for v in values}
    bad = sorted(v for v in norm if not re.fullmatch(r"Q[1-9]\d?", v))
    if bad:
        raise ValueError(f"{', '.join(bad)} is not a quarter; use Q1 to Q99")
    return sorted(norm, key=lambda r: int(r[1:]))


class StageDef(BaseModel):
    no: int
    key: str
    title: str
    kind: str  # stage | gate
    summary: str
    depends_on: list[int]
    implemented: bool = False
    # auto: runs and completes. input: runs, then waits for the user to confirm. gate: waits for a decision.
    mode: str = "auto"
    start_label: str = "Run this step"
    gate_roles: list[str] = []
    request_changes_to: int | None = None
    reject_to: int | None = None


_RAW = [
    ("workspace", "Start", "stage", "Create the project, choose releases, integrations and model policy; check readiness."),
    ("bulk_import", "Bulk import", "stage", "Paste feature names, Jira keys or links, or pick features from Jira."),
    ("resolve", "Parse and resolve", "stage", "Remove duplicates; fix unmatched or ambiguous entries."),
    ("feature_action", "Action per feature", "stage", "Choose Create, Update or Skip for each feature."),
    ("document_selection", "Document selection", "stage", "Pick all, recommended, or individual documents."),
    ("source_discovery", "Source discovery", "stage", "Find Jira, Confluence, files and branches. Add Swagger and Postman."),
    ("gate_a_sources", "Gate A: source baseline", "gate", "Approve sources and pin commit SHAs."),
    ("extract", "Extract and normalize", "stage", "Extract text, attachments and diagrams; flag OCR issues."),
    ("requirements", "Requirement consolidation", "stage", "Build the requirement inventory, conflicts and open questions."),
    ("gate_b_requirements", "Gate B: requirement baseline", "gate", "Product reviewer signs off requirements."),
    ("analysis", "Code and API analysis", "stage", "Analyze pinned code, generate and validate OpenAPI, reconcile, diagram."),
    ("gate_c_architecture", "Gate C: architecture and API", "gate", "Optional architecture and API review."),
    ("generation", "Generation engine", "stage", "Generate documents A to J in dependency order."),
    ("validation", "Cross-document validation", "stage", "Draw the diagrams, then check that IDs, APIs, services and diagrams agree."),
    ("gate_d_documents", "Gate D: document approval", "gate", "Approve, request changes, or reject."),
    ("preview", "Publication preview", "stage", "Preview in the iGOT docs site structure."),
    ("gate_e_publish", "Gate E: publish via PR", "gate", "Publish through a reviewed pull request."),
    ("complete", "Complete and maintain", "stage", "Completion report, versions and audit trail."),
    ("monitor", "Monitor source changes", "stage", "Detect source changes and mark affected documents stale."),
]

IMPLEMENTED = set(range(1, 20))

ROLES = ["admin", "documentation_lead", "technical_reviewer", "product_reviewer", "read_only"]

_EXTRA: dict[int, dict] = {
    2: {"mode": "input"},
    3: {"mode": "input", "start_label": "Look up features in Jira"},
    4: {"mode": "input", "start_label": "Check existing documentation"},
    5: {"mode": "input", "start_label": "Prepare document choices"},
    6: {"mode": "input", "start_label": "Discover sources"},
    7: {"mode": "gate", "start_label": "Prepare the source baseline for review",
        "gate_roles": ["admin", "documentation_lead"], "request_changes_to": 6, "reject_to": 3},
    8: {"start_label": "Extract and normalize sources"},
    9: {"start_label": "Consolidate requirements"},
    10: {"mode": "gate", "start_label": "Prepare the requirement baseline for review",
         "gate_roles": ["admin", "documentation_lead", "product_reviewer"], "request_changes_to": 9, "reject_to": 8},
    11: {"start_label": "Analyse code and APIs"},
    12: {"mode": "gate", "start_label": "Prepare the analysis for review",
         "gate_roles": ["admin", "documentation_lead", "technical_reviewer"], "request_changes_to": 6, "reject_to": 3},
    13: {"start_label": "Generate documents"},
    14: {"start_label": "Validate the documents"},
    15: {"mode": "gate", "start_label": "Prepare the documents for review",
         "gate_roles": ["admin", "documentation_lead", "technical_reviewer", "product_reviewer"],
         "request_changes_to": 13, "reject_to": 11},
    16: {"start_label": "Build the publication preview"},
    17: {"mode": "gate", "start_label": "Prepare the pull request",
         "gate_roles": ["admin", "documentation_lead"], "request_changes_to": 15, "reject_to": 13},
    18: {"start_label": "Write the completion report"},
    19: {"mode": "input", "start_label": "Check sources for changes"},
}

STAGES: list[StageDef] = [
    StageDef(no=i, key=k, title=t, kind=kind, summary=s, depends_on=[i - 1] if i > 1 else [],
             implemented=i in IMPLEMENTED, **_EXTRA.get(i, {}))
    for i, (k, t, kind, s) in enumerate(_RAW, start=1)
]
STAGE_BY_NO = {s.no: s for s in STAGES}
