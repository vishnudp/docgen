import { useState, type FormEvent } from "react";
import { api } from "../api";
import { has, ROLE_TEXT, useMe } from "../me";
import type { Account, Member, Workspace } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { useLoad } from "./useLoad";

/** The people of a project with their roles, what every role may do, and the accounts of the installation. */
export function PeopleSettings({ project }: { project: Workspace }) {
  const { me, reload: reloadMe } = useMe();
  const members = useLoad(() => api.members(project.id), [project.id]);
  const info = useLoad(api.roles, []);
  const accountsOn = me.mode === "password" && me.is_admin;
  const accounts = useLoad(api.accounts, [], accountsOn);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manage = has(me, project.id, "admin");
  const roles = info.data?.roles ?? [];
  const list = members.data?.members ?? [];
  const after = async () => { await Promise.all([members.reload(), reloadMe()]); };
  const save = async (m: Member) => {
    setBusy(true);
    setError(null);
    try { await api.saveMember(project.id, m); await after(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const flip = (m: Member, role: string) => save({ ...m, roles: m.roles.includes(role) ? m.roles.filter((r) => r !== role) : [...m.roles, role] });
  return (
    <div className="settings__people">
      {me.mode === "local" && <p className="notice small">This app runs without sign-in, for one person on their own computer. Anybody who can open it can act as anybody. On a server that others reach, set <code>AUTH_MODE=password</code>: everybody then signs in, and the roles below decide what they see and do.</p>}
      <h2 className="settings__h">People in {project.name}</h2>
      {(error || members.error) && <div className="notice notice--error" role="alert">{error ?? members.error}</div>}
      <div className="table-wrap"><table>
        <thead><tr><th>Person</th>{roles.map((r) => <th key={r.role}>{r.title}</th>)}{manage && <th />}</tr></thead>
        <tbody>{list.map((m) => (
          <tr key={m.user}><td>{m.display_name}{m.display_name !== m.user && <span className="small muted"> {m.user}</span>}</td>
            {roles.map((r) => <td key={r.role}><input type="checkbox" aria-label={`${m.display_name}: ${r.title}`} checked={m.roles.includes(r.role)}
              disabled={busy || !manage || (m.roles.length === 1 && m.roles[0] === r.role)} onChange={() => flip(m, r.role)} /></td>)}
            {manage && <td><button type="button" className="link bad" disabled={busy} aria-label={`Remove ${m.display_name}`} onClick={() => setRemoving(m)}>Remove</button></td>}</tr>))}</tbody>
      </table></div>
      <p className="small muted">{manage ? "A change is saved at once. A person needs at least one role." : "Only an administrator of the project can change this."}</p>
      {manage && <AddPerson project={project} members={list} accounts={accountsOn ? accounts.data?.accounts ?? [] : null} signIn={me.mode === "password"} onAdd={save} busy={busy} />}

      <h2 className="settings__h">What each role may do</h2>
      <p className="small muted">Readers see approved documents only. Documents that everybody may read without signing in are on the public site, which is chosen under Public site.</p>
      <div className="table-wrap"><table className="role-table">
        <thead><tr><th>Action</th>{roles.map((r) => <th key={r.role}>{r.title}</th>)}</tr></thead>
        <tbody>{(info.data?.can ?? []).map((c) => (
          <tr key={c.what}><td>{c.what}</td>{roles.map((r) => <td key={r.role}>{c.roles.includes(r.role) ? "Yes" : <span className="muted">No</span>}</td>)}</tr>))}</tbody>
      </table></div>

      {accountsOn && <Accounts accounts={accounts.data?.accounts ?? []} reload={accounts.reload} />}
      {removing && (
        <ConfirmDialog title={`Remove ${removing.display_name} from ${project.name}?`} confirm="Remove" working="Removing…" onClose={() => setRemoving(null)}
          onConfirm={async () => { await api.removeMember(project.id, removing.user); await after(); }}>
          <p className="small">{me.mode === "password" ? "They can no longer open this project. Their account stays." : "They are taken off the list."} What they approved stays recorded under their name.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function AddPerson({ members, accounts, signIn, onAdd, busy }: {
  project: Workspace; members: Member[]; /** null: they cannot be listed, so the user name is typed. */ accounts: Account[] | null; signIn: boolean; onAdd: (m: Member) => Promise<void>; busy: boolean;
}) {
  const [user, setUser] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("read_only");
  const free = accounts?.filter((a) => a.active && !members.some((m) => m.user === a.user));
  return (
    <form className="settings__check" onSubmit={async (e) => { e.preventDefault(); await onAdd({ user, display_name: name.trim() || user, roles: [role] }); setUser(""); setName(""); }}>
      {free ? (
        <label className="inline-field">Person <select value={user} onChange={(e) => setUser(e.target.value)}>
          <option value="">{free.length ? "Choose an account" : "Every account is in the project"}</option>
          {free.map((a) => <option key={a.user} value={a.user}>{a.display_name} ({a.user})</option>)}</select></label>
      ) : <label className="inline-field">User name <input value={user} onChange={(e) => setUser(e.target.value.trim())} /></label>}
      {!signIn && <label className="inline-field">Display name <input value={name} onChange={(e) => setName(e.target.value)} /></label>}
      <label className="inline-field">Role <select value={role} onChange={(e) => setRole(e.target.value)}>{Object.entries(ROLE_TEXT).map(([r, t]) => <option key={r} value={r}>{t}</option>)}</select></label>
      <button type="submit" className="secondary" disabled={busy || user.length < 2}>Add to the project</button>
    </form>
  );
}

function Accounts({ accounts, reload }: { accounts: Account[]; reload: () => Promise<unknown> }) {
  const { me } = useMe();
  const empty = { user: "", display_name: "", password: "", is_admin: false };
  const [form, setForm] = useState(empty);
  const [reset, setReset] = useState<{ user: string; password: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setError(null);
    setNote(null);
    try { await fn(); await reload(); setNote(done); return true; } catch (e) { setError((e as Error).message); return false; }
  };
  const add = async (e: FormEvent) => { e.preventDefault(); if (await act(() => api.addAccount({ ...form, display_name: form.display_name.trim() || form.user }), `Created the account ${form.user}. Add it to a project above.`)) setForm(empty); };
  return (
    <>
      <h2 className="settings__h">Accounts of this installation</h2>
      <p className="small muted">An account is for signing in. What it may see follows from its roles in each project. An administrator of the installation may do everything in every project, and creates projects and accounts.</p>
      {error && <div className="notice notice--error" role="alert">{error}</div>}
      <p className="small" role="status">{note}</p>
      <div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>User name</th><th>Administrator</th><th>Can sign in</th><th /></tr></thead>
        <tbody>{accounts.map((a) => (
          <tr key={a.user}><td>{a.display_name}</td><td>{a.user}</td>
            <td><input type="checkbox" aria-label={`${a.display_name} is an administrator`} checked={a.is_admin} disabled={a.user === me.user}
              onChange={() => act(() => api.changeAccount(a.user, { is_admin: !a.is_admin }), "Saved.")} /></td>
            <td><input type="checkbox" aria-label={`${a.display_name} can sign in`} checked={a.active} disabled={a.user === me.user}
              onChange={() => act(() => api.changeAccount(a.user, { active: !a.active }), a.active ? `${a.display_name} is signed out and cannot sign in any more.` : `${a.display_name} can sign in again.`)} /></td>
            <td>{reset?.user === a.user ? (
              <form className="row-actions" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api.changeAccount(a.user, { password: reset.password }), `Set a new password for ${a.display_name}.`)) setReset(null); }}>
                <input type="password" autoComplete="new-password" aria-label={`New password for ${a.display_name}`} placeholder="At least 10 characters" value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} />
                <button type="submit" className="secondary" disabled={reset.password.length < 10}>Set</button><button type="button" className="link" onClick={() => setReset(null)}>Cancel</button></form>
            ) : a.user !== me.user && <button type="button" className="link" onClick={() => setReset({ user: a.user, password: "" })}>Reset password</button>}</td></tr>))}</tbody>
      </table></div>
      <form className="settings__check" onSubmit={add}>
        <label className="inline-field">User name <input autoComplete="off" autoCapitalize="none" value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value.trim() })} /></label>
        <label className="inline-field">Display name <input autoComplete="off" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} /></label>
        <label className="inline-field">First password <input type="password" autoComplete="new-password" placeholder="At least 10 characters" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={form.is_admin} onChange={(e) => setForm({ ...form, is_admin: e.target.checked })} /><span>Administrator of the installation</span></label>
        <button type="submit" className="secondary" disabled={form.user.length < 2 || form.password.length < 10}>Create account</button>
      </form>
    </>
  );
}
