import { describe, expect, it } from "vitest";
import { isEmailAllowed, parseEmailList } from "@/lib/allowlist";

describe("allowlist", () => {
  it("parses comma, space and semicolon separated emails, case-insensitively", () => {
    const list = parseEmailList(" Alice@Example.com, bob@example.com;carol@example.org\n");
    expect([...list]).toEqual(["alice@example.com", "bob@example.com", "carol@example.org"]);
  });

  it("ignores junk entries", () => {
    expect(parseEmailList("not-an-email, ,@,a@b").size).toBe(1);
  });

  it("fails closed when empty", () => {
    expect(isEmailAllowed("alice@example.com", parseEmailList(""))).toBe(false);
    expect(isEmailAllowed("alice@example.com", parseEmailList(undefined))).toBe(false);
  });

  it("matches exact emails only", () => {
    const list = parseEmailList("alice@example.com");
    expect(isEmailAllowed("ALICE@example.com", list)).toBe(true);
    expect(isEmailAllowed("alice@example.com.evil.com", list)).toBe(false);
    expect(isEmailAllowed("xalice@example.com", list)).toBe(false);
    expect(isEmailAllowed(null, list)).toBe(false);
  });
});
