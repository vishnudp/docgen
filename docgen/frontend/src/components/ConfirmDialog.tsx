import { useEffect, useRef, useState, type ReactNode } from "react";

/** Asks before something that cannot be undone. Stays open and shows the error when the action fails. */
export function ConfirmDialog({ title, confirm, children, onConfirm, onClose, blocked, working = "Deleting…", safe }: {
  title: string; confirm: string; children: ReactNode; onConfirm: () => Promise<unknown>; onClose: () => void;
  /** Something in the dialog still has to be filled in. */
  blocked?: boolean;
  /** The button while it happens. */
  working?: string;
  /** It deletes nothing, so the button is not red. */
  safe?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // the dialog focuses its first button, which would let Enter delete
  useEffect(() => { ref.current?.showModal(); cancel.current?.focus(); }, []);
  async function go() {
    setBusy(true);
    setError(null);
    try { await onConfirm(); ref.current?.close(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <dialog ref={ref} className="confirm" aria-label={title} onClose={onClose}>
      <h2>{title}</h2>
      {children}
      {error && <p className="field__error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className={safe ? "primary" : "secondary danger"} disabled={busy || blocked} onClick={go}>{busy ? working : confirm}</button>
        <button type="button" ref={cancel} className="secondary" disabled={busy} onClick={() => ref.current?.close()}>Cancel</button>
      </div>
    </dialog>
  );
}
