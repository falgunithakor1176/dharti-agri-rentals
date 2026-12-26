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
import NoticeBanner from '@/components/ui/NoticeBanner';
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
  const [notice, setNotice] = useState(null);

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
      navigate(`/farmers/${res.farmer.id}`, {
        state: {
          notice: {
            tone: 'success',
            message: isHi
              ? `किसान प्रोफ़ाइल "${res.farmer.fullName}" बनाई और लॉगिन से जोड़ी गई।`
              : `Farm profile "${res.farmer.fullName}" created and linked.`,
          },
        },
      });
    },
    onError: (err) => {
      if (err.code === 'DUPLICATE_FARMER_WARNING' && err.details?.matches) {
        setDupMatches(err.details.matches);
        setFromUserError('');
        return;
      }
      setFromUserError(
        err.message ||
          (isHi ? 'किसान प्रोफ़ाइल बनाई नहीं जा सकी।' : 'Could not create farmer profile.')
      );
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
          <StatusBadge tone="green">{isHi ? 'सक्रिय' : 'Active'}</StatusBadge>
        ) : (
          <StatusBadge tone="slate">{isHi ? 'निष्क्रिय' : 'Inactive'}</StatusBadge>
        ),
    },
    {
      key: 'actions',
      header: isHi ? 'कार्रवाई' : 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (f) => (
        <Link
          to={`/farmers/${f.id}`}
          className="inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
        >
          {isHi ? 'देखें' : 'View'}
        </Link>
      ),
    },
  ];

  const unlinkedColumns = [
    {
      key: 'user',
      header: isHi ? 'पंजीकृत खाता' : 'Registered Account',
      render: (u) => (
        <div>
          <p className="font-semibold text-brand-900">{u.fullName}</p>
          <p className="text-xs text-brand-900/60">{u.phone}</p>
        </div>
      ),
    },
    {
      key: 'village',
      header: isHi ? 'स्व-दर्ज गांव' : 'Self-entered Village',
      render: (u) => <span className="text-brand-900/80">{u.villageName || '—'}</span>,
    },
    {
      key: 'created',
      header: isHi ? 'पंजीकरण तिथि' : 'Registered',
      render: (u) => (
        <span className="text-xs text-brand-900/65">
          {new Date(u.createdAt).toLocaleDateString('en-IN')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: isHi ? 'कार्रवाई' : 'Action',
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
          {isHi ? 'किसान प्रोफ़ाइल बनाएं' : 'Create Farm Profile'}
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

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={isHi ? 'कुल किसान' : 'Total Farmers'}
          value={counts?.total?.toLocaleString('en-IN')}
          sub={
            counts
              ? isHi
                ? `${counts.active} सक्रिय · ${counts.deactivated} निष्क्रिय`
                : `${counts.active} active · ${counts.deactivated} inactive`
              : ''
          }
          icon={Users}
          loading={farmersQuery.isLoading && tab === 'farmers'}
        />
        <SummaryCard
          label={isHi ? 'लॉगिन से जुड़े' : 'Linked Logins'}
          value={counts?.linked?.toLocaleString('en-IN')}
          sub={isHi ? 'सत्यापित स्वामित्व वाले खाते' : 'Verified ownership accounts'}
          icon={UserCheck}
          loading={farmersQuery.isLoading && tab === 'farmers'}
        />
        <SummaryCard
          label={isHi ? 'ऑफ़लाइन किसान' : 'Offline Profiles'}
          value={counts?.offline?.toLocaleString('en-IN')}
          sub={isHi ? 'बिना लॉगिन स्टाफ डेस्क सेवा' : 'Served via staff desk without login'}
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
          {isHi ? 'सभी किसान' : 'All Farmers'}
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
          {isHi ? 'अनलिंक्ड लॉगिन' : 'Unlinked Logins'}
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
              ? isHi
                ? 'नाम, फ़ोन, गांव या #ID से खोजें...'
                : 'Search by name, phone, village, or #ID...'
              : isHi
                ? 'अनलिंक्ड खाते नाम या फ़ोन से खोजें...'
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
                aria-label={isHi ? 'गांव फ़िल्टर' : 'Village filter'}
                className="h-10 max-w-[180px] rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="">{isHi ? 'सभी गांव' : 'All villages'}</option>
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
                aria-label={isHi ? 'लॉगिन स्थिति फ़िल्टर' : 'Login status filter'}
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="all">{isHi ? 'सभी खाते' : 'All accounts'}</option>
                <option value="linked">{isHi ? 'जुड़ा लॉगिन' : 'Linked login'}</option>
                <option value="offline">{isHi ? 'केवल ऑफ़लाइन' : 'Offline only'}</option>
              </select>

              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
                aria-label={isHi ? 'स्थिति फ़िल्टर' : 'Status filter'}
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="all">{isHi ? 'सभी स्थितियां' : 'All statuses'}</option>
                <option value="active">{isHi ? 'सक्रिय' : 'Active'}</option>
                <option value="deactivated">{isHi ? 'निष्क्रिय' : 'Inactive'}</option>
              </select>

              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(1);
                }}
                aria-label={isHi ? 'किसान क्रमबद्ध करें' : 'Sort farmers'}
                className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
              >
                <option value="name_asc">{isHi ? 'नाम (A–Z)' : 'Name (A–Z)'}</option>
                <option value="created_desc">{isHi ? 'हाल ही में जोड़े गए' : 'Recently added'}</option>
                <option value="id_asc">{isHi ? 'ID क्रम' : 'ID order'}</option>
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
              errorMessage={
                farmersQuery.error?.message ||
                (isHi ? 'किसान सूची लोड नहीं हो सकी।' : 'Failed to load farmers.')
              }
              emptyMessage={
                isHi
                  ? 'वर्तमान खोज या फ़िल्टर से कोई किसान नहीं मिला।'
                  : 'No farmers match your current search or filters.'
              }
            />
          ) : (
            <DataTable
              columns={unlinkedColumns}
              rows={unlinkedQuery.data?.users || []}
              isLoading={unlinkedQuery.isLoading}
              isError={unlinkedQuery.isError}
              errorMessage={
                unlinkedQuery.error?.message ||
                (isHi ? 'अनलिंक्ड किसान खाते लोड नहीं हो सके।' : 'Failed to load unlinked farmer logins.')
              }
              emptyMessage={
                isHi
                  ? 'सभी सक्रिय किसान लॉगिन खाते पहले से ही किसान प्रोफ़ाइल से जुड़े हैं।'
                  : 'All active farmer login accounts are already linked to farmer profiles.'
              }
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
        title={isHi ? 'किसान प्रोफ़ाइल बनाएं' : 'Create Farm Profile'}
        subtitle={
          fromUserTarget
            ? `${fromUserTarget.fullName} · ${fromUserTarget.phone}`
            : ''
        }
        onClose={() => !createFromUserMutation.isPending && setFromUserTarget(null)}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-brand-900/70">
            {isHi
              ? 'यह इस लॉगिन खाते से जुड़ी नई किसान व्यावसायिक प्रोफ़ाइल बनाता है। यदि इस फ़ोन या नाम से कोई ऑफ़लाइन रिकॉर्ड पहले से मौजूद है तो डुप्लीकेट न बनाएं।'
              : 'Creates a new farmer business profile linked to this login account. If an existing offline record matches this phone or name, review it first instead of duplicating.'}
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
              {isHi ? 'सत्यापित मूल गांव' : 'Verified Home Village'}{' '}
              <span className="text-red-600">*</span>
            </label>
            <select
              value={fromUserVillageId}
              onChange={(e) => setFromUserVillageId(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="">{isHi ? 'गांव चुनें...' : 'Select village...'}</option>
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
              {isHi ? 'रद्द करें' : 'Cancel'}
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
              {isHi ? 'बनाएं और जोड़ें' : 'Create & Link'}
            </button>
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
