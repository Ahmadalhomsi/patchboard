export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <p className="sr-only">Loading data from GitHub…</p>
      <div className="h-8 w-64 animate-pulse rounded-md bg-surface-muted" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-[4.5rem] animate-pulse rounded-card bg-surface-muted" />
        ))}
      </div>
      <div className="pb-card space-y-3 p-5">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-10 animate-pulse rounded-md bg-surface-muted" />
        ))}
      </div>
    </div>
  );
}
