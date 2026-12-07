import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Encrypts small secrets (the GitHub App private key) for storage in the
 * database: AES-256-GCM with a key derived from AUTH_SECRET via HKDF.
 * Changing AUTH_SECRET makes stored secrets unreadable (by design).
 */

const VERSION = "v1";

function deriveKey(secret: string, purpose: string): Buffer {
  if (!secret || secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters to encrypt secrets.");
  return Buffer.from(hkdfSync("sha256", secret, "patchboard", purpose, 32));
}

export function seal(plaintext: string, secret: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret, purpose), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `${VERSION}:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
}

export function open(sealed: string, secret: string, purpose: string): string {
  const [version, payload] = sealed.split(":");
  if (version !== VERSION || !payload) throw new Error("Unknown secret format.");
  const raw = Buffer.from(payload, "base64");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret, purpose), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
