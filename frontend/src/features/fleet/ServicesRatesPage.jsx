import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, History, IndianRupee, Loader2, Plus } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import {
  addServiceRateRequest,
  listServiceRatesRequest,
  listServicesRequest,
} from './fleetApi';

const UNIT_LABEL = { HOUR: 'hour', ACRE: 'acre', DAY: 'day' };

export default function ServicesRatesPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('rates:manage');
  const queryClient = useQueryClient();

  const [activeService, setActiveService] = useState(null);
  const [rateForm, setRateForm] = useState({
    rate: '',
    depositAmount: '0.00',
    lateFeePerDay: '0.00',
    effectiveFrom: new Date().toISOString().slice(0, 10),
    notes: '',
  });
  const [rateError, setRateError] = useState('');

  const servicesQuery = useQuery({
    queryKey: ['services', 'list'],
    queryFn: ({ signal }) => listServicesRequest({ signal }),
  });

  const historyQuery = useQuery({
    queryKey: ['services', 'rates', activeService?.id],
    queryFn: ({ signal }) => listServiceRatesRequest(activeService.id, { signal }),
    enabled: Boolean(activeService),
  });

  const addRateMutation = useMutation({
    mutationFn: () =>
      addServiceRateRequest(activeService.id, {
        rate: rateForm.rate.trim(),
        depositAmount: rateForm.depositAmount.trim() || '0.00',
        lateFeePerDay: rateForm.lateFeePerDay.trim() || '0.00',
        effectiveFrom: rateForm.effectiveFrom,
        notes: rateForm.notes.trim() || null,
      }),
    onSuccess: () => {
      setRateError('');
      setRateForm((f) => ({ ...f, rate: '', notes: '' }));
      queryClient.invalidateQueries({ queryKey: ['services'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
    },
    onError: (err) => setRateError(err.message || 'Could not add rate version.'),
  });

  const services = servicesQuery.data?.services || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rental Services & Versioned Rates"
        description="Composite machine requirements and effective-dated pricing history (price changes never alter old bookings)."
        breadcrumbs={[{ label: 'Master Data' }, { label: 'Services & Rates' }]}
      />

      {servicesQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-brand-900/60">
          <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
          Loading rental services...
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {services.map((svc) => (
            <article
              key={svc.id}
              className="flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm"
            >
              {svc.imagePath && (
                <div className="aspect-[16/9] overflow-hidden bg-surface-muted">
                  <img
                    src={svc.imagePath}
                    alt={svc.name}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                </div>
              )}
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-base font-semibold text-brand-900">{svc.name}</h2>
                  <StatusBadge tone={svc.needsOperator ? 'blue' : 'slate'}>
                    {svc.needsOperator ? 'Operator incl.' : 'Self-use'}
                  </StatusBadge>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-brand-900/65">{svc.description}</p>

                <div className="mt-4 rounded-xl bg-surface-muted/60 p-3">
                  {svc.currentRate ? (
                    <>
                      <p className="text-xl font-semibold text-brand-700">
                        ₹{Number(svc.currentRate.rate).toLocaleString('en-IN')}
                        <span className="text-xs font-medium text-brand-900/65">
                          /{UNIT_LABEL[svc.billingUnit]}
                        </span>
                      </p>
                      {Number(svc.currentRate.depositAmount) > 0 && (
                        <p className="mt-0.5 text-xs text-brand-900/75">
                          Refundable deposit: <strong>₹{Number(svc.currentRate.depositAmount).toLocaleString('en-IN')}</strong>
                        </p>
                      )}
                      {svc.currentRate.isDemo && (
                        <p className="mt-1 text-[11px] font-medium text-amber-800">Demo-labeled late fee</p>
                      )}
                    </>
                  ) : (
                    <div className="flex items-center justify-between">
                      <StatusBadge tone="amber">Rate not configured</StatusBadge>
                      <span className="text-[11px] text-brand-900/55">per {UNIT_LABEL[svc.billingUnit]}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {svc.requirements.map((r) => (
                    <span
                      key={r.categoryId}
                      className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-brand-900 ring-1 ring-border-subtle"
                    >
                      {r.quantity}× {r.categoryName}
                    </span>
                  ))}
                </div>

                <div className="mt-auto pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveService(svc);
                      setRateError('');
                      setRateForm({
                        rate: svc.currentRate?.rate ?? '',
                        depositAmount: svc.currentRate?.depositAmount ?? '0.00',
                        lateFeePerDay: svc.currentRate?.lateFeePerDay ?? '0.00',
                        effectiveFrom: new Date().toISOString().slice(0, 10),
                        notes: '',
                      });
                    }}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-brand-50"
                  >
                    <History className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                    {canManage ? 'Manage Rates & History' : 'View Rate History'}
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <FormDrawer
        open={Boolean(activeService)}
        title={activeService ? `${activeService.name} — Rates` : ''}
        subtitle={activeService ? `Billed per ${UNIT_LABEL[activeService.billingUnit]}` : ''}
        onClose={() => setActiveService(null)}
      >
        <div className="space-y-6">
          {canManage && (
            <div className="space-y-3 rounded-xl border border-border-subtle bg-brand-50/40 p-4">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-brand-900">
                <IndianRupee className="h-4 w-4 text-brand-600" aria-hidden="true" />
                Add New Rate Version
              </h3>
              {rateError && (
                <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{rateError}</span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-brand-900/80">Rate (₹) *</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={rateForm.rate}
                    onChange={(e) => setRateForm((f) => ({ ...f, rate: e.target.value }))}
                    placeholder="e.g. 1200.00"
                    className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-brand-900/80">Effective From *</label>
                  <input
                    type="date"
                    value={rateForm.effectiveFrom}
                    onChange={(e) => setRateForm((f) => ({ ...f, effectiveFrom: e.target.value }))}
                    className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-brand-900/80">Refundable Deposit (₹)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={rateForm.depositAmount}
                    onChange={(e) => setRateForm((f) => ({ ...f, depositAmount: e.target.value }))}
                    className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-brand-900/80">Late Fee / Day (₹)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={rateForm.lateFeePerDay}
                    onChange={(e) => setRateForm((f) => ({ ...f, lateFeePerDay: e.target.value }))}
                    className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                  />
                </div>
              </div>
              <input
                type="text"
                placeholder="Note (e.g. Kharif 2026 rate revision)"
                value={rateForm.notes}
                onChange={(e) => setRateForm((f) => ({ ...f, notes: e.target.value }))}
                className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
              <button
                type="button"
                disabled={!rateForm.rate || !rateForm.effectiveFrom || addRateMutation.isPending}
                onClick={() => addRateMutation.mutate()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {addRateMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Save Rate Version
              </button>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-brand-900/65">
              Effective Rate History
            </h3>
            {historyQuery.isLoading ? (
              <p className="text-xs text-brand-900/60">Loading history...</p>
            ) : (historyQuery.data?.rates || []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-subtle p-4 text-center text-xs text-brand-900/60">
                No rate configured yet for this service.
              </p>
            ) : (
              <ul className="space-y-2">
                {(historyQuery.data?.rates || []).map((r) => (
                  <li key={r.id} className="rounded-xl border border-border-subtle bg-white p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-brand-900">
                        ₹{Number(r.rate).toLocaleString('en-IN')}
                      </span>
                      <span className="text-brand-900/60">
                        {String(r.effectiveFrom).slice(0, 10)} → {r.effectiveTo ? String(r.effectiveTo).slice(0, 10) : 'Present'}
                      </span>
                    </div>
                    <p className="mt-1 text-brand-900/65">
                      Deposit: ₹{Number(r.depositAmount).toLocaleString('en-IN')} · Late fee: ₹{Number(r.lateFeePerDay).toLocaleString('en-IN')}/day
                    </p>
                    {r.notes && <p className="mt-0.5 text-brand-900/55">{r.notes}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
