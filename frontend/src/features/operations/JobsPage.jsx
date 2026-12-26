import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import {
  assistedCompleteJobRequest,
  assistedConfirmJobRequest,
  completeJobRequest,
  createInvoiceFromJobRequest,
  farmerConfirmJobRequest,
  farmerDisputeJobRequest,
  getMyJobsRequest,
  listJobsRequest,
  reviewAdjustJobRequest,
} from './opsApi';

const CONFIRM_BADGE = {
  PENDING: { tone: 'amber', label: 'Awaiting Confirmation' },
  LEGACY_UNVERIFIED: { tone: 'slate', label: 'Legacy Unverified' },
  CONFIRMED_BY_FARMER: { tone: 'green', label: 'Farmer Confirmed' },
  CONFIRMED_ASSISTED: { tone: 'blue', label: 'Assisted Confirmed' },
  DISPUTED: { tone: 'red', label: 'Disputed' },
};

const BILLING_REASON_LABEL = {
  AWAITING_FARMER_CONFIRMATION: 'Awaiting confirmation',
  MEASUREMENT_DISPUTED: 'Measurement disputed',
  INVALID_BILLABLE_QUANTITY: 'Invalid quantity',
  AUTO_INVOICE_FAILED: 'Auto-invoice failed',
};

export default function JobsPage() {
  const { hasPermission, hasRole } = useAuth();
  const isSupervisor = hasRole('OWNER') || hasRole('MANAGER');
  const isDesk = isSupervisor || hasRole('STAFF');
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk;
  const isFarmerOnly = hasRole('FARMER') && !isDesk && !hasRole('OPERATOR');
  const canOperatorComplete = isOperatorOnly && hasPermission('jobs:execute');
  const canAdjust = hasPermission('jobs:adjust');
  const canRetryInvoice = isDesk && hasPermission('invoices:create');
  const queryClient = useQueryClient();

  const [statusFilter, setStatusFilter] = useState('all');
  const [notice, setNotice] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Complete Job Drawer (Operator normal vs Supervisor assisted)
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
    notes: '',
  });

  // Farmer Confirm / Dispute
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [disputeTarget, setDisputeTarget] = useState(null);

  // Assisted Offline Farmer Confirmation Drawer
  const [assistedConfirmTarget, setAssistedConfirmTarget] = useState(null);
  const [confirmMethod, setConfirmMethod] = useState('PAPER_SLIP');
  const [confirmNote, setConfirmNote] = useState('');
  const [explicitAck, setExplicitAck] = useState(false);

  // Dispute Review / Adjust Drawer (OWNER / MANAGER)
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    endMeter: '',
    downtimeHours: '0',
    billableHours: '',
    completedAreaAcres: '',
    rentalDays: '1',
    dieselLiters: '0',
    reason: '',
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    queryClient.invalidateQueries({ queryKey: ['bookings'] });
    queryClient.invalidateQueries({ queryKey: ['billing'] });
    queryClient.invalidateQueries({ queryKey: ['equipment'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const jobsQuery = useQuery({
    queryKey: ['jobs', isFarmerOnly ? 'my' : 'list', statusFilter],
    queryFn: ({ signal }) =>
      isFarmerOnly
        ? getMyJobsRequest({ status: statusFilter }, { signal })
        : listJobsRequest({ status: statusFilter }, { signal }),
  });

  const completeMutation = useMutation({
    mutationFn: () => {
      const base = {
        endMeter: form.endMeter.trim() || null,
        downtimeHours: form.downtimeHours.trim() || '0',
        completedAreaAcres: form.completedAreaAcres.trim() || null,
        rentalDays: form.rentalDays.trim() || '1',
        dieselLiters: form.dieselLiters.trim() || '0',
        notes: form.notes.trim() || null,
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
      setNotice('Job completed. Awaiting independent or assisted farmer confirmation before invoice generation.');
      invalidateAll();
    },
    onError: (err) => setErrorMsg(err.message || 'Could not complete job.'),
  });

  const farmerConfirmMutation = useMutation({
    mutationFn: (note) => farmerConfirmJobRequest(confirmTarget.id, { note }),
    onSuccess: (res) => {
      setConfirmTarget(null);
      setErrorMsg('');
      const inv = res?.job?.invoice;
      setNotice(
        inv
          ? (
              <span>
                Work confirmed. Invoice{' '}
                <Link to={`/billing/invoices/${inv.id}`} className="font-semibold underline">
                  {inv.invoiceNo}
                </Link>{' '}
                was automatically issued!
              </span>
            )
          : 'Work confirmed. Invoice is pending billing review.'
      );
      invalidateAll();
    },
    onError: (err) => setErrorMsg(err.message || 'Could not confirm work.'),
  });

  const farmerDisputeMutation = useMutation({
    mutationFn: (reason) => farmerDisputeJobRequest(disputeTarget.id, reason),
    onSuccess: () => {
      setDisputeTarget(null);
      setErrorMsg('');
      setNotice('Dispute raised. Invoice issuance is held until the Manager/Owner reviews the measurements.');
      invalidateAll();
    },
    onError: (err) => setErrorMsg(err.message || 'Could not raise dispute.'),
  });

  const assistedConfirmMutation = useMutation({
    mutationFn: () =>
      assistedConfirmJobRequest(assistedConfirmTarget.id, {
        confirmationMethod: confirmMethod,
        explicitAcknowledgement: explicitAck,
        note: confirmNote.trim(),
      }),
    onSuccess: (res) => {
      setAssistedConfirmTarget(null);
      setConfirmNote('');
      setExplicitAck(false);
      setErrorMsg('');
      const inv = res?.job?.invoice;
      setNotice(
        inv
          ? (
              <span>
                Assisted confirmation recorded. Invoice{' '}
                <Link to={`/billing/invoices/${inv.id}`} className="font-semibold underline">
                  {inv.invoiceNo}
                </Link>{' '}
                was automatically issued!
              </span>
            )
          : 'Assisted confirmation recorded. Invoice moved to Pending Review.'
      );
      invalidateAll();
    },
    onError: (err) => setErrorMsg(err.message || 'Could not record assisted confirmation.'),
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      reviewAdjustJobRequest(adjustTarget.id, {
        endMeter: adjustForm.endMeter.trim() || null,
        downtimeHours: adjustForm.downtimeHours.trim() || '0',
        billableHours: adjustForm.billableHours.trim() || null,
        completedAreaAcres: adjustForm.completedAreaAcres.trim() || null,
        rentalDays: adjustForm.rentalDays.trim() || '1',
        dieselLiters: adjustForm.dieselLiters.trim() || '0',
        reason: adjustForm.reason.trim(),
      }),
    onSuccess: () => {
      setAdjustTarget(null);
      setErrorMsg('');
      setNotice('Measurements adjusted and logged. Renewed farmer confirmation is required before invoice generation.');
      invalidateAll();
    },
    onError: (err) => setErrorMsg(err.message || 'Could not adjust job measurements.'),
  });

  const retryInvoiceMutation = useMutation({
    mutationFn: (jobId) => createInvoiceFromJobRequest(jobId, { autoIssue: true }),
    onSuccess: (res) => {
      setErrorMsg('');
      const inv = res?.invoice;
      setNotice(
        inv
          ? (
              <span>
                Invoice{' '}
                <Link to={`/billing/invoices/${inv.id}`} className="font-semibold underline">
                  {inv.invoiceNo}
                </Link>{' '}
                {res.alreadyExisted ? 'already exists (idempotent check).' : 'issued successfully.'}
              </span>
            )
          : 'Invoice verified.'
      );
      invalidateAll();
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
      notes: '',
    });
    setCompleting(j);
  };

  const openAdjustDrawer = (j) => {
    setErrorMsg('');
    setAdjustForm({
      endMeter: j.endMeter ?? '',
      downtimeHours: String(j.downtimeHours ?? '0'),
      billableHours: j.billableHours ?? '',
      completedAreaAcres: j.completedAreaAcres ?? '',
      rentalDays: String(j.rentalDays ?? '1'),
      dieselLiters: String(j.dieselLiters ?? '0'),
      reason: '',
    });
    setAdjustTarget(j);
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
      header: isFarmerOnly ? 'Field / Operator' : 'Farmer / Operator',
      render: (j) => (
        <div>
          {!isFarmerOnly && <p className="font-medium text-brand-900">{j.farmerName}</p>}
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
          {j.completedAreaAcres != null ? <p>Area: {j.completedAreaAcres} ac</p> : null}
          {Number(j.dieselLiters) > 0 ? <p>Diesel (est.): {j.dieselLiters} L</p> : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Job Status',
      render: (j) => (
        <div className="space-y-1">
          <StatusBadge tone={j.status === 'COMPLETED' ? 'green' : 'blue'}>{j.status}</StatusBadge>
          {(j.startedExecutionMode === 'ASSISTED_BY_DESK' || j.completedExecutionMode === 'ASSISTED_BY_DESK') && (
            <p className="text-[10.5px] font-medium text-amber-800">Assisted</p>
          )}
        </div>
      ),
    },
    {
      key: 'confirm',
      header: 'Confirmation',
      render: (j) => {
        const meta = CONFIRM_BADGE[j.confirmationStatus] || CONFIRM_BADGE.PENDING;
        return (
          <div className="space-y-0.5">
            <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
            {j.confirmationMethod && (
              <p className="text-[10.5px] text-brand-900/55">{j.confirmationMethod.replace('_', ' ')}</p>
            )}
            {j.confirmationStatus === 'DISPUTED' && j.disputeReason && (
              <p className="max-w-[160px] truncate text-[10.5px] text-red-700" title={j.disputeReason}>
                {j.disputeReason}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'billing',
      header: 'Billing',
      render: (j) => (
        <div className="space-y-0.5">
          {j.billingStatus === 'INVOICED' && j.invoice ? (
            <Link
              to={`/billing/invoices/${j.invoice.id}`}
              className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200 hover:underline"
            >
              {j.invoice.invoiceNo}
            </Link>
          ) : j.billingStatus === 'PENDING_REVIEW' ? (
            <>
              <StatusBadge tone="amber">Pending Review</StatusBadge>
              {j.billingReviewReason && (
                <p className="text-[10.5px] text-brand-900/60">
                  {BILLING_REASON_LABEL[j.billingReviewReason] || j.billingReviewReason}
                </p>
              )}
            </>
          ) : (
            <StatusBadge tone="slate">Not Ready</StatusBadge>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (j) => {
        const isConfirmed =
          j.confirmationStatus === 'CONFIRMED_BY_FARMER' ||
          j.confirmationStatus === 'CONFIRMED_ASSISTED';
        const canConfirmNow =
          j.status === 'COMPLETED' &&
          j.billingStatus !== 'INVOICED' &&
          ['PENDING', 'LEGACY_UNVERIFIED'].includes(j.confirmationStatus);
        const canFarmerDispute =
          isFarmerOnly &&
          j.status === 'COMPLETED' &&
          j.billingStatus !== 'INVOICED' &&
          j.confirmationStatus !== 'DISPUTED';

        return (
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
              >
                <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Assisted Complete
              </button>
            )}

            {/* Farmer independent confirmation & dispute */}
            {isFarmerOnly && canConfirmNow && (
              <button
                type="button"
                onClick={() => setConfirmTarget(j)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-700"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Confirm Work
              </button>
            )}
            {canFarmerDispute && (
              <button
                type="button"
                onClick={() => setDisputeTarget(j)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-800 hover:bg-red-100"
              >
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                Raise Dispute
              </button>
            )}

            {/* Desk assisted confirmation for offline farmers */}
            {isDesk && canConfirmNow && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setConfirmMethod('PAPER_SLIP');
                  setConfirmNote('');
                  setExplicitAck(false);
                  setAssistedConfirmTarget(j);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-600 bg-white px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Assisted Confirm
              </button>
            )}

            {/* Supervisor dispute review & measurement adjustment */}
            {canAdjust &&
              j.status === 'COMPLETED' &&
              j.billingStatus !== 'INVOICED' &&
              (j.confirmationStatus === 'DISPUTED' || j.billingReviewReason === 'INVALID_BILLABLE_QUANTITY') && (
                <button
                  type="button"
                  onClick={() => openAdjustDrawer(j)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  Review &amp; Adjust
                </button>
              )}

            {/* Safe idempotent invoice retry ONLY when confirmed & still pending billing */}
            {canRetryInvoice && j.status === 'COMPLETED' && isConfirmed && j.billingStatus === 'PENDING_REVIEW' && (
              <button
                type="button"
                disabled={retryInvoiceMutation.isPending}
                onClick={() => retryInvoiceMutation.mutate(j.id)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-600 bg-white px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Retry Invoice
              </button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFarmerOnly ? 'Work Confirmation' : 'Field Jobs & Execution'}
        description={
          isFarmerOnly
            ? 'Review completed field measurements, confirm work to auto-issue your bill, or raise a dispute.'
            : isOperatorOnly
              ? 'Record start/end meters and completed measurements. Farmer confirmation happens separately.'
              : 'Separate tracking for operational completion, farmer confirmation/disputes, and automatic billing.'
        }
        breadcrumbs={[{ label: 'Operations' }, { label: isFarmerOnly ? 'Work Confirmation' : 'Field Jobs' }]}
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

      {notice && <NoticeBanner tone="success" message={notice} onDismiss={() => setNotice(null)} />}

      {errorMsg && !completing && !assistedConfirmTarget && !adjustTarget && (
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
          emptyMessage={
            isFarmerOnly
              ? 'No field jobs recorded for your account yet.'
              : 'No field jobs yet. Wait for the assigned operator to start a scheduled booking.'
          }
          minWidthClass="min-w-[1000px]"
        />
      </div>

      {/* Complete Job Drawer — measurements only; confirmation is strictly separate */}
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
          {errorMsg && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{errorMsg}</div>}

          <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3 text-xs text-brand-900">
            Completing the job saves field measurements only. The invoice is generated automatically <strong>after</strong> independent farmer confirmation (or authorized assisted offline confirmation).
          </div>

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

          <input
            type="text"
            placeholder="Execution note (optional)"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
          />

          {isAssistedComplete && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Reason for Assisted Completion *</label>
                <input type="text" value={assistReason} onChange={(e) => setAssistReason(e.target.value)} placeholder="e.g. Operator reported meter over call; no internet" className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs font-medium text-amber-950">
                <input type="checkbox" checked={confirmOnBehalf} onChange={(e) => setConfirmOnBehalf(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700" />
                <span>
                  I confirm I am completing this job on behalf of <strong>{completing?.assignedOperatorName || 'the assigned operator'}</strong>.
                </span>
              </label>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setCompleting(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button
              type="button"
              disabled={completeMutation.isPending || (isAssistedComplete && (!confirmOnBehalf || assistReason.trim().length < 3))}
              onClick={() => completeMutation.mutate()}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-60 ${
                isAssistedComplete ? 'bg-amber-700 hover:bg-amber-800' : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              {completeMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isAssistedComplete ? 'Complete on Behalf of Operator' : 'Save Completion Measurements'}
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Assisted Offline Confirmation Drawer */}
      <FormDrawer
        open={Boolean(assistedConfirmTarget)}
        title={assistedConfirmTarget ? `Assisted Farmer Confirmation — Job #${assistedConfirmTarget.id}` : ''}
        subtitle={assistedConfirmTarget ? `${assistedConfirmTarget.farmerName} · ${assistedConfirmTarget.serviceName}` : ''}
        onClose={() => setAssistedConfirmTarget(null)}
      >
        <div className="space-y-4">
          {errorMsg && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{errorMsg}</div>}
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Confirmation Method *</label>
            <select value={confirmMethod} onChange={(e) => setConfirmMethod(e.target.value)} className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm">
              <option value="PAPER_SLIP">Signed Paper Field Slip</option>
              <option value="PHONE_VERBAL">Phone Call Verbal Confirmation</option>
              <option value="IN_PERSON">In-Person Office Confirmation</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Supporting Note *</label>
            <input type="text" value={confirmNote} onChange={(e) => setConfirmNote(e.target.value)} placeholder="e.g. Slip #45 signed by farmer" className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-brand-200 bg-brand-50/70 p-3 text-xs font-medium text-brand-900">
            <input type="checkbox" checked={explicitAck} onChange={(e) => setExplicitAck(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-brand-400 text-brand-700" />
            <span>
              I verify that <strong>{assistedConfirmTarget?.farmerName}</strong> confirmed these completed measurements. Once saved, the system will automatically issue the invoice using the locked booking rate.
            </span>
          </label>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setAssistedConfirmTarget(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button
              type="button"
              disabled={!explicitAck || confirmNote.trim().length < 3 || assistedConfirmMutation.isPending}
              onClick={() => assistedConfirmMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {assistedConfirmMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm &amp; Auto-Issue Invoice
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Review & Adjust Drawer (OWNER/MANAGER) */}
      <FormDrawer
        open={Boolean(adjustTarget)}
        title={adjustTarget ? `Review & Adjust — Job #${adjustTarget.id}` : ''}
        subtitle={adjustTarget?.disputeReason ? `Dispute: ${adjustTarget.disputeReason}` : 'Adjust disputed or invalid measurements before renewed farmer confirmation.'}
        onClose={() => setAdjustTarget(null)}
      >
        <div className="space-y-4">
          {errorMsg && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{errorMsg}</div>}
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Adjusting measurements resets confirmation to <strong>Pending</strong>. Renewed farmer confirmation is required before an invoice can be issued.
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">End Meter</label>
              <input type="text" inputMode="decimal" value={adjustForm.endMeter} onChange={(e) => setAdjustForm((f) => ({ ...f, endMeter: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Downtime Hours</label>
              <input type="text" inputMode="decimal" value={adjustForm.downtimeHours} onChange={(e) => setAdjustForm((f) => ({ ...f, downtimeHours: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Billable Hours</label>
              <input type="text" inputMode="decimal" value={adjustForm.billableHours} onChange={(e) => setAdjustForm((f) => ({ ...f, billableHours: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Completed Acres</label>
              <input type="text" inputMode="decimal" value={adjustForm.completedAreaAcres} onChange={(e) => setAdjustForm((f) => ({ ...f, completedAreaAcres: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Resolution / Adjustment Reason *</label>
            <input type="text" value={adjustForm.reason} onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Verified actual wet-soil downtime with operator" className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setAdjustTarget(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button
              type="button"
              disabled={adjustForm.reason.trim().length < 3 || adjustMutation.isPending}
              onClick={() => adjustMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-amber-700 px-5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
            >
              {adjustMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Adjustment
            </button>
          </div>
        </div>
      </FormDrawer>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={`Confirm Completed Work — Job #${confirmTarget?.id}`}
        description="Confirming these measurements allows Dharti Agri Rentals to automatically generate and issue your 0% GST invoice using the agreed booking rate."
        confirmLabel="Confirm Work"
        tone="brand"
        isPending={farmerConfirmMutation.isPending}
        onConfirm={(note) => farmerConfirmMutation.mutate(note || null)}
        onClose={() => setConfirmTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(disputeTarget)}
        title={`Raise Dispute — Job #${disputeTarget?.id}`}
        description="Your invoice will be held in Pending Review until the Manager investigates and updates measurements."
        confirmLabel="Submit Dispute"
        tone="danger"
        requireReason
        reasonPlaceholder="Describe the area, meter, or downtime discrepancy..."
        isPending={farmerDisputeMutation.isPending}
        onConfirm={(reason) => farmerDisputeMutation.mutate(reason)}
        onClose={() => setDisputeTarget(null)}
      />
    </div>
  );
}
