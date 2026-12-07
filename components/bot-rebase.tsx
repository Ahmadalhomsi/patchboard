"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { askBotAction } from "@/app/(app)/repos/[owner]/[repo]/actions";
import type { BotCommand } from "@/lib/github/merge-rules";
import { ConfirmDialog } from "./confirm-dialog";
import { CopyCommand } from "./copy-command";
import { AlertTriangleIcon, CheckCircleIcon, ExternalLinkIcon, RefreshIcon } from "./icons";

type Props = {
  owner: string;
  repo: string;
  number: number;
  htmlUrl: string;
  bot: "dependabot" | "renovate";
  /** Why the PR is stuck, in plain words. */
  help: string;
  /** Dependabot needs GITHUB_USER_TOKEN; Renovate works through the App. */
  oneClick: boolean;
};

/** Rebase / Recreate for a stuck update PR, right where the Merge button is. */
export function BotRebase({ owner, repo, number, htmlUrl, bot, help, oneClick }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmRecreate, setConfirmRecreate] = useState(false);

  const ask = (command: BotCommand) =>
    startTransition(async () => {
      const res = await askBotAction({ owner, repo, number, command });
      setResult(res.ok ? { ok: true, message: res.data.message } : { ok: false, message: res.error });
      setConfirmRecreate(false);
      if (res.ok) router.refresh();
    });

  const asked = result?.ok === true;

  return (
    <div className="mt-3 rounded-md bg-surface-muted p-3 text-sm">
      <p className="text-fg-muted">{help}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {oneClick ? (
          <>
            <button
              type="button"
              className="pb-btn pb-btn-secondary pb-btn-sm"
              disabled={pending || asked}
              onClick={() => ask("rebase")}
            >
              <RefreshIcon size={14} />
              {asked ? "Asked" : pending ? "Asking…" : `Ask ${bot === "renovate" ? "Renovate" : "Dependabot"} to rebase`}
            </button>
            {bot === "dependabot" ? (
              <button
                type="button"
                className="pb-btn pb-btn-ghost pb-btn-sm"
                disabled={pending || asked}
                onClick={() => setConfirmRecreate(true)}
              >
                Recreate
              </button>
            ) : null}
          </>
        ) : (
          <CopyCommand command="@dependabot rebase" />
        )}
        <a href={htmlUrl} className="pb-link ml-auto inline-flex items-center gap-1" rel="noreferrer">
          Open PR on GitHub <ExternalLinkIcon size={12} />
        </a>
      </div>
      {!oneClick ? (
        <p className="mt-2 text-xs text-fg-subtle">
          Post that comment on the PR. For one-click buttons here, set <code className="font-mono">GITHUB_USER_TOKEN</code>{" "}
          (see Setup): Dependabot only takes commands from people, not from Patchboard&apos;s GitHub App.
        </p>
      ) : null}
      {result ? (
        <p role="status" className={`mt-2 flex items-center gap-1.5 ${result.ok ? "text-ok" : "text-risk"}`}>
          {result.ok ? <CheckCircleIcon size={14} /> : <AlertTriangleIcon size={14} />}
          <span className="text-fg">{result.message}</span>
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmRecreate}
        title={`Recreate PR #${number}?`}
        confirmLabel="Recreate"
        busy={pending}
        onConfirm={() => ask("recreate")}
        onClose={() => setConfirmRecreate(false)}
      >
        <p className="text-sm text-fg-muted">
          Dependabot throws the PR&apos;s branch away and builds it again from scratch. Use this when Rebase didn&apos;t
          help. Any commits someone added to the PR by hand are lost.
        </p>
      </ConfirmDialog>
    </div>
  );
}
