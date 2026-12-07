"use client";

import { useFormStatus } from "react-dom";
import { refreshData } from "@/app/(app)/actions";
import { RefreshIcon } from "./icons";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="pb-btn pb-btn-secondary" disabled={pending} aria-live="polite">
      <RefreshIcon size={16} className={pending ? "animate-spin" : undefined} />
      {pending ? "Refreshing…" : "Refresh"}
    </button>
  );
}

export function RefreshButton() {
  return (
    <form action={refreshData}>
      <SubmitButton />
    </form>
  );
}
