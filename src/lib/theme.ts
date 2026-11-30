export type ThemeMode = "light" | "dark";

export const THEME_STORAGE_KEY = "nera-theme";
export const THEME_TRANSITION_MS = 220;

export function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return stored === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", theme);
  document.documentElement.style.colorScheme = theme;
}

export function persistTheme(theme: ThemeMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions)
  }
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (updateCallback: () => void) => { finished?: Promise<void> };
};

export function runThemeTransition(nextTheme: ThemeMode, commitTheme: () => void): void {
  if (typeof document === "undefined" || prefersReducedMotion()) {
    commitTheme();
    return;
  }

  const doc = document as ViewTransitionDoc;
  if (typeof doc.startViewTransition === "function") {
    doc.startViewTransition(() => {
      applyTheme(nextTheme);
      commitTheme();
    });
    return;
  }

  const root = document.documentElement;
  root.classList.add("theme-transitioning");
  commitTheme();
  window.setTimeout(() => {
    root.classList.remove("theme-transitioning");
  }, THEME_TRANSITION_MS);
}
