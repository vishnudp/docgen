import type { Workspace } from "./types";

/** An item of the menu of a project (backend/app/domain/project_menu.py). An administrator of the organisation can switch each one off. */
export type MenuKey = "pipeline" | "library" | "docs" | "gap" | "manual" | "settings";
export const MENU_TITLE: Record<MenuKey, string> = { pipeline: "Pipeline", library: "Features and documents", docs: "Docs site", gap: "GAP analysis", manual: "User Manual and Gap Analysis with Playwright", settings: "Settings" };
export const offers = (p: Pick<Workspace, "menu_off"> | null | undefined, key: MenuKey) => !p?.menu_off?.includes(key);
/** Where a project opens. */
export const firstPage = (p: Workspace | undefined, works: boolean): "library" | "pipeline" | "docs" | "settings" =>
  (works ? (["library", "pipeline", "docs", "settings"] as const).find((k) => offers(p, k)) : undefined) ?? "docs";
