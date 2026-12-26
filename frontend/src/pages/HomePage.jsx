import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Link2,
  Loader2,
  MapPin,
  Plus,
  ShieldCheck,
  Sprout,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import { listUsersRequest } from '@/features/auth/authApi';
import {
  listFarmersRequest,
  listVillagesRequest,
  getMyFarmerFieldsRequest,
  getMyFarmerProfileRequest,
  getVillageMapSummaryRequest,
} from '@/features/masterData/masterDataApi';
import { listBookingsRequest, listInvoicesRequest } from '@/features/operations/opsApi';
import { listEquipmentRequest } from '@/features/fleet/fleetApi';
import {
  CalendarClock,
  Receipt,
  Tractor,
  Wallet,
} from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';

const CoverageMap = lazy(() => import('@/features/masterData/components/CoverageMap'));

export default function HomePage() {
  const { user, hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';

  const canReadUsers = hasPermission('users:read');
  const isOwnerOrManager = hasRole('OWNER') || hasRole('MANAGER');
  const isDeskRole = isOwnerOrManager || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDeskRole;
  const isOperatorOnly = hasRole('OPERATOR') && !isDeskRole;
  const isMechanicOnly = hasRole('MECHANIC') && !isDeskRole;

  const usersQuery = useQuery({
    queryKey: ['dashboard', 'users-counts'],
    queryFn: ({ signal }) => listUsersRequest({ tab: 'internal', page: 1, limit: 1 }, { signal }),
    enabled: canReadUsers,
    staleTime: 60_000,
  });

  const villagesQuery = useQuery({
    queryKey: ['dashboard', 'villages-counts'],
    queryFn: ({ signal }) =>
      listVillagesRequest({ page: 1, limit: 10, sort: 'farmers_desc' }, { signal }),
    enabled: hasPermission('villages:read') && !isFarmerOnly,
    staleTime: 60_000,
  });

  const farmersQuery = useQuery({
    queryKey: ['dashboard', 'farmers-counts'],
    queryFn: ({ signal }) => listFarmersRequest({ page: 1, limit: 1 }, { signal }),
    enabled: isDeskRole,
    staleTime: 60_000,
  });

  const mapSummaryQuery = useQuery({
    queryKey: ['dashboard', 'map-summary'],
    queryFn: ({ signal }) => getVillageMapSummaryRequest({ status: 'active' }, { signal }),
    enabled: isOwnerOrManager,
    staleTime: 60_000,
  });

  const bookingsStatsQuery = useQuery({
    queryKey: ['dashboard', 'bookings-counts'],
    queryFn: ({ signal }) => listBookingsRequest({ page: 1, limit: 1 }, { signal }),
    enabled: isDeskRole,
    staleTime: 30_000,
  });

  const billingStatsQuery = useQuery({
    queryKey: ['dashboard', 'billing-summary'],
    queryFn: ({ signal }) => listInvoicesRequest({ signal }),
    enabled: isDeskRole,
    staleTime: 30_000,
  });

  const equipmentStatsQuery = useQuery({
    queryKey: ['dashboard', 'equipment-counts'],
    queryFn: ({ signal }) => listEquipmentRequest({ page: 1, limit: 1 }, { signal }),
    enabled: isDeskRole && hasPermission('equipment:read'),
    staleTime: 60_000,
  });

  const myProfileQuery = useQuery({
    queryKey: ['dashboard', 'farmer-me'],
    queryFn: ({ signal }) => getMyFarmerProfileRequest({ signal }),
    enabled: isFarmerOnly,
    staleTime: 60_000,
  });

  const myFieldsQuery = useQuery({
    queryKey: ['dashboard', 'farmer-me-fields'],
    queryFn: ({ signal }) => getMyFarmerFieldsRequest({ status: 'active' }, { signal }),
    enabled: isFarmerOnly,
    staleTime: 60_000,
  });

  const userCounts = usersQuery.data?.counts;
  const villageCounts = villagesQuery.data?.counts;
  const farmerCounts = farmersQuery.data?.counts;
  const mapStats = mapSummaryQuery.data?.stats;

  const linkedCount = farmerCounts?.linked ?? 0;
  const offlineCount = farmerCounts?.offline ?? 0;
  const totalFarmers = farmerCounts?.total ?? 0;
  const linkedPct = totalFarmers > 0 ? Math.round((linkedCount / totalFarmers) * 100) : 0;

  const topVillagesChart = (villagesQuery.data?.villages || [])
    .filter((v) => v.farmerCount > 0)
    .slice(0, 8)
    .map((v) => ({ name: v.name, farmers: v.farmerCount }));

  const hasError =
    (canReadUsers && usersQuery.isError) ||
    (isDeskRole && (farmersQuery.isError || bookingsStatsQuery.isError || billingStatsQuery.isError)) ||
    (isOwnerOrManager && mapSummaryQuery.isError) ||
    (hasPermission('villages:read') && !isFarmerOnly && villagesQuery.isError);

  const bookingCounts = bookingsStatsQuery.data?.counts;
  const billingSummary = billingStatsQuery.data?.summary;
  const equipmentCounts = equipmentStatsQuery.data?.counts;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'संचालन सारांश' : 'Operations overview'}
        description={
          isHi
            ? `स्वागत है, ${user?.fullName} · धर्ती एग्री रेंटल्स`
            : `Welcome back, ${user?.fullName} · Dharti Agri Rentals`
        }
        actions={
          isDeskRole ? (
            <>
              <Link
                to="/farmers/new"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {isHi ? 'किसान जोड़ें' : 'Add Farmer'}
              </Link>
              <Link
                to="/villages"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 transition hover:bg-surface-muted"
              >
                <MapPin className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'गांव' : 'Villages'}
              </Link>
            </>
          ) : isFarmerOnly ? (
            <Link
              to="/my-farm"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              <Sprout className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'मेरा खेत देखें' : 'Open My Farm'}
            </Link>
          ) : null
        }
      />

      {hasError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>Some live metrics could not be loaded right now. Please refresh to retry.</span>
        </div>
      )}

      {/* Owner / Manager / Staff KPI Grid */}
      {isDeskRole && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <SummaryCard
            label={isHi ? 'किसान' : 'Farmers'}
            value={farmerCounts?.total?.toLocaleString('en-IN')}
            sub={
              farmerCounts
                ? `${farmerCounts.active} active · ${farmerCounts.deactivated} inactive`
                : ''
            }
            icon={Users}
            loading={farmersQuery.isLoading}
          />
          <SummaryCard
            label={isHi ? 'गांव' : 'Villages'}
            value={villageCounts?.total?.toLocaleString('en-IN')}
            sub={
              villageCounts
                ? `${villageCounts.configured} factor set · ${villageCounts.unconfigured} pending`
                : ''
            }
            icon={MapPin}
            loading={villagesQuery.isLoading}
          />
          {isOwnerOrManager ? (
            <SummaryCard
              label={isHi ? 'सक्रिय खेत' : 'Active Fields'}
              value={mapStats?.totalActiveFields?.toLocaleString('en-IN')}
              sub={
                mapStats
                  ? `${mapStats.totalMappedFields} GPS mapped`
                  : ''
              }
              icon={Sprout}
              loading={mapSummaryQuery.isLoading}
            />
          ) : (
            <SummaryCard
              label={isHi ? 'लंबित बीघा दरें' : 'Pending Factors'}
              value={villageCounts?.unconfigured?.toLocaleString('en-IN')}
              sub="Villages awaiting conversion"
              icon={MapPin}
              tone={villageCounts?.unconfigured > 0 ? 'amber' : 'brand'}
              loading={villagesQuery.isLoading}
            />
          )}
          <SummaryCard
            label={isHi ? 'जुड़े किसान खाते' : 'Linked Farmers'}
            value={farmerCounts?.linked?.toLocaleString('en-IN')}
            sub={
              farmerCounts
                ? `${farmerCounts.offline.toLocaleString('en-IN')} offline profiles`
                : ''
            }
            icon={Link2}
            loading={farmersQuery.isLoading}
          />
          <SummaryCard
            label={isHi ? 'कतार में बुकिंग' : 'Bookings in Queue'}
            value={bookingCounts?.pending?.toLocaleString('en-IN')}
            sub={
              bookingCounts
                ? `${bookingCounts.scheduled} scheduled · ${bookingCounts.completed} completed`
                : ''
            }
            icon={CalendarClock}
            tone={bookingCounts?.pending > 0 ? 'amber' : 'brand'}
            loading={bookingsStatsQuery.isLoading}
          />
          <SummaryCard
            label={isHi ? 'कुल वसूली' : 'Collected Revenue'}
            value={billingSummary ? `₹${Number(billingSummary.totalCollected).toLocaleString('en-IN')}` : undefined}
            sub={billingSummary ? `Billed: ₹${Number(billingSummary.totalBilled).toLocaleString('en-IN')}` : ''}
            icon={Receipt}
            loading={billingStatsQuery.isLoading}
          />
          <SummaryCard
            label={isHi ? 'बकाया राशि' : 'Outstanding Dues'}
            value={billingSummary ? `₹${Number(billingSummary.totalDue).toLocaleString('en-IN')}` : undefined}
            sub={billingSummary ? `Deposits held: ₹${Number(billingSummary.depositsHeld).toLocaleString('en-IN')}` : ''}
            icon={Wallet}
            tone={Number(billingSummary?.totalDue) > 0 ? 'amber' : 'slate'}
            loading={billingStatsQuery.isLoading}
          />
          <SummaryCard
            label={isHi ? 'कुल उपकरण' : 'Fleet Units'}
            value={equipmentCounts?.total_active?.toLocaleString('en-IN')}
            sub={
              equipmentCounts
                ? `${equipmentCounts.in_service} in service · ${equipmentCounts.out_of_service} out`
                : ''
            }
            icon={Tractor}
            loading={equipmentStatsQuery.isLoading}
          />
        </div>
      )}

      {/* Owner / Manager Coverage Map + Analytics */}
      {isOwnerOrManager && (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Suspense
              fallback={
                <div className="flex h-[340px] items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface-card text-sm text-brand-900/60">
                  <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
                  Loading map...
                </div>
              }
            >
              {mapSummaryQuery.isLoading ? (
                <div className="flex h-[340px] items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface-card text-sm text-brand-900/60">
                  <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
                  Loading village coverage...
                </div>
              ) : (
                <CoverageMap
                  villages={mapSummaryQuery.data?.villages || []}
                  stats={mapStats}
                  showFieldPinsToggle={false}
                  heightClass="h-[340px]"
                />
              )}
            </Suspense>
          </div>

          <div className="space-y-4 lg:col-span-5">
            {/* Village-wise farmer distribution */}
            <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-brand-900">
                {isHi ? 'शीर्ष गांव (किसान संख्या)' : 'Top villages by farmers'}
              </h2>
              {topVillagesChart.length === 0 ? (
                <p className="py-8 text-center text-xs text-brand-900/60">No data yet.</p>
              ) : (
                <div className="mt-3 h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topVillagesChart} layout="vertical" margin={{ left: 0, right: 32 }}>
                      <XAxis type="number" hide domain={[0, 'dataMax + 5']} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={92}
                        tick={{ fontSize: 11, fill: '#172b21' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: '#f2f7f4' }}
                        contentStyle={{
                          borderRadius: '10px',
                          border: '1px solid #dce3dd',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="farmers" fill="#245943" radius={[0, 6, 6, 0]} barSize={16}>
                        <LabelList
                          dataKey="farmers"
                          position="right"
                          style={{ fontSize: 11, fontWeight: 600, fill: '#172b21' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Linked vs Offline distribution bar */}
            <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-brand-900">
                {isHi ? 'किसान खाता वितरण' : 'Farmer account distribution'}
              </h2>
              <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-brand-100">
                <div
                  className="h-full rounded-full bg-brand-600 transition-all"
                  style={{ width: `${linkedPct}%` }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between text-xs text-brand-900/75">
                <span>
                  {isHi ? 'जुड़े खाते:' : 'Linked:'}{' '}
                  <strong className="text-brand-900">{linkedCount.toLocaleString('en-IN')}</strong> ({linkedPct}%)
                </span>
                <span>
                  {isHi ? 'ऑफ़लाइन:' : 'Offline:'}{' '}
                  <strong className="text-brand-900">{offlineCount.toLocaleString('en-IN')}</strong>
                </span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Quick Actions for Desk Roles */}
      {isDeskRole && (
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
          <h2 className="mb-3 text-sm font-semibold text-brand-900">
            {isHi ? 'त्वरित कार्य' : 'Quick actions'}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/farmers/new"
              className="flex min-h-12 items-center gap-2.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
            >
              <Plus className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {isHi ? 'किसान जोड़ें' : 'Add Farmer'}
            </Link>
            <Link
              to="/villages"
              className="flex min-h-12 items-center gap-2.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
            >
              <MapPin className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {isHi ? 'गांव प्रबंधित करें' : 'Manage Villages'}
            </Link>
            <Link
              to="/farmers"
              className="flex min-h-12 items-center gap-2.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
            >
              <Users className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {isHi ? 'किसान सूची देखें' : 'View Farmers'}
            </Link>
            {canReadUsers && (
              <Link
                to="/settings/users"
                className="flex min-h-12 items-center gap-2.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
              >
                <ShieldCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'उपयोगकर्ता एवं पहुंच' : 'Users & Access'}
                {userCounts?.internal?.total != null ? (
                  <span className="ml-auto rounded-full bg-brand-50 px-2 py-0.5 text-xs text-brand-700">
                    {userCounts.internal.total}
                  </span>
                ) : null}
              </Link>
            )}
          </div>
        </section>
      )}

      {/* Operator Workspace */}
      {isOperatorOnly && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SummaryCard
            label={isHi ? 'सेवा गांव' : 'Service Villages'}
            value={villageCounts?.total}
            sub="Read-only village directory"
            icon={MapPin}
            loading={villagesQuery.isLoading}
          />
          <div className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
            <div className="flex items-center gap-2 text-sm font-semibold text-brand-900">
              <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
              <span>{isHi ? 'ऑपरेटर कार्य क्षेत्र' : 'Operator Workspace'}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-brand-900/70">
              View your assigned bookings, start field jobs, and record engine meter readings.
            </p>
            <div className="mt-3 flex gap-2">
              <Link to="/bookings" className="text-xs font-semibold text-brand-700 hover:underline">
                My Assignments
              </Link>
              <Link to="/jobs" className="text-xs font-semibold text-brand-700 hover:underline">
                Field Jobs
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Mechanic Workspace */}
      {isMechanicOnly && (
        <div className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
          <div className="flex items-center gap-2.5 text-brand-900">
            <Wrench className="h-5 w-5 text-brand-600" aria-hidden="true" />
            <h2 className="text-base font-semibold">
              {isHi ? 'मैकेनिक कार्य क्षेत्र' : 'Mechanic Workspace'}
            </h2>
          </div>
          <p className="mt-2 max-w-xl text-sm text-brand-900/70">
            Preventive service schedules, breakdown tickets, and spare-part logs will appear here
            when the Fleet &amp; Maintenance modules are rolled out.
          </p>
        </div>
      )}

      {/* Farmer Workspace */}
      {isFarmerOnly && (
        <div className="space-y-4">
          {myProfileQuery.isLoading || myFieldsQuery.isLoading ? (
            <div className="flex items-center gap-2 rounded-2xl border border-border-subtle bg-surface-card p-6 text-sm text-brand-900/65">
              <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
              Loading your farm summary...
            </div>
          ) : myProfileQuery.data?.linked ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <SummaryCard
                label={isHi ? 'आपका गांव' : 'Home Village'}
                value={myProfileQuery.data.farmer?.villageName || '—'}
                sub="Verified farm profile"
                icon={MapPin}
              />
              <SummaryCard
                label={isHi ? 'सहेजे गए खेत' : 'Saved Fields'}
                value={myFieldsQuery.data?.fields?.length ?? 0}
                sub="Active agricultural plots"
                icon={Sprout}
              />
              <SummaryCard
                label={isHi ? 'कुल क्षेत्र (एकड़)' : 'Total Area (Acres)'}
                value={(myFieldsQuery.data?.fields || [])
                  .reduce((sum, f) => sum + Number(f.areaAcres || 0), 0)
                  .toFixed(2)}
                sub="Converted canonical acreage"
                icon={CheckCircle2}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
              <p className="font-semibold">
                {isHi
                  ? 'आपका लॉगिन अभी किसी किसान रिकॉर्ड से जुड़ा नहीं है।'
                  : 'Your login is not yet linked to a verified farmer record.'}
              </p>
              <p className="mt-1 text-amber-900/80">
                Please contact Dharti staff to verify your details and link your farm plots.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
