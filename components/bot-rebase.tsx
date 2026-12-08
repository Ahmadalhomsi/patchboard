"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { askBotAction } from "@/app/(app)/repos/[owner]/[repo]/actions";
import { relativeTime } from "@/lib/format";
import type { PackageUpdate } from "@/lib/github/risk";
import {
  DEPENDABOT_REBASE_DAYS,
  unsavedCommits,
  type BotAsk,
  type BotCommand,
  type PrCommit,
  type StuckStep,
} from "@/lib/github/merge-rules";
import { ConfirmDialog } from "./confirm-dialog";
import { CopyCommand } from "./copy-command";
import { FixPromptButton } from "./fix-prompt";
import { AlertTriangleIcon, CheckCircleIcon, ClockIcon, ExternalLinkIcon, RefreshIcon } from "./icons";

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
  /** Commits someone else added to the bot's branch. */
  foreign: PrCommit[];
  /** The exact version changes in this PR, when known. */
  updates: PackageUpdate[];
  /** Prompt for a coding agent that fixes the repo's open alerts (null when there are none). */
  fixPrompt: string | null;
  /** Dependabot needs GITHUB_USER_TOKEN; Renovate works through the App. */
  oneClick: boolean;
};

/**
 * A guided fix for an update PR that can't merge because it's out of date.
 * One obvious next step at a time: Fix → wait → Start over → fix on GitHub.
 */
