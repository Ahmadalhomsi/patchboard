"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { disconnectGithubAction, startGithubConnectAction } from "@/app/(app)/setup/actions";
import { Callout, ConfirmDialog } from "./confirm-dialog";
import { AlertTriangleIcon, ExternalLinkIcon } from "./icons";

const STEPS = [
  "Click “Create GitHub App”. GitHub opens with everything already filled in: name, permissions, no webhooks, private to you.",
  "On GitHub, click “Create GitHub App”. GitHub hands the App's key straight back to Patchboard. Nothing to copy.",
  "Choose which repositories Patchboard may see and click “Install”. You'll come right back here.",
];

/** One-click GitHub App setup (GitHub App Manifest flow). */
export function ConnectGithub({ webHost }: { webHost: string }) {
  const [account, setAccount] = useState<"personal" | "org">("personal");
  const [org, setOrg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<{ action: string; manifest: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Once the hidden form has the manifest, submit it: the browser goes to GitHub.
  useEffect(() => {
    if (target) formRef.current?.submit();
  }, [target]);

  const start = () =>
    startTransition(async () => {
      setError(null);
      const res = await startGithubConnectAction(account === "org" ? { account, org: org.trim() } : { account });
      if (res.ok) setTarget(res.data);
      else setError(res.error);
    });

  return (
    <div className="pb-card p-5 sm:p-6">
      <h3 className="text-base font-semibold">Connect GitHub in three clicks</h3>
      <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-fg-muted">
        {STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>

      <fieldset className="mt-5">
        <legend className="text-sm font-medium">Create the App on</legend>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label className="inline-flex items-center gap-2">
            <input
              type="radio"
              name="account"
              checked={account === "personal"}
              onChange={() => setAccount("personal")}
              className="accent-[var(--pb-accent)]"
            />
            My personal account
          </label>
          <label className="inline-flex items-center gap-2">
            <input
              type="radio"
              name="account"
              checked={account === "org"}
              onChange={() => setAccount("org")}
              className="accent-[var(--pb-accent)]"
            />
            An organization
          </label>
        </div>
        {account === "org" ? (
          <label className="mt-3 block text-sm">
            <span className="font-medium">Organization name</span>
            <input
              type="text"
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              placeholder="my-org"
              autoComplete="off"
              spellCheck={false}
              className="mt-1 block w-full max-w-xs rounded-md border border-border-strong bg-surface px-3 py-2 text-sm"
            />
            <span className="mt-1 block text-xs text-fg-subtle">You must be an owner of the organization.</span>
          </label>
        ) : null}
      </fieldset>

      {error ? (
        <p role="alert" className="mt-4 flex items-center gap-2 text-sm text-risk">
          <AlertTriangleIcon size={16} />
          <span className="text-fg">{error}</span>
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="pb-btn pb-btn-primary"
          onClick={start}
          disabled={pending || !!target || (account === "org" && org.trim() === "")}
        >
          <ExternalLinkIcon size={16} />
          {target ? `Opening ${webHost}…` : pending ? "Preparing…" : "Create GitHub App"}
        </button>
        <span className="text-xs text-fg-subtle">Opens {webHost}. You can rename the App there.</span>
      </div>

      {/* The browser POSTs the pre-filled App to GitHub, as GitHub's manifest flow requires. */}
      <form ref={formRef} method="post" action={target?.action} hidden>
        <input type="hidden" name="manifest" value={target?.manifest ?? ""} readOnly />
      </form>
    </div>
  );
}

export function DisconnectGithub({ appName, appUrl }: { appName: string; appUrl: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const confirm = () =>
    startTransition(async () => {
      const res = await disconnectGithubAction({});
      if (res.ok) {
        setOpen(false);
        router.refresh();
      } else setError(res.error);
    });

  return (
    <>
      <button type="button" className="pb-btn pb-btn-secondary" onClick={() => setOpen(true)}>
        Disconnect
      </button>
      <ConfirmDialog
        open={open}
        title="Disconnect GitHub?"
        confirmLabel="Disconnect"
        confirmTone="danger"
        busy={pending}
        onConfirm={confirm}
        onClose={() => setOpen(false)}
      >
        <div className="space-y-3 text-sm">
          <p>
            Patchboard will forget <strong>{appName}</strong> and its key, and stop showing your repositories. Nothing
            changes in your repositories.
          </p>
          <Callout tone="info">
            The App still exists on GitHub. To remove it completely, delete it from its{" "}
            <a href={appUrl} className="font-semibold underline" target="_blank" rel="noopener noreferrer">
              GitHub page
            </a>{" "}
            (Advanced → Delete GitHub App).
          </Callout>
          {error ? <p role="alert" className="text-risk">{error}</p> : null}
        </div>
      </ConfirmDialog>
    </>
  );
}
