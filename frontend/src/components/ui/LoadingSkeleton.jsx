export function CardSkeleton({ count = 4 }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="h-24 animate-pulse rounded-2xl border border-border-subtle bg-surface-card p-5"
        >
          <div className="h-3 w-24 rounded bg-surface-muted" />
          <div className="mt-3 h-7 w-16 rounded bg-surface-muted" />
        </div>
      ))}
    </div>
  );
}

export function ListSkeleton({ rows = 5 }) {
  return (
    <div className="space-y-2.5 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-11 animate-pulse rounded-xl bg-surface-muted/70" />
      ))}
    </div>
  );
}
