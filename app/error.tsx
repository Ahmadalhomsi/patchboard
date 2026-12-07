"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-24 text-center">
      <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
      <p className="mt-2 max-w-md text-fg-muted">
        Patchboard hit an unexpected error. Nothing was changed. Try again, and if it keeps happening, check the
        server logs{error.digest ? ` for reference ${error.digest}` : ""}.
      </p>
      <button type="button" onClick={reset} className="pb-btn pb-btn-primary mt-8">
        Try again
      </button>
    </main>
  );
}
