import { useState, type FormEvent } from "react";
import { api } from "./api";
import { PublicBar } from "./PublicBar";

/** Shown to somebody who is not signed in. */
export function SignIn({ noAccounts, onDone }: { /** Nobody has an account yet. */ noAccounts?: boolean; onDone: () => Promise<unknown> }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await api.signIn(user.trim(), password); await onDone(); } catch (err) { setError((err as Error).message); setBusy(false); }
  }
  return (<>
    <PublicBar page="login" />
    <main className="sign-in">
      <form onSubmit={go}>
        <h1>Log in</h1>
        {noAccounts && <p className="notice notice--warn small">Nobody has an account yet. Create the first administrator on the server, in the backend folder: <code>python -m app.create_admin NAME</code></p>}
        <div className="field"><label htmlFor="si-user">User name</label>
          <input id="si-user" autoFocus autoComplete="username" autoCapitalize="none" value={user} onChange={(e) => setUser(e.target.value)} /></div>
        <div className="field"><label htmlFor="si-pass">Password</label>
          <input id="si-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        {error && <p className="field__error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={busy || !user.trim() || !password}>{busy ? "Logging in…" : "Log in"}</button>
        <p className="small muted">An administrator creates accounts and resets passwords. The public docs site and How to use need no account.</p>
      </form>
    </main>
  </>);
}
