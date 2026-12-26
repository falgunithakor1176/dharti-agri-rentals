import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUpCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  Play,
  Plus,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useDebouncedValue } from '@/features/masterData/useDebouncedValue';
import { listFarmersRequest, listFieldsByFarmerRequest } from '@/features/masterData/masterDataApi';
import { listServicesRequest } from '@/features/fleet/fleetApi';
import { Link } from 'react-router-dom';
import {
  assistedStartJobRequest,
  approveCancelBookingRequest,
  cancelBookingRequest,
  createBookingRequest,
  getAvailabilityRequest,
  getMyBookingsRequest,
  getOperatorAssignmentsRequest,
  listBookingsRequest,
  overrideBookingPriorityRequest,
  rejectCancelBookingRequest,
  requestCancelBookingRequest,
  rescheduleBookingRequest,
  scheduleBookingRequest,
  startJobRequest,
} from './opsApi';
import { getIstDateInput, istDateTimeInputToIso, toIstDateTimeInput } from '@/lib/dateTime';

const STATUS_BADGE = {
  PENDING: { tone: 'amber', label: 'In Queue' },
  SCHEDULED: { tone: 'blue', label: 'Scheduled' },
  IN_PROGRESS: { tone: 'green', label: 'In Progress' },
  COMPLETED: { tone: 'green', label: 'Completed' },
  CANCELLED: { tone: 'slate', label: 'Cancelled' },
};

function defaultSlotTimes() {
  const s = new Date(Date.now() + 24 * 3600_000);
  const sDay = getIstDateInput(s);
  return { start: `${sDay}T08:00`, end: `${sDay}T11:00` };
}

