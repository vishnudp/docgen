import { useEffect, useState, type FormEvent } from "react";
import { api, setCurrentUser } from "../api";
import { rolesIn, useMe } from "../me";
import type { Member, RoleName } from "../types";

/** Who is using the app. With sign-in: the account. Without it: "Acting as", which is a name for the record and no protection. */
export function People({ workspaceId }: { workspaceId: string | null }) {
  const { me } = useMe();
  return me.mode === "password" ? <AccountMenu workspaceId={workspaceId} /> : workspaceId ? <ActingAs workspaceId={workspaceId} /> : null;
}

function ActingAs({ workspaceId }: { workspaceId: string }) {
  const { me, reload } = useMe();
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<RoleName[]>([]);
  const load = () => { api.members(workspaceId).then((r) => { setMembers(r.members); setRoles(r.roles); }).catch(() => undefined); };
  useEffect(load, [workspaceId]);
  const choose = async (u: string) => { setCurrentUser(u); await reload(); };
  const known = members.some((m) => m.user === me.user);
  return (
    <details className="people" onToggle={(e) => { if (e.currentTarget.open) load(); }}>
      <summary>Acting as {members.find((m) => m.user === me.user)?.display_name ?? me.user}</summary>
      <div className="people__panel">
        <p className="muted small">Choose who you are acting as. Approvals are recorded under this name. There is no sign-in on this computer.</p>
        <ul className="plain-list">
          {members.map((m) => (
            <li key={m.user}>
              <label className="check">
                <input type="radio" name="acting-as" checked={me.user === m.user} onChange={() => choose(m.user)} />
                <span><strong>{m.display_name}</strong> <span className="muted small">{roles.filter((r) => m.roles.includes(r.key)).map((r) => r.title).join(", ")}</span></span>
              </label>
            </li>
          ))}
          {!known && <li className="bad small">{me.user} is not a member of this project.</li>}
        </ul>
        <a className="small" href={`#ws-${workspaceId}/settings/people`}>People and roles</a>
      </div>
    </details>
  );
}

function AccountMenu({ workspaceId }: { workspaceId: string | null }) {
  const { me, reload } = useMe();
  const [changing, setChanging] = useState(false);
  const [form, setForm] = useState({ old: "", next: "" });
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function change(e: FormEvent) {
    e.preventDefault();
    try {
      await api.changePassword(form.old, form.next);
      setForm({ old: "", next: "" });
      setChanging(false);
      setNote({ ok: true, text: "Password changed. You were logged out everywhere else." });
    } catch (err) { setNote({ ok: false, text: (err as Error).message }); }
  }
  const roles = rolesIn(me, workspaceId);
  return (<>
    <details className="people">
      <summary>{me.display_name}</summary>
      <div className="people__panel">
        <p className="small">Logged in as <strong>{me.user}</strong>{me.is_admin ? `, administrator of ${me.organisation?.name}` : me.is_platform_admin && !roles.length ? ", administrator of the platform" : roles.length ? `, ${roles.join(", ")} in this project` : ""}.</p>
        {changing ? (
          <form className="people__add" onSubmit={change}>
            <label>Present password<input type="password" autoComplete="current-password" value={form.old} onChange={(e) => setForm({ ...form, old: e.target.value })} /></label>
            <label>New password<input type="password" autoComplete="new-password" minLength={10} value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} /></label>
            <p className="small muted">At least 10 characters.</p>
            <div className="row-actions"><button type="submit" className="secondary" disabled={!form.old || form.next.length < 10}>Change password</button>
              <button type="button" className="link" onClick={() => setChanging(false)}>Cancel</button></div>
          </form>
        ) : <button type="button" className="link" onClick={() => { setNote(null); setChanging(true); }}>Change password</button>}
        {note && <p className={note.ok ? "small" : "field__error"} role="status">{note.text}</p>}
      </div>
    </details>
    <button type="button" className="secondary log-out" onClick={async () => { try { await api.signOut(); } finally { window.location.hash = "login"; await reload(); } }}>Log out</button>
  </>);
}
