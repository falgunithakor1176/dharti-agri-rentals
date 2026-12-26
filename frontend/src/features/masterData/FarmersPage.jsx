import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Link2,
  Loader2,
  Plus,
  UserCheck,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import { useDebouncedValue } from './useDebouncedValue';
import {
  createFarmerFromUserRequest,
  listFarmersRequest,
  listUnlinkedUsersRequest,
  listVillagesRequest,
} from './masterDataApi';
import DuplicateWarningPanel from './components/DuplicateWarningPanel';

export default function FarmersPage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('farmers');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const [villageId, setVillageId] = useState('');
  const [status, setStatus] = useState('all');
  const [linkStatus, setLinkStatus] = useState('all');
  const [sort, setSort] = useState('name_asc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  // Drawer: create farmer profile from unlinked login
  const [fromUserTarget, setFromUserTarget] = useState(null);
  const [fromUserVillageId, setFromUserVillageId] = useState('');
  const [fromUserError, setFromUserError] = useState('');
  const [dupMatches, setDupMatches] = useState([]);
  const [dupAck, setDupAck] = useState(false);

  const villagesQuery = useQuery({
    queryKey: ['villages', 'options-active'],
    queryFn: ({ signal }) =>
      listVillagesRequest({ status: 'active', page: 1, limit: 100, sort: 'name_asc' }, { signal }),
    staleTime: 60_000,
  });

  const farmersQuery = useQuery({
    queryKey: ['farmers', 'list', { search: debouncedSearch, villageId, status, linkStatus, sort, page, limit }],
    queryFn: ({ signal }) =>
      listFarmersRequest(
        { search: debouncedSearch, villageId, status, linkStatus, sort, page, limit },
        { signal }
      ),
    enabled: tab === 'farmers',
    placeholderData: (prev) => prev,
  });

  const unlinkedQuery = useQuery({
    queryKey: ['farmers', 'unlinked-users', { search: debouncedSearch, page, limit }],
    queryFn: ({ signal }) =>
      listUnlinkedUsersRequest({ search: debouncedSearch, page, limit }, { signal }),
    enabled: tab === 'unlinked',
    placeholderData: (prev) => prev,
  });

  const createFromUserMutation = useMutation({
    mutationFn: () =>
      createFarmerFromUserRequest({
        userId: fromUserTarget.id,
        villageId: fromUserVillageId,
        duplicateAcknowledged: dupAck,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['farmers'] });
      queryClient.invalidateQueries({ queryKey: ['villages'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setFromUserTarget(null);
      navigate(`/farmers/${res.farmer.id}`);
    },
    onError: (err) => {
      if (err.code === 'DUPLICATE_FARMER_WARNING' && err.details?.matches) {
        setDupMatches(err.details.matches);
        setFromUserError('');
        return;
      }
      setFromUserError(err.message || 'Could not create farmer profile.');
    },
  });

  const counts = farmersQuery.data?.counts;
  const villages = villagesQuery.data?.villages || [];

  const farmerColumns = [
    {
      key: 'farmer',
      header: isHi ? 'किसान / मोबाइल' : 'Farmer',
      render: (f) => (
        <div className="min-w-0">
          <Link
            to={`/farmers/${f.id}`}
            className="font-semibold text-brand-900 hover:text-brand-700 hover:underline"
          >
            {f.fullName}
          </Link>
          <p className="text-xs text-brand-900/60">
            {f.phone}
            {f.phoneOwnerNote ? ` · ${f.phoneOwnerNote}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'village',
      header: isHi ? 'गांव' : 'Village',
      render: (f) => (
        <div>
          <p className="font-medium text-brand-900">{f.villageName}</p>
          {f.villageBlockName ? <p className="text-[11px] text-brand-900/55">{f.villageBlockName}</p> : null}
        </div>
      ),
    },
    {
      key: 'fields',
      header: isHi ? 'खेत' : 'Fields',
      render: (f) => (
        <span className="font-semibold text-brand-900">
          {f.fieldCount}
          {f.mappedFieldCount > 0 && (
            <span className="ml-1 text-[11px] font-normal text-brand-900/55">
              ({f.mappedFieldCount} GPS)
            </span>
          )}
        </span>
      ),
    },
    {
      key: 'login',
      header: isHi ? 'लॉगिन स्थिति' : 'Account',
      render: (f) =>
        f.hasLogin ? (
          <StatusBadge tone="green">{isHi ? 'जुड़ा खाता' : 'Linked'}</StatusBadge>
        ) : (
          <StatusBadge tone="slate">{isHi ? 'ऑफ़लाइन' : 'Offline'}</StatusBadge>
        ),
    },
    {
      key: 'status',
      header: isHi ? 'स्थिति' : 'Status',
      render: (f) =>
        f.isActive ? (
          <StatusBadge tone="green">Active</StatusBadge>
        ) : (
          <StatusBadge tone="slate">Inactive</StatusBadge>
        ),
    },
    {
      key: 'actions',
      header: 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (f) => (
        <Link
          to={`/farmers/${f.id}`}
          className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
        >
          View
        </Link>
      ),
    },
  ];

  const unlinkedColumns = [
    {
      key: 'user',
      header: 'Registered Account',
      render: (u) => (
        <div>
          <p className="font-semibold text-brand-900">{u.fullName}</p>
          <p className="text-xs text-brand-900/60">{u.phone}</p>
        </div>
      ),
    },
    {
      key: 'village',
      header: 'Self-entered Village',
      render: (u) => <span className="text-brand-900/80">{u.villageName || '—'}</span>,
    },
    {
      key: 'created',
      header: 'Registered',
      render: (u) => (
        <span className="text-xs text-brand-900/65">
          {new Date(u.createdAt).toLocaleDateString('en-IN')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (u) => (
        <button
          type="button"
          onClick={() => {
            setFromUserTarget(u);
            setFromUserVillageId('');
            setFromUserError('');
            setDupMatches([]);
            setDupAck(false);
          }}
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
        >
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Create Profile
        </button>
      ),
    },
  ];

  const activePagination =
    tab === 'farmers'
      ? farmersQuery.data?.pagination || { page: 1, limit, total: 0, totalPages: 1 }
      : unlinkedQuery.data?.pagination || { page: 1, limit, total: 0, totalPages: 1 };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'किसान निर्देशिका' : 'Farmers'}
        description={
          isHi
            ? 'ऑफ़लाइन और लॉगिन से जुड़े किसान रिकॉर्ड प्रबंधित करें। उपयोगकर्ता खाते अलग से Users & Access में रहते हैं।'
            : 'Manage offline and linked farmer customer profiles separately from Users & Access login accounts.'
        }
        breadcrumbs={[{ label: isHi ? 'मास्टर डेटा' : 'Master Data' }, { label: isHi ? 'किसान' : 'Farmers' }]}
        actions={
          <Link
            to="/farmers/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {isHi ? 'किसान जोड़ें' : 'Add Farmer'}
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={isHi ? 'कुल किसान' : 'Total Farmers'}
          value={counts?.total?.toLocaleString('en-IN')}
          sub={counts ? `${counts.active} active · ${counts.deactivated} inactive` : ''}
          icon={Users}
          loading={farmersQuery.isLoading && tab === 'farmers'}
        />
        <SummaryCard
          label={isHi ? 'लॉगिन से जुड़े' : 'Linked Logins'}
          value={counts?.linked?.toLocaleString('en-IN')}
          sub="Verified ownership accounts"
          icon={UserCheck}
          loading={farmersQuery.isLoading && tab === 'farmers'}
        />
        <SummaryCard
          label={isHi ? 'ऑफ़लाइन किसान' : 'Offline Profiles'}
          value={counts?.offline?.toLocaleString('en-IN')}
          sub="Served via staff desk without login"
          icon={WifiOff}
          tone="slate"
          loading={farmersQuery.isLoading && tab === 'farmers'}
        />
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-border-subtle">
        <button
          type="button"
          onClick={() => {
            setTab('farmers');
            setPage(1);
          }}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            tab === 'farmers'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-brand-900/65 hover:text-brand-900'
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          All Farmers
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('unlinked');
            setPage(1);
          }}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
            tab === 'unlinked'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-brand-900/65 hover:text-brand-900'
          }`}
        >
          <Link2 className="h-4 w-4" aria-hidden="true" />
          Unlinked Logins
        </button>
      </div>

      <div className="space-y-3">
        <FilterBar
          searchValue={searchInput}
          onSearchChange={(val) => {
            setSearchInput(val);
            setPage(1);
          }}
          searchPlaceholder={
            tab === 'farmers'
              ? 'Search by name, phone, village, or #ID...'
              : 'Search unlinked accounts by name or phone...'
          }
        >
          {tab === 'farmers' && (
            <>
              <select
                value={villageId}
                onChange={(e) => {
                  setVillageId(e.target.value);
                  setPage(1);
                }}
                aria-label="Village filter"
                className="h-10 max-w-[180px] rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="">All villages</option>
                {villages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>

              <select
                value={linkStatus}
                onChange={(e) => {
                  setLinkStatus(e.target.value);
                  setPage(1);
                }}
                aria-label="Login status filter"
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="all">All accounts</option>
                <option value="linked">Linked login</option>
                <option value="offline">Offline only</option>
              </select>

              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                aria-label="Status filter"
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="deactivated">Inactive</option>
              </select>

              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(1);
                }}
                aria-label="Sort farmers"
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="name_asc">Name (A–Z)</option>
                <option value="created_desc">Recently added</option>
                <option value="id_asc">ID order</option>
              </select>
            </>
          )}
        </FilterBar>

        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
          {tab === 'farmers' ? (
            <DataTable
              columns={farmerColumns}
              rows={farmersQuery.data?.farmers || []}
              isLoading={farmersQuery.isLoading}
              isError={farmersQuery.isError}
              errorMessage={farmersQuery.error?.message || 'Failed to load farmers.'}
              emptyMessage="No farmers match your current search or filters."
            />
          ) : (
            <DataTable
              columns={unlinkedColumns}
              rows={unlinkedQuery.data?.users || []}
              isLoading={unlinkedQuery.isLoading}
              isError={unlinkedQuery.isError}
              errorMessage={unlinkedQuery.error?.message || 'Failed to load unlinked farmer logins.'}
              emptyMessage="All active farmer login accounts are already linked to farmer profiles."
            />
          )}

          <Pagination
            page={activePagination.page}
            limit={activePagination.limit}
            total={activePagination.total}
            totalPages={activePagination.totalPages}
            onPageChange={setPage}
            onLimitChange={(next) => {
              setLimit(next);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* Create Farmer Profile from Unlinked Login Drawer */}
      <FormDrawer
        open={Boolean(fromUserTarget)}
        title="Create Farmer Profile from Login"
        subtitle={
          fromUserTarget
            ? `${fromUserTarget.fullName} · ${fromUserTarget.phone}`
            : ''
        }
        onClose={() => !createFromUserMutation.isPending && setFromUserTarget(null)}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-brand-900/70">
            Creates a new farmer business profile linked to this login account. If an existing
            offline record matches this phone or name, review it first instead of duplicating.
          </p>

          {fromUserError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{fromUserError}</span>
            </div>
          )}

          <DuplicateWarningPanel
            matches={dupMatches}
            acknowledged={dupAck}
            onAcknowledgeChange={setDupAck}
          />

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              Verified Home Village <span className="text-red-600">*</span>
            </label>
            <select
              value={fromUserVillageId}
              onChange={(e) => setFromUserVillageId(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="">Select village...</option>
              {villages.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.blockName ? ` (${v.blockName})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setFromUserTarget(null)}
              disabled={createFromUserMutation.isPending}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-subtle bg-white px-5 text-sm font-semibold text-brand-900 hover:bg-surface-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                !fromUserVillageId ||
                createFromUserMutation.isPending ||
                (dupMatches.length > 0 && !dupAck)
              }
              onClick={() => createFromUserMutation.mutate()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {createFromUserMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Create &amp; Link
            </button>
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
