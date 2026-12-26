import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, ClipboardCheck, FileText, Loader2 } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import {
  assistedCompleteJobRequest,
  completeJobRequest,
  createInvoiceFromJobRequest,
  listJobsRequest,
} from './opsApi';

export default function JobsPage() {
  const { hasPermission, hasRole } = useAuth();
  const isSupervisor = hasRole('OWNER') || hasRole('MANAGER');
  const isDesk = isSupervisor || hasRole('STAFF');
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk;
  const canOperatorComplete = isOperatorOnly && hasPermission('jobs:execute');
  const canInvoice = hasPermission('invoices:create');
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [statusFilter, setStatusFilter] = useState('all');
  const [completing, setCompleting] = useState(null);
  const [isAssistedComplete, setIsAssistedComplete] = useState(false);
  const [assistReason, setAssistReason] = useState('');
  const [confirmOnBehalf, setConfirmOnBehalf] = useState(false);
  const [form, setForm] = useState({
    endMeter: '',
    downtimeHours: '0',
    completedAreaAcres: '',
    rentalDays: '1',
    dieselLiters: '0',
    farmerConfirmed: false,
    confirmedByNote: '',
  });
  const [errorMsg, setErrorMsg] = useState('');

  const jobsQuery = useQuery({
    queryKey: ['jobs', 'list', statusFilter],
    queryFn: ({ signal }) => listJobsRequest({ status: statusFilter }, { signal }),
  });

  const completeMutation = useMutation({
    mutationFn: () => {
      const base = {
        endMeter: form.endMeter.trim() || null,
        downtimeHours: form.downtimeHours.trim() || '0',
        completedAreaAcres: form.completedAreaAcres.trim() || null,
        rentalDays: form.rentalDays.trim() || '1',
        dieselLiters: form.dieselLiters.trim() || '0',
        farmerConfirmed: form.farmerConfirmed,
        confirmedByNote: form.confirmedByNote.trim() || null,
      };
      return isAssistedComplete
        ? assistedCompleteJobRequest(completing.id, {
            ...base,
            confirmOnBehalf,
            reason: assistReason.trim(),
          })
        : completeJobRequest(completing.id, base);
    },
    onSuccess: () => {
      setCompleting(null);
      setIsAssistedComplete(false);
      setAssistReason('');
      setConfirmOnBehalf(false);
      setErrorMsg('');
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['bookings'] });
      queryClient.invalidateQueries({ queryKey: ['equipment'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setErrorMsg(err.message || 'Could not complete job.'),
  });

  const invoiceMutation = useMutation({
    mutationFn: (jobId) => createInvoiceFromJobRequest(jobId, { autoIssue: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      queryClient.invalidateQueries({ queryKey: ['billing'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      navigate('/billing');
    },
    onError: (err) => setErrorMsg(err.message || 'Could not generate invoice.'),
  });

  const openCompleteDrawer = (j, assisted) => {
    setErrorMsg('');
    setIsAssistedComplete(assisted);
    setAssistReason('');
    setConfirmOnBehalf(false);
    setForm({
      endMeter: j.startMeter ?? '',
      downtimeHours: '0',
      completedAreaAcres: j.fieldAreaAcres ?? '',
      rentalDays: '1',
      dieselLiters: '0',
      // Default unchecked to avoid accidental false farmer confirmation
      farmerConfirmed: false,
      confirmedByNote: '',
    });
    setCompleting(j);
  };

  const columns = [
    {
      key: 'job',
      header: 'Job / Booking',
      render: (j) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-semibold text-brand-900">Job #{j.id} · {j.bookingNo}</p>
            {j.isHistoricalEntry && <StatusBadge tone="slate">Historical</StatusBadge>}
          </div>
          <p className="text-xs text-brand-900/60">{j.serviceName}</p>
          {j.scheduledStartAt && (
            <p className="text-[11px] text-brand-900/50">
              Slot: {new Date(j.scheduledStartAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer / Operator',
      render: (j) => (
        <div>
          <p className="font-medium text-brand-900">{j.farmerName}</p>
          <p className="text-xs text-brand-900/60">
            {j.villageName}{j.fieldName ? ` · ${j.fieldName}` : ''}
          </p>
          {j.assignedOperatorName && (
            <p className="mt-0.5 text-[11px] text-brand-900/60">
              Op: {j.assignedOperatorName} ({j.assignedOperatorHasLogin ? 'Linked' : 'Offline'})
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'metrics',
      header: 'Meter / Area / Diesel',
      render: (j) => (
        <div className="text-xs text-brand-900/80">
          {j.startMeter != null || j.endMeter != null ? (
            <p>Meter: {j.startMeter ?? '—'} → {j.endMeter ?? '—'} ({j.billableHours ?? '—'} billable hr)</p>
          ) : null}
          {j.completedAreaAcres != null ? <p>Area: {j.completedAreaAcres} acres</p> : null}
          {Number(j.dieselLiters) > 0 ? <p>Diesel (est.): {j.dieselLiters} L</p> : null}
        </div>
      ),
    },
    {
      key: 'execution',
      header: 'Execution',
      render: (j) => (
        <div className="space-y-1 text-xs">
          <StatusBadge
            tone={
              j.startedExecutionMode === 'ASSISTED_BY_DESK' || j.completedExecutionMode === 'ASSISTED_BY_DESK'
                ? 'amber'
                : 'slate'
            }
          >
            {j.startedExecutionMode === 'ASSISTED_BY_DESK' || j.completedExecutionMode === 'ASSISTED_BY_DESK'
              ? 'Assisted'
              : 'Operator'}
          </StatusBadge>
          {(j.startedExecutionMode === 'ASSISTED_BY_DESK' || j.completedExecutionMode === 'ASSISTED_BY_DESK') && (
            <p className="text-[11px] text-brand-900/60">
              By: {j.completedByName || j.startedByName || 'Desk'}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'confirm',
      header: 'Confirmation',
      render: (j) =>
        j.farmerConfirmed ? (
          <StatusBadge tone="green">
            <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3" />Confirmed</span>
          </StatusBadge>
        ) : (
          <StatusBadge tone="slate">Pending</StatusBadge>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (j) => (
        <StatusBadge tone={j.status === 'COMPLETED' ? 'green' : 'blue'}>{j.status}</StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (j) => (
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          {j.status === 'IN_PROGRESS' && canOperatorComplete && (
            <button
              type="button"
              onClick={() => openCompleteDrawer(j, false)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Complete
            </button>
          )}
          {j.status === 'IN_PROGRESS' && isSupervisor && (
            <button
              type="button"
              onClick={() => openCompleteDrawer(j, true)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              title="Complete job on behalf of the assigned operator (audited)"
            >
              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Assisted Complete
            </button>
          )}
          {j.status === 'COMPLETED' && !j.invoice && canInvoice && (
            <button
              type="button"
              disabled={invoiceMutation.isPending}
              onClick={() => invoiceMutation.mutate(j.id)}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-600 bg-white px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              Generate Invoice
            </button>
          )}
          {j.invoice && <StatusBadge tone="slate">{j.invoice.invoiceNo}</StatusBadge>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Field Jobs & Execution"
        description={
          isOperatorOnly
            ? 'Complete your assigned jobs with end meter readings, completed area, and farmer confirmation.'
            : 'Supervise field execution, review operator entries, and generate invoices for completed jobs.'
        }
        breadcrumbs={[{ label: 'Operations' }, { label: 'Field Jobs' }]}
        actions={
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900"
          >
            <option value="all">All jobs</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
          </select>
        }
      />

      {errorMsg && !completing && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        <DataTable
          columns={columns}
          rows={jobsQuery.data?.jobs || []}
          isLoading={jobsQuery.isLoading}
          emptyMessage="No field jobs yet. Wait for the assigned operator to start a scheduled booking."
          minWidthClass="min-w-[920px]"
        />
      </div>

      <FormDrawer
        open={Boolean(completing)}
        title={completing ? `${isAssistedComplete ? 'Assisted Complete' : 'Complete Job'} #${completing.id}` : ''}
        subtitle={
          completing && isAssistedComplete
            ? `On behalf of: ${completing.assignedOperatorName || 'Assigned Operator'} · ${completing.serviceName}`
            : completing
              ? `${completing.serviceName} · ${completing.farmerName} (${completing.billingUnit})`
              : ''
        }
        onClose={() => setCompleting(null)}
      >
        <div className="space-y-4">
          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{errorMsg}</div>
          )}

          {isAssistedComplete && completing?.assignedOperatorHasLogin && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Note: <strong>{completing.assignedOperatorName}</strong> has a linked login account and can normally complete this job directly.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">End Engine Meter</label>
              <input type="text" inputMode="decimal" value={form.endMeter} onChange={(e) => setForm((f) => ({ ...f, endMeter: e.target.value }))} placeholder="e.g. 424.50" className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
              {completing?.startMeter != null && <p className="mt-0.5 text-[11px] text-brand-900/55">Started at {completing.startMeter}</p>}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Downtime Hours</label>
              <input type="text" inputMode="decimal" value={form.downtimeHours} onChange={(e) => setForm((f) => ({ ...f, downtimeHours: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Completed Acres</label>
              <input type="text" inputMode="decimal" value={form.completedAreaAcres} onChange={(e) => setForm((f) => ({ ...f, completedAreaAcres: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Rental Days</label>
              <input type="text" inputMode="decimal" value={form.rentalDays} onChange={(e) => setForm((f) => ({ ...f, rentalDays: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Diesel Est. (L)</label>
              <input type="text" inputMode="decimal" value={form.dieselLiters} onChange={(e) => setForm((f) => ({ ...f, dieselLiters: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-brand-200 bg-brand-50/50 p-3 text-xs font-medium text-brand-900">
            <input
              type="checkbox"
              checked={form.farmerConfirmed}
              onChange={(e) => setForm((f) => ({ ...f, farmerConfirmed: e.target.checked }))}
              className="h-4 w-4 rounded border-brand-300 text-brand-600"
            />
            <span>Farmer confirmed completed work (assisted slip / verbal check)</span>
          </label>

          <input
            type="text"
            placeholder="Confirmation note (e.g. Farmer signed paper slip)"
            value={form.confirmedByNote}
            onChange={(e) => setForm((f) => ({ ...f, confirmedByNote: e.target.value }))}
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
          />

          {isAssistedComplete && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Reason for Assisted Completion *</label>
                <input
                  type="text"
                  value={assistReason}
                  onChange={(e) => setAssistReason(e.target.value)}
                  placeholder="e.g. Operator reported meter over call; no internet"
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmOnBehalf}
                  onChange={(e) => setConfirmOnBehalf(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700"
                />
                <span>
                  I confirm I am completing this job on behalf of{' '}
                  <strong>{completing?.assignedOperatorName || 'the assigned operator'}</strong>. My user account will be recorded separately in the audit log.
                </span>
              </label>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setCompleting(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button
              type="button"
              disabled={
                completeMutation.isPending ||
                (isAssistedComplete && (!confirmOnBehalf || assistReason.trim().length < 3))
              }
              onClick={() => completeMutation.mutate()}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-60 ${
                isAssistedComplete ? 'bg-amber-700 hover:bg-amber-800' : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              {completeMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isAssistedComplete ? 'Complete on Behalf of Operator' : 'Complete Job & Update Meter'}
            </button>
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
