"use client";

import { useState } from "react";
import { CheckCircleIcon } from "./icons";

/** Copies a ready-made prompt for a coding agent, and lets you read it first. */
export function FixPromptButton({ prompt, label = "Copy fix prompt" }: { prompt: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="pb-btn pb-btn-primary pb-btn-sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(prompt);
              setFailed(false);
              setCopied(true);
              setTimeout(() => setCopied(false), 2500);
            } catch {
              setFailed(true); // e.g. not HTTPS: the text below can be copied by hand
            }
          }}
        >
          {copied ? <CheckCircleIcon size={14} /> : null}
          {copied ? "Copied" : label}
        </button>
        <span role="status" className="text-xs text-fg-subtle">
          {copied
            ? "Paste it into Claude Code (or another coding agent) opened in this project."
            : failed
              ? "Couldn't copy automatically. Open the prompt below and copy it by hand."
              : null}
        </span>
      </div>
      <details className="group" open={failed}>
        <summary className="cursor-pointer text-xs text-fg-muted hover:text-fg">Read the prompt</summary>
        <pre className="mt-2 max-h-80 overflow-auto rounded-md border border-border bg-surface p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-fg">
          {prompt}
        </pre>
      </details>
    </div>
  );
}
