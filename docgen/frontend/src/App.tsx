import { useCallback, useEffect, useMemo, useState } from "react";
import { api, SIGNED_OUT } from "./api";
import { People } from "./components/People";
import { PutBack, Waiting, type StepProps } from "./components/StageShell";
import { GAP_VIEW, MANUAL_VIEW, Stepper } from "./components/Stepper";
import { readStored, writeStored } from "./draft";
import { DocsSourceContext } from "./docsSource";
import { appSource } from "./docsSourceApp";
import { DocsLink, openDocs } from "./components/DocsLink";
import { DocsSite, DocsSites, type DocsRoute } from "./DocsSite";
import { FeatureLibrary } from "./FeatureLibrary";
import { AboutGuide } from "./AboutGuide";
import { DeploymentGuide } from "./DeploymentGuide";
import { Guide } from "./Guide";
import { canWork, canWorkSomewhere, MeContext, useMe } from "./me";
import { Brand, SwitchedOff, Where, type Level } from "./components/TopBar";
import { ORG_TABS, OrganisationPage } from "./OrganisationPage";
import { PLATFORM_TABS, PlatformPage } from "./PlatformPage";
import { firstPage, MENU_TITLE, offers, type MenuKey } from "./projectMenu";
import { PublicBar } from "./PublicBar";
import { SignIn } from "./SignIn";
import { UsagePage } from "./UsagePage";
import { GapAnalysis } from "./GapAnalysis";
import { UserManual } from "./UserManual";
import { Projects } from "./Projects";
import { ProjectSettings, TABS } from "./ProjectSettings";
import { QuickCreate } from "./QuickCreate";
import { Stage01Workspace } from "./stages/Stage01Workspace";
import { Stage02Import } from "./stages/Stage02Import";
import { Stage03Resolve } from "./stages/Stage03Resolve";
import { Stage04Actions } from "./stages/Stage04Actions";
import { Stage05Documents } from "./stages/Stage05Documents";
import { Stage06Sources } from "./stages/Stage06Sources";
import { Stage07GateA } from "./stages/Stage07GateA";
import { Stage08Extract } from "./stages/Stage08Extract";
import { Stage09Requirements } from "./stages/Stage09Requirements";
import { Stage10GateB } from "./stages/Stage10GateB";
import { Stage11Analysis } from "./stages/Stage11Analysis";
import { Stage12GateC } from "./stages/Stage12GateC";
import { Stage13Generate } from "./stages/Stage13Generate";
import { Stage14Validate } from "./stages/Stage14Validate";
import { Stage15GateD } from "./stages/Stage15GateD";
import { Stage16Preview } from "./stages/Stage16Preview";
import { Stage17Publish } from "./stages/Stage17Publish";
import { Stage18Complete } from "./stages/Stage18Complete";
import { Stage19Monitor } from "./stages/Stage19Monitor";
import type { Me, RunSummary, StageDef, Workspace } from "./types";
import { useRunStream } from "./useRunStream";

type Page = "projects" | "pipeline" | "library" | "settings" | "docs" | "usage" | "guide" | "deployment" | "about" | "organisation" | "platform";
/** Creating without Jira: the form for a topic, or a run's result. */
type Quick = { name: string; runId: string | null } | null;
interface Route { wsId: string | null; page: Page; feature: string | null; quick: Quick; tab: string; docs: DocsRoute }

const ID = "[a-f0-9-]{36}";
const NO_DOCS: DocsRoute = { feature: null, key: null, anchor: null };

/**
 * The address says which project and page are open, so a refresh or a shared link comes back to the same place:
 * #projects, #new, #features, #docs, #organisation/{tab}, #platform/{tab}, #usage, #guide, #deployment, #about, #ws-{id}, #ws-{id}/features/…, #ws-{id}/settings/{tab}, #ws-{id}/docs/{feature}/{document}/{heading}
 */
