import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CalendarOff, CheckCircle2, Loader2, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import { useDebouncedValue } from '@/features/masterData/useDebouncedValue';
import {
  addOperatorLeaveRequest,
  cancelOperatorLeaveRequest,
  listEquipmentCategoriesRequest,
  listOperatorsRequest,
  updateOperatorRequest,
} from './fleetApi';

const STATUS_BADGE = {
  ACTIVE: { tone: 'green', label: 'Active' },
  ON_LEAVE: { tone: 'amber', label: 'On Leave' },
  INACTIVE: { tone: 'slate', label: 'Inactive' },
};

export default function OperatorsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('operators:manage');
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [status, setStatus] = useState('all');
  const [categoryId, setCategoryId] = useState('');

  const [editing, setEditing] = useState(null);
  const [skillIds, setSkillIds] = useState([]);
  const [empStatus, setEmpStatus] = useState('ACTIVE');
  const [licenseNo, setLicenseNo] = useState('');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [drawerError, setDrawerError] = useState('');

  const categoriesQuery = useQuery({
    queryKey: ['equipment', 'categories'],
    queryFn: ({ signal }) => listEquipmentCategoriesRequest({ signal }),
    staleTime: 60_000,
  });

  const operatorsQuery = useQuery({
    queryKey: ['operators', 'list', { search: debouncedSearch, status, categoryId }],
    queryFn: ({ signal }) => listOperatorsRequest({ search: debouncedSearch, status, categoryId }, { signal }),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      updateOperatorRequest(editing.id, {
        employmentStatus: empStatus,
        licenseNo: licenseNo.trim() || null,
        skillCategoryIds: skillIds,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['operators'] });
      queryClient.invalidateQueries({ queryKey: ['bookings', 'availability'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
      setEditing(null);
    },
    onError: (err) => setDrawerError(err.message || 'Could not update operator.'),
  });

  const addLeaveMutation = useMutation({
    mutationFn: () =>
      addOperatorLeaveRequest(editing.id, {
        startAt: new Date(leaveStart).toISOString(),
        endAt: new Date(leaveEnd).toISOString(),
        kind: 'LEAVE',
        reason: leaveReason.trim() || null,
      }),
    onSuccess: () => {
      setLeaveStart('');
      setLeaveEnd('');
      setLeaveReason('');
      setDrawerError('');
      queryClient.invalidateQueries({ queryKey: ['operators'] });
      queryClient.invalidateQueries({ queryKey: ['bookings', 'availability'] });
      setEditing(null);
    },
    onError: (err) => setDrawerError(err.message || 'Could not add leave block.'),
  });

  const cancelLeaveMutation = useMutation({
    mutationFn: ({ opId, unavailId }) => cancelOperatorLeaveRequest(opId, unavailId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['operators'] });
      queryClient.invalidateQueries({ queryKey: ['bookings', 'availability'] });
    },
  });

  const operators = operatorsQuery.data?.operators || [];
  const categories = categoriesQuery.data?.categories || [];
  const activeCount = operators.filter((o) => o.employmentStatus === 'ACTIVE').length;
  const leaveBlocksCount = operators.reduce((s, o) => s + (o.upcomingUnavailability?.length || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operators, Skills & Availability"
        description="Manage certified equipment skills, wage rates, and leave blocks used by scheduling conflict checks."
        breadcrumbs={[{ label: 'Master Data' }, { label: 'Operators' }]}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard label="Total Operators" value={operators.length} icon={Users} loading={operatorsQuery.isLoading} />
        <SummaryCard label="Active" value={activeCount} icon={CheckCircle2} loading={operatorsQuery.isLoading} />
        <SummaryCard label="Upcoming Leave Blocks" value={leaveBlocksCount} icon={CalendarOff} tone={leaveBlocksCount > 0 ? 'amber' : 'slate'} loading={operatorsQuery.isLoading} />
      </div>

      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search operator name or phone..."
      >
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
        >
          <option value="">All machine skills</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
        >
          <option value="all">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="ON_LEAVE">On Leave</option>
          <option value="INACTIVE">Inactive</option>
        </select>
      </FilterBar>

      {operatorsQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-brand-900/60">
          <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
          Loading operators...
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {operators.map((op) => {
            const badge = STATUS_BADGE[op.employmentStatus] || STATUS_BADGE.ACTIVE;
            return (
              <article key={op.id} className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-semibold text-brand-900">{op.fullName}</h2>
                    <p className="text-xs text-brand-900/65">
                      {op.phone}
                      {op.licenseNo ? ` · License: ${op.licenseNo}` : ''}
                    </p>
                  </div>
                  <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {op.skills.length === 0 ? (
                    <span className="text-xs text-brand-900/50">No skills assigned</span>
                  ) : (
                    op.skills.map((s) => (
                      <span
                        key={s.categoryId}
                        className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-800 ring-1 ring-brand-200"
                      >
                        {s.name}
                      </span>
                    ))
                  )}
                </div>

                {op.currentWages.length > 0 && (
                  <p className="mt-3 text-xs text-brand-900/70">
                    Wages:{' '}
                    {op.currentWages.map((w) => `₹${w.rate}/${w.basis.toLowerCase()}`).join(' · ')}
                  </p>
                )}

                {op.upcomingUnavailability.length > 0 && (
                  <div className="mt-3 space-y-1 border-t border-border-subtle/70 pt-2.5">
                    {op.upcomingUnavailability.map((u) => (
                      <div key={u.id} className="flex items-center justify-between gap-2 text-xs text-amber-900">
                        <span>
                          Leave: {new Date(u.startAt).toLocaleDateString('en-IN')} –{' '}
                          {new Date(u.endAt).toLocaleDateString('en-IN')}
                          {u.reason ? ` (${u.reason})` : ''}
                        </span>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => cancelLeaveMutation.mutate({ opId: op.id, unavailId: u.id })}
                            className="text-red-700 hover:underline"
                            aria-label="Cancel leave"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {canManage && (
                  <div className="mt-4 flex justify-end border-t border-border-subtle/70 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(op);
                        setSkillIds(op.skills.map((s) => s.categoryId));
                        setEmpStatus(op.employmentStatus);
                        setLicenseNo(op.licenseNo || '');
                        setLeaveStart('');
                        setLeaveEnd('');
                        setLeaveReason('');
                        setDrawerError('');
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Manage Skills &amp; Leave
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <FormDrawer
        open={Boolean(editing)}
        title={editing ? `${editing.fullName}` : ''}
        subtitle="Update certified skills, status, or add a leave/unavailability block."
        onClose={() => setEditing(null)}
      >
        <div className="space-y-6">
          {drawerError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{drawerError}</span>
            </div>
          )}

          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Status</label>
                <select
                  value={empStatus}
                  onChange={(e) => setEmpStatus(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="ON_LEAVE">On Leave</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">License No.</label>
                <input
                  type="text"
                  value={licenseNo}
                  onChange={(e) => setLicenseNo(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
                Certified Equipment Skills
              </label>
              <div className="grid grid-cols-2 gap-2">
                {categories.map((c) => {
                  const checked = skillIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                        checked
                          ? 'border-brand-600 bg-brand-50 text-brand-900'
                          : 'border-border-subtle bg-white text-brand-900/75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSkillIds((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        className="h-4 w-4 rounded border-border-subtle text-brand-600"
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={updateMutation.isPending}
              onClick={() => updateMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {updateMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Skills &amp; Status
            </button>
          </div>

          <div className="space-y-3 border-t border-border-subtle pt-5">
            <h3 className="text-sm font-semibold text-brand-900">Add Leave / Unavailability Block</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-brand-900/75">From</label>
                <input
                  type="datetime-local"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-brand-900/75">To</label>
                <input
                  type="datetime-local"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-xs"
                />
              </div>
            </div>
            <input
              type="text"
              placeholder="Reason (optional)"
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
            <button
              type="button"
              disabled={!leaveStart || !leaveEnd || addLeaveMutation.isPending}
              onClick={() => addLeaveMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-600 bg-white px-4 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Block Availability
            </button>
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
