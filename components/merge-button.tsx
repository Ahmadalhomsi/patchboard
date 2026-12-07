"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { mergePrAction } from "@/app/(app)/repos/[owner]/[repo]/actions";
import type { Tone } from "@/lib/github/types";
import { Callout, ConfirmDialog } from "./confirm-dialog";
import { AlertTriangleIcon, CheckCircleIcon, MergeIcon, RocketIcon } from "./icons";
import { Badge } from "./status";

export type MergeButtonProps = {
  owner: string;
  repo: string;
  number: number;
  headSha: string;
  title: string;
  baseRef: string;
  canMerge: boolean;
  reason: string;
  riskHeadline: string;
  riskTone: Tone;
  /** Extra, specific deploy info (e.g. a Coolify app that deploys this branch). */
  deployNote?: string | null;
};

export function MergeButton(props: MergeButtonProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const confirm = () =>
    startTransition(async () => {
      const res = await mergePrAction({
        owner: props.owner,
        repo: props.repo,
        number: props.number,
        headSha: props.headSha,
      });
      setResult(res.ok ? { ok: true, message: res.data.message } : { ok: false, message: res.error });
      setOpen(false);
      if (res.ok) router.refresh();
    });

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        className="pb-btn pb-btn-primary"
        disabled={!props.canMerge || pending}
        aria-describedby={!props.canMerge ? `merge-reason-${props.number}` : undefined}
        onClick={() => {
          setResult(null);
          setOpen(true);
        }}
      >
        <MergeIcon size={16} />
        Merge
      </button>
      {!props.canMerge ? (
        <span id={`merge-reason-${props.number}`} className="sr-only">
          Merging is disabled: {props.reason}
        </span>
      ) : null}
      {result ? (
        <p role="status" className={`flex items-center gap-1.5 text-sm ${result.ok ? "text-ok" : "text-risk"}`}>
          {result.ok ? <CheckCircleIcon size={16} /> : <AlertTriangleIcon size={16} />}
          <span className="text-fg">{result.message}</span>
        </p>
      ) : null}

      <ConfirmDialog
        open={open}
        title={`Merge PR #${props.number}?`}
        confirmLabel={`Merge into ${props.baseRef}`}
        busy={pending}
        onConfirm={confirm}
        onClose={() => setOpen(false)}
      >
        <div className="space-y-4 text-sm">
          <div>
            <p className="font-medium text-fg">{props.title}</p>
            <div className="mt-2">
              <Badge tone={props.riskTone}>{props.riskHeadline}</Badge>
            </div>
          </div>
          <p className="text-fg-muted">
            All checks on this PR passed. GitHub will merge it into <code className="font-mono">{props.baseRef}</code>{" "}
            right away.
          </p>
          <Callout tone="warn" icon={<RocketIcon size={18} />}>
            <p className="font-semibold">This may deploy to production.</p>
            <p className="mt-1">
              If this repository deploys automatically when <code className="font-mono">{props.baseRef}</code> changes
              (for example with Coolify, Vercel, Netlify or a GitHub Action), this update will go live within minutes.
              To undo it you&apos;d need to revert the commit.
            </p>
            {props.deployNote ? <p className="mt-2 font-medium">{props.deployNote}</p> : null}
          </Callout>
          <p className="text-xs text-fg-subtle">This action is recorded in the Activity log.</p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
