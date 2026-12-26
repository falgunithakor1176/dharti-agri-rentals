import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Loader2, Pencil, Plus, Tractor, Wrench } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import { useDebouncedValue } from '@/features/masterData/useDebouncedValue';
import {
  createEquipmentRequest,
  listEquipmentCategoriesRequest,
  listEquipmentRequest,
  updateEquipmentRequest,
} from './fleetApi';

const STATUS_BADGE = {
  IN_SERVICE: { tone: 'green', label: 'In Service' },
  OUT_OF_SERVICE: { tone: 'amber', label: 'Out of Service' },
  RETIRED: { tone: 'slate', label: 'Retired' },
};

export default function EquipmentPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission('equipment:manage');
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [categoryId, setCategoryId] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    categoryId: '',
    assetCode: '',
    name: '',
    brandModel: '',
    status: 'IN_SERVICE',
    currentHours: '0.00',
    serviceIntervalHours: '',
    purchaseYear: '',
    notes: '',
  });
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!drawerOpen) return;
    setFormError('');
    setForm({
      categoryId: editing?.categoryId || '',
      assetCode: editing?.assetCode || '',
      name: editing?.name || '',
      brandModel: editing?.brandModel || '',
      status: editing?.status || 'IN_SERVICE',
      currentHours: editing?.currentHours ?? '0.00',
      serviceIntervalHours: editing?.serviceIntervalHours ?? '',
      purchaseYear: editing?.purchaseYear ? String(editing.purchaseYear) : '',
      notes: editing?.notes || '',
    });
  }, [drawerOpen, editing]);

  const categoriesQuery = useQuery({
    queryKey: ['equipment', 'categories'],
    queryFn: ({ signal }) => listEquipmentCategoriesRequest({ signal }),
    staleTime: 60_000,
  });

  const equipmentQuery = useQuery({
    queryKey: ['equipment', 'list', { search: debouncedSearch, categoryId, kind, status, page, limit }],
    queryFn: ({ signal }) =>
      listEquipmentRequest({ search: debouncedSearch, categoryId, kind, status, page, limit }, { signal }),
    placeholderData: (prev) => prev,
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        categoryId: form.categoryId,
        assetCode: form.assetCode.trim(),
        name: form.name.trim(),
        brandModel: form.brandModel.trim() || null,
        status: form.status,
        currentHours: form.currentHours.trim() || '0.00',
        serviceIntervalHours: form.serviceIntervalHours.trim() || null,
        purchaseYear: form.purchaseYear.trim() ? Number(form.purchaseYear) : null,
        notes: form.notes.trim() || null,
      };
      return editing ? updateEquipmentRequest(editing.id, payload) : createEquipmentRequest(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['equipment'] });
      queryClient.invalidateQueries({ queryKey: ['bookings', 'availability'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setDrawerOpen(false);
      setEditing(null);
    },
    onError: (err) => setFormError(err.message || 'Could not save equipment.'),
  });

  const categories = categoriesQuery.data?.categories || [];
  const counts = equipmentQuery.data?.counts;
  const rows = equipmentQuery.data?.equipment || [];
  const pagination = equipmentQuery.data?.pagination || { page: 1, limit, total: 0, totalPages: 1 };

  const columns = [
    {
      key: 'asset',
      header: 'Asset',
      render: (e) => (
        <div className="flex items-center gap-3">
          {e.imagePath && (
            <img
              src={e.imagePath}
              alt={e.categoryName}
              className="h-10 w-12 shrink-0 rounded-lg object-cover ring-1 ring-border-subtle"
              loading="lazy"
            />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-brand-900">
              {e.assetCode} · {e.name}
            </p>
            <p className="text-xs text-brand-900/60">
              {e.brandModel || e.categoryName}
              {e.purchaseYear ? ` · ${e.purchaseYear}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (e) => (
        <div>
          <p className="font-medium text-brand-900">{e.categoryName}</p>
          <p className="text-[11px] uppercase text-brand-900/50">{e.categoryKind}</p>
        </div>
      ),
    },
    {
      key: 'hours',
      header: 'Engine Hours',
      render: (e) =>
        e.tracksHours ? (
          <div>
            <p className="font-semibold text-brand-900">{e.currentHours} hrs</p>
            {e.serviceIntervalHours ? (
              <p className="text-[11px] text-brand-900/55">Service every {e.serviceIntervalHours}h</p>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-brand-900/50">Not metered</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (e) => {
        const badge = STATUS_BADGE[e.status] || STATUS_BADGE.IN_SERVICE;
        return <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>;
      },
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Action',
            headerClassName: 'text-right',
            cellClassName: 'text-right',
            render: (e) => (
              <button
                type="button"
                onClick={() => {
                  setEditing(e);
                  setDrawerOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit
              </button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fleet & Equipment"
        description="Track tractors, implements, combine harvesters, straw reapers, and small tools."
        breadcrumbs={[{ label: 'Master Data' }, { label: 'Equipment' }]}
        actions={
          canManage && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setDrawerOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Equipment
            </button>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label="Total Fleet Units"
          value={counts?.total_active}
          sub={`${categories.length} categories`}
          icon={Tractor}
          loading={equipmentQuery.isLoading}
        />
        <SummaryCard
          label="In Service"
          value={counts?.in_service}
          sub="Ready for scheduling"
          icon={CheckCircle2}
          loading={equipmentQuery.isLoading}
        />
        <SummaryCard
          label="Out of Service"
          value={counts?.out_of_service}
          sub="Under service or breakdown"
          icon={Wrench}
          tone={counts?.out_of_service > 0 ? 'amber' : 'brand'}
          loading={equipmentQuery.isLoading}
        />
      </div>

      {/* Category strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setCategoryId((prev) => (prev === c.id ? '' : c.id));
              setPage(1);
            }}
            className={`rounded-xl border p-3 text-left transition ${
              categoryId === c.id
                ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                : 'border-border-subtle bg-surface-card hover:bg-surface-muted/50'
            }`}
          >
            <p className="truncate text-[11px] font-medium text-brand-900/65">{c.name}</p>
            <p className="mt-1 text-lg font-semibold text-brand-900">{c.totalUnits}</p>
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <FilterBar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search asset code, name, or model..."
        >
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
          >
            <option value="all">All kinds</option>
            <option value="MACHINE">Machines</option>
            <option value="IMPLEMENT">Implements</option>
            <option value="TOOL">Small Tools</option>
          </select>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
          >
            <option value="all">All statuses</option>
            <option value="IN_SERVICE">In Service</option>
            <option value="OUT_OF_SERVICE">Out of Service</option>
            <option value="RETIRED">Retired</option>
          </select>
        </FilterBar>

        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
          <DataTable
            columns={columns}
            rows={rows}
            isLoading={equipmentQuery.isLoading}
            isError={equipmentQuery.isError}
            errorMessage={equipmentQuery.error?.message || 'Failed to load fleet.'}
            emptyMessage="No equipment matches your filters."
          />
          <Pagination
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onLimitChange={(next) => {
              setLimit(next);
              setPage(1);
            }}
          />
        </div>
      </div>

      <FormDrawer
        open={drawerOpen}
        title={editing ? `Edit ${editing.assetCode}` : 'Add Equipment Unit'}
        onClose={() => !saveMutation.isPending && setDrawerOpen(false)}
      >
        <div className="space-y-4">
          {formError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Category *</label>
              <select
                value={form.categoryId}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              >
                <option value="">Select category...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.kind})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Asset Code *</label>
              <input
                type="text"
                placeholder="e.g. TR-09"
                value={form.assetCode}
                onChange={(e) => setForm((f) => ({ ...f, assetCode: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm uppercase"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Name *</label>
              <input
                type="text"
                placeholder="e.g. Tractor 9"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Brand / Model</label>
              <input
                type="text"
                placeholder="e.g. Mahindra 575 DI"
                value={form.brandModel}
                onChange={(e) => setForm((f) => ({ ...f, brandModel: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              >
                <option value="IN_SERVICE">In Service</option>
                <option value="OUT_OF_SERVICE">Out of Service</option>
                <option value="RETIRED">Retired</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Current Hours</label>
              <input
                type="text"
                inputMode="decimal"
                value={form.currentHours}
                onChange={(e) => setForm((f) => ({ ...f, currentHours: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Purchase Year</label>
              <input
                type="number"
                value={form.purchaseYear}
                onChange={(e) => setForm((f) => ({ ...f, purchaseYear: e.target.value }))}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-5 text-sm font-semibold text-brand-900"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!form.categoryId || !form.assetCode || !form.name || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {editing ? 'Save changes' : 'Add Equipment'}
            </button>
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
