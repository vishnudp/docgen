import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "./api";
import { AddModel } from "./components/AddModel";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { FaceFields, faceChanged, faceOf, sendLogo } from "./components/OrganisationFace";
import { ProjectMenus } from "./components/ProjectMenus";
import { PersonRoles, RolesOf } from "./components/PersonRoles";
import { RolesTable } from "./components/RolesTable";
import { useLoad } from "./components/useLoad";
import { count, number } from "./format";
import { useMe } from "./me";
import type { Account, AddedModel, Connection, ConnectionKind, Organisation } from "./types";

export const ORG_TABS: [string, string][] = [["general", "General"], ["menu", "Menu"], ["people", "People"], ["roles", "Roles and permissions"], ["connections", "Connections"], ["limits", "Limits and models"], ["activity", "Activity"]];

const when = (s: string) => new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** What belongs to the whole organisation. For its administrators. */
export function OrganisationPage({ tab, onProjects }: { tab: string; /** Something of the projects was changed. */ onProjects: () => Promise<unknown> }) {
  const { me } = useMe();
  const { data, error, reload } = useLoad(api.organisation, []);
  const title = ORG_TABS.find(([k]) => k === tab)?.[1] ?? "General";
  return (
    <main className="main settings">
      <header className="panel__head">
        <h1>{title}</h1>
        <p className="lede">{data?.name ?? me.organisation?.name}</p>
      </header>
      {error && <div className="notice notice--error" role="alert">{error}</div>}
      {tab === "general" ? data && <General org={data} reload={reload} /> : tab === "menu" ? <ProjectMenus onChanged={onProjects} /> : tab === "connections" ? data && <Connections org={data} reload={reload} /> : tab === "limits" ? data && <LimitsAndModels org={data} reload={reload} /> : tab === "activity" ? <Activity /> : tab === "roles" ? <Roles /> : <Accounts />}
    </main>
  );
}

// ------------------------------------------------------------------ name, logo, address

