import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export default function PageHeader({ title, description = '', breadcrumbs = [], actions = null }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border-subtle/80 pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-[11.5px] text-brand-900/50">
            {breadcrumbs.map((item, idx) => (
              <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-1">
                {idx > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />}
                {item.to ? (
                  <Link to={item.to} className="hover:text-brand-700 hover:underline">
                    {item.label}
                  </Link>
                ) : (
                  <span className="font-medium text-brand-900/75">{item.label}</span>
                )}
              </span>
            ))}
          </nav>
        )}
        <h1 className="truncate text-[21px] font-semibold leading-tight tracking-[-0.02em] text-brand-900 sm:text-[23px]">
          {title}
        </h1>
        {description ? <p className="mt-1 text-[13px] text-brand-900/60">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
