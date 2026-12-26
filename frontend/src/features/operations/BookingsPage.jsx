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
import {
  cancelBookingRequest,
  createBookingRequest,
  getAvailabilityRequest,
  getMyBookingsRequest,
  getOperatorAssignmentsRequest,
  listBookingsRequest,
  overrideBookingPriorityRequest,
  rescheduleBookingRequest,
  scheduleBookingRequest,
  startJobRequest,
} from './opsApi';

const STATUS_BADGE = {
  PENDING: { tone: 'amber', label: 'In Queue' },
  SCHEDULED: { tone: 'blue', label: 'Scheduled' },
  IN_PROGRESS: { tone: 'green', label: 'In Progress' },
  COMPLETED: { tone: 'green', label: 'Completed' },
  CANCELLED: { tone: 'slate', label: 'Cancelled' },
};

function defaultSlotTimes() {
  const s = new Date();
  s.setDate(s.getDate() + 1);
  s.setHours(8, 0, 0, 0);
  const e = new Date(s.getTime() + 3 * 3600_000);
  const toLocal = (d) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  return { start: toLocal(s), end: toLocal(e) };
}

export default function BookingsPage() {
  const { hasPermission, hasRole } = useAuth();
  const isDesk = hasRole('OWNER') || hasRole('MANAGER') || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDesk;
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk;
  const canSchedule = hasPermission('schedule:manage');
  const canOverride = hasPermission('queue:override');
  const canStartJob = hasPermission('jobs:execute');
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
  const debouncedFarmerSearch = useDebouncedValue(farmerSearch, 250);
  const [newBooking, setNewBooking] = useState({
    farmerId: '',
    fieldId: '',
    serviceId: '',
    preferredDate: new Date().toISOString().slice(0, 10),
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
  const [schedError, setSchedError] = useState('');

  // Priority Override / Cancel / Start Job
  const [overrideTarget, setOverrideTarget] = useState(null);
  const [overrideRank, setOverrideRank] = useState('10');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [startTarget, setStartTarget] = useState(null);
  const [startMeter, setStartMeter] = useState('');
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
    queryFn: ({ signal }) => listFarmersRequest({ search: debouncedFarmerSearch, status: 'active', page: 1, limit: 15 }, { signal }),
    enabled: createOpen && isDesk,
  });

  const farmerFieldsQuery = useQuery({
    queryKey: ['farmers', 'fields', newBooking.farmerId],
    queryFn: ({ signal }) => listFieldsByFarmerRequest(newBooking.farmerId, { status: 'active' }, { signal }),
    enabled: createOpen && isDesk && Boolean(newBooking.farmerId),
  });

  const availEnabled = Boolean(schedTarget && slotStart && slotEnd && new Date(slotEnd) > new Date(slotStart));
  const availQuery = useQuery({
    queryKey: ['bookings', 'availability', schedTarget?.serviceId, slotStart, slotEnd, bufferMins],
    queryFn: ({ signal }) =>
      getAvailabilityRequest(
        {
          serviceId: schedTarget.serviceId,
          startAt: new Date(slotStart).toISOString(),
          endAt: new Date(slotEnd).toISOString(),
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
      invalidateAll();
    },
    onError: (err) => setCreateError(err.message || 'Could not create booking.'),
  });

  const schedMutation = useMutation({
    mutationFn: () => {
      const payload = {
        startAt: new Date(slotStart).toISOString(),
        endAt: new Date(slotEnd).toISOString(),
        travelBufferMins: Number(bufferMins) || 30,
        equipmentIds: selectedEqIds,
        operatorId: selectedOpId || null,
        reason: schedReason.trim() || null,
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
    mutationFn: (reason) => cancelBookingRequest(cancelTarget.id, reason),
    onSuccess: () => {
      setCancelTarget(null);
      invalidateAll();
    },
  });

  const startJobMutation = useMutation({
    mutationFn: () =>
      startJobRequest({
        bookingId: startTarget.id,
        startMeter: startMeter.trim() || null,
      }),
    onSuccess: () => {
      setStartTarget(null);
      setStartMeter('');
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
    setSlotStart(b.activeSlot && reschedule ? b.activeSlot.startAt.slice(0, 16) : t.start);
    setSlotEnd(b.activeSlot && reschedule ? b.activeSlot.endAt.slice(0, 16) : t.end);
    setBufferMins(String(b.activeSlot?.travelBufferMins ?? 30));
    setSelectedEqIds([]);
    setSelectedOpId('');
    setSchedReason('');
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
              {b.activeSlot.operator ? ` · ${b.activeSlot.operator.fullName}` : ''}
            </p>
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
        return <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>;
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
          {b.status === 'SCHEDULED' && canStartJob && (
            <button
              type="button"
              onClick={() => {
                const metered = b.activeSlot?.equipment?.find((e) => e.tracksHours);
                setStartMeter(metered?.currentHours ?? '');
                setStartError('');
                setStartTarget(b);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Start Job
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
          {['PENDING', 'SCHEDULED'].includes(b.status) && hasPermission('bookings:update') && (
            <button
              type="button"
              onClick={() => setCancelTarget(b)}
              className="inline-flex h-8 items-center rounded-lg border border-border-subtle bg-white px-2 text-xs font-semibold text-red-700 hover:bg-red-50"
              title="Cancel booking"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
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
                  preferredDate: new Date().toISOString().slice(0, 10),
                  source: isFarmerOnly ? 'FARMER_PORTAL' : 'DESK',
                  notes: '',
                });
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
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Search &amp; Select Farmer *</label>
                <input
                  type="search"
                  value={farmerSearch}
                  onChange={(e) => setFarmerSearch(e.target.value)}
                  placeholder="Type farmer name or phone..."
                  className="mb-2 h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
                <select
                  value={newBooking.farmerId}
                  onChange={(e) => setNewBooking((b) => ({ ...b, farmerId: e.target.value, fieldId: '' }))}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                >
                  <option value="">Select farmer...</option>
                  {(farmersSearchQuery.data?.farmers || []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fullName} · {f.phone} ({f.villageName})
                    </option>
                  ))}
                </select>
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

          <input
            type="text"
            placeholder={isReschedule ? 'Reason (e.g. Rain delay)' : 'Schedule note (optional)'}
            value={schedReason}
            onChange={(e) => setSchedReason(e.target.value)}
            className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
          />

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setSchedTarget(null)} className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedEqIds.length === 0 || (schedTarget?.needsOperator && !selectedOpId) || schedMutation.isPending}
              onClick={() => schedMutation.mutate()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {schedMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {isReschedule ? 'Confirm Reschedule' : 'Confirm & Lock Slot'}
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Start Job Drawer */}
      <FormDrawer open={Boolean(startTarget)} title={`Start Job — ${startTarget?.bookingNo || ''}`} onClose={() => setStartTarget(null)}>
        <div className="space-y-4">
          {startError && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{startError}</div>}
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Start Engine Meter Reading (if metered)</label>
            <input type="text" inputMode="decimal" value={startMeter} onChange={(e) => setStartMeter(e.target.value)} placeholder="e.g. 420.00" className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
          </div>
          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setStartTarget(null)} className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button type="button" disabled={startJobMutation.isPending} onClick={() => startJobMutation.mutate()} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {startJobMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Start Field Job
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
        title={`Cancel ${cancelTarget?.bookingNo}?`}
        description="Any reserved equipment and operator slots will be immediately released."
        confirmLabel="Cancel Booking"
        tone="danger"
        requireReason
        reasonPlaceholder="e.g. Farmer postponed after rainfall"
        isPending={cancelMutation.isPending}
        onConfirm={(reason) => cancelMutation.mutate(reason)}
        onClose={() => setCancelTarget(null)}
      />
    </div>
  );
}