function General({ org, reload }: { org: Organisation; reload: () => Promise<unknown> }) {
  const { reload: reloadMe } = useMe();
  const [face, setFace] = useState(faceOf(org));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const changed = faceChanged(face, org);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      await api.changeOwnOrganisation({ name: face.name, address: face.address });
      await sendLogo(face.logo);
      setFace({ ...face, name: face.name.trim(), logo: null });
      await Promise.all([reload(), reloadMe()]);
      setNote("Saved.");
    } catch (x) { setProblem((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form className="settings__form" onSubmit={save}>
      <div className="platform-fields"><FaceFields face={face} onChange={(f) => { setNote(null); setFace(f); }} now={org} base={new URL(org.public_base, window.location.origin).href} /></div>
      <div className="settings__save">
        <button type="submit" className="primary" disabled={busy || face.name.trim().length < 2 || !face.address}>{busy ? "Saving…" : "Save"}</button>
        <span className="small muted" role="status">{note ?? (changed ? "Not saved yet." : "Everything is saved.")}</span>
        {problem && <p className="field__error" role="alert">{problem}</p>}
      </div>
      <p className="small muted">Organisations are added, limited and deleted by the administrator of the platform, under Platform, Organisations.</p>
    </form>
  );
}

// ------------------------------------------------------------------ people

function Accounts() {
  const { me } = useMe();
  const on = me.mode === "password";
  const { data, error, reload } = useLoad(api.accounts, [], on);
  const empty = { user: "", display_name: "", password: "", is_admin: false };
  const [form, setForm] = useState(empty);
  const [reset, setReset] = useState<{ user: string; password: string } | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);
  const [giving, setGiving] = useState<Account | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setProblem(null);
    setNote(null);
    try { await fn(); await reload(); setNote(done); return true; } catch (e) { setProblem((e as Error).message); return false; }
  };
  const add = async (e: FormEvent) => { e.preventDefault(); if (await act(() => api.addAccount({ ...form, display_name: form.display_name.trim() || form.user }), `Created the account ${form.user}. Now give it a role: press Roles beside the name.`)) setForm(empty); };
  if (!on) return <p className="notice small">This app runs without sign-in, for one person on their own computer, so there are no accounts. On a server that others reach, set <code>AUTH_MODE=password</code>.</p>;
  return (
    <div className="settings__people">
      <p className="small muted">An administrator of the organisation may do everything in each of its projects, and manages its people and connections. What anybody else may see and do follows from their roles. What a role allows is set under <a href="#organisation/roles">Roles and permissions</a>.</p>
      {(error || problem) && <div className="notice notice--error" role="alert">{problem ?? error}</div>}
      <p className="small" role="status">{note}</p>
      <div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>User name</th><th>Roles</th><th>Administrator</th><th>Can sign in</th><th /></tr></thead>
        <tbody>{(data?.accounts ?? []).map((a) => (
          <tr key={a.user}><td>{a.display_name}</td><td>{a.user}</td><td className="small">{data && <RolesOf a={a} list={data} />}</td>
            <td><input type="checkbox" aria-label={`${a.display_name} is an administrator`} checked={a.is_admin} disabled={a.user === me.user}
              onChange={() => act(() => api.changeAccount(a.user, { is_admin: !a.is_admin }), "Saved.")} /></td>
            <td><input type="checkbox" aria-label={`${a.display_name} can sign in`} checked={a.active} disabled={a.user === me.user || !a.manage}
              onChange={() => act(() => api.changeAccount(a.user, { active: !a.active }), a.active ? `${a.display_name} is signed out and cannot sign in any more.` : `${a.display_name} can sign in again.`)} /></td>
            <td>{reset?.user === a.user ? (
              <form className="row-actions" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.changeAccount(a.user, { password: reset.password }), `Set a new password for ${a.display_name}.`)) setReset(null); }}>
                <input type="password" autoComplete="new-password" aria-label={`New password for ${a.display_name}`} placeholder="At least 10 characters" value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
                <button type="submit" className="secondary" disabled={reset.password.length < 10}>Set</button><button type="button" className="link" onClick={() => setReset(null)}>Cancel</button></form>
            ) : <span className="row-actions">
              {!a.is_admin && <button type="button" className="link" aria-label={`Roles of ${a.display_name}`} onClick={() => setGiving(a)}>Roles</button>}
              {a.user !== me.user && <>{a.manage ? <button type="button" className="link" onClick={() => setReset({ user: a.user, password: "" })}>Reset password</button>
                : <span className="small muted">Password: platform administrator</span>}
              <button type="button" className="link bad" aria-label={`Remove ${a.display_name}`} onClick={() => setRemoving(a)}>Remove</button></>}</span>}</td></tr>))}</tbody>
      </table></div>
      <h2 className="settings__h">New account</h2>
      <form className="settings__check" onSubmit={add}>
        <label className="inline-field">User name <input autoComplete="off" autoCapitalize="none" value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value.trim() })} /></label>
        <label className="inline-field">Display name <input autoComplete="off" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
        <label className="inline-field">First password <input type="password" autoComplete="new-password" placeholder="At least 10 characters" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={form.is_admin} onChange={(e) => setForm({ ...form, is_admin: e.target.checked })} /><span>Administrator of the organisation</span></label>
        <button type="submit" className="secondary" disabled={form.user.length < 2 || form.password.length < 10}>Create account</button>
      </form>
      {giving && data && <PersonRoles a={giving} list={data} onClose={() => setGiving(null)} onDone={async () => { await reload(); setProblem(null); setNote(`Saved the roles of ${giving.display_name}.`); }} />}
      {removing && (
        <ConfirmDialog title={`Remove ${removing.display_name} from the organisation?`} confirm="Remove" working="Removing…" onClose={() => setRemoving(null)}
          onConfirm={async () => { await api.removeAccount(removing.user); await reload(); }}>
          <p className="small">They leave all projects of the organisation at once. Their account stays, and what they approved stays recorded under their name.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ roles

function Roles() {
  const using = useMemo(() => api.roles(null), []);
  const { data, reload } = useLoad(using.load, [using]);
  return (
    <>
      <p className="small muted">They count in every project of the organisation. A project can change a role for itself, under Settings, People and roles. Give people their roles under <a href="#organisation/people">People</a>.</p>
      {!!data?.projects_that_differ.length && <p className="notice small">Different from this table, or with roles of their own: {data.projects_that_differ.join(", ")}.</p>}
      <RolesTable using={using} onChanged={reload} />
    </>
  );
}

// ------------------------------------------------------------------ connections

const KINDS: Record<ConnectionKind, { title: string; what: string; fields: [string, string, string][]; token: string; help: string }> = {
  jira: { title: "Jira", what: "Features, issues and tickets.", fields: [["address", "Address", "https://your-site.atlassian.net"], ["email", "Email of the Atlassian account", "name@company.com"]], token: "API token",
    help: "Made by that account at id.atlassian.com, under Security, API tokens. The app sees what this account may see." },
  confluence: { title: "Confluence", what: "Requirement pages, and publishing documents.", fields: [["address", "Address", "https://your-site.atlassian.net"], ["email", "Email of the Atlassian account", "name@company.com"]], token: "API token",
    help: "It can be the same account and token as for Jira." },
  github: { title: "GitHub", what: "Code, branches, and the docs repository.", fields: [], token: "Access token", help: "A fine-grained token with read access to Contents and Pull requests of the chosen repositories. Publishing to a docs repository also needs write access to that one." },
  postman: { title: "Postman", what: "API collections.", fields: [], token: "API key", help: "Made in Postman under Settings, API keys." },
  tickets: { title: "Another ticketing tool", what: "Such as ServiceNow or NetOps, for tickets from the GAP analysis.", fields: [["name", "Name", "NetOps"], ["address", "Address that creates a ticket", "https://…"], ["header", "Header for the key", "Authorization"], ["body", "What is sent (JSON)", ""], ["key", "Where the answer has the number", "id"], ["link", "Where the answer has the address", "url"]],
    token: "Value of that header", help: "For example: Bearer, a space, and the key." },
};

function Connections({ org, reload }: { org: Organisation; reload: () => Promise<unknown> }) {
  const [list, setList] = useState(org.connections);
  useEffect(() => setList(org.connections), [org]);
  return (
    <>
      <p className="small muted">Every project of the organisation uses these. Tokens are kept encrypted and are never shown again, also not to you. Nobody outside the organisation can use them.</p>
      {org.mock && <p className="notice notice--warn small">This installation is in demo mode (<code>USE_MOCK_INTEGRATIONS</code>), so every system answers with made-up data, whatever is entered here.</p>}
      <div className="connections">{list.map((c) => <ConnectionCard key={c.kind} c={c} onSaved={async (r) => { setList(r); await reload(); }} />)}</div>
    </>
  );
}

function ConnectionCard({ c, onSaved }: { c: Connection; onSaved: (r: Connection[]) => Promise<unknown> }) {
  const k = KINDS[c.kind];
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(c.values);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [health, setHealth] = useState<{ ok: boolean; text: string } | null>(null);
  const [dropping, setDropping] = useState(false);
  const own = c.from === "own";
  const start = () => { setValues(own || c.kind === "tickets" ? c.values : Object.fromEntries(k.fields.map(([f]) => [f, ""]))); setToken(""); setProblem(null); setHealth(null); setOpen(true); };
  async function test() {
    setBusy(true);
    setHealth(null);
    try { const h = await api.checkConnection(c.kind); setHealth({ ok: h.ok && h.mode === "live", text: h.detail }); } catch (e) { setHealth({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.saveConnection(c.kind, { ...values, token: token || null });
      setOpen(false);
      setToken("");
      await onSaved(r.connections);
      await test();
    } catch (x) { setProblem((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="connection" aria-label={k.title}>
      <div className="connection__head"><h2>{k.title}</h2><span className={`chip-static ${c.connected ? "chip-static--on" : ""}`}>{c.connected ? "Connected" : "Not connected"}</span></div>
      <p className="small muted">{k.what}</p>
      {c.connected && !open && <p className="small">{c.values.address && <>{c.values.address}<br /></>}{c.values.email && <>{c.values.email}<br /></>}
        <span className="muted">{own ? `Entered by ${c.by}${c.at ? `, ${when(c.at)}` : ""}.` : "Comes from the settings of the server (backend/.env)."}</span></p>}
      {c.problem && <p className="field__error">{c.problem}</p>}
      {health && <p className={health.ok ? "small" : "field__error"} role="status">{health.ok ? `It works: ${health.text}.` : `It does not work: ${health.text}`}</p>}
      {open ? (
        <form className="connection__form" onSubmit={save}>
          {k.fields.map(([f, label, example]) => <label key={f}><span>{label}</span>{f === "body"
            ? <textarea rows={4} value={values[f] ?? ""} onChange={(e) => setValues({ ...values, [f]: e.target.value })} />
            : <input value={values[f] ?? ""} placeholder={example} autoComplete="off" onChange={(e) => setValues({ ...values, [f]: e.target.value })} />}</label>)}
          <label><span>{k.token}</span><input type="password" autoComplete="new-password" value={token} placeholder={own && c.token ? "Leave empty to keep the saved one" : ""} onChange={(e) => setToken(e.target.value)} /></label>
          <p className="small muted">{k.help}{c.kind === "tickets" && <> In the JSON, <code>{"{title}"}</code> and <code>{"{description}"}</code> are replaced.</>}</p>
          {problem && <p className="field__error" role="alert">{problem}</p>}
          <div className="row-actions"><button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Save and test"}</button><button type="button" className="link" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      ) : (
        <div className="row-actions">
          <button type="button" className="secondary" onClick={start}>{own ? "Change" : c.connected ? "Use our own account" : "Connect"}</button>
          {c.connected && <button type="button" className="link" disabled={busy} onClick={test}>{busy ? "Testing…" : "Test"}</button>}
          {own && <button type="button" className="link bad" onClick={() => setDropping(true)}>Disconnect</button>}
        </div>
      )}
      {dropping && (
        <ConfirmDialog title={`Disconnect ${k.title}?`} confirm="Disconnect" working="Disconnecting…" onClose={() => setDropping(false)} onConfirm={async () => { const r = await api.dropConnection(c.kind); setHealth(null); await onSaved(r.connections); }}>
          <p className="small">The saved token is deleted here. Steps that need {k.title} stop working until it is connected again. Nothing changes in {k.title} itself.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ limits, models, activity

export const LIMITS: [keyof Organisation["limits"], string][] = [["projects", "Projects"], ["people", "People"], ["tokens_month", "Tokens this month"], ["steps_at_once", "Steps at the same time"]];

function LimitsAndModels({ org, reload }: { org: Organisation; reload: () => Promise<unknown> }) {
  const own = useLoad(api.ownModels, []);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<AddedModel | null>(null);
  const after = async () => { await Promise.all([own.reload(), reload()]); };
  return (
    <>
      <p className="small muted">The limits are set by the administrator of the platform.</p>
      <dl className="usage__tiles">{LIMITS.map(([k, title]) => {
        const most = org.limits[k], used = k === "steps_at_once" ? null : org.used[k];
        return <div key={k}><dt>{title}</dt><dd title={used === null ? undefined : number(used)}>{used === null ? most ?? "No limit" : count(used)}</dd>{used !== null && <dd className="small muted">{most === null ? "No limit" : `of ${count(most)}`}</dd>}</div>;
      })}</dl>
      <h2 className="settings__h">Models</h2>
      <p className="small muted">Each project chooses among these under Settings, Models.</p>
      <ul>{org.models.map((m) => <li key={m.alias}>{m.alias} <span className="small muted">{m.locality === "local" ? "on the server" : "online: text leaves the server"}</span>
        {own.data?.added.filter((x) => x.alias === m.alias && !x.by_platform).map((x) => <button key={x.id} type="button" className="link bad" aria-label={`Remove ${x.alias}`} onClick={() => setRemoving(x)}>Remove</button>)}</li>)}</ul>
      {org.models.length === 0 && <p className="field__error">No model is released for your organisation, so no document can be written.</p>}
      {adding ? <div className="connection add-model__panel"><AddModel save={(m) => api.addOwnModel(m)} onDone={after} onClose={() => setAdding(false)} /></div>
        : <p><button type="button" className="secondary" onClick={() => setAdding(true)}>Add an online model with our own key</button></p>}
      <p className="small muted">Models on the server are added by the administrator of the platform.</p>
      {removing && <ConfirmDialog title={`Remove ${removing.alias}?`} confirm="Remove" working="Removing…" onClose={() => setRemoving(null)} onConfirm={async () => { await api.removeOwnModel(removing.id); await after(); }}>
        <p className="small">Projects that chose it go back to the automatic choice. Its saved key is deleted.</p></ConfirmDialog>}
    </>
  );
}

const ACTIONS: Record<string, string> = {
  "account.created": "Created an account", "account.added": "Added a person", "account.changed": "Changed an account", "account.removed": "Removed a person", "account.password": "Changed their password", "account.roles": "Changed roles in every project", "model.added": "Added a model", "model.removed": "Removed a model", "role.saved": "Changed or added a role", "role.reset": "Reset a role", "role.removed": "Deleted a role",
  "connection.saved": "Saved a connection", "connection.removed": "Removed a connection", "organisation.created": "Created the organisation", "organisation.renamed": "Renamed the organisation", "organisation.address": "Changed the public address of the organisation", "organisation.logo": "Changed the logo", "organisation.logo_removed": "Removed the logo", "workspace.menu": "Changed the menu of a project",
  "organisation.changed": "Changed the organisation (platform)", "workspace.created": "Created a project", "workspace.updated": "Changed a project", "workspace.settings": "Changed the settings of a project",
  "workspace.releases": "Changed the quarters", "workspace.archived": "Archived a project", "workspace.restored": "Restored a project", "workspace.deleted": "Deleted a project", "member.saved": "Changed roles in a project",
  "member.removed": "Removed a person from a project", "public_site.updated": "Updated the public site",
};

function Activity() {
  const { data, error } = useLoad(api.organisationActivity, []);
  const about = (d: Record<string, unknown>) => [d.user, d.connection, d.name ?? d.after, d.address].filter((x) => typeof x === "string" && x).join(", ");
  if (error) return <div className="notice notice--error" role="alert">{error}</div>;
  return (
    <>
      <p className="small muted">The last 100 changes to the organisation, its people, connections and projects.</p>
      <div className="table-wrap"><table>
        <thead><tr><th>When</th><th>Who</th><th>What</th><th>About</th></tr></thead>
        <tbody>{(data?.events ?? []).map((e, i) => <tr key={i}><td>{when(e.at)}</td><td>{e.actor}</td><td>{ACTIONS[e.action] ?? e.action}</td><td>{[e.project, about(e.detail)].filter(Boolean).join(": ")}</td></tr>)}</tbody>
      </table></div>
      {data?.events.length === 0 && <p className="muted">Nothing yet.</p>}
    </>
  );
}