function readRoute(): Route {
  const [first, page, a, b, c] = window.location.hash.slice(1).split("/");
  const wsId = first.match(new RegExp(`^ws-(${ID})$`))?.[1] ?? null;
  const base: Route = { wsId, page: "pipeline", feature: null, quick: null, tab: "general", docs: NO_DOCS };
  const id = (x?: string) => (x && new RegExp(`^${ID}$`).test(x) ? x : null);
  if (first === "features" || page === "features") {
    const [x, y] = wsId ? [a, b] : [page, a];
    return { ...base, page: "library", feature: id(x), quick: x === "new" ? { name: "", runId: id(y) } : null };
  }
  if (wsId && page === "settings") return { ...base, page: "settings", tab: TABS.some(([k]) => k === a) ? a : "general" };
  if (wsId && page === "docs") return { ...base, page: "docs", docs: { feature: a || null, key: b || null, anchor: c ? decodeURIComponent(c) : null } };
  if (first === "docs") return { ...base, page: "docs" };
  if (first === "organisation") return { ...base, page: "organisation", tab: ORG_TABS.some(([k]) => k === page) ? page : "general" };
  if (first === "platform") return { ...base, page: "platform", tab: PLATFORM_TABS.some(([k]) => k === page) ? page : "organisations" };
  if (first === "usage" || page === "usage") return { ...base, page: "usage" };
  if (first === "about" || page === "about") return { ...base, page: "about" };
  if (first === "deployment" || page === "deployment") return { ...base, page: "deployment" };
  if (first === "guide" || page === "guide") return { ...base, page: "guide" };
  return wsId || first === "new" ? base : { ...base, page: "projects" };
}

/** A new visit starts at the projects. A refresh in the same tab, and links to features, documents or settings, open where they point. */
function firstRoute(): Route {
  const route = readRoute();
  let visited = true;
  try {
    visited = sessionStorage.getItem("docgen.visited") !== null;
    sessionStorage.setItem("docgen.visited", "1");
  } catch { /* storage is blocked: follow the address */ }
  return !visited && route.page === "pipeline" ? { ...route, wsId: null, page: "projects" } : route;
}

// read once: React may run an initial state twice
const FIRST_HASH = window.location.hash;
const FIRST = firstRoute();
/** After logging in, the address may have changed on the pages that need no account. */
const openingRoute = () => (window.location.hash === FIRST_HASH ? FIRST : readRoute());

function writeRoute({ wsId, page, feature, quick, tab, docs }: Route): string {
  const part = page === "library" ? ["features", quick ? "new" : feature, quick?.runId]
    : page === "settings" ? ["settings", tab] : page === "docs" ? ["docs", docs.feature, docs.key, docs.anchor && encodeURIComponent(docs.anchor)] : [];
  if (page === "projects") return "#projects";
  if (page === "organisation") return `#organisation/${tab}`;
  if (page === "platform") return `#platform/${tab}`;
  if (!wsId && page === "docs") return "#docs";
  if (page === "guide" || page === "usage" || page === "deployment" || page === "about") return wsId ? `#ws-${wsId}/${page}` : `#${page}`;
  if (!wsId && page === "pipeline") return "#new";
  return `#${[wsId && `ws-${wsId}`, ...part].filter(Boolean).join("/")}`;
}

/** Who is asking comes first: with sign-in, nothing is loaded before that is known. */
export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setMe(await api.me()); setError(null); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    void load();
    const out = () => void load();
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, [load]);
  const context = useMemo(() => me && { me, reload: load }, [me, load]);
  if (!context) return error ? <main className="main"><div className="notice notice--error" role="alert">Cannot reach the pipeline service: {error}. Start the backend on port 8000.</div></main> : null;
  if (!context.me.user) return <Outside noAccounts={context.me.no_accounts} onDone={load} />;
  return <MeContext.Provider value={context}><DocsSourceContext.Provider value={appSource}>
    {context.me.organisation?.active || (context.me.is_platform_admin && context.me.organisations.length === 0)
      ? <Shell key={`${context.me.mode === "password" ? context.me.user : "local"} ${context.me.organisation?.id}`} me={context.me} /> : <Nowhere me={context.me} />}
  </DocsSourceContext.Provider></MeContext.Provider>;
}

