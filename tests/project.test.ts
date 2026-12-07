import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(path.join(root, dir))) {
    const rel = path.join(dir, entry);
    if (["node_modules", ".next", "generated"].includes(entry)) continue;
    if (statSync(path.join(root, rel)).isDirectory()) out.push(...sourceFiles(rel));
    else if (/\.(ts|tsx|sh)$/.test(entry)) out.push(rel);
  }
  return out;
}

describe("project consistency", () => {
  it("Dockerfile uses the same pnpm version as package.json", () => {
    const pkg = JSON.parse(read("package.json"));
    const pinned = String(pkg.packageManager).replace(/^pnpm@/, "").split("+")[0];
    const docker = read("Dockerfile").match(/ARG PNPM_VERSION=(\S+)/)?.[1];
    expect(docker).toBe(pinned);
  });

  it(".env.example documents every environment variable the app reads", () => {
    const example = read(".env.example");
    const files = [
      ...sourceFiles("app"),
      ...sourceFiles("lib"),
      ...sourceFiles("components"),
      "auth.ts",
      "proxy.ts",
      "docker-entrypoint.sh",
    ];
    const used = new Set<string>();
    for (const f of files) {
      const src = read(f);
      for (const m of src.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) used.add(m[1]);
      for (const m of src.matchAll(/(?:env|intEnv|readLimit)\("([A-Z][A-Z0-9_]+)"/g)) used.add(m[1]);
      for (const m of src.matchAll(/\$\{?([A-Z][A-Z0-9_]+)(?::-[^}]*)?\}?/g)) {
        if (f.endsWith(".sh")) used.add(m[1]);
      }
    }
    used.delete("NODE_ENV");
    const missing = [...used].filter((name) => !new RegExp(`^${name}=`, "m").test(example));
    expect(missing).toEqual([]);
  });
});
