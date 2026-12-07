"use server";

import { revalidatePath } from "next/cache";
import { invalidate } from "@/lib/cache";
import { readLimiter } from "@/lib/rate-limit";
import { requireUser } from "@/lib/session";

/** Drops cached GitHub data so the next render fetches fresh results. */
export async function refreshData(): Promise<void> {
  const user = await requireUser();
  if (!readLimiter().check(`refresh:${user.email}`).ok) return;
  invalidate("gh:");
  invalidate("coolify:");
  revalidatePath("/", "layout");
}
