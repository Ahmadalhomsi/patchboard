"use client";

import { useState, useTransition } from "react";
import { onboardRepoAction, previewOnboardingAction } from "@/app/(app)/repos/[owner]/[repo]/actions";
import type { OnboardingPreview } from "@/lib/github/onboarding";
import { Callout, ConfirmDialog } from "./confirm-dialog";
import { AlertTriangleIcon, CheckCircleIcon, ExternalLinkIcon, PullRequestIcon, ShieldAlertIcon } from "./icons";

type Done = {
  prNumber: number;
  prUrl: string;
  files: string[];
  workflowSkipped: boolean;
  workflowContent: string | null;
};

export function OnboardPanel({ owner, repo, defaultBranch }: { owner: string; repo: string; defaultBranch: string }) {
  const [open, setOpen] = useState(false);
  const [loading, startLoading] = useTransition();
  const [creating, startCreating] = useTransition();
  const [preview, setPreview] = useState<OnboardingPreview | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openPreview = () =>
    startLoading(async () => {
      setError(null);
      setDone(null);
      const res = await previewOnboardingAction({ owner, repo });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPreview(res.data);
      setOpen(true);
    });

  const create = () =>
    startCreating(async () => {
      setError(null);
      const res = await onboardRepoAction({ owner, repo });
      if (res.ok) setDone(res.data);
      else setError(res.error);
    });

  const nothingToDo = preview && preview.plan.files.length === 0;
  const canCreate = preview && !preview.existingPr && !nothingToDo && !done;

  return (
    <section aria-label="Onboard repository" className="pb-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-lg font-semibold tracking-tight">Automatic updates and CI</h2>
          <p className="mt-1 text-sm text-fg-muted">
            Onboarding opens a pull request that sets up Renovate (safe, grouped updates), a CI check, and a pinned
            pnpm version. Nothing is pushed to <code className="font-mono">{defaultBranch}</code>: you review and
            merge the PR yourself.
          </p>
        </div>
        <button type="button" className="pb-btn pb-btn-primary" onClick={openPreview} disabled={loading}>
          <PullRequestIcon size={16} />
          {loading ? "Checking repo…" : "Onboard repo"}
        </button>
      </div>
      {error && !open ? (
        <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-risk">
          <AlertTriangleIcon size={16} />
          <span className="text-fg">{error}</span>
        </p>
      ) : null}

      <ConfirmDialog
        open={open}
        title={done ? "Pull request opened" : "Onboard this repository?"}
        confirmLabel="Open pull request"
        busy={creating}
        hideConfirm={!canCreate}
        cancelLabel={done || !canCreate ? "Close" : "Cancel"}
        onConfirm={create}
        onClose={() => setOpen(false)}
      >
        {preview ? <PreviewBody preview={preview} done={done} error={error} defaultBranch={defaultBranch} /> : null}
      </ConfirmDialog>
    </section>
  );
}

function PreviewBody({
  preview,
  done,
  error,
  defaultBranch,
}: {
  preview: OnboardingPreview;
  done: Done | null;
  error: string | null;
  defaultBranch: string;
}) {
  const { plan, existingPr, protection } = preview;

  if (done) {
    return (
      <div className="space-y-5 text-sm">
        <Callout tone="ok" icon={<CheckCircleIcon size={18} />}>
          <p>
            Opened{" "}
            <a href={done.prUrl} className="font-semibold underline" target="_blank" rel="noopener noreferrer">
              pull request #{done.prNumber}
            </a>{" "}
            adding {done.files.join(", ")}. Review and merge it on GitHub.
          </p>
        </Callout>
        {done.workflowSkipped && done.workflowContent ? (
          <Callout tone="warn" icon={<AlertTriangleIcon size={18} />}>
            <p className="font-semibold">The CI workflow wasn&apos;t added.</p>
            <p className="mt-1">
              The GitHub App needs the “Workflows: Read and write” permission to add workflow files. Grant it, or add
              this file yourself as <code className="font-mono">.github/workflows/ci.yml</code> on the PR branch:
            </p>
            <pre className="mt-2 max-h-56 overflow-auto rounded-md bg-surface p-3 font-mono text-xs text-fg">
              {done.workflowContent}
            </pre>
          </Callout>
        ) : null}
        <NextSteps protection={protection} defaultBranch={defaultBranch} />
      </div>
    );
  }

  if (existingPr) {
    return (
      <Callout tone="info" icon={<PullRequestIcon size={18} />}>
        An onboarding PR is already open:{" "}
        <a href={existingPr.htmlUrl} className="font-semibold underline" target="_blank" rel="noopener noreferrer">
          #{existingPr.number}
        </a>
        . Merge or close it before starting again.
      </Callout>
    );
  }

  return (
    <div className="space-y-5 text-sm">
      {plan.files.length === 0 ? (
        <Callout tone="ok" icon={<CheckCircleIcon size={18} />}>
          This repository already has everything Patchboard would add.
        </Callout>
      ) : (
        <>
          <p className="text-fg-muted">
            Patchboard will create a new branch and open a pull request with these changes. Nothing is pushed to{" "}
            <code className="font-mono">{defaultBranch}</code>.
          </p>
          <ul className="space-y-3">
            {plan.files.map((f) => (
              <li key={f.path} className="rounded-md border border-border p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{f.title}</span>
                  <code className="font-mono text-xs text-fg-muted">{f.path}</code>
                  <span className="ml-auto rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted">
                    {f.action === "create" ? "new file" : "edit"}
                  </span>
                </div>
                <p className="mt-1.5 text-fg-muted">{f.description}</p>
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-medium text-accent">Show the file</summary>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-surface-muted p-3 font-mono text-xs">
                    {f.content}
                  </pre>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}

      {plan.skipped.length > 0 ? (
        <div>
          <h3 className="font-semibold">Left as is</h3>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-fg-muted">
            {plan.skipped.map((s) => (
              <li key={s.title}>
                <span className="text-fg">{s.title}:</span> {s.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {plan.warnings.map((w) => (
        <Callout key={w} tone="warn" icon={<AlertTriangleIcon size={18} />}>
          {w}
        </Callout>
      ))}

      {error ? (
        <p role="alert" className="flex items-center gap-2 text-risk">
          <AlertTriangleIcon size={16} />
          <span className="text-fg">{error}</span>
        </p>
      ) : null}

      <NextSteps protection={protection} defaultBranch={defaultBranch} />
    </div>
  );
}

function NextSteps({ protection, defaultBranch }: { protection: OnboardingPreview["protection"]; defaultBranch: string }) {
  return (
    <Callout tone="info" icon={<ShieldAlertIcon size={18} />}>
      <p className="font-semibold">Then make automerge safe: protect {defaultBranch}</p>
      <ol className="mt-1.5 list-decimal space-y-1 pl-5">
        {protection.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <a href={protection.url} className="inline-flex items-center gap-1 font-semibold underline" target="_blank" rel="noopener noreferrer">
          Open branch settings <ExternalLinkIcon size={12} />
        </a>
        <a href="https://github.com/apps/renovate" className="inline-flex items-center gap-1 underline" target="_blank" rel="noopener noreferrer">
          Install the Renovate app <ExternalLinkIcon size={12} />
        </a>
      </p>
    </Callout>
  );
}
