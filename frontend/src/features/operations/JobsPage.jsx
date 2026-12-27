import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Flag,
  Fuel,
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
import FuelLogDrawer from '@/features/fuel/FuelLogDrawer';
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
  const [fuelJobTarget, setFuelJobTarget] = useState(null);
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
      header: 'Job',
      headerClassName: 'whitespace-nowrap',
      cellClassName: 'whitespace-nowrap',
      render: (j) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[13px] font-semibold text-brand-900">{j.bookingNo}</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
              #{j.id}
            </span>
            {j.isHistoricalEntry && <StatusBadge tone="slate">Hist.</StatusBadge>}
          </div>
          <p className="text-[11.5px] text-brand-900/60">
            {j.serviceName}
            {j.scheduledStartAt ? (
              <> · {new Date(j.scheduledStartAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}</>
            ) : null}
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: isFarmerOnly ? 'Field / Operator' : 'Farmer / Crew',
      render: (j) => (
        <div className="min-w-[140px] max-w-[200px] space-y-0.5">
          {!isFarmerOnly && <p className="truncate text-[13px] font-semibold text-brand-900">{j.farmerName}</p>}
          <p className="truncate text-[11.5px] text-brand-900/60" title={`${j.villageName}${j.fieldName ? ` · ${j.fieldName}` : ''}`}>
            {j.villageName}{j.fieldName ? ` · ${j.fieldName}` : ''}
          </p>
          {j.assignedOperatorName && (
            <p className="truncate text-[11px] text-brand-900/45">Op: {j.assignedOperatorName}</p>
          )}
        </div>
      ),
    },
    {
      key: 'metrics',
      header: 'Output',
      headerClassName: 'whitespace-nowrap',
      cellClassName: 'whitespace-nowrap',
      render: (j) => {
        if (j.billingUnit === 'HOUR') {
          const hrs = Number(j.billableHours ?? 0);
          const isZero = j.status === 'COMPLETED' && hrs <= 0;
          return (
            <div className="space-y-0.5 text-[12px] tabular-nums">
              <p className={`font-semibold ${isZero ? 'text-red-700' : 'text-brand-900'}`}>
                {j.billableHours != null ? `${j.billableHours} hr` : 'In progress'}
              </p>
              <p className="text-[11px] text-brand-900/50">
                {j.startMeter ?? '—'} → {j.endMeter ?? '—'}
              </p>
            </div>
          );
        }
        if (j.billingUnit === 'ACRE') {
          return (
            <div className="space-y-0.5 text-[12px] tabular-nums">
              <p className="font-semibold text-brand-900">
                {j.completedAreaAcres != null ? `${j.completedAreaAcres} ac` : '—'}
              </p>
              <p className="text-[11px] text-brand-900/50">Per acre</p>
            </div>
          );
        }
        return (
          <div className="space-y-0.5 text-[12px] tabular-nums">
            <p className="font-semibold text-brand-900">{j.rentalDays ?? '1'} day</p>
            <p className="text-[11px] text-brand-900/50">Per day</p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      headerClassName: 'whitespace-nowrap',
      cellClassName: 'whitespace-nowrap',
      render: (j) => {
        const meta = CONFIRM_BADGE[j.confirmationStatus] || CONFIRM_BADGE.PENDING;
        return (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge tone={j.status === 'COMPLETED' ? 'green' : 'blue'}>
                {j.status === 'COMPLETED' ? 'Completed' : 'Active'}
              </StatusBadge>
              <StatusBadge tone={meta.tone}>
                {j.confirmationStatus === 'CONFIRMED_ASSISTED'
                  ? 'Assisted'
                  : j.confirmationStatus === 'LEGACY_UNVERIFIED'
                    ? 'Legacy'
                    : meta.label}
              </StatusBadge>
            </div>
            {j.billingStatus === 'PENDING_REVIEW' && (
              <p className="text-[11px] text-amber-800" title={j.billingLastError || ''}>
                {BILLING_REASON_LABEL[j.billingReviewReason] || 'Pending billing review'}
              </p>
            )}
            {j.confirmationStatus === 'DISPUTED' && j.disputeReason && (
              <p className="max-w-[200px] truncate text-[11px] text-red-700" title={j.disputeReason}>
                {j.disputeReason}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Action',
      headerClassName: 'whitespace-nowrap text-right',
      cellClassName: 'whitespace-nowrap text-right',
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
          <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
            {j.billingStatus === 'INVOICED' && j.invoice && (
              <Link
                to={`/billing/invoices/${j.invoice.id}`}
                className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-white px-2.5 font-mono text-[11px] font-medium text-brand-700 transition hover:border-brand-300 hover:bg-brand-50"
              >
                {j.invoice.invoiceNo}
              </Link>
            )}
            {j.status === 'IN_PROGRESS' && (canOperatorComplete || isDesk) && (
              <button
                type="button"
                onClick={() => setFuelJobTarget(j)}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
              >
                <Fuel className="h-3.5 w-3.5" aria-hidden="true" />
                Fuel
              </button>
            )}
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
                title="Retry invoice generation"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-white text-brand-700 transition hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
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
            className="h-9 rounded-lg border border-border-subtle bg-white pl-3 pr-7 text-xs font-medium text-brand-900"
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

      {isFarmerOnly ? (
        <div className="space-y-4">
          {jobsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-white py-14 text-sm text-brand-900/60">
              <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
              Loading your field jobs...
            </div>
          ) : (jobsQuery.data?.jobs || []).length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-white p-10 text-center text-sm text-brand-900/65">
              No field jobs recorded for your account yet.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {(jobsQuery.data?.jobs || []).map((j) => {
                const cMeta = CONFIRM_BADGE[j.confirmationStatus] || CONFIRM_BADGE.PENDING;
                const qty =
                  j.billingUnit === 'HOUR'
                    ? Number(j.billableHours ?? j.actualHours ?? 0)
                    : j.billingUnit === 'ACRE'
                      ? Number(j.completedAreaAcres ?? 0)
                      : Number(j.rentalDays ?? 0);
                const estBill = qty > 0 ? qty * Number(j.rateSnapshot || 0) : null;
                const canConfirmNow =
                  j.status === 'COMPLETED' &&
                  j.billingStatus !== 'INVOICED' &&
                  ['PENDING', 'LEGACY_UNVERIFIED'].includes(j.confirmationStatus);
                const canDisputeNow =
                  j.status === 'COMPLETED' &&
                  j.billingStatus !== 'INVOICED' &&
                  j.confirmationStatus !== 'DISPUTED';
                return (
                  <article key={j.id} className="flex flex-col rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-base font-semibold text-brand-900">{j.serviceName}</p>
                        <p className="font-mono text-xs text-brand-900/60">
                          {j.bookingNo}{j.fieldName ? ` · ${j.fieldName}` : ''}
                        </p>
                      </div>
                      <StatusBadge tone={cMeta.tone}>{cMeta.label}</StatusBadge>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-2.5 rounded-xl bg-surface-muted/60 p-3 text-xs">
                      <div>
                        <dt className="text-brand-900/55">Operator</dt>
                        <dd className="font-medium text-brand-900">{j.assignedOperatorName || '—'}</dd>
                      </div>
                      <div>
                        <dt className="text-brand-900/55">Agreed Rate</dt>
                        <dd className="font-semibold text-brand-700">
                          ₹{Number(j.rateSnapshot || 0).toLocaleString('en-IN')}/{j.billingUnit}
                        </dd>
                      </div>
                      {(j.startMeter != null || j.endMeter != null) && (
                        <div>
                          <dt className="text-brand-900/55">Meter Reading</dt>
                          <dd className="font-medium text-brand-900">
                            {j.startMeter ?? '—'} → {j.endMeter ?? '—'}
                          </dd>
                        </div>
                      )}
                      {j.billingUnit === 'HOUR' && j.billableHours != null && (
                        <div>
                          <dt className="text-brand-900/55">Billable Hours</dt>
                          <dd className="font-medium text-brand-900">
                            {j.billableHours} hr {Number(j.downtimeHours || 0) > 0 ? `(downtime ${j.downtimeHours} hr)` : ''}
                          </dd>
                        </div>
                      )}
                      {j.completedAreaAcres != null && (
                        <div>
                          <dt className="text-brand-900/55">Completed Area</dt>
                          <dd className="font-medium text-brand-900">{j.completedAreaAcres} ac</dd>
                        </div>
                      )}
                      {j.rentalDays != null && j.billingUnit === 'DAY' && (
                        <div>
                          <dt className="text-brand-900/55">Rental Days</dt>
                          <dd className="font-medium text-brand-900">{j.rentalDays}</dd>
                        </div>
                      )}
                      {estBill !== null && (
                        <div className="col-span-2 flex items-center justify-between border-t border-border-subtle pt-2">
                          <dt className="font-semibold text-brand-900">Calculated Amount</dt>
                          <dd className="text-sm font-bold text-brand-700">
                            ₹{estBill.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </dd>
                        </div>
                      )}
                    </dl>

                    {j.confirmationStatus === 'DISPUTED' && j.disputeReason && (
                      <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
                        <strong>Dispute reason:</strong> {j.disputeReason}
                      </p>
                    )}

                    {j.billingStatus === 'PENDING_REVIEW' && j.confirmationStatus !== 'PENDING' && (
                      <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        Invoice status: Pending Review ({BILLING_REASON_LABEL[j.billingReviewReason] || j.billingReviewReason || 'under review'}).
                      </p>
                    )}

                    <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3.5">
                      {canConfirmNow && (
                        <button
                          type="button"
                          onClick={() => setConfirmTarget(j)}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Confirm Work
                        </button>
                      )}
                      {canDisputeNow && (
                        <button
                          type="button"
                          onClick={() => setDisputeTarget(j)}
                          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                        >
                          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                          Raise Dispute
                        </button>
                      )}
                      {j.billingStatus === 'INVOICED' && j.invoice && (
                        <Link
                          to={`/billing/invoices/${j.invoice.id}`}
                          className="inline-flex min-h-10 items-center rounded-xl bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          View Invoice {j.invoice.invoiceNo}
                        </Link>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
          <DataTable
            columns={columns}
            rows={jobsQuery.data?.jobs || []}
            isLoading={jobsQuery.isLoading}
            emptyMessage="No field jobs yet. Wait for the assigned operator to start a scheduled booking."
            minWidthClass="min-w-[820px]"
          />
        </div>
      )}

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

          {completing?.billingUnit === 'HOUR' && (() => {
            const s = Number(completing.startMeter ?? 0);
            const e = Number(form.endMeter ?? 0);
            const d = Number(form.downtimeHours ?? 0);
            const invalid = !form.endMeter || Number.isNaN(e) || e <= s || e - s - d <= 0;
            const billable = Math.max(0, Number((e - s - d).toFixed(2)));
            const estAmt = (billable * Number(completing.rateSnapshot || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return (
              <div className={`rounded-xl border p-3 text-xs ${invalid ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                {invalid ? (
                  <span>
                    Enter an <strong>End Engine Meter</strong> higher than <strong>{completing.startMeter ?? '0'}</strong> (after downtime) so billable hours are greater than 0.
                  </span>
                ) : (
                  <span>
                    Billable hours: <strong>{billable.toFixed(2)} hr</strong> ({e.toFixed(2)} − {s.toFixed(2)} − {d.toFixed(2)}) · Est. invoice: <strong>₹{estAmt}</strong>
                  </span>
                )}
              </div>
            );
          })()}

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
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Legacy Est. Diesel (L)</label>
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
              disabled={
                completeMutation.isPending ||
                (isAssistedComplete && (!confirmOnBehalf || assistReason.trim().length < 3)) ||
                (completing?.billingUnit === 'HOUR' &&
                  completing?.startMeter != null &&
                  (!form.endMeter ||
                    Number(form.endMeter) - Number(completing.startMeter) - Number(form.downtimeHours || 0) <= 0))
              }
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
              <input
                type="text"
                inputMode="decimal"
                value={adjustForm.endMeter}
                onChange={(e) => {
                  const val = e.target.value;
                  setAdjustForm((f) => {
                    const s = Number(adjustTarget?.startMeter ?? 0);
                    const en = Number(val);
                    const dt = Number(f.downtimeHours || 0);
                    const autoHrs =
                      adjustTarget?.billingUnit === 'HOUR' && val && !Number.isNaN(en) && en >= s
                        ? Math.max(0, Number((en - s - dt).toFixed(2))).toFixed(2)
                        : f.billableHours;
                    return { ...f, endMeter: val, billableHours: autoHrs };
                  });
                }}
                className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
              {adjustTarget?.startMeter != null && (
                <p className="mt-0.5 text-[11px] text-brand-900/55">Started at {adjustTarget.startMeter}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Downtime Hours</label>
              <input
                type="text"
                inputMode="decimal"
                value={adjustForm.downtimeHours}
                onChange={(e) => {
                  const val = e.target.value;
                  setAdjustForm((f) => {
                    const s = Number(adjustTarget?.startMeter ?? 0);
                    const en = Number(f.endMeter);
                    const dt = Number(val || 0);
                    const autoHrs =
                      adjustTarget?.billingUnit === 'HOUR' && f.endMeter && !Number.isNaN(en) && en >= s
                        ? Math.max(0, Number((en - s - dt).toFixed(2))).toFixed(2)
                        : f.billableHours;
                    return { ...f, downtimeHours: val, billableHours: autoHrs };
                  });
                }}
                className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                Billable Hours {adjustTarget?.billingUnit === 'HOUR' ? <span className="text-brand-700">· Used for bill</span> : null}
              </label>
              <input type="text" inputMode="decimal" value={adjustForm.billableHours} onChange={(e) => setAdjustForm((f) => ({ ...f, billableHours: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                Completed Acres {adjustTarget?.billingUnit === 'HOUR' ? <span className="font-normal normal-case text-slate-400">(not used for HOUR bill)</span> : null}
              </label>
              <input type="text" inputMode="decimal" value={adjustForm.completedAreaAcres} onChange={(e) => setAdjustForm((f) => ({ ...f, completedAreaAcres: e.target.value }))} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
          </div>
          {adjustTarget?.billingUnit === 'HOUR' && (() => {
            const hrs = Number(adjustForm.billableHours || 0);
            const invalid = Number.isNaN(hrs) || hrs <= 0;
            const est = (hrs * Number(adjustTarget.rateSnapshot || 0)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return (
              <div className={`rounded-xl border p-3 text-xs ${invalid ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                {invalid ? (
                  <span>
                    Billable hours must be greater than <strong>0</strong> for an HOUR-billed job. Raise <strong>End Meter</strong> above <strong>{adjustTarget.startMeter ?? '0'}</strong>.
                  </span>
                ) : (
                  <span>
                    Adjusted billable: <strong>{hrs.toFixed(2)} hr</strong> · Est. invoice: <strong>₹{est}</strong>
                  </span>
                )}
              </div>
            );
          })()}
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Resolution / Adjustment Reason *</label>
            <input type="text" value={adjustForm.reason} onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Verified actual wet-soil downtime with operator" className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setAdjustTarget(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button
              type="button"
              disabled={
                adjustForm.reason.trim().length < 3 ||
                adjustMutation.isPending ||
                (adjustTarget?.billingUnit === 'HOUR' && Number(adjustForm.billableHours || 0) <= 0)
              }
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

      <FuelLogDrawer
        open={Boolean(fuelJobTarget)}
        presetJob={fuelJobTarget}
        defaultMode="direct"
        onClose={() => setFuelJobTarget(null)}
        onSuccess={() => {
          setNotice('Fuel entry recorded against this field job.');
          invalidateAll();
        }}
      />
    </div>
  );
}
