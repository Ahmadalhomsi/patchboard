import "server-only";
import { headers } from "next/headers";

/**
 * The address people use to reach Patchboard: AUTH_URL if set, otherwise the
 * forwarded host and protocol from the reverse proxy.
 */
export async function publicBaseUrl(): Promise<string> {
  const configured = process.env.AUTH_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall through to request headers
    }
  }
  const h = await headers();
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
