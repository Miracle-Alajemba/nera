import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LandingPage } from "../src/components/LandingPage.js";
import { TopBar } from "../src/components/TopBar.js";
import {
  THEME_STORAGE_KEY,
  THEME_TRANSITION_MS,
  applyTheme,
  getInitialTheme,
  persistTheme,
  runThemeTransition,
} from "../src/lib/theme.js";

describe("Light and Dark theme switching and persistence", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "window", {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "document", {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
  });

  it("defaults to light and persists/restores dark theme across reloads", () => {
    const store = new Map<string, string>();
    const attrs = new Map<string, string>();
    const styleObj: { colorScheme?: string } = {};

    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
        },
      },
      configurable: true,
      writable: true,
    });

    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: {
          setAttribute: (k: string, v: string) => {
            attrs.set(k, v);
          },
          style: styleObj,
        },
      },
      configurable: true,
      writable: true,
    });

    // Default is light
    expect(getInitialTheme()).toBe("light");

    // Persist and apply dark
    persistTheme("dark");
    applyTheme("dark");
    expect(store.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(attrs.get("data-theme")).toBe("dark");
    expect(styleObj.colorScheme).toBe("dark");

    // Reload reads dark
    expect(getInitialTheme()).toBe("dark");

    // Switch back to light
    persistTheme("light");
    applyTheme("light");
    expect(getInitialTheme()).toBe("light");
    expect(attrs.get("data-theme")).toBe("light");
    expect(styleObj.colorScheme).toBe("light");
  });

  it("renders accessible theme toggle in TopBar and LandingPage", () => {
    const lightTopBar = renderToStaticMarkup(
      <TopBar
        activeSection="desk"
        mode="demo"
        onNavigateLanding={vi.fn()}
        onOpenMobileMenu={vi.fn()}
        notifications={[]}
        ownerWallet={{ status: "disconnected" }}
        onConnectWallet={vi.fn()}
        onDisconnectWallet={vi.fn()}
        theme="light"
        onToggleTheme={vi.fn()}
      />,
    );
    expect(lightTopBar).toContain('aria-label="Switch to dark theme"');
    expect(lightTopBar).toContain('aria-pressed="false"');

    const darkTopBar = renderToStaticMarkup(
      <TopBar
        activeSection="activity"
        mode="demo"
        onNavigateLanding={vi.fn()}
        onOpenMobileMenu={vi.fn()}
        notifications={[]}
        ownerWallet={{ status: "disconnected" }}
        onConnectWallet={vi.fn()}
        onDisconnectWallet={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />,
    );
    expect(darkTopBar).toContain('aria-label="Switch to light theme"');
    expect(darkTopBar).toContain('aria-pressed="true"');
    expect(darkTopBar).toContain("theme-toggle-icon");

    const landingHtml = renderToStaticMarkup(
      <LandingPage onOpenDesk={vi.fn()} theme="dark" onToggleTheme={vi.fn()} />,
    );
    expect(landingHtml).toContain('aria-label="Switch to light theme"');
    expect(landingHtml).toContain('aria-pressed="true"');
    expect(landingHtml).toContain("theme-toggle-icon");
  });

  it("animates theme switches via View Transitions or CSS class and skips animation under prefers-reduced-motion", () => {
    vi.useFakeTimers();
    const classSet = new Set<string>();
    const attrs = new Map<string, string>();
    const styleObj: { colorScheme?: string } = {};
    let reduced = false;

    Object.defineProperty(globalThis, "window", {
      value: {
        matchMedia: () => ({ matches: reduced }),
        setTimeout: globalThis.setTimeout,
      },
      configurable: true,
      writable: true,
    });

    // 1. CSS fallback when startViewTransition is unavailable
    Object.defineProperty(globalThis, "document", {
      value: {
        documentElement: {
          setAttribute: (k: string, v: string) => attrs.set(k, v),
          style: styleObj,
          classList: {
            add: (c: string) => classSet.add(c),
            remove: (c: string) => classSet.delete(c),
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const commitSpy = vi.fn();
    runThemeTransition("dark", commitSpy);
    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(classSet.has("theme-transitioning")).toBe(true);
    vi.advanceTimersByTime(THEME_TRANSITION_MS);
    expect(classSet.has("theme-transitioning")).toBe(false);

    // 2. View Transitions path when supported
    const startViewTransition = vi.fn((cb: () => void) => {
      cb();
      return {};
    });
    Object.defineProperty(globalThis, "document", {
      value: {
        startViewTransition,
        documentElement: {
          setAttribute: (k: string, v: string) => attrs.set(k, v),
          style: styleObj,
          classList: {
            add: (c: string) => classSet.add(c),
            remove: (c: string) => classSet.delete(c),
          },
        },
      },
      configurable: true,
      writable: true,
    });

    const vtCommit = vi.fn();
    runThemeTransition("light", vtCommit);
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(vtCommit).toHaveBeenCalledTimes(1);
    expect(attrs.get("data-theme")).toBe("light");

    // 3. prefers-reduced-motion: reduce skips startViewTransition and CSS transition class
    reduced = true;
    const reducedCommit = vi.fn();
    runThemeTransition("dark", reducedCommit);
    expect(reducedCommit).toHaveBeenCalledTimes(1);
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(classSet.has("theme-transitioning")).toBe(false);

    vi.useRealTimers();
  });
});
