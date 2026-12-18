import { createContext, useContext } from "react";
import type { Me } from "./types";

export const ROLE_TEXT: Record<string, string> = {
  admin: "Administrator", documentation_lead: "Documentation lead", technical_reviewer: "Technical reviewer",
  product_reviewer: "Product reviewer", read_only: "Reader",
};
export const EDIT_ROLES = ["admin", "documentation_lead", "technical_reviewer", "product_reviewer"];

const NOBODY: Me = { mode: "local", user: null, display_name: null, is_admin: false, roles: {} };
export const MeContext = createContext<{ me: Me; reload: () => Promise<void> }>({ me: NOBODY, reload: async () => undefined });
export const useMe = () => useContext(MeContext);

export const rolesIn = (me: Me, wsId: string | null | undefined): string[] => (wsId && (me.mode === "password" && me.is_admin ? EDIT_ROLES : me.roles[wsId])) || [];
/** Without sign-in the app shows everything; what a person may do is checked when they do it. */
export const canWork = (me: Me, wsId: string | null | undefined) => me.mode === "local" || me.is_admin || rolesIn(me, wsId).some((r) => EDIT_ROLES.includes(r));
export const canWorkSomewhere = (me: Me) => me.mode === "local" || me.is_admin || Object.keys(me.roles).some((w) => canWork(me, w));
export const has = (me: Me, wsId: string, ...roles: string[]) =>
  (me.mode === "password" && me.is_admin) || rolesIn(me, wsId).some((r) => roles.includes(r));
