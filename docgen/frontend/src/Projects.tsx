import { DocsLink } from "./components/DocsLink";
import { useState } from "react";
import { api } from "./api";
import { canWork, may } from "./me";
import { firstPage, offers } from "./projectMenu";
import { DeleteProject } from "./components/DeleteProject";
import { useLoad } from "./components/useLoad";
import type { Me, Workspace } from "./types";

const day = (s: string) => new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** Every project with what it holds, and the way into each of its parts. */
export function Projects({ projects, me, onAdd, onOpen, onChanged, onDeleted }: {
  me: Me;
  projects: Workspace[]; onAdd: () => void; onOpen: (id: string, page: "pipeline" | "library" | "docs" | "settings") => void; onChanged: () => Promise<unknown>; onDeleted: (id: string) => Promise<unknown>;
}) {
  const overview = useLoad(api.projectOverview, [projects]);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Workspace | null>(null);
  const active = projects.filter((p) => !p.archived);
  const archived = projects.filter((p) => p.archived);
  const restore = async (id: string) => {
    setError(null);
    try { await api.archiveProject(id, false); await onChanged(); } catch (e) { setError((e as Error).message); }
  };
  return (
    <main className="main">
      <header className="panel__head library-page__head">
        <div>
          <h1>Projects</h1>
          <p className="lede">{me.organisation && `The projects of ${me.organisation.name}. `}Choose one to open it. Each project has its own features, Jira queries, repositories, prompt and documents.</p>
        </div>
        {me.is_admin && <button type="button" className="primary" onClick={onAdd}>Add project</button>}
      </header>
      {(error || overview.error) && <div className="notice notice--error" role="alert">{error ?? overview.error}</div>}
      {active.length === 0 && <p className="muted">{me.is_admin ? "No projects yet. Add one to start creating documentation." : "You are not in a project yet. Ask an administrator of your organisation to add you to one."}</p>}
      <ul className="projects">
        {active.map((p) => {
          const o = overview.data?.projects[p.id];
          return (
            <li key={p.id} className="project">
              <div className="project__main">
                <h2><button type="button" className="project__name" onClick={() => onOpen(p.id, firstPage(p, canWork(me, p.id)))}>{p.name}</button></h2>
                <p className="small muted">{p.platform}{p.description && `. ${p.description}`}</p>
                <p className="small muted">{p.releases.length > 1 ? `${p.releases[0]} to ${p.releases[p.releases.length - 1]}` : p.releases[0]}</p>
              </div>
              <dl className="project__facts">
                <div><dt>Features</dt><dd>{o?.features ?? "–"}</dd></div>
                <div><dt>Documents</dt><dd>{o?.documents ?? "–"}</dd></div>
                <div><dt>Last document</dt><dd>{o?.latest_at ? day(o.latest_at) : "–"}</dd></div>
              </dl>
              <div className="project__links">
                {canWork(me, p.id) && offers(p, "library") && <button type="button" className="link" onClick={() => onOpen(p.id, "library")}>Features and documents</button>}
                {canWork(me, p.id) && offers(p, "pipeline") && <button type="button" className="link" onClick={() => onOpen(p.id, "pipeline")}>Pipeline</button>}
                {offers(p, "docs") && <DocsLink to={`#ws-${p.id}/docs`}>Docs site</DocsLink>}
                {canWork(me, p.id) && offers(p, "settings") && <button type="button" className="link" onClick={() => onOpen(p.id, "settings")}>Settings</button>}
                {(me.mode === "local" || may(me, p.id, "delete_project")) && <button type="button" className="link bad project__delete" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}>Delete</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {archived.length > 0 && (
        <details className="block">
          <summary>Archived projects ({archived.length})</summary>
          <ul className="plain-list">
            {archived.map((p) => <li key={p.id}>{p.name} <button type="button" className="link" onClick={() => restore(p.id)}>Restore</button>
              <button type="button" className="link bad" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}>Delete</button></li>)}
          </ul>
        </details>
      )}
      {deleting && <DeleteProject key={deleting.id} project={deleting} onDeleted={() => onDeleted(deleting.id)} onClose={() => setDeleting(null)} />}
    </main>
  );
}
