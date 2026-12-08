"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { enableDependabotAction, groupDependabotAction } from "@/app/(app)/repositories/actions";
import { AlertTriangleIcon, CheckCircleIcon } from "./icons";

/**
 * One repository: "enable" turns on Dependabot alerts + security updates (and
 * groups fix PRs); "group" only groups fix PRs. Both are audited server actions.
 */
export function EnableDependabotButton({ fullName, mode = "enable" }: { fullName: string; mode?: "enable" | "group" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="pb-btn pb-btn-primary pb-btn-sm"
        disabled={pending || result?.ok === true}
        onClick={() =>
          startTransition(async () => {
            const res =
              mode === "group"
                ? await groupDependabotAction({ repos: [fullName] })
                : await enableDependabotAction({ repos: [fullName], group: true });
            setResult(res.ok ? { ok: true, text: res.data.message } : { ok: false, text: res.error });
            if (res.ok) router.refresh();
          })
        }
      >
        {mode === "group"
          ? pending
            ? "Grouping…"
            : result?.ok
              ? "Grouped"
              : "Group fix PRs for this repository"
          : pending
            ? "Turning on…"
            : result?.ok
              ? "Turned on"
              : "Turn on Dependabot security updates"}
      </button>
      {result ? (
        <span role="status" className={`inline-flex items-start gap-1.5 text-sm ${result.ok ? "text-fg" : "text-risk"}`}>
          {result.ok ? (
            <CheckCircleIcon size={14} className="mt-0.5 shrink-0 text-ok" />
          ) : (
            <AlertTriangleIcon size={14} className="mt-0.5 shrink-0" />
          )}
          {result.text}
        </span>
      ) : null}
    </div>
  );
}
