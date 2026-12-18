import type { StageDef, StageRun, StageStatus } from "../types";

const STATUS_TEXT: Record<StageStatus, string> = {
  locked: "Not started",
  ready: "Ready",
  running: "Running",
  awaiting_review: "Awaiting review",
  completed: "Done",
  failed: "Failed",
  stale: "Stale",
  cancelled: "Cancelled",
};

/** The GAP analysis and the page User Manual are not steps. */
export const GAP_VIEW = 100;
export const MANUAL_VIEW = 101;

interface Props {
  stages: StageDef[];
  runs: StageRun[] | null;
  selected: number;
  onSelect: (no: number) => void;
  /** Pages beside the steps that are switched off for the project. */ hide?: ("gap" | "manual")[];
}

export function Stepper({ stages, runs, selected, onSelect, hide = [] }: Props) {
  const run = (no: number) => runs?.find((r) => r.stage_no === no);
  const statusOf = (no: number): StageStatus =>
    runs?.find((r) => r.stage_no === no)?.status ?? (no === 1 ? "ready" : "locked");

  return (
    <nav className="rail" aria-label="Pipeline steps">
      <ol>
        {stages.map((s) => {
          const status = statusOf(s.no);
          const locked = status === "locked";
          const prev = stages.find((p) => p.no === s.depends_on[0]);
          return (
            <li key={s.no} className={`step step--${status} step--${s.kind}`}>
              <button
                type="button"
                className="step__btn"
                aria-current={selected === s.no ? "step" : undefined}
                title={locked && prev ? `${s.summary} Runs after step ${prev.no} (${prev.title}).` : s.summary}
                onClick={() => onSelect(s.no)}
              >
                <span className="step__marker" aria-hidden="true">
                  <span>{s.no}</span>
                </span>
                <span className="step__text">
                  <span className="step__title">{s.title}</span>
                  <span className="step__status">
                    {status === "completed" && run(s.no)?.output?.skipped ? "Not needed" : STATUS_TEXT[status]}
                    {status === "running" && run(s.no)?.progress?.pct != null ? ` ${Math.round(run(s.no)!.progress!.pct!)}%` : ""}
                    {!s.implemented && status !== "locked" ? ", not built yet" : ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {runs && !hide.includes("gap") && (
          <li className="step step--after">
            <button type="button" className="step__btn" aria-current={selected === GAP_VIEW ? "step" : undefined} onClick={() => onSelect(GAP_VIEW)}
              title="Compares the requirements of a feature with its code. No step needs it.">
              <span className="step__marker" aria-hidden="true"><span>+</span></span>
              <span className="step__text">
                <span className="step__title">GAP analysis</span>
                <span className="step__status">{["completed", "stale"].includes(statusOf(10)) ? "Optional" : "Optional, after step 10"}</span>
              </span>
            </button>
          </li>
        )}
        {runs && !hide.includes("manual") && (
          <li className="step step--after">
            <button type="button" className="step__btn" aria-current={selected === MANUAL_VIEW ? "step" : undefined} onClick={() => onSelect(MANUAL_VIEW)}
              title="The User Manual, and the document with the screens of the running portal and the GAP analysis with Playwright. No step needs it.">
              <span className="step__marker" aria-hidden="true"><span>+</span></span>
              <span className="step__text">
                <span className="step__title">User Manual and Gap Analysis with Playwright</span>
                <span className="step__status">Optional</span>
              </span>
            </button>
          </li>
        )}
      </ol>
    </nav>
  );
}
