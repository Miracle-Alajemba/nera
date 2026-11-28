import { describe, expect, it } from "vitest";
import { parseRoute, routeToPath } from "../src/lib/routes.js";

describe("Nera lightweight routing", () => {
  it("parses root and payout desk routes cleanly", () => {
    expect(parseRoute("/")).toEqual({ view: "landing", section: "desk" });
    expect(parseRoute("/desk")).toEqual({ view: "desk", section: "desk" });
    expect(parseRoute("/desk/")).toEqual({ view: "desk", section: "desk" });
    expect(parseRoute("/desk/activity")).toEqual({ view: "desk", section: "activity" });
    expect(parseRoute("/desk/permissions")).toEqual({ view: "desk", section: "permissions" });
    expect(parseRoute("/desk/identity")).toEqual({ view: "desk", section: "identity" });
    expect(parseRoute("/desk/setup")).toEqual({ view: "desk", section: "setup" });
    expect(parseRoute("/unknown")).toEqual({ view: "landing", section: "desk" });
  });

  it("serializes views and sections back to canonical paths", () => {
    expect(routeToPath("landing")).toBe("/");
    expect(routeToPath("desk", "desk")).toBe("/desk");
    expect(routeToPath("desk", "permissions")).toBe("/desk/permissions");
  });
});