/** Signed in, but there is nothing to open: no organisation, or a paused one. */
function Nowhere({ me }: { me: Me }) {
  return (
    <div className="shell">
      <header className="topbar topbar--app"><div className="topbar__rest"><Brand me={me} /><Where me={me} level={me.is_platform_admin ? "platform" : "organisation"} projects={[]} project={null} /></div>
        <div className="topbar__account"><People workspaceId={null} /></div></header>
      {me.is_platform_admin ? PLATFORM_TABS.map(([k]) => <PlatformPage key={k} tab={k} />) : <main className="main"><h1>{me.organisation ? `${me.organisation.name} is paused` : "You are not in an organisation"}</h1>
        <p>{me.organisation ? "Nothing is lost. The administrator of the platform can open it again." : "Ask an administrator of your organisation to add you to it."}</p></main>}
    </div>
  );
}

/** What somebody without an account can open. */
function Outside(props: { noAccounts?: boolean; onDone: () => Promise<unknown> }) {
  const read = () => window.location.hash.match(/(?:^#|\/)(guide|about)$/)?.[1] as "guide" | "about" | undefined;
  const [guide, setGuide] = useState(read);
  useEffect(() => {
    const follow = () => { setGuide(read()); window.scrollTo({ top: 0 }); };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return guide ? <><PublicBar page={guide} />{guide === "about" ? <AboutGuide /> : <Guide />}</> : <SignIn {...props} />;
}

function Shell({ me }: { me: Me }) {
  const { reload: reloadMe } = useMe();
  const [stages, setStages] = useState<StageDef[]>([]);
  const [releases, setReleases] = useState<string[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [route, setRoute] = useState<Route>(openingRoute);
  const go = useCallback((p: Partial<Route>) => setRoute((r) => ({ ...r, ...p })), []);
  const { wsId, page } = route;
  const [selected, setSelected] = useState(1);
  // the newest run opens by default; an earlier one when the user picks it
  const [runChoice, setRunChoice] = useState<string | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [envChanged, setEnvChanged] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // a project that was created, or that this person was added to, after the app was opened: learn the roles in it
  const unknown = !!wsId && !me.roles[wsId];
  useEffect(() => { if (unknown) void reloadMe(); }, [wsId, unknown, reloadMe]);

  const workspace = useMemo(() => workspaces.find((w) => w.id === wsId) ?? null, [workspaces, wsId]);
  const works = !wsId || canWork(me, wsId);
  const runId = (works && (runs.some((r) => r.id === runChoice) ? runChoice : workspace?.latest_run_id)) || null;
  const { run, events, live, error: runError, reload } = useRunStream(runId);

  const loadWorkspaces = useCallback(async () => {
    const list = await api.workspaces();
    setWorkspaces(list);
    return list;
  }, []);

  useEffect(() => {
    Promise.all([api.stages(), loadWorkspaces()])
      .then(([s]) => { setStages(s.stages); setReleases(s.releases); })
      .catch((e) => setLoadError(`Cannot reach the pipeline service: ${(e as Error).message}. Start the backend on port 8000.`));
  }, [loadWorkspaces]);

  // the backend reads .env only when it starts: say so when the file was saved since then
  useEffect(() => {
    const look = () => { api.health().then((h) => setEnvChanged(!!h.env_changed)).catch(() => undefined); };
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, []);

  useEffect(() => {
    const hash = writeRoute(route);
    if (hash !== window.location.hash) window.history.replaceState(null, "", hash);
  }, [route]);
  // links to other parts of the app, and Back and Forward
  useEffect(() => {
    const follow = () => {
      // a footnote inside a document is not a place in the app: keep the address of the page
      if (/^#(ws-|organisation|platform|projects|features|new|docs$|usage$|guide$|deployment$|about$)/.test(window.location.hash)) setRoute(readRoute());
      else setRoute((r) => ({ ...r }));
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  useEffect(() => {
    if (!wsId || !works) return setRuns([]);
    let live = true;
    api.workspaceRuns(wsId).then((r) => { if (live) setRuns(r.runs); }).catch(() => { if (live) setRuns([]); });
    return () => { live = false; };
  }, [wsId, workspace?.latest_run_id, page]);

  /** A run started from the features page: show it at document selection, or at the review of finished drafts. */
  async function openRun(ws: string, id: string, step = 5) {
    writeStored(`docgen.step.${id}`, step);
    await loadWorkspaces();
    setRuns((await api.workspaceRuns(ws)).runs);
    go({ wsId: ws, page: "pipeline" });
    setRunChoice(id);
    setSelected(step);
    if (id === runId) await reload();
  }

  /** Open a step and remember it, so a refresh comes back to the same place. */
  const select = useCallback((n: number) => {
    setSelected(n);
    if (runId) writeStored(`docgen.step.${runId}`, n);
  }, [runId]);

  // When a run loads, reopen the step last looked at, or the first one that is not finished.
  useEffect(() => {
    if (!run) return;
    const last = readStored<number>(`docgen.step.${run.id}`);
    if (last && (last === GAP_VIEW || last === MANUAL_VIEW || run.stages.some((s) => s.stage_no === last))) return setSelected(last);
    const next = run.stages.find((s) => s.status !== "completed");
    setSelected(next?.stage_no ?? 19);
  }, [run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // a page beside the steps was switched off for this project: open a step instead
  useEffect(() => {
    if ((selected === GAP_VIEW && !offers(workspace, "gap")) || (selected === MANUAL_VIEW && !offers(workspace, "manual"))) setSelected(run?.stages.find((s) => s.status !== "completed")?.stage_no ?? 1);
  }, [selected, workspace, run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A project was archived or deleted: close it if it is open, and show the list. */
  async function leave(id: string) {
    if (id === wsId) { setRunChoice(null); go({ wsId: null, page: "projects", feature: null, quick: null }); }
    await loadWorkspaces();
  }

  async function handleCreated(ws: Workspace) {
    await loadWorkspaces();
    go({ wsId: ws.id, page: "pipeline" });
    setSelected(1);
    if (ws.latest_run_id) await api.startStage(ws.latest_run_id, 1, null);
    await reload();
  }

  async function handleStart(modelOverride: string | null) {
    if (!runId) return;
    await api.startStage(runId, selected, modelOverride);
    await reload();
  }

  /** Continue: open the next step and, when it runs by itself, start it straight away. */
  async function goTo(n: number) {
    select(n);
    // read fresh state: the confirm that led here may not have reached the live stream yet
    const fresh = runId ? await api.run(runId).catch(() => null) : null;
    const next = (fresh ?? run)?.stages.find((s) => s.stage_no === n);
    const d = stages.find((s) => s.no === n);
    // Step 6 waits: repositories usually need adding before discovery runs.
    if (runId && d?.implemented && n > 2 && n !== 6 && (next?.status === "ready" || (next?.status === "stale" && n < 16))) {
      try {
        await api.startStage(runId, n, null);
      } catch {
        /* the step screen shows its own run button and any error */
      }
      await reload();
    }
  }

  const SCREENS: Record<number, (p: StepProps) => JSX.Element> = {
    3: Stage03Resolve, 4: Stage04Actions, 5: Stage05Documents, 6: Stage06Sources,
    7: Stage07GateA, 8: Stage08Extract, 9: Stage09Requirements, 10: Stage10GateB,
    11: Stage11Analysis, 12: Stage12GateC, 13: Stage13Generate,
    14: Stage14Validate, 15: Stage15GateD, 16: Stage16Preview, 17: Stage17Publish, 18: Stage18Complete,
    19: Stage19Monitor,
  };

  const workspaceChanged = async () => {
    const [s] = await Promise.all([api.stages(), loadWorkspaces()]);
    setReleases(s.releases);
  };

  const def = stages.find((s) => s.no === selected);
  const stageRun = run?.stages.find((s) => s.stage_no === selected);
  // a step can be looked at before its turn; it runs after the first one that is not finished
  const waitsFor = stageRun && stageRun.status !== "locked" ? undefined : stages.find((s) => s.no < selected && run?.stages.find((r) => r.stage_no === s.no)?.status !== "completed");
  useEffect(() => { window.scrollTo({ top: 0 }); }, [selected, wsId, stageRun?.status]);

  const listed = workspaces.filter((w) => !w.archived || w.id === wsId);
  const mine = listed.filter((w) => canWork(me, w.id));
  const worksSomewhere = canWorkSomewhere(me);
  // what the menu of this project does not offer is not opened by its address either
  const part: MenuKey | null = !wsId ? null : !works ? "docs" : page === "library" || page === "docs" || page === "settings" || page === "pipeline" ? page : null;
  const off = workspace && part && !offers(workspace, part) ? part : null;
  if (wsId && !loadError && !off && (page === "docs" || !works)) return <DocsSite key={wsId} projectId={wsId} projects={listed} route={page === "docs" ? route.docs : NO_DOCS} manage={works} account={me.mode === "password" ? <People workspaceId={wsId} /> : null} />;

  const ofOrganisation = page === "organisation" || page === "usage";
  const help = page === "guide" || page === "about" || page === "deployment";
  const level: Level = page === "platform" ? "platform" : wsId && page !== "projects" && !ofOrganisation ? "project" : "organisation";
  const tab = (p: Page, text: string, more: Partial<Route> = {}, here = page === p) => <button key={text} type="button" aria-current={here ? "page" : undefined} onClick={() => go({ page: p, ...more })}>{text}</button>;
  const toProject = (id: string | null) => {
    const w = workspaces.find((x) => x.id === id), stays = level === "project" && !help && page !== "projects" && offers(w, page as MenuKey);
    if (id && !stays && page !== "usage" && firstPage(w, canWork(me, id)) === "docs") return openDocs(id);
    setRunChoice(null);
    go({ wsId: id, feature: null, quick: null, docs: NO_DOCS, page: id ? (stays || page === "usage" ? page : firstPage(w, canWork(me, id))) : ["library", "docs", "usage"].includes(page) ? page : "projects" });
  };
  return (
    <div className="shell">
      <header className="topbar topbar--app">
        <div className="topbar__rest">
        <Brand me={me} />
        <Where me={me} level={level} projects={listed} project={wsId} onPlatform={() => go({ page: "platform", tab: "organisations", wsId: null, feature: null, quick: null })}
          onOrganisation={() => go({ page: "projects", wsId: null, feature: null, quick: null })} onProject={toProject} />
        <div className="topbar__ws">
          {page === "pipeline" && runId && !off && (
            <span className={`live ${live ? "live--on" : ""}`} title={live ? "Receiving live updates" : "Reconnecting to live updates"}>
              {live ? "Live" : "Reconnecting"}
            </span>
          )}
          {page === "pipeline" && runs.length > 1 && !off && (
            <select className="run-switch" aria-label="Run" value={runId ?? ""} onChange={(e) => setRunChoice(e.target.value)}>
              {runs.map((r) => <option key={r.id} value={r.id}>Run {r.number}, {new Date(r.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                {r.first_feature ? `: ${r.first_feature.slice(0, 40)}${r.features > 1 ? ` and ${r.features - 1} more` : ""}` : ""}{r.quick ? " (without Jira)" : ""}</option>)}
            </select>
          )}
        </div>
        <nav className="topnav" aria-label={level === "platform" ? "Platform" : level === "organisation" ? "Organisation" : "Project"}>
          {level === "platform" ? PLATFORM_TABS.map(([k, t]) => tab("platform", t, { tab: k }, page === "platform" && route.tab === k))
            : level === "organisation" ? <>
              {tab("projects", "Projects", { wsId: null }, page === "projects" || page === "pipeline")}
              {worksSomewhere && tab("library", "Features and documents", { wsId: null, feature: null, quick: null })}
              {tab("docs", "Docs sites", { wsId: null })}
              {me.is_admin && tab("organisation", "Organisation", { tab: "general", wsId: null }, ofOrganisation)}
            </> : <>
              {works && offers(workspace, "pipeline") && tab("pipeline", "Pipeline")}
              {works && offers(workspace, "library") && tab("library", "Features and documents")}
              {offers(workspace, "docs") && <DocsLink to={`#ws-${wsId}/docs`}>Docs site</DocsLink>}
              {works && offers(workspace, "settings") && tab("settings", "Settings", { tab: "general" })}
            </>}
        </nav>
        </div>
        <div className="topbar__account"><button type="button" className="link topbar__help" aria-current={help ? "page" : undefined} onClick={() => go({ page: "guide" })}>Help</button><People workspaceId={workspace?.id ?? null} /></div>
      </header>
      {envChanged && me.is_platform_admin && <div className="notice notice--warn env-note" role="status"><code>backend/.env</code> was changed after the backend started, so the
        new values, such as tokens, are not used yet. Restart the backend.</div>}

      {help && !loadError && <nav className="helpnav" aria-label="Help">
        {tab("guide", "How to use")}
        {tab("about", "What it can do")}
        {me.is_platform_admin && tab("deployment", "Deployment")}
      </nav>}

      {ofOrganisation && me.is_admin && !loadError && <nav className="helpnav" aria-label="Organisation">
        {ORG_TABS.map(([k, t]) => <button key={k} type="button" aria-current={page === "organisation" && route.tab === k ? "page" : undefined} onClick={() => go({ page: "organisation", tab: k })}>{t}</button>)}
        {tab("usage", "Usage and cost")}
      </nav>}

      {loadError ? (
        <main className="main"><div className="notice notice--error" role="alert">{loadError}</div></main>
      ) : off ? (
        <SwitchedOff title={MENU_TITLE[off]} project={workspace!.name} admin={me.is_admin} />
      ) : page === "projects" ? (
        <Projects projects={workspaces} onAdd={() => { go({ wsId: null, page: "pipeline" }); setSelected(1); }} onChanged={loadWorkspaces} onDeleted={leave}
          me={me} onOpen={(id, p) => { if (p === "docs") return openDocs(id); setRunChoice(null); go({ wsId: id, page: p, feature: null, quick: null, tab: "general" }); }} />
      ) : page === "organisation" && me.is_admin ? (
        <OrganisationPage key={route.tab} tab={route.tab} onProjects={loadWorkspaces} />
      ) : page === "platform" && me.is_platform_admin ? (
        <PlatformPage key={route.tab} tab={route.tab} />
      ) : page === "usage" && me.is_admin ? (
        <UsagePage projects={workspaces} project={wsId ?? ""} onProject={(id) => { setRunChoice(null); go({ wsId: id || null }); }} />
      ) : page === "deployment" && me.is_platform_admin ? (
        <DeploymentGuide />
      ) : page === "about" ? (
        <AboutGuide />
      ) : page === "guide" ? (
        <Guide />
      ) : page === "docs" ? (
        <DocsSites projects={listed.filter((w) => offers(w, "docs"))} />
      ) : page === "settings" ? (
        workspace && <ProjectSettings key={workspace.id} project={workspace} quarters={releases} tab={route.tab} onTab={(t) => go({ tab: t })}
          onChanged={workspaceChanged} onGone={() => leave(workspace.id)} />
      ) : page === "library" && route.quick ? (
        <QuickCreate workspaces={mine} workspaceId={wsId} {...route.quick} onReview={(ws, id) => openRun(ws, id, 15)}
          onOpen={(id, name) => go({ quick: { name: name ?? "", runId: id } })} onClose={() => go({ quick: null, feature: null })} />
      ) : page === "library" ? (
        <FeatureLibrary projects={mine.filter((w) => offers(w, "library"))} projectId={wsId} onProject={(id) => { setRunChoice(null); go({ wsId: id }); }}
          generating={run?.stages.some((s) => s.stage_no === 13 && s.status === "running") ?? false}
          selected={route.feature} onSelect={(feature) => go({ feature })} onRun={openRun}
          onQuick={(name, id, project) => go({ quick: { name, runId: id ?? null }, feature: null, ...(project ? { wsId: project } : {}) })} />
      ) : (
        <div className="layout">
          <Stepper hide={(["gap", "manual"] as const).filter((k) => !offers(workspace, k))} stages={stages} runs={run?.stages ?? null} selected={selected} onSelect={select} />
          <main className="main">
            {selected === 2 && runId && run?.reopened === 2 && <PutBack runId={runId} onDone={reload} />}
            {runError && <div className="notice notice--error" role="alert">{runError}</div>}
            {def && selected > 1 && !runId && (
              <section className="panel">
                <header className="panel__head">
                  <p className="panel__step">Step {def.no} of 19{def.kind === "gate" ? ", approval gate" : ""}</p>
                  <h1>{def.title}</h1>
                  <p className="lede">{def.summary}</p>
                </header>
                <Waiting title="Create the project first. Its steps then show their content here." onOpen={() => select(1)} no={1} />
              </section>
            )}
            {def && selected === 1 && (
              <Stage01Workspace def={def} releases={releases} workspace={workspace} stage={stageRun} events={events}
                onCreated={handleCreated} onStart={handleStart} onContinue={() => goTo(2)}
                onWorkspaceChanged={workspaceChanged} />
            )}
            {def && selected === 2 && workspace && runId && (
              <Stage02Import def={def} runId={runId} workspace={workspace} allReleases={releases} onWorkspaceChanged={workspaceChanged} stage={stageRun} events={events}
                onChanged={reload} waitsFor={waitsFor} onGoto={select} onContinue={() => goTo(3)} onWithoutJira={() => go({ page: "library", feature: null, quick: { name: "", runId: null } })} />
            )}
            {selected === GAP_VIEW && workspace && runId && offers(workspace, "gap") && <GapAnalysis key={runId} runId={runId} workspaceId={workspace.id} onGoto={select} onChanged={reload} onManual={() => select(MANUAL_VIEW)} onTickets={() => go({ page: "settings", tab: "tickets" })} />}
            {selected === MANUAL_VIEW && workspace && runId && offers(workspace, "manual") && <UserManual key={runId} runId={runId} workspaceId={workspace.id} onSettings={() => go({ page: "settings", tab: "portals" })} />}
            {def && workspace && runId && SCREENS[selected] && (() => {
              const Screen = SCREENS[selected];
              return <Screen key={`${runId}-${selected}`} def={def} runId={runId} stage={stageRun} events={events}
                workspaceId={workspace.id} integrations={workspace.enabled_integrations} onChanged={reload} onContinue={() => goTo(selected + 1)} waitsFor={waitsFor} stages={run?.stages} reopened={run?.reopened}
                nextTitle={stages.find((s) => s.no === selected + 1)?.title}
                onGoto={select} onRunCreated={async () => { setRunChoice(null); await loadWorkspaces(); }} />;
            })()}
          </main>
        </div>
      )}
    </div>
  );
}
