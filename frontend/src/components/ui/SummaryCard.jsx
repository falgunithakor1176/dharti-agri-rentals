export default function SummaryCard({
  label,
  value,
  sub = '',
  icon: Icon = null,
  loading = false,
  tone = 'brand',
}) {
  const iconTone =
    tone === 'amber'
      ? 'text-amber-600'
      : tone === 'red'
        ? 'text-red-600'
        : tone === 'slate'
          ? 'text-slate-400'
          : 'text-brand-600/80';

  const accentBorder =
    tone === 'amber'
      ? 'border-l-amber-500'
      : tone === 'red'
        ? 'border-l-red-500'
        : 'border-l-transparent';

  return (
    <div
      className={`rounded-xl border border-border-subtle border-l-[3px] ${accentBorder} bg-white px-4 py-3.5 transition-colors hover:border-slate-300`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12.5px] font-medium text-brand-900/65">{label}</p>
        {Icon && <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconTone}`} aria-hidden="true" />}
      </div>
      {loading ? (
        <div className="mt-2 h-7 w-20 animate-pulse rounded bg-surface-muted" />
      ) : (
        <p className="mt-1.5 text-[23px] font-semibold leading-tight tracking-[-0.02em] text-brand-900 tabular-nums">
          {value ?? '—'}
        </p>
      )}
      {sub ? <p className="mt-1 text-[11.5px] text-brand-900/55">{sub}</p> : null}
    </div>
  );
}
