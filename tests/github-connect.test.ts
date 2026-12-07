import { describe, expect, it } from "vitest";
import { buildManifest, githubWebUrl, manifestFormAction } from "@/lib/github/manifest";
import { open, seal } from "@/lib/secret-box";

const SECRET = "x".repeat(40);

describe("secret box", () => {
  it("round-trips and uses a fresh IV every time", () => {
    const a = seal("-----BEGIN PRIVATE KEY-----abc", SECRET, "p");
    const b = seal("-----BEGIN PRIVATE KEY-----abc", SECRET, "p");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1:")).toBe(true);
    expect(open(a, SECRET, "p")).toBe("-----BEGIN PRIVATE KEY-----abc");
  });

  it("fails with a different AUTH_SECRET, purpose, or tampered data", () => {
    const sealed = seal("secret", SECRET, "p");
    expect(() => open(sealed, "y".repeat(40), "p")).toThrow();
    expect(() => open(sealed, SECRET, "other")).toThrow();
    const tampered = `v1:${Buffer.from(Buffer.from(sealed.slice(3), "base64").map((b, i) => (i === 30 ? b ^ 1 : b))).toString("base64")}`;
    expect(() => open(tampered, SECRET, "p")).toThrow();
  });

  it("refuses a short secret", () => {
    expect(() => seal("x", "short", "p")).toThrow();
  });
});

describe("github web url", () => {
  it.each([
    [undefined, "https://github.com"],
    ["https://api.github.com", "https://github.com"],
    ["https://github.example.com/api/v3", "https://github.example.com"],
    ["http://127.0.0.1:4010", "http://127.0.0.1:4010"],
  ])("%s → %s", (api, web) => {
    expect(githubWebUrl(api)).toBe(web);
  });
});

describe("manifest", () => {
  const m = buildManifest("https://pb.example.com/", "a1b2");

  it("requests exactly Patchboard's permissions, no webhook, private", () => {
    expect(m.default_permissions).toEqual({
      metadata: "read",
      contents: "write",
      pull_requests: "write",
      checks: "read",
      vulnerability_alerts: "read",
      workflows: "write",
    });
    expect(m.hook_attributes.active).toBe(false);
    expect(m.default_events).toEqual([]);
    expect(m.public).toBe(false);
    expect(m.request_oauth_on_install).toBe(false);
  });

  it("sends the user back to Patchboard", () => {
    expect(m.redirect_url).toBe("https://pb.example.com/setup/github/callback");
    expect(m.setup_url).toBe("https://pb.example.com/setup");
    expect(m.name.length).toBeLessThanOrEqual(34);
  });

  it("targets a personal account or an organization", () => {
    expect(manifestFormAction("https://github.com", null, "s t")).toBe("https://github.com/settings/apps/new?state=s%20t");
    expect(manifestFormAction("https://github.com", "acme", "s")).toBe(
      "https://github.com/organizations/acme/settings/apps/new?state=s",
    );
  });
});