export default function BookingsPage() {
  const { hasPermission, hasRole } = useAuth();
  const isSupervisor = hasRole('OWNER') || hasRole('MANAGER');
  const isDesk = isSupervisor || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDesk;
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk;
  const canSchedule = hasPermission('schedule:manage');
  const canOverride = hasPermission('queue:override');
  const canOperatorStart = isOperatorOnly && hasPermission('jobs:execute');
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('queue');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  // Create Booking Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [farmerSearch, setFarmerSearch] = useState('');
  const [selectedFarmer, setSelectedFarmer] = useState(null);
  const debouncedFarmerSearch = useDebouncedValue(farmerSearch, 250);
  const [newBooking, setNewBooking] = useState({
    farmerId: '',
    fieldId: '',
    serviceId: '',
    preferredDate: getIstDateInput(),
    source: 'DESK',
    notes: '',
  });
  const [createError, setCreateError] = useState('');

  // Schedule / Reschedule Drawer
  const [schedTarget, setSchedTarget] = useState(null);
  const [isReschedule, setIsReschedule] = useState(false);
  const initTimes = defaultSlotTimes();
  const [slotStart, setSlotStart] = useState(initTimes.start);
  const [slotEnd, setSlotEnd] = useState(initTimes.end);
  const [bufferMins, setBufferMins] = useState('30');
  const [selectedEqIds, setSelectedEqIds] = useState([]);
  const [selectedOpId, setSelectedOpId] = useState('');
  const [schedReason, setSchedReason] = useState('');
  const [allowPast, setAllowPast] = useState(false);
  const [schedError, setSchedError] = useState('');

  // Priority Override / Cancel / Start Job (Normal Operator vs Assisted Supervisor)
  const [overrideTarget, setOverrideTarget] = useState(null);
  const [overrideRank, setOverrideRank] = useState('10');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelMode, setCancelMode] = useState('direct'); // 'direct' | 'request' | 'approve' | 'reject'
  const [startTarget, setStartTarget] = useState(null);
  const [isAssistedStart, setIsAssistedStart] = useState(false);
  const [startMeter, setStartMeter] = useState('');
  const [startReason, setStartReason] = useState('');
  const [confirmOnBehalf, setConfirmOnBehalf] = useState(false);
  const [allowEarlyStart, setAllowEarlyStart] = useState(false);
  const [startError, setStartError] = useState('');

  const bookingsQuery = useQuery({
    queryKey: ['bookings', 'list', { search: debouncedSearch, status: statusFilter, page, limit }],
    queryFn: ({ signal }) => listBookingsRequest({ search: debouncedSearch, status: statusFilter, page, limit }, { signal }),
    enabled: isDesk,
    placeholderData: (prev) => prev,
  });

  const myBookingsQuery = useQuery({
    queryKey: ['bookings', 'my'],
    queryFn: ({ signal }) => getMyBookingsRequest({ signal }),
    enabled: isFarmerOnly,
  });

  const opBookingsQuery = useQuery({
    queryKey: ['bookings', 'operator'],
    queryFn: ({ signal }) => getOperatorAssignmentsRequest({ signal }),
    enabled: isOperatorOnly,
  });

  const servicesQuery = useQuery({
    queryKey: ['services', 'list'],
    queryFn: ({ signal }) => listServicesRequest({ signal }),
    staleTime: 60_000,
  });

  const farmersSearchQuery = useQuery({
    queryKey: ['farmers', 'picker', debouncedFarmerSearch],
    queryFn: ({ signal }) => listFarmersRequest({ search: debouncedFarmerSearch, status: 'active', page: 1, limit: 20 }, { signal }),
    enabled: createOpen && isDesk && !selectedFarmer,
    placeholderData: (prev) => prev,
  });

  const farmerFieldsQuery = useQuery({
    queryKey: ['farmers', 'fields', newBooking.farmerId],
    queryFn: ({ signal }) => listFieldsByFarmerRequest(newBooking.farmerId, { status: 'active' }, { signal }),
    enabled: createOpen && isDesk && Boolean(newBooking.farmerId),
  });

  const availEnabled = Boolean(
    schedTarget &&
      slotStart &&
      slotEnd &&
      istDateTimeInputToIso(slotEnd) &&
      istDateTimeInputToIso(slotStart) &&
      new Date(istDateTimeInputToIso(slotEnd)) > new Date(istDateTimeInputToIso(slotStart))
  );
  const availQuery = useQuery({
    queryKey: ['bookings', 'availability', schedTarget?.serviceId, slotStart, slotEnd, bufferMins, isReschedule ? schedTarget?.activeSlot?.id : null],
    queryFn: ({ signal }) =>
      getAvailabilityRequest(
        {
          serviceId: schedTarget.serviceId,
          startAt: istDateTimeInputToIso(slotStart),
          endAt: istDateTimeInputToIso(slotEnd),
          travelBufferMins: Number(bufferMins) || 30,
        },
        { signal }
      ),
    enabled: availEnabled,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['bookings'] });
    queryClient.invalidateQueries({ queryKey: ['jobs'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createBookingRequest({
        ...(isDesk ? { farmerId: newBooking.farmerId } : {}),
        fieldId: newBooking.fieldId || null,
        serviceId: newBooking.serviceId,
        preferredDate: newBooking.preferredDate || null,
        source: isFarmerOnly ? 'FARMER_PORTAL' : newBooking.source,
        notes: newBooking.notes.trim() || null,
        idempotencyKey: crypto.randomUUID(),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setCreateError('');
      setSelectedFarmer(null);
      setFarmerSearch('');
      invalidateAll();
    },
    onError: (err) => setCreateError(err.message || 'Could not create booking.'),
  });

  const schedMutation = useMutation({
    mutationFn: () => {
      const payload = {
        startAt: istDateTimeInputToIso(slotStart),
        endAt: istDateTimeInputToIso(slotEnd),
        travelBufferMins: Number(bufferMins) || 30,
        equipmentIds: selectedEqIds,
        operatorId: selectedOpId || null,
        reason: schedReason.trim() || null,
        allowPast,
      };
      return isReschedule
        ? rescheduleBookingRequest(schedTarget.id, payload)
        : scheduleBookingRequest(schedTarget.id, payload);
    },
    onSuccess: () => {
      setSchedTarget(null);
      setSchedError('');
      invalidateAll();
    },
    onError: (err) => setSchedError(err.message || 'Could not allocate resources.'),
  });

  const overrideMutation = useMutation({
    mutationFn: (reason) =>
      overrideBookingPriorityRequest(overrideTarget.id, {
        priorityOverrideRank: Number(overrideRank) || 10,
        reason,
      }),
    onSuccess: () => {
      setOverrideTarget(null);
      invalidateAll();
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (reason) => {
      if (cancelMode === 'request') return requestCancelBookingRequest(cancelTarget.id, reason);
      if (cancelMode === 'approve') return approveCancelBookingRequest(cancelTarget.id, reason);
      if (cancelMode === 'reject') return rejectCancelBookingRequest(cancelTarget.id, reason);
      return cancelBookingRequest(cancelTarget.id, reason);
    },
    onSuccess: () => {
      setCancelTarget(null);
      invalidateAll();
    },
  });

  const startJobMutation = useMutation({
    mutationFn: () =>
      isAssistedStart
        ? assistedStartJobRequest({
            bookingId: startTarget.id,
            startMeter: startMeter.trim() || null,
            confirmOnBehalf,
            reason: startReason.trim(),
            allowEarlyStart,
          })
        : startJobRequest({
            bookingId: startTarget.id,
            startMeter: startMeter.trim() || null,
          }),
    onSuccess: () => {
      setStartTarget(null);
      setIsAssistedStart(false);
      setStartMeter('');
      setStartReason('');
      setConfirmOnBehalf(false);
      setAllowEarlyStart(false);
      setStartError('');
      invalidateAll();
    },
    onError: (err) => setStartError(err.message || 'Could not start job.'),
  });

  const rows = isDesk
    ? bookingsQuery.data?.bookings || []
    : isFarmerOnly
      ? myBookingsQuery.data?.bookings || []
      : opBookingsQuery.data?.bookings || [];
  const counts = bookingsQuery.data?.counts;
  const pagination = bookingsQuery.data?.pagination || { page: 1, limit, total: rows.length, totalPages: 1 };
  const services = servicesQuery.data?.services || [];
  const selectedService = services.find((s) => s.id === newBooking.serviceId);

  const openScheduleDrawer = (b, reschedule = false) => {
    const t = defaultSlotTimes();
    setSchedTarget(b);
    setIsReschedule(reschedule);
    setSlotStart(b.activeSlot && reschedule ? toIstDateTimeInput(b.activeSlot.startAt) : t.start);
    setSlotEnd(b.activeSlot && reschedule ? toIstDateTimeInput(b.activeSlot.endAt) : t.end);
    setBufferMins(String(b.activeSlot?.travelBufferMins ?? 30));
    setSelectedEqIds([]);
    setSelectedOpId('');
    setSchedReason('');
    setAllowPast(false);
    setSchedError('');
  };

  const columns = [
    {
      key: 'booking',
      header: 'Booking / Queue',
      render: (b) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-brand-900">{b.bookingNo}</span>
            {b.priorityOverrideRank > 0 && (
              <StatusBadge tone="amber">Priority +{b.priorityOverrideRank}</StatusBadge>
            )}
          </div>
          <p className="text-xs text-brand-900/60">
            {new Date(b.requestedAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })} · {b.source}
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer / Field',
      render: (b) => (
        <div>
          <p className="font-semibold text-brand-900">{b.farmerName}</p>
          <p className="text-xs text-brand-900/60">
            {b.villageName}
            {b.fieldName ? ` · ${b.fieldName} (${b.fieldAreaAcres} ac)` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'service',
      header: 'Service / Rate',
      render: (b) => (
        <div>
          <p className="font-medium text-brand-900">{b.serviceName}</p>
          <p className="text-xs text-brand-700">
            ₹{Number(b.rateSnapshot).toLocaleString('en-IN')}/{b.billingUnit.toLowerCase()}
          </p>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Assigned Slot',
      render: (b) =>
        b.activeSlot ? (
          <div className="text-xs">
            <p className="font-medium text-brand-900">
              {new Date(b.activeSlot.startAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}
            </p>
            <p className="text-brand-900/65">
              {b.activeSlot.equipment.map((e) => e.assetCode).join(', ')}
              {b.activeSlot.operator ? (
                <>
                  {' '}· {b.activeSlot.operator.fullName}{' '}
                  <span className="text-[10px] font-medium text-brand-900/50">
                    ({b.activeSlot.operator.hasLogin ? 'Linked' : 'Offline'})
                  </span>
                </>
              ) : null}
            </p>
            {b.activeSlot.isHistoricalEntry && (
              <StatusBadge tone="slate">Historical</StatusBadge>
            )}
          </div>
        ) : (
          <span className="text-xs text-brand-900/50">Unscheduled</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (b) => {
        const badge = STATUS_BADGE[b.status] || STATUS_BADGE.PENDING;
        const job = b.activeSlot?.job;
        return (
          <div className="space-y-1">
            <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            {b.cancelRequestStatus === 'PENDING' && b.status !== 'CANCELLED' && (
              <div>
                <StatusBadge tone="amber">Cancel Requested</StatusBadge>
                {b.cancelRequestReason && (
                  <p className="max-w-[140px] truncate text-[10px] text-amber-800" title={b.cancelRequestReason}>
                    {b.cancelRequestReason}
                  </p>
                )}
              </div>
            )}
            {b.cancelRequestStatus === 'REJECTED' && b.status !== 'CANCELLED' && (
              <StatusBadge tone="slate">Cancel Rejected</StatusBadge>
            )}
            {b.status === 'COMPLETED' && job && (
              job.billingStatus === 'INVOICED' && job.invoice ? (
                <Link
                  to={`/billing/invoices/${job.invoice.id}`}
                  className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 ring-1 ring-emerald-200 hover:underline"
                >
                  {job.invoice.invoiceNo}
                </Link>
              ) : (
                <StatusBadge tone="amber">Pending Review</StatusBadge>
              )
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (b) => (
        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
          {b.status === 'PENDING' && canSchedule && (
            <button
              type="button"
              onClick={() => openScheduleDrawer(b, false)}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
              Schedule
            </button>
          )}
          {b.status === 'PENDING' && canOverride && (
            <button
              type="button"
              onClick={() => {
                setOverrideRank('10');
                setOverrideTarget(b);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2 text-xs font-semibold text-amber-800 hover:bg-amber-50"
              title="Priority override"
            >
              <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {b.status === 'SCHEDULED' && canOperatorStart && (
            <button
              type="button"
              onClick={() => {
                const metered = b.activeSlot?.equipment?.find((e) => e.tracksHours);
                setIsAssistedStart(false);
                setStartMeter(metered?.currentHours ?? '');
                setStartReason('');
                setConfirmOnBehalf(false);
                setAllowEarlyStart(false);
                setStartError('');
                setStartTarget(b);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Start Job
            </button>
          )}
          {b.status === 'SCHEDULED' && isSupervisor && (
            <button
              type="button"
              onClick={() => {
                const metered = b.activeSlot?.equipment?.find((e) => e.tracksHours);
                setIsAssistedStart(true);
                setStartMeter(metered?.currentHours ?? '');
                setStartReason('');
                setConfirmOnBehalf(false);
                setAllowEarlyStart(false);
                setStartError('');
                setStartTarget(b);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              title="Start on behalf of the assigned operator (audited)"
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              Assisted Start
            </button>
          )}
          {b.status === 'SCHEDULED' && canSchedule && (
            <button
              type="button"
              onClick={() => openScheduleDrawer(b, true)}
              className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
            >
              Reschedule
            </button>
          )}
          {['PENDING', 'SCHEDULED'].includes(b.status) && isSupervisor && b.cancelRequestStatus === 'PENDING' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCancelMode('approve');
                  setCancelTarget(b);
                }}
                className="inline-flex h-8 items-center rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700"
              >
                Approve Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setCancelMode('reject');
                  setCancelTarget(b);
                }}
                className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
              >
                Reject
              </button>
            </>
          )}
          {['PENDING', 'SCHEDULED'].includes(b.status) && isSupervisor && b.cancelRequestStatus !== 'PENDING' && (
            <button
              type="button"
              onClick={() => {
                setCancelMode('direct');
                setCancelTarget(b);
              }}
              className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-white px-2 text-xs font-semibold text-red-700 hover:bg-red-50"
              title="Cancel booking"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {['PENDING', 'SCHEDULED'].includes(b.status) &&
            !isSupervisor &&
            (isFarmerOnly || hasRole('STAFF')) &&
            b.cancelRequestStatus !== 'PENDING' && (
              <button
                type="button"
                onClick={() => {
                  setCancelMode('request');
                  setCancelTarget(b);
                }}
                className="inline-flex h-8 items-center rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Request Cancel
              </button>
            )}
        </div>
      ),
    },
  ];

  const scheduledRows = rows.filter((b) => b.activeSlot && b.status !== 'CANCELLED');

  return (
    <div className="space-y-6">
      <PageHeader
        title={isFarmerOnly ? 'My Bookings' : isOperatorOnly ? 'My Assignments' : 'Bookings & Scheduling'}
        description={
          isFarmerOnly
            ? 'Request equipment and track your confirmed slots.'
            : isOperatorOnly
              ? 'View your scheduled field assignments and start jobs.'
              : 'FIFO request queue with conflict-free composite equipment and operator allocation.'
        }
        breadcrumbs={[{ label: 'Operations' }, { label: 'Bookings' }]}
        actions={
          hasPermission('bookings:create') && (
            <button
              type="button"
              onClick={() => {
                setCreateError('');
                setNewBooking({
                  farmerId: '',
                  fieldId: '',
                  serviceId: '',
                  preferredDate: getIstDateInput(),
                  source: isFarmerOnly ? 'FARMER_PORTAL' : 'DESK',
                  notes: '',
                });
                setSelectedFarmer(null);
                setFarmerSearch('');
                setCreateError('');
                setCreateOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Booking
            </button>
          )
        }
      />

      {isDesk && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard label="In Queue (FIFO)" value={counts?.pending ?? 0} icon={Clock} tone={counts?.pending > 0 ? 'amber' : 'slate'} />
          <SummaryCard label="Scheduled" value={counts?.scheduled ?? 0} icon={CalendarClock} />
          <SummaryCard label="In Progress" value={counts?.in_progress ?? 0} icon={Play} />
          <SummaryCard label="Completed" value={counts?.completed ?? 0} icon={CheckCircle2} />
        </div>
      )}

      {isDesk && (
        <div className="flex items-center gap-2 border-b border-border-subtle">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold ${
              tab === 'queue' ? 'border-brand-600 text-brand-700' : 'border-transparent text-brand-900/65'
            }`}
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
            Queue &amp; Bookings
          </button>
          <button
            type="button"
            onClick={() => setTab('calendar')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold ${
              tab === 'calendar' ? 'border-brand-600 text-brand-700' : 'border-transparent text-brand-900/65'
            }`}
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Schedule Timeline
          </button>
        </div>
      )}

      {tab === 'calendar' && isDesk ? (
        <div className="space-y-3">
          {scheduledRows.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-surface-card p-10 text-center text-sm text-brand-900/60">
              No scheduled slots yet. Allocate a PENDING booking from the queue to see it here.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {scheduledRows.map((b) => (
                <article key={b.id} className="rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-brand-900">{b.bookingNo} · {b.serviceName}</p>
                      <p className="text-xs text-brand-900/65">{b.farmerName} ({b.villageName})</p>
                    </div>
                    <StatusBadge tone={STATUS_BADGE[b.status]?.tone}>{STATUS_BADGE[b.status]?.label}</StatusBadge>
                  </div>
                  <div className="mt-3 rounded-xl bg-brand-50/60 p-3 text-xs text-brand-900">
                    <p className="font-semibold">
                      {new Date(b.activeSlot.startAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} →{' '}
                      {new Date(b.activeSlot.endAt).toLocaleTimeString('en-IN', { timeStyle: 'short' })}
                    </p>
                    <p className="mt-1 text-brand-900/75">
                      Assets: {b.activeSlot.equipment.map((e) => e.assetCode).join(', ')}
                      {b.activeSlot.operator ? ` · Operator: ${b.activeSlot.operator.fullName}` : ''}
                    </p>
                    <p className="mt-0.5 text-brand-900/55">Buffer: +{b.activeSlot.travelBufferMins} min</p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {isDesk && (
            <FilterBar searchValue={search} onSearchChange={(v) => { setSearch(v); setPage(1); }} searchPlaceholder="Search booking no, farmer, phone, village...">
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
              >
                <option value="all">All statuses</option>
                <option value="PENDING">In Queue</option>
                <option value="SCHEDULED">Scheduled</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </FilterBar>
          )}

          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
            <DataTable
              columns={columns}
              rows={rows}
              isLoading={isDesk ? bookingsQuery.isLoading : isFarmerOnly ? myBookingsQuery.isLoading : opBookingsQuery.isLoading}
              emptyMessage="No bookings found."
              minWidthClass="min-w-[860px]"
            />
            {isDesk && (
              <Pagination
                page={pagination.page}
                limit={pagination.limit}
                total={pagination.total}
                totalPages={pagination.totalPages}
                onPageChange={setPage}
                onLimitChange={(n) => { setLimit(n); setPage(1); }}
              />
            )}
          </div>
        </div>
      )}

      {/* Create Booking Drawer */}
      <FormDrawer open={createOpen} title="Create Booking Request" subtitle="Booking enters the FIFO queue with a versioned rate snapshot." onClose={() => setCreateOpen(false)}>
        <div className="space-y-4">
          {createError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{createError}</span>
            </div>
          )}

          {isDesk && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                  Search &amp; Select Farmer *
                </label>

                {selectedFarmer ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-200 bg-brand-50/70 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold text-brand-900">
                          {selectedFarmer.fullName}
                        </p>
                        <StatusBadge tone={selectedFarmer.hasLogin ? 'green' : 'slate'}>
                          {selectedFarmer.hasLogin ? 'Linked' : 'Offline'}
                        </StatusBadge>
                      </div>
                      <p className="truncate text-xs text-brand-900/70">
                        #{selectedFarmer.id} · {selectedFarmer.phone} · {selectedFarmer.villageName}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFarmer(null);
                        setNewBooking((b) => ({ ...b, farmerId: '', fieldId: '' }));
                      }}
                      className="shrink-0 rounded-lg border border-brand-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-50"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-900/45" aria-hidden="true" />
                      <input
                        type="search"
                        value={farmerSearch}
                        onChange={(e) => setFarmerSearch(e.target.value)}
                        placeholder="Type name, phone (full/partial), village, or #ID..."
                        autoComplete="off"
                        className="h-10 w-full rounded-xl border border-border-subtle bg-white pl-9 pr-9 text-sm focus:border-brand-600 focus:outline-none"
                      />
                      {farmerSearch && (
                        <button
                          type="button"
                          onClick={() => setFarmerSearch('')}
                          aria-label="Clear farmer search"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-brand-900/45 hover:text-brand-900"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
                      <div className="flex items-center justify-between border-b border-border-subtle bg-surface-muted/40 px-3 py-1.5 text-[11px] text-brand-900/65">
                        <span>
                          {farmersSearchQuery.isFetching ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Loader2 className="h-3 w-3 animate-spin text-brand-600" aria-hidden="true" />
                              Searching farmers...
                            </span>
                          ) : farmersSearchQuery.isError ? (
                            <span className="font-medium text-red-700">Failed to load farmers</span>
                          ) : (
                            <>
                              Showing{' '}
                              <strong className="text-brand-900">
                                {(farmersSearchQuery.data?.farmers || []).length}
                              </strong>{' '}
                              of{' '}
                              <strong className="text-brand-900">
                                {(farmersSearchQuery.data?.pagination?.total ?? 0).toLocaleString('en-IN')}
                              </strong>{' '}
                              {debouncedFarmerSearch.trim() ? 'matching farmers' : 'active farmers'}
                            </>
                          )}
                        </span>
                        {!debouncedFarmerSearch.trim() && (
                          <span className="hidden sm:inline">Type to narrow down</span>
                        )}
                      </div>

                      <div className={`max-h-56 overflow-y-auto divide-y divide-border-subtle/70 ${farmersSearchQuery.isFetching ? 'opacity-70' : ''}`}>
                        {(farmersSearchQuery.data?.farmers || []).length === 0 ? (
                          <p className="px-3 py-5 text-center text-xs text-brand-900/55">
                            {farmersSearchQuery.isLoading
                              ? 'Loading farmers...'
                              : farmersSearchQuery.isError
                                ? 'Could not search farmers. Please try again.'
                                : `No active farmers matched "${debouncedFarmerSearch.trim()}".`}
                          </p>
                        ) : (
                          (farmersSearchQuery.data?.farmers || []).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => {
                                setSelectedFarmer(f);
                                setNewBooking((b) => ({ ...b, farmerId: f.id, fieldId: '' }));
                              }}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-brand-50/70"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-brand-900">{f.fullName}</p>
                                <p className="truncate text-xs text-brand-900/60">
                                  {f.phone} · {f.villageName}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <StatusBadge tone={f.hasLogin ? 'green' : 'slate'}>
                                  {f.hasLogin ? 'Linked' : 'Offline'}
                                </StatusBadge>
                                <span className="text-[11px] font-medium text-brand-900/45">
                                  #{f.id}
                                </span>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {newBooking.farmerId && (
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Field Plot (Optional for small tools)</label>
                  <select
                    value={newBooking.fieldId}
                    onChange={(e) => setNewBooking((b) => ({ ...b, fieldId: e.target.value }))}
                    className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                  >
                    <option value="">No specific field</option>
                    {(farmerFieldsQuery.data?.fields || []).map((fl) => (
                      <option key={fl.id} value={fl.id}>
                        {fl.fieldName} — {fl.areaAcres} ac ({fl.villageName})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Rental Service *</label>
            <select
              value={newBooking.serviceId}
              onChange={(e) => setNewBooking((b) => ({ ...b, serviceId: e.target.value }))}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            >
              <option value="">Select service...</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {s.currentRate ? `₹${s.currentRate.rate}/${s.billingUnit.toLowerCase()}` : 'Rate not configured'}
                </option>
              ))}
            </select>
            {selectedService && !selectedService.currentRate && (
              <p className="mt-1 text-xs font-medium text-amber-800">
                Configure a rate for {selectedService.name} in Services &amp; Rates before booking.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Preferred Date</label>
              <input
                type="date"
                value={newBooking.preferredDate}
                onChange={(e) => setNewBooking((b) => ({ ...b, preferredDate: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            {isDesk && (
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Request Source</label>
                <select
                  value={newBooking.source}
                  onChange={(e) => setNewBooking((b) => ({ ...b, source: e.target.value }))}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                >
                  <option value="DESK">Office Desk</option>
                  <option value="PHONE">Phone Call</option>
                  <option value="WHATSAPP">WhatsApp</option>
                </select>
              </div>
            )}
          </div>

          <textarea
            rows={2}
            placeholder="Notes / special instructions (optional)"
            value={newBooking.notes}
            onChange={(e) => setNewBooking((b) => ({ ...b, notes: e.target.value }))}
            className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
          />

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={(isDesk && !newBooking.farmerId) || !newBooking.serviceId || !selectedService?.currentRate || createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Submit Request
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Schedule / Reschedule Resource Allocation Drawer */}
      <FormDrawer
        open={Boolean(schedTarget)}
        title={schedTarget ? `${isReschedule ? 'Reschedule' : 'Assign Resources'} — ${schedTarget.bookingNo}` : ''}
        subtitle={schedTarget ? `${schedTarget.serviceName} · ${schedTarget.farmerName}` : ''}
        onClose={() => setSchedTarget(null)}
        size="xl"
      >
        <div className="space-y-4">
          {schedError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{schedError}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Start *</label>
              <input type="datetime-local" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-2.5 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">End *</label>
              <input type="datetime-local" value={slotEnd} onChange={(e) => setSlotEnd(e.target.value)} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-2.5 text-xs" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Travel Buffer (min)</label>
              <input type="number" min="0" max="240" value={bufferMins} onChange={(e) => setBufferMins(e.target.value)} className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-xs" />
            </div>
          </div>

          {availQuery.isLoading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-brand-900/60">
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" />
              Checking conflicts across fleet and operators...
            </div>
          ) : availQuery.data ? (
            <div className="space-y-4">
              {(availQuery.data.requirements || []).map((req) => {
                const candidates = availQuery.data.equipment.filter((e) => e.categoryId === req.categoryId);
                return (
                  <div key={req.categoryId} className="space-y-2">
                    <p className="text-xs font-semibold uppercase text-brand-900/75">
                      Select {req.quantity} × {req.categoryName}
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {candidates.map((eq) => {
                        const checked = selectedEqIds.includes(eq.id);
                        return (
                          <button
                            key={eq.id}
                            type="button"
                            disabled={!eq.available}
                            onClick={() =>
                              setSelectedEqIds((prev) =>
                                checked ? prev.filter((id) => id !== eq.id) : [...prev, eq.id]
                              )
                            }
                            className={`rounded-xl border p-2.5 text-left text-xs transition ${
                              !eq.available
                                ? 'cursor-not-allowed border-border-subtle bg-surface-muted/70 opacity-60'
                                : checked
                                  ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                                  : 'border-border-subtle bg-white hover:bg-surface-muted/40'
                            }`}
                          >
                            <p className="font-semibold text-brand-900">{eq.assetCode}</p>
                            <p className="truncate text-[11px] text-brand-900/60">
                              {eq.available ? eq.brandModel || eq.name : eq.reason}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {schedTarget?.needsOperator && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/75">
                    Compatible Operator *
                  </label>
                  <select
                    value={selectedOpId}
                    onChange={(e) => setSelectedOpId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                  >
                    <option value="">Select available operator...</option>
                    {availQuery.data.operators.map((o) => (
                      <option key={o.id} value={o.id} disabled={!o.available}>
                        {o.fullName} {o.available ? '(Available)' : `(${o.reason})`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ) : null}

          <div className="space-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-brand-900">
              <input
                type="checkbox"
                checked={allowPast}
                onChange={(e) => setAllowPast(e.target.checked)}
                className="h-4 w-4 rounded border-border-subtle text-brand-600"
              />
              <span>Historical / past slot entry (requires reason below; times are in IST)</span>
            </label>
            <input
              type="text"
              placeholder={allowPast ? 'Mandatory reason for past/historical entry *' : isReschedule ? 'Reason (e.g. Rain delay)' : 'Schedule note (optional)'}
              value={schedReason}
              onChange={(e) => setSchedReason(e.target.value)}
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setSchedTarget(null)} className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={
                selectedEqIds.length === 0 ||
                (schedTarget?.needsOperator && !selectedOpId) ||
                (allowPast && schedReason.trim().length < 3) ||
                schedMutation.isPending
              }
              onClick={() => schedMutation.mutate()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {schedMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isReschedule ? 'Confirm Reschedule' : 'Confirm & Lock Slot'}
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Start Job Drawer (Normal Operator vs Assisted Supervisor) */}
      <FormDrawer
        open={Boolean(startTarget)}
        title={
          startTarget
            ? `${isAssistedStart ? 'Assisted Start' : 'Start Job'} — ${startTarget.bookingNo}`
            : ''
        }
        subtitle={
          startTarget && isAssistedStart
            ? `On behalf of: ${startTarget.activeSlot?.operator?.fullName || 'Assigned Operator'} (${startTarget.activeSlot?.operator?.hasLogin ? 'Linked login' : 'Offline operator'})`
            : startTarget
              ? `${startTarget.serviceName} · ${startTarget.farmerName}`
              : ''
        }
        onClose={() => setStartTarget(null)}
      >
        <div className="space-y-4">
          {startError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{startError}</div>}

          {isAssistedStart && startTarget?.activeSlot?.operator?.hasLogin && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              Note: <strong>{startTarget.activeSlot.operator.fullName}</strong> has a linked login account and can normally start this job from their own workspace. Only use Assisted Start when intervening on their behalf.
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Start Engine Meter Reading (if metered)</label>
            <input type="text" inputMode="decimal" value={startMeter} onChange={(e) => setStartMeter(e.target.value)} placeholder="e.g. 420.00" className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
          </div>

          {isAssistedStart && (
            <>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Reason for Assisted Start *</label>
                <input
                  type="text"
                  value={startReason}
                  onChange={(e) => setStartReason(e.target.value)}
                  placeholder="e.g. Operator phone dead / offline field entry"
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border-subtle bg-surface-muted/40 p-3 text-xs font-medium text-brand-900">
                <input
                  type="checkbox"
                  checked={allowEarlyStart}
                  onChange={(e) => setAllowEarlyStart(e.target.checked)}
                  className="h-4 w-4 rounded border-border-subtle text-brand-600"
                />
                <span>Allow early start override (if scheduled &gt; 60 min from now)</span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs font-medium text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmOnBehalf}
                  onChange={(e) => setConfirmOnBehalf(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700"
                />
                <span>
                  I confirm I am starting this job on behalf of{' '}
                  <strong>{startTarget?.activeSlot?.operator?.fullName || 'the assigned operator'}</strong>. My user account will be recorded separately in the audit log.
                </span>
              </label>
            </>
          )}

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setStartTarget(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button
              type="button"
              disabled={
                startJobMutation.isPending ||
                (isAssistedStart && (!confirmOnBehalf || startReason.trim().length < 3))
              }
              onClick={() => startJobMutation.mutate()}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-60 ${
                isAssistedStart ? 'bg-amber-700 hover:bg-amber-800' : 'bg-brand-600 hover:bg-brand-700'
              }`}
            >
              {startJobMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isAssistedStart ? 'Start on Behalf of Operator' : 'Start Field Job'}
            </button>
          </div>
        </div>
      </FormDrawer>

      <ConfirmDialog
        open={Boolean(overrideTarget)}
        title={`Priority Override — ${overrideTarget?.bookingNo}`}
        description="Raises this booking above older FIFO queue entries. The reason is logged permanently."
        confirmLabel="Apply Override"
        tone="brand"
        requireReason
        reasonPlaceholder="e.g. Urgent pre-rain sowing window"
        isPending={overrideMutation.isPending}
        onConfirm={(reason) => overrideMutation.mutate(reason)}
        onClose={() => setOverrideTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={
          cancelMode === 'request'
            ? `Request Cancellation — ${cancelTarget?.bookingNo}`
            : cancelMode === 'approve'
              ? `Approve Cancellation — ${cancelTarget?.bookingNo}`
              : cancelMode === 'reject'
                ? `Reject Cancellation — ${cancelTarget?.bookingNo}`
                : `Cancel ${cancelTarget?.bookingNo}?`
        }
        description={
          cancelMode === 'request'
            ? 'Booking status stays unchanged until Owner or Manager approves your request.'
            : cancelMode === 'reject'
              ? 'Booking stays active and ready for scheduling or execution.'
              : 'Any reserved equipment and operator slots will be immediately released.'
        }
        confirmLabel={
          cancelMode === 'request'
            ? 'Submit Request'
            : cancelMode === 'approve'
              ? 'Approve & Cancel'
              : cancelMode === 'reject'
                ? 'Reject Request'
                : 'Cancel Booking'
        }
        tone={cancelMode === 'reject' ? 'brand' : 'danger'}
        requireReason
        reasonPlaceholder={
          cancelMode === 'reject'
            ? 'e.g. Equipment already dispatched to village'
            : 'e.g. Farmer postponed after rainfall'
        }
        isPending={cancelMutation.isPending}
        onConfirm={(reason) => cancelMutation.mutate(reason)}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  );
}