export function BotRebase({ owner, repo, number, htmlUrl, baseRef, bot, step, ask, ageDays, foreign, updates, fixPrompt, oneClick }: Props) {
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
  const command: BotCommand =
    (step === "start-over" && !ignored) || (step === "edited" && bot === "dependabot") ? "recreate" : "rebase";
  const unsaved = unsavedCommits(foreign);
  const busyLabel = pending ? "Asking…" : sent ? "Asked" : null;

  return (
    <div className="mt-3 rounded-md bg-surface-muted p-3 text-sm">
      {step === "edited" ? (
        <EditedExplanation name={name} baseRef={baseRef} foreign={foreign} unsaved={unsaved.length} />
      ) : step === "fix" ? (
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
      ) : ask && !ask.seen ? (
        <NotResponding name={name} baseRef={baseRef} updates={updates} fixPrompt={fixPrompt} />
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
        {step === "fix" || step === "start-over" || step === "edited" ? (
          oneClick ? (
            <button
              type="button"
              className="pb-btn pb-btn-primary pb-btn-sm"
              disabled={pending || sent}
              onClick={() => (command === "recreate" ? setConfirmStartOver(true) : ask_("rebase"))}
            >
              <RefreshIcon size={14} />
              {busyLabel ??
                (step === "edited"
                  ? unsaved.length > 0
                    ? "Start over anyway"
                    : "Start over"
                  : command === "recreate"
                    ? "Start over"
                    : ignored
                      ? "Try again"
                      : "Fix this PR")}
            </button>
          ) : (
            <CopyCommand command={`@dependabot ${command}`} />
          )
        ) : null}
        <a href={htmlUrl} className="pb-link ml-auto inline-flex items-center gap-1" target="_blank" rel="noopener noreferrer">
          Open PR on GitHub <ExternalLinkIcon size={12} />
        </a>
      </div>

      {!oneClick && (step === "fix" || step === "start-over" || step === "edited") ? (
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
        title={`Start PR #${number} over?`}
        confirmLabel="Start over"
        busy={pending}
        onConfirm={() => ask_("recreate")}
        onClose={() => setConfirmStartOver(false)}
      >
        <div className="space-y-2 text-sm text-fg-muted">
          <p>
            Dependabot rebuilds the PR from scratch with only its updates. Nothing changes on {baseRef}.
          </p>
          {unsaved.length > 0 ? (
            <p className="text-fg">
              {unsaved.length} commit{unsaved.length === 1 ? "" : "s"} on this PR {unsaved.length === 1 ? "isn't" : "aren't"}{" "}
              on {baseRef}, and will no longer be in the PR. {unsaved.length === 1 ? "It still exists" : "They still exist"} on
              GitHub (and on any branch that has {unsaved.length === 1 ? "it" : "them"}), but make sure you don&apos;t need{" "}
              {unsaved.length === 1 ? "it" : "them"} here first.
            </p>
          ) : foreign.length > 0 ? (
            <p>The commits someone added are already on {baseRef}, so nothing is lost.</p>
          ) : (
            <p>Only edits someone made to this PR by hand would be lost.</p>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}

function EditedExplanation({
  name,
  baseRef,
  foreign,
  unsaved,
}: {
  name: string;
  baseRef: string;
  foreign: PrCommit[];
  unsaved: number;
}) {
  return (
    <div className="space-y-2">
      <p className="flex items-start gap-1.5 text-fg">
        <AlertTriangleIcon size={16} className="mt-0.5 shrink-0 text-warn" />
        <span>
          Someone pushed {foreign.length} commit{foreign.length === 1 ? "" : "s"} to {name}&apos;s branch, so this PR is no
          longer just a dependency update. {name} won&apos;t rebase it anymore, and merging it would also put those
          changes on {baseRef}.
        </span>
      </p>
      <ul className="space-y-1 pl-6">
        {foreign.map((c) => (
          <li key={c.sha} className="flex flex-wrap items-baseline gap-x-2">
            <a href={c.htmlUrl} className="font-mono text-xs text-fg-subtle hover:underline" target="_blank" rel="noopener noreferrer">
              {c.sha.slice(0, 7)}
            </a>
            <span className={c.isMerge ? "text-fg-subtle" : "text-fg"}>{c.message}</span>
            {c.isMerge ? null : c.onBase ? (
              <span className="inline-flex items-center gap-1 text-xs text-ok">
                <CheckCircleIcon size={12} /> on {baseRef}
              </span>
            ) : (
              <span className="text-xs text-warn">{c.onBase === false ? `not on ${baseRef}` : "couldn't check"}</span>
            )}
          </li>
        ))}
      </ul>
      <p className="text-fg">
        {unsaved === 0 ? (
          <>
            These changes are already on {baseRef}. <strong className="font-semibold">Start over</strong>: {name}{" "}
            rebuilds the PR with only its updates, and nothing is lost.
          </>
        ) : (
          <>
            {unsaved} of these {unsaved === 1 ? "isn't" : "aren't"} on {baseRef}. If you still want{" "}
            {unsaved === 1 ? "it" : "them"}, get {unsaved === 1 ? "it" : "them"} onto {baseRef} first (for example,
            open a pull request from the branch they came from into {baseRef}). Then start over: {name} rebuilds the PR
            with only its updates. (If you merged that work another way, for example squashed, it&apos;s safe to start
            over now.)
          </>
        )}
      </p>
    </div>
  );
}

/**
 * The bot ignored both "rebase" and "recreate". Asking again won't help, so
 * show the way out that doesn't need it: make the update on the default branch.
 */
function NotResponding({
  name,
  baseRef,
  updates,
  fixPrompt,
}: {
  name: string;
  baseRef: string;
  updates: PackageUpdate[];
  fixPrompt: string | null;
}) {
  return (
    <div className="space-y-2 text-fg">
      <p className="flex items-start gap-1.5">
        <AlertTriangleIcon size={16} className="mt-0.5 shrink-0 text-warn" />
        <span>
          {name} isn&apos;t responding to requests on this PR, so asking again won&apos;t help. The way out that always
          works: make the update on {baseRef} yourself. The alerts it fixes then close by themselves, and {name}{" "}
          usually closes this PR too (if it doesn&apos;t within a day, close it on GitHub).
        </span>
      </p>
      <div className="space-y-2 pl-6">
        {fixPrompt ? (
          <>
            <p className="text-fg-muted">
              Easiest: copy this prompt into Claude Code (or another coding agent) opened in the project. It fixes this
              PR&apos;s updates and every other open alert, checks the build, and pushes to {baseRef}.
            </p>
            <FixPromptButton prompt={fixPrompt} />
          </>
        ) : null}
        <p className="text-fg-muted">
          By hand, with pnpm: run <code className="font-mono text-[0.9em]">pnpm audit --fix=update</code>, then{" "}
          <code className="font-mono text-[0.9em]">pnpm audit</code> to see what&apos;s left
          {updates.length > 0 ? (
            <>
              {" "}
              (this PR wanted{" "}
              {updates.map((u, i) => (
                <span key={u.name}>
                  {i > 0 ? ", " : null}
                  <code className="font-mono text-[0.9em]">
                    {u.name}@{u.to}
                  </code>
                </span>
              ))}
              )
            </>
          ) : null}
          . Build, commit, push.
        </p>
      </div>
    </div>
  );
}
