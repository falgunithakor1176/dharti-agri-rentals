export default function SummaryCard({
  label,
  value,
  sub = '',
  icon: Icon = null,
  loading = false,
  tone = 'brand',
}) {
  const toneClass =
    tone === 'amber'
      ? 'bg-amber-50 text-amber-700 ring-amber-200'
      : tone === 'red'
        ? 'bg-red-50 text-red-700 ring-red-200'
        : tone === 'slate'
          ? 'bg-slate-100 text-slate-700 ring-slate-200'
          : 'bg-brand-50 text-brand-700 ring-brand-200';

  return (
    <div className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-brand-900/60">{label}</p>
          {loading ? (
            <div className="mt-2 h-8 w-20 animate-pulse rounded-lg bg-surface-muted" />
          ) : (
            <p className="mt-1.5 text-2xl font-semibold tracking-tight text-brand-900">
              {value ?? '—'}
            </p>
          )}
          {sub ? <p className="mt-1 text-xs text-brand-900/65">{sub}</p> : null}
        </div>
        {Icon && (
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${toneClass}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
        )}
      </div>
    </div>
  );
}
