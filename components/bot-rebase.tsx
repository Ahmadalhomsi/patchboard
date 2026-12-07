"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { askBotAction } from "@/app/(app)/repos/[owner]/[repo]/actions";
import { relativeTime } from "@/lib/format";
import { DEPENDABOT_REBASE_DAYS, type BotAsk, type BotCommand, type StuckStep } from "@/lib/github/merge-rules";
import { ConfirmDialog } from "./confirm-dialog";
import { CopyCommand } from "./copy-command";
import { AlertTriangleIcon, ClockIcon, ExternalLinkIcon, RefreshIcon } from "./icons";

type Props = {
  owner: string;
  repo: string;
  number: number;
  htmlUrl: string;
  baseRef: string;
  bot: "dependabot" | "renovate";
  step: StuckStep;
  ask: BotAsk | null;
  ageDays: number;
  /** Dependabot needs GITHUB_USER_TOKEN; Renovate works through the App. */
  oneClick: boolean;
};

/**
 * A guided fix for an update PR that can't merge because it's out of date.
 * One obvious next step at a time: Fix → wait → Start over → fix on GitHub.
 */
export function BotRebase({ owner, repo, number, htmlUrl, baseRef, bot, step, ask, ageDays, oneClick }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [confirmStartOver, setConfirmStartOver] = useState(false);
  const name = bot === "renovate" ? "Renovate" : "Dependabot";

  const ask_ = (command: BotCommand) =>
    startTransition(async () => {
      setError(null);
      const res = await askBotAction({ owner, repo, number, command });
      setConfirmStartOver(false);
      if (res.ok) {
        setSent(true);
        router.refresh(); // the page comes back in the "waiting" step
      } else {
        setError(res.error);
      }
    });

  // Never picked up: ask again rather than escalating to a recreate.
  const ignored = step === "start-over" && ask !== null && !ask.seen;
  const command: BotCommand = step === "start-over" && !ignored ? "recreate" : "rebase";
  const busyLabel = pending ? "Asking…" : sent ? "Asked" : null;

  return (
    <div className="mt-3 rounded-md bg-surface-muted p-3 text-sm">
      {step === "fix" ? (
        <>
          <p className="text-fg">
            {baseRef} changed after this PR was made, so it has to be rebuilt before it can merge. {name} does that for
            you.
          </p>
          {bot === "dependabot" && ageDays > DEPENDABOT_REBASE_DAYS ? (
            <p className="mt-1 text-xs text-fg-subtle">
              It won&apos;t do it by itself anymore: Dependabot stops after {DEPENDABOT_REBASE_DAYS} days.
            </p>
          ) : null}
        </>
      ) : step === "waiting" ? (
        <p className="flex items-start gap-1.5 text-fg">
          <ClockIcon size={16} className="mt-0.5 shrink-0 text-fg-subtle" />
          <span>
            {ask ? `Asked ${name} ${relativeTime(ask.at)}` : `Asked ${name}`}
            {ask && bot === "dependabot" ? (ask.seen ? " and it's working on it (👍 on the comment)." : ", and it hasn't picked it up yet (no 👍 on the comment). It can take a while when GitHub is busy.") : "."}{" "}
            Rebuilding takes a few minutes. Press <strong className="font-semibold">Refresh</strong> at the top to check.
            Merge turns on when it&apos;s done and checks pass.
          </span>
        </p>
      ) : step === "start-over" ? (
        ask && !ask.seen ? (
          <p className="flex items-start gap-1.5 text-fg">
            <AlertTriangleIcon size={16} className="mt-0.5 shrink-0 text-warn" />
            <span>
              Dependabot never picked up the request from {relativeTime(ask.at)} (no 👍 on the comment). It only
              listens to accounts that can push to this repository: check on the Setup page which account the token
              belongs to. Then try again; if it still doesn&apos;t react, open the PR on GitHub.
            </span>
          </p>
        ) : (
          <p className="text-fg">
            Rebuilding didn&apos;t fix it. Next step: <strong className="font-semibold">start over</strong>. Dependabot
            throws away this PR&apos;s branch and builds it again from scratch, with the same updates.
          </p>
        )
      ) : (
        <p className="flex items-start gap-1.5 text-fg">
          <AlertTriangleIcon size={16} className="mt-0.5 shrink-0 text-warn" />
          <span>
            {name} couldn&apos;t fix this one by itself. Open the PR on GitHub and read its last message; it usually
            says why (for example, someone edited the PR, or the update needs a change in your code).
          </span>
        </p>
      )}

      {ask?.reply && step !== "fix" ? (
        <blockquote className="mt-2 border-l border-border pl-3 text-fg-muted">
          <span className="text-xs text-fg-subtle">{name} replied: </span>
          {ask.reply}
        </blockquote>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {step === "fix" || step === "start-over" ? (
          oneClick ? (
            <button
              type="button"
              className="pb-btn pb-btn-primary pb-btn-sm"
              disabled={pending || sent}
              onClick={() => (command === "recreate" ? setConfirmStartOver(true) : ask_("rebase"))}
            >
              <RefreshIcon size={14} />
              {busyLabel ?? (command === "recreate" ? "Start over" : ignored ? "Try again" : "Fix this PR")}
            </button>
          ) : (
            <CopyCommand command={`@dependabot ${command}`} />
          )
        ) : null}
        <a href={htmlUrl} className="pb-link ml-auto inline-flex items-center gap-1" rel="noreferrer">
          Open PR on GitHub <ExternalLinkIcon size={12} />
        </a>
      </div>

      {!oneClick && (step === "fix" || step === "start-over") ? (
        <p className="mt-2 text-xs text-fg-subtle">
          Copy this, paste it as a comment on the PR, and press Refresh here after a few minutes. For a one-click button
          instead, add <code className="font-mono">GITHUB_USER_TOKEN</code> (see Setup).
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-risk">
          <AlertTriangleIcon size={14} className="mt-0.5 shrink-0" />
          <span className="text-fg">{error}</span>
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmStartOver}
        title="Start this PR over?"
        confirmLabel="Start over"
        busy={pending}
        onConfirm={() => ask_("recreate")}
        onClose={() => setConfirmStartOver(false)}
      >
        <p className="text-sm text-fg-muted">
          Dependabot rebuilds PR #{number} from scratch with the same updates. Nothing changes on {baseRef}. Only
          edits someone made to this PR by hand would be lost.
        </p>
      </ConfirmDialog>
    </div>
  );
}
