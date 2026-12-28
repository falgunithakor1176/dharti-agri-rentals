import { useState } from 'react';
import ScheduleChart from './ScheduleChart';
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
  Tractor,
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
import { useLanguage } from '@/i18n/LanguageContext';
import { BookingStatusTimeline } from '@/features/farmerPortal/components/FarmerWidgets';
import { formatDateTimeIST } from '@/lib/dateTime';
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

function formatPreferredDateIST(value, isHi) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(isHi ? 'hi-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

const SOURCE_LABEL = {
  FARMER_PORTAL: 'Portal',
  DESK: 'Desk',
  PHONE: 'Phone',
  WHATSAPP: 'WhatsApp',
};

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
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [expandedTimelineId, setExpandedTimelineId] = useState(null);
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
  const [startError, setStartError] = useState('');
  const startSlot = startTarget?.activeSlot;
  const operatorName = startSlot?.operator?.fullName || 'the assigned operator';
  const meteredTool = startSlot?.equipment?.find(e => e.tracksHours);
  const startHint = !isAssistedStart ? ''
    : startReason.trim().length < 3 ? 'Enter a reason of at least 3 characters.'
    : !confirmOnBehalf ? 'Confirm you’re acting on behalf of the operator.' : '';

  const bookingsQuery = useQuery({
    queryKey: ['bookings', 'list', { search: debouncedSearch, status: statusFilter, page, limit }],
    queryFn: ({ signal }) => listBookingsRequest({ search: debouncedSearch, status: statusFilter, page, limit }, { signal }),
    enabled: isDesk,
    placeholderData: (prev) => prev,
    refetchInterval: tab === 'calendar' ? 60000 : false,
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
    enabled: hasPermission('rates:read'),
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
          travelBufferMins: Number(bufferMins || 0),
          excludeSlotId: isReschedule ? schedTarget?.activeSlot?.id || null : null,
        },
        { signal }
      ),
    enabled: availEnabled,
  });
  const chosen = (availQuery.data?.equipment || []).filter(eq => eq.available && selectedEqIds.includes(eq.id));
  const chosenOperator = availQuery.data?.operators?.find(op => op.id === selectedOpId && op.available);
  function scheduleHint() {
    if (!availEnabled) return 'Choose a start time and a later end time.';
    if (availQuery.isError) return availQuery.error.message;
    if (!availQuery.data || availQuery.isFetching) return 'Checking availability...';
    for (const req of availQuery.data.requirements) {
      const count = chosen.filter(eq => eq.categoryId === req.categoryId).length;
      if (count !== Number(req.quantity)) return `Select ${req.quantity} x ${req.categoryName} (${count} selected).`;
    }
    if (!chosen.length) return 'Select available equipment.';
    if (schedTarget?.needsOperator && !chosenOperator) return 'Select an available operator.';
    if (allowPast && schedReason.trim().length < 3) return 'Enter a historical entry reason (at least 3 characters).';
    return '';
  }
  const slotHint = schedTarget ? scheduleHint() : '';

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
        travelBufferMins: Number(bufferMins || 0),
        equipmentIds: chosen.map(eq => eq.id),
        operatorId: chosenOperator?.id || null,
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
    onError: (err) => setSchedError(err.details?.[0]?.message || err.message || 'Could not allocate resources.'),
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
      setStartError('');
      invalidateAll();
    },
    onError: (err) => setStartError(err.message || 'Could not start job.'),
  });
  function closeStart() {
    if (!startJobMutation.isPending) setStartTarget(null);
  }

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
    setSelectedEqIds(reschedule ? b.activeSlot?.equipment?.map(eq => eq.id) || [] : []);
    setSelectedOpId(reschedule ? b.activeSlot?.operator?.id || '' : '');
    setSchedReason('');
    setAllowPast(false);
    setSchedError('');
  };

  const columns = [
    {
      key: 'booking',
      header: 'Booking',
      headerClassName: 'whitespace-nowrap px-4',
      cellClassName: 'whitespace-nowrap px-4 align-middle',
      render: (b) => (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[13px] font-semibold text-brand-900">{b.bookingNo}</span>
            {b.priorityOverrideRank > 0 && (
              <StatusBadge tone="amber">P+{b.priorityOverrideRank}</StatusBadge>
            )}
          </div>
          <p className="text-[11px] text-brand-900/55">
            {new Date(b.requestedAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}
            <span className="mx-1">·</span>
            <span className="font-medium text-brand-900/70">{SOURCE_LABEL[b.source] || b.source}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer / Field',
      headerClassName: 'whitespace-nowrap px-4',
      cellClassName: 'px-4 align-middle',
      render: (b) => (
        <div className="min-w-[140px] max-w-[200px] space-y-0.5">
          <p className="truncate text-[13px] font-semibold text-brand-900">{b.farmerName}</p>
          <p className="truncate text-[11px] text-brand-900/60" title={`${b.villageName}${b.fieldName ? ` · ${b.fieldName}` : ''}`}>
            {b.villageName}
            {b.fieldName ? ` · ${b.fieldName}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'service',
      header: 'Service / Rate',
      headerClassName: 'whitespace-nowrap px-4',
      cellClassName: 'whitespace-nowrap px-4 align-middle',
      render: (b) => (
        <div className="space-y-0.5">
          <p className="text-[13px] font-semibold text-brand-900">{b.serviceName}</p>
          <p className="text-[11px] font-medium text-brand-700">
            ₹{Number(b.rateSnapshot).toLocaleString('en-IN')}/{b.billingUnit.toLowerCase()}
          </p>
        </div>
      ),
    },
    {
      key: 'schedule',
      header: 'Assigned Slot',
      headerClassName: 'whitespace-nowrap px-4',
      cellClassName: 'whitespace-nowrap px-4 align-middle',
      render: (b) =>
        b.activeSlot ? (
          <div className="space-y-1 text-[11px]">
            <div className="flex items-center gap-1.5">
              <p className="text-[12.5px] font-semibold text-brand-900">
                {new Date(b.activeSlot.startAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}
              </p>
              {b.activeSlot.isHistoricalEntry && (
                <StatusBadge tone="slate">Hist.</StatusBadge>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-brand-900/65">
              <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand-900/80">
                {b.activeSlot.equipment.map((e) => e.assetCode).join(' + ')}
              </span>
              {b.activeSlot.operator ? (
                <span className="truncate max-w-[140px]" title={`${b.activeSlot.operator.fullName} (${b.activeSlot.operator.hasLogin ? 'Linked' : 'Offline'})`}>
                  {b.activeSlot.operator.fullName}
                </span>
              ) : null}
            </div>
          </div>
        ) : (
          <span className="inline-flex rounded-full bg-surface-muted px-2.5 py-0.5 text-[11px] font-medium text-brand-900/50">
            Unscheduled
          </span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      headerClassName: 'whitespace-nowrap px-4',
      cellClassName: 'whitespace-nowrap px-4 align-middle',
      render: (b) => {
        const badge = STATUS_BADGE[b.status] || STATUS_BADGE.PENDING;
        const job = b.activeSlot?.job;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            {b.cancelRequestStatus === 'PENDING' && b.status !== 'CANCELLED' && (
              <StatusBadge tone="amber">Cancel Req</StatusBadge>
            )}
            {b.cancelRequestStatus === 'REJECTED' && b.status !== 'CANCELLED' && (
              <StatusBadge tone="slate">Cancel Declined</StatusBadge>
            )}
            {b.status === 'COMPLETED' && job && job.billingStatus !== 'INVOICED' && (
              <StatusBadge tone="amber">Pending Review</StatusBadge>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'whitespace-nowrap px-4 text-right',
      cellClassName: 'whitespace-nowrap px-4 text-right align-middle',
      render: (b) => {
        const job = b.activeSlot?.job;
        const hasPendingOrScheduledAction =
          (b.status === 'PENDING' && (canSchedule || canOverride)) ||
          (b.status === 'SCHEDULED' && (canOperatorStart || isSupervisor || canSchedule)) ||
          (['PENDING', 'SCHEDULED'].includes(b.status) && (isSupervisor || isFarmerOnly || hasRole('STAFF')));
        if (!hasPendingOrScheduledAction) {
          if (b.status === 'COMPLETED' && job?.billingStatus === 'INVOICED' && job?.invoice) {
            return (
              <Link
                to={`/billing/invoices/${job.invoice.id}`}
                className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-white px-2.5 font-mono text-[11px] font-medium text-brand-700 transition hover:border-brand-300 hover:bg-brand-50"
              >
                {job.invoice.invoiceNo}
              </Link>
            );
          }
          if (b.status === 'COMPLETED' && job && job.billingStatus !== 'INVOICED') {
            return (
              <Link
                to="/jobs"
                className="inline-flex h-8 items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-[11.5px] font-medium text-amber-900 transition hover:bg-amber-100"
              >
                Review Job
              </Link>
            );
          }
          return <span className="text-xs text-slate-300">—</span>;
        }
        return (
          <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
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
        );
      },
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
        breadcrumbs={isFarmerOnly ? [{ label: isHi ? 'होम' : 'Home', to: '/workspace' }, { label: isHi ? 'मेरी बुकिंग' : 'My Bookings' }] : [{ label: 'Operations' }, { label: 'Bookings' }]}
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
          <ScheduleChart hi={isHi} />
          <h3 className="pt-2 font-semibold">{isHi ? 'कतार के मौजूदा पेज के स्लॉट' : 'Slot details · current queue page'}</h3>
          {scheduledRows.length === 0 ? (
            <div className="rounded-2xl border border-border-subtle bg-surface-card p-10 text-center text-sm text-brand-900/60">
              No slots on this queue page.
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
      ) : isFarmerOnly ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isHi ? 'बुकिंग या सेवा खोजें...' : 'Search booking no or service...'}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white pl-9 pr-3 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'all', en: 'All', hi: 'सभी' },
                { key: 'PENDING', en: 'Pending', hi: 'लंबित' },
                { key: 'SCHEDULED', en: 'Scheduled', hi: 'शेड्यूल' },
                { key: 'IN_PROGRESS', en: 'Active', hi: 'जारी' },
                { key: 'COMPLETED', en: 'Completed', hi: 'पूर्ण' },
                { key: 'CANCELLED', en: 'Cancelled', hi: 'रद्द' },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`min-h-9 rounded-full px-3 text-xs font-semibold transition ${
                    statusFilter === pill.key
                      ? 'bg-brand-600 text-white'
                      : 'border border-border-subtle bg-white text-brand-900/75'
                  }`}
                >
                  {isHi ? pill.hi : pill.en}
                </button>
              ))}
            </div>
          </div>

          {myBookingsQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-white py-14 text-sm text-brand-900/60">
              <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
              {isHi ? 'बुकिंग लोड हो रही हैं...' : 'Loading your bookings...'}
            </div>
          ) : (() => {
            const q = search.trim().toLowerCase();
            const filtered = rows.filter((b) => {
              if (statusFilter !== 'all' && b.status !== statusFilter) return false;
              if (!q) return true;
              return (
                b.bookingNo?.toLowerCase().includes(q) ||
                b.serviceName?.toLowerCase().includes(q) ||
                b.fieldName?.toLowerCase().includes(q)
              );
            });
            if (filtered.length === 0) {
              return (
                <div className="rounded-2xl border border-border-subtle bg-white p-10 text-center">
                  <p className="text-sm font-semibold text-brand-900">
                    {isHi ? 'कोई बुकिंग नहीं मिली' : 'No matching bookings found'}
                  </p>
                  <p className="mt-1 text-xs text-brand-900/60">
                    {isHi ? 'नई कृषि सेवा बुक करने के लिए नीचे क्लिक करें।' : 'Request a tractor, implement, or harvester from the service catalogue.'}
                  </p>
                  <Link
                    to="/book-service"
                    className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {isHi ? 'सेवा बुक करें' : 'Book a Service'}
                  </Link>
                </div>
              );
            }
            return (
              <div className="grid gap-4 md:grid-cols-2">
                {filtered.map((b) => {
                  const badge = STATUS_BADGE[b.status] || { tone: 'slate', label: b.status };
                  const showTimeline = expandedTimelineId === b.id;
                  const canCancelReq =
                    ['PENDING', 'SCHEDULED'].includes(b.status) &&
                    b.cancelRequestStatus !== 'PENDING';
                  return (
                    <article key={b.id} className="flex flex-col rounded-2xl border border-border-subtle bg-surface-card p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          {b.serviceImagePath && (
                            <img
                              src={b.serviceImagePath}
                              alt={b.serviceName}
                              className="h-14 w-14 shrink-0 rounded-xl object-cover"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-brand-900">{b.serviceName}</p>
                            <p className="font-mono text-xs text-brand-900/60">{b.bookingNo}</p>
                            {b.fieldName && (
                              <p className="text-xs text-brand-900/70">{b.fieldName}</p>
                            )}
                          </div>
                        </div>
                        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                      </div>

                      <dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface-muted/60 p-3 text-xs">
                        <div>
                          <dt className="text-brand-900/55">{isHi ? 'लॉक दर' : 'Locked Rate'}</dt>
                          <dd className="font-semibold text-brand-700">
                            ₹{Number(b.rateSnapshot).toLocaleString('en-IN')}/{b.billingUnit}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-brand-900/55">
                            {b.activeSlot ? (isHi ? 'तय समय' : 'Confirmed Slot') : isHi ? 'पसंदीदा तिथि' : 'Preferred Date'}
                          </dt>
                          <dd className="font-medium text-brand-900">
                            {b.activeSlot
                              ? formatDateTimeIST(b.activeSlot.startAt)
                              : formatPreferredDateIST(b.preferredDate, isHi)}
                          </dd>
                        </div>
                        {b.activeSlot?.equipment?.length > 0 && (
                          <div className="col-span-2">
                            <dt className="text-brand-900/55">{isHi ? 'उपकरण एवं ऑपरेटर' : 'Assigned Crew'}</dt>
                            <dd className="font-medium text-brand-900">
                              {b.activeSlot.equipment.map((e) => e.name).join(' + ')}
                              {b.activeSlot.operator ? ` · ${b.activeSlot.operator.fullName}` : ''}
                            </dd>
                          </div>
                        )}
                      </dl>

                      {b.cancelRequestStatus === 'PENDING' && (
                        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900">
                          {isHi ? 'रद्द करने का अनुरोध समीक्षाधीन है।' : 'Cancellation request is pending manager review.'}
                        </p>
                      )}

                      {showTimeline && (
                        <div className="mt-3 rounded-xl border border-border-subtle bg-white p-3.5">
                          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-brand-900/55">
                            {isHi ? 'स्थिति समयरेखा' : 'Progress Timeline'}
                          </p>
                          <BookingStatusTimeline history={b.history || []} isHi={isHi} />
                        </div>
                      )}

                      <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                        <button
                          type="button"
                          onClick={() => setExpandedTimelineId(showTimeline ? null : b.id)}
                          className="inline-flex min-h-9 items-center rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
                        >
                          {showTimeline
                            ? isHi ? 'समयरेखा छुपाएं' : 'Hide timeline'
                            : isHi ? 'प्रगति देखें' : 'View timeline'}
                        </button>
                        {b.activeSlot?.job?.status === 'COMPLETED' && b.activeSlot.job.confirmationStatus === 'PENDING' && (
                          <Link
                            to="/jobs"
                            className="inline-flex min-h-9 items-center rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
                          >
                            {isHi ? 'कार्य पुष्टि करें' : 'Confirm Work'}
                          </Link>
                        )}
                        {b.activeSlot?.job?.invoice && (
                          <Link
                            to={`/billing/invoices/${b.activeSlot.job.invoice.id}`}
                            className="inline-flex min-h-9 items-center rounded-lg bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            {b.activeSlot.job.invoice.invoiceNo}
                          </Link>
                        )}
                        {canCancelReq && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelMode('request');
                              setCancelTarget(b);
                            }}
                            className="ml-auto inline-flex min-h-9 items-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            {isHi ? 'रद्द अनुरोध' : 'Request Cancel'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            );
          })()}
        </div>
      ) : (
        <div className="space-y-3">
          {isDesk && (
            <FilterBar searchValue={search} onSearchChange={(v) => { setSearch(v); setPage(1); }} searchPlaceholder="Search booking no, farmer, phone, village...">
              <select
                value={statusFilter}
                onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                className="h-9 rounded-lg border border-border-subtle bg-white pl-3 pr-7 text-xs font-medium text-brand-900"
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

          <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
            <DataTable
              columns={columns}
              rows={rows}
              isLoading={isDesk ? bookingsQuery.isLoading : isFarmerOnly ? myBookingsQuery.isLoading : opBookingsQuery.isLoading}
              emptyMessage="No bookings found."
              minWidthClass="min-w-[820px]"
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
        <div className="space-y-4" onChange={() => setSchedError('')}>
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
                        const checked = eq.available && selectedEqIds.includes(eq.id);
                        return (
                          <button
                            key={eq.id}
                            type="button"
                            aria-pressed={checked}
                            disabled={!eq.available || (!checked && req.quantity > 1 && chosen.filter(c => c.categoryId === req.categoryId).length >= req.quantity)}
                            onClick={() => {
                              setSchedError('');
                              const keep = chosen.filter(c => c.id !== eq.id && (req.quantity > 1 || c.categoryId !== eq.categoryId)).map(c => c.id);
                              setSelectedEqIds(checked ? keep : [...keep, eq.id]);
                            }}
                            className={`rounded-xl border p-2.5 text-left text-xs transition ${
                              !eq.available
                                ? 'cursor-not-allowed border-border-subtle bg-surface-muted/70 opacity-60'
                                : checked
                                  ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                                  : 'border-border-subtle bg-white hover:bg-surface-muted/40'
                            }`}
                          >
                            <p className="font-semibold text-brand-900">{eq.assetCode}{checked && <CheckCircle2 className="ml-2 inline" size={15} />}</p>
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
                    value={chosenOperator?.id || ''}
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
              maxLength={300} value={schedReason}
              onChange={(e) => setSchedReason(e.target.value)}
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
          </div>

          <div className="sticky -bottom-4 border-t border-border-subtle bg-white py-3">
            {schedError && <p role="alert" className="mb-2 text-sm font-medium text-red-800">{schedError}</p>}
            <p role="status" className="mb-2 text-xs font-medium text-brand-800">{slotHint || chosen.map(eq => eq.assetCode).join(' + ')}</p>
            <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setSchedTarget(null)} className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(slotHint) || schedMutation.isPending}
              onClick={() => schedMutation.mutate()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {schedMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isReschedule ? 'Confirm Reschedule' : 'Confirm & Lock Slot'}
            </button>
            </div>
          </div>
        </div>
      </FormDrawer>

      {/* Start Job Drawer (Normal Operator vs Assisted Supervisor) */}
      <FormDrawer
        open={Boolean(startTarget)}
        title={isAssistedStart ? 'Assisted start' : 'Start field job'}
        subtitle={startTarget?.bookingNo}
        onClose={closeStart}
      >
        <div className="space-y-4 text-sm text-brand-900">
          <section className="rounded-xl border border-emerald-900/10 bg-emerald-50/60 p-3.5">
            <div className="flex items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-800 text-white"><Tractor size={21} /></span>
              <div className="min-w-0">
                <h3 className="font-semibold">{startTarget?.serviceName}</h3>
                <p className="text-xs text-slate-600">{startTarget?.farmerName} · {startSlot?.equipment?.map(e => e.assetCode).join(' + ')}</p>
              </div>
            </div>
            <p className="mt-3 flex items-center gap-2 border-t border-emerald-900/10 pt-3 text-xs font-medium">
              <CalendarClock size={16} /> Scheduled for {formatDateTimeIST(startSlot?.startAt)} IST
            </p>
          </section>

          {isAssistedStart && (
            <div>
              <p className="font-semibold">Operator · {operatorName}</p>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                {startSlot?.operator?.hasLogin
                  ? 'This operator can sign in. Use assisted start only when you need to act on their behalf.'
                  : 'This operator has no linked login. You can record the start on their behalf.'}
              </p>
            </div>
          )}

          {(!isAssistedStart || meteredTool) && (
            <label className="block">
              <span className="font-medium">Starting meter reading {meteredTool ? '· ' + meteredTool.assetCode : '(if metered)'}</span>
              <span className="relative mt-1.5 block">
                <input type="text" inputMode="decimal" value={startMeter} onChange={e => setStartMeter(e.target.value)}
                  placeholder="e.g. 420.00" className="h-11 w-full rounded-lg border border-slate-300 pl-3 pr-16 tabular-nums focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15" />
                <span className="absolute inset-y-0 right-3 flex items-center text-xs text-slate-500">hours</span>
              </span>
            </label>
          )}

          {isAssistedStart && <>
            <label className="block">
              <span className="flex items-center justify-between gap-2 font-medium">
                Reason for assisted start
                <span className="text-xs font-normal text-slate-500">{startReason.length}/300</span>
              </span>
              <textarea required maxLength={300} rows={2} value={startReason} onChange={e => setStartReason(e.target.value)}
                placeholder="Why can't the operator start this job?"
                className="mt-1.5 block w-full resize-y rounded-lg border border-slate-300 p-3 focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15" />
            </label>

            <label className="flex cursor-pointer items-start gap-3 px-1">
              <input type="checkbox" checked={confirmOnBehalf} onChange={e => setConfirmOnBehalf(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-700" />
              <span>I’m starting this job for <strong>{operatorName}</strong>.
                <span className="mt-1 block text-xs text-slate-600">The audit log will record my account and reason.</span>
              </span>
            </label>
          </>}

          {startError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{startError}</div>}
          <div className="sticky -bottom-4 border-t border-border-subtle bg-white py-3">
            {startHint && <p role="status" className="mb-2 text-xs text-slate-600">{startHint}</p>}
            <div className="flex gap-3">
              <button type="button" disabled={startJobMutation.isPending} onClick={closeStart}
                className="min-h-11 rounded-xl border border-border-subtle px-4 font-semibold hover:bg-slate-50">Cancel</button>
              <button type="button" disabled={startJobMutation.isPending || Boolean(startHint)}
                onClick={() => startJobMutation.mutate()}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand-800 px-3 font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600">
                {startJobMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                {isAssistedStart ? 'Start for operator' : 'Start field job'}
              </button>
            </div>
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
