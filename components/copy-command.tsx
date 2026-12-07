"use client";

import { useState } from "react";
import { CheckCircleIcon } from "./icons";

/** A short command shown as code, with a button that copies it. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      <code className="rounded-sm border border-border bg-surface-muted px-1.5 py-0.5 font-mono text-[0.85em] text-fg">
        {command}
      </code>
      <button
        type="button"
        className="pb-btn pb-btn-secondary pb-btn-sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            // Clipboard blocked (e.g. not HTTPS): the command is still visible to copy by hand.
          }
        }}
      >
        {copied ? <CheckCircleIcon size={14} className="text-ok" /> : null}
        {copied ? "Copied" : "Copy"}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </span>
  );
}
