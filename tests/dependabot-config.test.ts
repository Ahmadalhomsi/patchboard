import { describe, expect, it } from "vitest";
import { detectEcosystems, groupedSecurityConfig, groupsSecurityUpdates } from "@/lib/dependabot-config";

describe("detectEcosystems", () => {
  it("maps root files to Dependabot ecosystems, once each", () => {
    expect(detectEcosystems(["package.json", "pnpm-lock.yaml", "README.md"], true)).toEqual(["npm", "github-actions"]);
    expect(detectEcosystems(["pyproject.toml", "requirements.txt", "Dockerfile"], false)).toEqual(["pip"]);
    expect(detectEcosystems(["README.md"], false)).toEqual([]);
  });
});

describe("groupedSecurityConfig", () => {
  it("groups security fixes per ecosystem and keeps version updates off", () => {
    const yml = groupedSecurityConfig(["npm", "github-actions"]);
    expect(yml).toContain("version: 2");
    expect(yml).toContain('  - package-ecosystem: "npm"');
    expect(yml).toContain('  - package-ecosystem: "github-actions"');
    expect(yml.match(/open-pull-requests-limit: 0/g)).toHaveLength(2);
    expect(yml.match(/applies-to: security-updates/g)).toHaveLength(2);
    expect(groupsSecurityUpdates(yml)).toBe(true);
  });

  it("recognizes existing grouped configs, quoted or not", () => {
    expect(groupsSecurityUpdates("groups:\n  x:\n    applies-to: 'security-updates'")).toBe(true);
    expect(groupsSecurityUpdates("version: 2\nupdates: []")).toBe(false);
  });
});
