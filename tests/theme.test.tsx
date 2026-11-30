import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LandingPage } from "../src/components/LandingPage.js";
import { TopBar } from "../src/components/TopBar.js";
import {
  THEME_STORAGE_KEY,
  applyTheme,
  getInitialTheme,
  persistTheme,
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

    const landingHtml = renderToStaticMarkup(
      <LandingPage onOpenDesk={vi.fn()} theme="dark" onToggleTheme={vi.fn()} />,
    );
    expect(landingHtml).toContain('aria-label="Switch to light theme"');
    expect(landingHtml).toContain('aria-pressed="true"');
  });
});
