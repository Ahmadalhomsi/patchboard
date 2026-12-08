import { describe, expect, it } from "vitest";
import { dependabotReposSchema, dependabotState, describeEnableResults, needsTurningOn } from "@/lib/dependabot";

const s = (alerts: boolean | null, securityUpdates: boolean | null, paused = false) => ({
  fullName: "acme/x",
  alerts,
  securityUpdates,
  paused,
  grouped: false,
});

describe("dependabotState", () => {
  it("reads the two settings into one state", () => {
    expect(dependabotState(s(true, true))).toBe("on");
    expect(dependabotState(s(true, false))).toBe("partial");
    expect(dependabotState(s(true, true, true))).toBe("partial");
    expect(dependabotState(s(false, false))).toBe("off");
    expect(dependabotState(s(false, null))).toBe("off");
    expect(dependabotState(s(true, null))).toBe("unknown");
    expect(dependabotState(s(null, null))).toBe("unknown");
    expect(dependabotState(undefined)).toBe("unknown");
  });

  it("offers turning on unless it's fully on", () => {
    expect(needsTurningOn(s(true, true))).toBe(false);
    expect(needsTurningOn(s(true, false))).toBe(true);
    expect(needsTurningOn(s(null, null))).toBe(true);
  });
});

describe("dependabotReposSchema", () => {
  it("accepts owner/name only", () => {
    expect(dependabotReposSchema.safeParse({ repos: ["acme/site"] }).success).toBe(true);
    expect(dependabotReposSchema.safeParse({ repos: ["acme/../x"] }).success).toBe(false);
    expect(dependabotReposSchema.safeParse({ repos: ["acme"] }).success).toBe(false);
    expect(dependabotReposSchema.safeParse({ repos: [] }).success).toBe(false);
  });
});

describe("describeEnableResults", () => {
  it("summarizes successes and the first failure reason", () => {
    expect(
      describeEnableResults(
        [
          { fullName: "acme/a", ok: true },
          { fullName: "acme/b", ok: true },
          { fullName: "acme/c", ok: false, error: "Needs Administration permission." },
        ],
        "as @me",
      ),
    ).toBe("Turned on Dependabot for 2 repositories (as @me). 1 failed: acme/c. Needs Administration permission.");
  });
});
