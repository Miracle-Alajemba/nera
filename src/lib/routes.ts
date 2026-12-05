import type { NavSection } from "../components/Sidebar.js";

export interface AppRoute {
  view: "landing" | "desk";
  section: NavSection;
}

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return { view: "landing", section: "desk" };
  if (clean === "/desk/activity") return { view: "desk", section: "activity" };
  if (clean === "/desk/permissions") return { view: "desk", section: "permissions" };
  if (clean === "/desk/identity") return { view: "desk", section: "identity" };
  if (clean === "/desk/setup") return { view: "desk", section: "setup" };
  if (clean === "/desk/docs") return { view: "desk", section: "docs" };
  if (clean === "/desk" || clean === "/app") return { view: "desk", section: "desk" };
  return { view: "landing", section: "desk" };
}

export function routeToPath(view: "landing" | "desk", section: NavSection = "desk"): string {
  if (view === "landing") return "/";
  return section === "desk" ? "/desk" : `/desk/${section}`;
}
