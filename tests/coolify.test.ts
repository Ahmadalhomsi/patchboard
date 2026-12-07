import { afterEach, describe, expect, it, vi } from "vitest";
import { coolifyLink, describeAppStatus, describeDeployment, normalizeGitRepository } from "@/lib/coolify-utils";

describe("normalizeGitRepository", () => {
  it.each([
    ["acme/web", "acme/web"],
    ["Acme/Web", "acme/web"],
    ["https://github.com/acme/web", "acme/web"],
    ["https://github.com/acme/web.git", "acme/web"],
    ["git@github.com:acme/web.git", "acme/web"],
    ["https://github.com/acme/web/", "acme/web"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeGitRepository(input)).toBe(expected);
  });

  it("returns null for unusable values", () => {
    expect(normalizeGitRepository(null)).toBeNull();
    expect(normalizeGitRepository("")).toBeNull();
    expect(normalizeGitRepository("just-a-name")).toBeNull();
  });
});

describe("deployment status", () => {
  it("never uses red (security) for a failed deploy", () => {
    expect(describeDeployment("failed")).toEqual({ tone: "attention", label: "Deploy failed" });
    expect(describeDeployment("finished")).toEqual({ tone: "ok", label: "Deployed" });
    expect(describeDeployment("in_progress").tone).toBe("neutral");
    expect(describeDeployment(null).label).toBe("Unknown");
  });

  it("formats app status", () => {
    expect(describeAppStatus("running:healthy")).toBe("Running (healthy)");
    expect(describeAppStatus("exited:unknown")).toBe("Exited");
    expect(describeAppStatus(null)).toBe("Unknown");
  });
});

describe("coolifyLink", () => {
  const base = "https://coolify.example.com";
  it("resolves relative paths inside the instance", () => {
    expect(coolifyLink(base, "/project/x/deployment/y")).toBe("https://coolify.example.com/project/x/deployment/y");
  });
  it("never links outside the configured instance", () => {
    expect(coolifyLink(base, "https://evil.example/phish")).toBe(base);
    expect(coolifyLink(base, "//evil.example/x")).toBe(base);
    expect(coolifyLink(base, null)).toBe(base);
  });
});

describe("deployNoteFor", async () => {
  const { deployNoteFor } = await import("@/lib/coolify");
  const app = (name: string, branch: string | null, autoDeploy: boolean | null) => ({
    uuid: name, name, repo: "acme/web", branch, appStatus: "Running", autoDeploy, url: null, latest: null,
  });

  it("names the app that auto-deploys from the merged branch", () => {
    expect(deployNoteFor([app("web-prod", "main", true)], "main")).toBe(
      "Coolify app “web-prod” deploys automatically from main: merging will start a deployment.",
    );
  });

  it("says when auto-deploy is off, and ignores other branches", () => {
    expect(deployNoteFor([app("web", "main", false)], "main")).toContain("auto-deploy is off");
    expect(deployNoteFor([app("staging", "develop", true)], "main")).toBeNull();
    expect(deployNoteFor([], "main")).toBeNull();
  });
});

describe("getCoolifyConfig", async () => {
  const { getCoolifyConfig } = await import("@/lib/config");
  afterEach(() => vi.unstubAllEnvs());

  it("ignores the COOLIFY_URL that Coolify injects into every app", () => {
    vi.stubEnv("COOLIFY_URL", "https://patchboard.example.com");
    vi.stubEnv("COOLIFY_API_URL", "");
    vi.stubEnv("COOLIFY_API_TOKEN", "");
    expect(getCoolifyConfig()).toEqual({ enabled: false });
  });

  it("is enabled with COOLIFY_API_URL and COOLIFY_API_TOKEN", () => {
    vi.stubEnv("COOLIFY_API_URL", "https://coolify.example.com/");
    vi.stubEnv("COOLIFY_API_TOKEN", "token");
    expect(getCoolifyConfig()).toEqual({ enabled: true, url: "https://coolify.example.com", token: "token" });
  });

  it("asks for the missing half", () => {
    vi.stubEnv("COOLIFY_API_URL", "https://coolify.example.com");
    vi.stubEnv("COOLIFY_API_TOKEN", "");
    expect(getCoolifyConfig()).toMatchObject({ enabled: false, problem: expect.stringContaining("COOLIFY_API_TOKEN") });
  });
});
