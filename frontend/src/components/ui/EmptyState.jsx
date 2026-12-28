export default function EmptyState({ icon: Icon = null, title, description = '', action = null }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      {Icon && (
        <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl border border-border-subtle bg-slate-50 text-brand-700/80">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
      <h3 className="text-[13.5px] font-semibold text-brand-900">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-brand-900/55">{description}</p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
