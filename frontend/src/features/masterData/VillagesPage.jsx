import { lazy, Suspense, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Landmark,
  Loader2,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  Power,
  Table2,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import StatusBadge from '@/components/ui/StatusBadge';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { useDebouncedValue } from './useDebouncedValue';
import {
  deactivateVillageRequest,
  getFieldMapPinsRequest,
  getVillageMapSummaryRequest,
  listVillagesRequest,
  reactivateVillageRequest,
} from './masterDataApi';
import VillageFormDrawer from './components/VillageFormDrawer';

const CoverageMap = lazy(() => import('./components/CoverageMap'));

export default function VillagesPage() {
  const { hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const queryClient = useQueryClient();

  const canManage = hasRole('OWNER') || hasRole('MANAGER');
  const canViewMap = hasRole('OWNER') || hasRole('MANAGER');

  const [viewMode, setViewMode] = useState('table');
  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const [status, setStatus] = useState('all');
  const [factorStatus, setFactorStatus] = useState('all');
  const [gpsStatus, setGpsStatus] = useState('all');
  const [sort, setSort] = useState('name_asc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingVillage, setEditingVillage] = useState(null);
  const [toggleTarget, setToggleTarget] = useState(null);
  const [notice, setNotice] = useState(null);

  const listQuery = useQuery({
    queryKey: ['villages', 'list', { search: debouncedSearch, status, factorStatus, gpsStatus, sort, page, limit }],
    queryFn: ({ signal }) =>
      listVillagesRequest(
        { search: debouncedSearch, status, factorStatus, gpsStatus, sort, page, limit },
        { signal }
      ),
    placeholderData: (prev) => prev,
  });

  const mapQuery = useQuery({
    queryKey: ['villages', 'map-summary'],
    queryFn: ({ signal }) => getVillageMapSummaryRequest({ status: 'active' }, { signal }),
    enabled: canViewMap && viewMode === 'map',
  });

  const pinsQuery = useQuery({
    queryKey: ['fields', 'map-pins', 'all'],
    queryFn: ({ signal }) => getFieldMapPinsRequest({ limit: 2000 }, { signal }),
    enabled: canViewMap && viewMode === 'map',
  });

  const statusMutation = useMutation({
    mutationFn: ({ village, reason }) =>
      village.isActive
        ? deactivateVillageRequest(village.id, reason)
        : reactivateVillageRequest(village.id),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['villages'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
      setNotice({
        tone: 'success',
        message: vars.village.isActive
          ? isHi
            ? `गांव "${vars.village.name}" निष्क्रिय किया गया।`
            : `Village "${vars.village.name}" deactivated.`
          : isHi
            ? `गांव "${vars.village.name}" पुनः सक्रिय किया गया।`
            : `Village "${vars.village.name}" reactivated.`,
      });
      setToggleTarget(null);
    },
    onError: (err) => {
      setToggleTarget(null);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'गांव स्थिति अपडेट नहीं हो सकी।' : 'Could not update village status.'),
      });
    },
  });

  const counts = listQuery.data?.counts;
  const rows = listQuery.data?.villages || [];
  const pagination = listQuery.data?.pagination || { page: 1, limit, total: 0, totalPages: 1 };

  const columns = [
    {
      key: 'name',
      header: isHi ? 'गांव / ब्लॉक' : 'Village',
      render: (v) => (
        <div className="min-w-0">
          <p className="font-semibold text-brand-900">{v.name}</p>
          <p className="text-xs text-brand-900/60">
            {v.blockName ? `${v.blockName} · ` : ''}
            {v.district}
          </p>
        </div>
      ),
    },
    {
      key: 'factor',
      header: isHi ? 'बीघा दर (एकड़)' : 'Bigha Factor',
      render: (v) =>
        v.acrePerBigha ? (
          <div>
            <p className="font-medium text-brand-900">{v.acrePerBigha} ac</p>
            {v.bighaLabel ? <p className="text-[11px] text-brand-900/55">{v.bighaLabel}</p> : null}
          </div>
        ) : (
          <StatusBadge tone="amber">{isHi ? 'तय नहीं' : 'Unconfigured'}</StatusBadge>
        ),
    },
    {
      key: 'farmers',
      header: isHi ? 'किसान' : 'Farmers',
      render: (v) => <span className="font-semibold text-brand-900">{v.farmerCount}</span>,
    },
    {
      key: 'fields',
      header: isHi ? 'खेत' : 'Fields',
      render: (v) => (
        <div>
          <span className="font-semibold text-brand-900">{v.activeFieldCount}</span>
          {v.mappedFieldCount > 0 && (
            <span className="ml-1.5 text-[11px] text-brand-900/55">
              ({v.mappedFieldCount} GPS)
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'gps',
      header: 'GPS',
      render: (v) =>
        v.latitude !== null && v.longitude !== null ? (
          <StatusBadge tone="green">{isHi ? 'मैप्ड' : 'Mapped'}</StatusBadge>
        ) : (
          <StatusBadge tone="slate">{isHi ? 'अनमैप्ड' : 'Unmapped'}</StatusBadge>
        ),
    },
    {
      key: 'status',
      header: isHi ? 'स्थिति' : 'Status',
      render: (v) =>
        v.isActive ? (
          <StatusBadge tone="green">{isHi ? 'सक्रिय' : 'Active'}</StatusBadge>
        ) : (
          <StatusBadge tone="slate">{isHi ? 'निष्क्रिय' : 'Inactive'}</StatusBadge>
        ),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: isHi ? 'कार्रवाई' : 'Actions',
            headerClassName: 'text-right',
            cellClassName: 'text-right',
            render: (v) => (
              <div className="inline-flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingVillage(v);
                    setDrawerOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {isHi ? 'संपादित' : 'Edit'}
                </button>
                <button
                  type="button"
                  onClick={() => setToggleTarget(v)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition ${
                    v.isActive
                      ? 'border-border-subtle bg-white text-red-700 hover:border-red-200 hover:bg-red-50'
                      : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" aria-hidden="true" />
                  {v.isActive ? (isHi ? 'निष्क्रिय' : 'Deactivate') : isHi ? 'सक्रिय करें' : 'Reactivate'}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'गांव प्रबंधन' : 'Villages'}
        description={
          isHi
            ? 'सेवा गांव, स्थानीय बीघा-से-एकड़ दरें और वैकल्पिक GPS कवरेज देखें।'
            : 'Manage service villages, local bigha-to-acre conversion factors, and optional GPS coordinates.'
        }
        breadcrumbs={[{ label: isHi ? 'मास्टर डेटा' : 'Master Data' }, { label: isHi ? 'गांव' : 'Villages' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canViewMap && (
              <div className="inline-flex rounded-xl border border-border-subtle bg-surface-card p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                    viewMode === 'table'
                      ? 'bg-brand-600 text-white'
                      : 'text-brand-900/75 hover:bg-surface-muted'
                  }`}
                >
                  <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {isHi ? 'तालिका' : 'Table'}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('map')}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                    viewMode === 'map'
                      ? 'bg-brand-600 text-white'
                      : 'text-brand-900/75 hover:bg-surface-muted'
                  }`}
                >
                  <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {isHi ? 'नक्शा' : 'Map'}
                </button>
              </div>
            )}

            {canManage && (
              <button
                type="button"
                onClick={() => {
                  setEditingVillage(null);
                  setDrawerOpen(true);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {isHi ? 'गांव जोड़ें' : 'Add Village'}
              </button>
            )}
          </div>
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label={isHi ? 'कुल गांव' : 'Total Villages'}
          value={counts?.total}
          sub={
            counts
              ? isHi
                ? `${counts.active} सक्रिय · ${counts.deactivated} निष्क्रिय`
                : `${counts.active} active · ${counts.deactivated} inactive`
              : ''
          }
          icon={MapPin}
          loading={listQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'बीघा दर तय' : 'Factor Configured'}
          value={counts?.configured}
          sub={isHi ? 'बीघा प्रविष्टि के लिए तैयार' : 'Ready for bigha entry'}
          icon={CheckCircle2}
          loading={listQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'लंबित दरें' : 'Pending Factors'}
          value={counts?.unconfigured}
          sub={isHi ? 'दर तय होने तक एकड़ में दर्ज करें' : 'Enter area in acres until set'}
          icon={Landmark}
          tone={counts?.unconfigured > 0 ? 'amber' : 'brand'}
          loading={listQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'GPS मैप्ड' : 'GPS Mapped'}
          value={counts?.mapped}
          sub={
            counts
              ? isHi
                ? `${counts.unmapped} बिना निर्देशांक`
                : `${counts.unmapped} without coordinates`
              : ''
          }
          icon={MapIcon}
          tone="slate"
          loading={listQuery.isLoading}
        />
      </div>

      {viewMode === 'map' && canViewMap ? (
        <Suspense
          fallback={
            <div className="flex h-[380px] items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface-card text-sm text-brand-900/65">
              <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
              Loading coverage map...
            </div>
          }
        >
          {mapQuery.isLoading ? (
            <div className="flex h-[380px] items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface-card text-sm text-brand-900/65">
              <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
              Loading village markers...
            </div>
          ) : mapQuery.isError ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
              Could not load village map data.{' '}
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className="font-semibold underline"
              >
                Switch back to Table View
              </button>
            </div>
          ) : (
            <CoverageMap
              villages={mapQuery.data?.villages || []}
              fieldPins={pinsQuery.data?.pins || []}
              stats={mapQuery.data?.stats}
              heightClass="h-[460px]"
              onFallbackToTable={() => setViewMode('table')}
            />
          )}
        </Suspense>
      ) : (
        <div className="space-y-3">
          <FilterBar
            searchValue={searchInput}
            onSearchChange={(val) => {
              setSearchInput(val);
              setPage(1);
            }}
            searchPlaceholder={isHi ? 'गांव या ब्लॉक खोजें...' : 'Search village or block...'}
          >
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
              value={factorStatus}
              onChange={(e) => {
                setFactorStatus(e.target.value);
                setPage(1);
              }}
              aria-label={isHi ? 'बीघा दर फ़िल्टर' : 'Bigha factor filter'}
              className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="all">{isHi ? 'सभी दरें' : 'All factors'}</option>
              <option value="configured">{isHi ? 'दर तय' : 'Factor set'}</option>
              <option value="unconfigured">{isHi ? 'दर लंबित' : 'Pending factor'}</option>
            </select>

            <select
              value={gpsStatus}
              onChange={(e) => {
                setGpsStatus(e.target.value);
                setPage(1);
              }}
              aria-label={isHi ? 'GPS फ़िल्टर' : 'GPS filter'}
              className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="all">{isHi ? 'सभी GPS' : 'All GPS'}</option>
              <option value="mapped">{isHi ? 'GPS मैप्ड' : 'GPS mapped'}</option>
              <option value="unmapped">{isHi ? 'अनमैप्ड' : 'Unmapped'}</option>
            </select>

            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label={isHi ? 'गांव क्रमबद्ध करें' : 'Sort villages'}
              className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
            >
              <option value="name_asc">{isHi ? 'नाम (A–Z)' : 'Name (A–Z)'}</option>
              <option value="farmers_desc">{isHi ? 'अधिकतम किसान' : 'Most farmers'}</option>
              <option value="id_asc">{isHi ? 'ID क्रम' : 'Newest / ID'}</option>
            </select>
          </FilterBar>

          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
            <DataTable
              columns={columns}
              rows={rows}
              isLoading={listQuery.isLoading}
              isError={listQuery.isError}
              errorMessage={listQuery.error?.message || 'Failed to load villages.'}
              emptyMessage={isHi ? 'कोई गांव नहीं मिला।' : 'No villages match your filters.'}
              minWidthClass="min-w-[780px]"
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
      )}

      <VillageFormDrawer
        open={drawerOpen}
        village={editingVillage}
        onSaved={(message) => setNotice({ tone: 'success', message })}
        onClose={() => {
          setDrawerOpen(false);
          setEditingVillage(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.isActive
            ? isHi
              ? `${toggleTarget.name} को निष्क्रिय करें?`
              : `Deactivate ${toggleTarget.name}?`
            : isHi
              ? `${toggleTarget?.name} को पुनः सक्रिय करें?`
              : `Reactivate ${toggleTarget?.name}?`
        }
        description={
          toggleTarget?.isActive
            ? isHi
              ? 'इस गांव के मौजूदा किसान और खेत रिकॉर्ड सुरक्षित रहेंगे, लेकिन नए किसान या खेत नहीं जोड़े जा सकेंगे।'
              : 'Existing farmer and field records in this village will be preserved, but new farmers and fields cannot be assigned to it.'
            : isHi
              ? 'यह गांव फिर से किसान और खेत जोड़ने के लिए उपलब्ध होगा।'
              : 'This village will be available again for assigning farmers and fields.'
        }
        confirmLabel={
          toggleTarget?.isActive
            ? isHi
              ? 'निष्क्रिय करें'
              : 'Deactivate'
            : isHi
              ? 'सक्रिय करें'
              : 'Reactivate'
        }
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'कारण' : 'Reason'}
        reasonPlaceholder={isHi ? 'संक्षिप्त कारण दर्ज करें...' : 'Enter a short reason...'}
        tone={toggleTarget?.isActive ? 'danger' : 'brand'}
        showReason={Boolean(toggleTarget?.isActive)}
        isPending={statusMutation.isPending}
        onConfirm={(reason) => statusMutation.mutate({ village: toggleTarget, reason })}
        onClose={() => setToggleTarget(null)}
      />
    </div>
  );
}
