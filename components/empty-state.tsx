import type { ReactNode } from "react";
import { LogoMark } from "./logo";

export function EmptyState({
  title,
  children,
  actions,
  illustration,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  illustration?: ReactNode;
}) {
  return (
    <section className="pb-card flex flex-col items-center px-6 py-14 text-center sm:px-12">
      {illustration ?? <BoardIllustration />}
      <h2 className="mt-6 text-xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-2 max-w-xl text-fg-muted">{children}</div>
      {actions ? <div className="mt-7 flex flex-wrap items-center justify-center gap-3">{actions}</div> : null}
    </section>
  );
}

function BoardIllustration() {
  return (
    <div className="grid grid-cols-3 gap-2 rounded-card border border-border bg-surface-muted p-3" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) =>
        i === 4 ? (
          <LogoMark key={i} size={40} />
        ) : (
          <div key={i} className="size-10 rounded-md border border-dashed border-border-strong bg-surface" />
        ),
      )}
    </div>
  );
}

export function ErrorPanel({ title, message, children }: { title: string; message: string; children?: ReactNode }) {
  return (
    <section role="alert" className="pb-card border-risk/40 p-6">
      <h2 className="text-base font-semibold text-risk">{title}</h2>
      <p className="mt-1.5 text-fg-muted">{message}</p>
      {children ? <div className="mt-4">{children}</div> : null}
    </section>
  );
}
