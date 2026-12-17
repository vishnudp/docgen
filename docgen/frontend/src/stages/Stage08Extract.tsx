import { useEffect, useState } from "react";
import { api } from "../api";
import { ExpandAll } from "../components/ExpandAll";
import { StageShell, type StepProps } from "../components/StageShell";
import type { ExtractedDoc } from "../types";

const STATUS_TEXT: Record<string, string> = { extracted: "Read", needs_review: "Check it", unsupported: "Reference only", failed: "Failed" };

function counts(docs: ExtractedDoc[]) {
  const of = (s: string) => docs.filter((d) => d.status === s).length;
  return [`${docs.length} source${docs.length === 1 ? "" : "s"}`, ...[["extracted", "read"], ["needs_review", "to check"], ["unsupported", "reference only"], ["failed", "failed"]]
    .filter(([s]) => of(s)).map(([s, t]) => `${of(s)} ${t}`)].join(", ");
}

export function Stage08Extract(props: StepProps) {
  const [data, setData] = useState<{ feature: { id: string; label: string }; documents: ExtractedDoc[] }[]>([]);
  const [open, setOpen] = useState<ExtractedDoc | null>(null);
  const [shown, setShown] = useState<Set<string>>(new Set());     // features start collapsed
  const show = (id: string, on: boolean) => setShown((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  useEffect(() => {
    if (props.stage?.status === "completed" || props.stage?.status === "failed")
      api.extracted(props.runId, true).then((r) => setData(r.features)).catch(() => setData([]));
  }, [props.runId, props.stage?.status, props.stage?.attempt]);

  return (
    <StageShell {...props} nextTitle="Requirement consolidation">
      {data.length > 1 && <ExpandAll ids={data.map((f) => f.feature.id)} isOpen={(id) => shown.has(id)}
        setAll={(v) => setShown(new Set(v ? data.map((f) => f.feature.id) : []))} />}
      {data.map((f) => (
        <details key={f.feature.id} className="accordion" open={shown.has(f.feature.id)} onToggle={(e) => show(f.feature.id, e.currentTarget.open)}>
          <summary><span className="accordion__title">{f.feature.label}</span> <span className="muted small">{counts(f.documents)}</span></summary>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Cite as</th><th>Source</th><th>Read with</th><th>Sections</th><th>Result</th></tr></thead>
              <tbody>
                {f.documents.map((d) => (
                  <tr key={d.id}>
                    <td><code>{d.code}</code></td>
                    <td>
                      {d.sections.length ? <button type="button" className="link" onClick={() => setOpen(d)}>{d.title}</button> : d.title}
                      {d.mock && <span className="muted small"> mock</span>}
                      {d.warnings.map((w, i) => <p key={i} className="entry__note">{w}</p>)}
                    </td>
                    <td className="small">{d.extractor}</td>
                    <td>{d.sections.length}</td>
                    <td><span className={`status status--x-${d.status}`}>{STATUS_TEXT[d.status] ?? d.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
      {open && (
        <aside className="peek peek--wide" aria-label={`Text of ${open.title}`}>
          <div className="peek__head"><strong>{open.title}</strong><button type="button" className="link" onClick={() => setOpen(null)}>Close</button></div>
          {open.sections.map((s) => (
            <div key={s.id} className="section-text">
              <p className="muted small"><code>{s.id}</code> {s.heading}{s.page ? `, page ${s.page}` : ""}</p>
              <p className="peek__text">{s.text}</p>
            </div>
          ))}
        </aside>
      )}
    </StageShell>
  );
}
