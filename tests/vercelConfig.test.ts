import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import vercelHandler from "../api/index.js";
import { app } from "../server/index.js";
import { getStateFilePath, isEphemeralServerlessState } from "../server/state.js";

describe("Vercel deployment config, Express function, and ephemeral state", () => {
  const prevEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...prevEnv };
  });

  it("configures vercel.json with Vite dist output and /api/* rewrite before SPA fallback", () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), "vercel.json"), "utf8");
    const cfg = JSON.parse(raw) as {
      framework: string;
      buildCommand: string;
      outputDirectory: string;
      functions?: Record<string, { includeFiles?: string }>;
      rewrites: Array<{ source: string; destination: string }>;
    };

    expect(cfg.framework).toBe("vite");
    expect(cfg.buildCommand).toBe("npm run build");
    expect(cfg.outputDirectory).toBe("dist");
    expect(cfg.functions?.["api/index.ts"]?.includeFiles).toBe("migrations/**");
    expect(cfg.rewrites).toEqual([
      { source: "/api/(.*)", destination: "/api/index" },
      { source: "/((?!api/).*)", destination: "/index.html" },
    ]);
  });

  it("exports the Express app from api/index.ts for Vercel Functions", () => {
    expect(vercelHandler).toBe(app);
  });

  it("routes Demo ledger state to os.tmpdir() on Vercel instead of read-only cwd", () => {
    delete process.env.NERA_STATE_FILE;
    delete process.env.VERCEL;
    expect(isEphemeralServerlessState()).toBe(false);
    expect(getStateFilePath()).toBe(path.resolve(process.cwd(), ".nera-state.json"));

    process.env.VERCEL = "1";
    expect(isEphemeralServerlessState()).toBe(true);
    expect(getStateFilePath()).toBe(path.join(os.tmpdir(), "nera-state.json"));
  });
});
