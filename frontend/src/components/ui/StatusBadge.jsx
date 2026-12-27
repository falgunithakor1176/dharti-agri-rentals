const TONES = {
  green: { wrap: 'bg-emerald-50/90 text-emerald-800 ring-emerald-600/15', dot: 'bg-emerald-600' },
  amber: { wrap: 'bg-amber-50/90 text-amber-800 ring-amber-600/20', dot: 'bg-amber-500' },
  red: { wrap: 'bg-red-50/90 text-red-700 ring-red-600/15', dot: 'bg-red-500' },
  slate: { wrap: 'bg-slate-100/90 text-slate-700 ring-slate-500/15', dot: 'bg-slate-400' },
  blue: { wrap: 'bg-sky-50/90 text-sky-800 ring-sky-600/15', dot: 'bg-sky-500' },
};

export default function StatusBadge({ children, tone = 'slate', className = '' }) {
  const style = TONES[tone] || TONES.slate;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${style.wrap} ${className}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" />
      {children}
    </span>
  );
}
