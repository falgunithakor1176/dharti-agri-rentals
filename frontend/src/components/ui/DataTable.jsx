import { Loader2 } from 'lucide-react';

export default function DataTable({
  columns,
  rows,
  rowKey = (row) => row.id,
  isLoading = false,
  isError = false,
  errorMessage = 'Failed to load data.',
  emptyMessage = 'No records found.',
  loadingMessage = 'Loading...',
  minWidthClass = 'min-w-[720px]',
}) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-brand-900/60">
        <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
        <span>{loadingMessage}</span>
      </div>
    );
  }

  if (isError) {
    return (
      <div role="alert" className="p-6 text-sm text-red-700">
        {errorMessage}
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return <div className="p-8 text-center text-sm text-brand-900/60">{emptyMessage}</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${minWidthClass} divide-y divide-border-subtle text-left text-sm`}>
        <thead className="bg-surface-muted/70 text-xs uppercase tracking-wide text-brand-900/70">
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                className={`px-5 py-3 font-semibold ${col.headerClassName || ''}`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle/70">
          {rows.map((row) => (
            <tr key={rowKey(row)} className="transition hover:bg-surface-muted/40">
              {columns.map((col) => (
                <td key={col.key} className={`px-5 py-3.5 ${col.cellClassName || ''}`}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
