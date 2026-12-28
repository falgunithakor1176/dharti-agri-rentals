import { lazy, Suspense, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowUpRight,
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
import NoticeBanner from '@/components/ui/NoticeBanner';
import FarmerDashboard from '@/features/farmerPortal/FarmerDashboard';

const CoverageMap = lazy(() => import('@/features/masterData/components/CoverageMap'));

export default function HomePage() {
  const { user, hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const location = useLocation();
  const [notice, setNotice] = useState(location.state?.notice || null);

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
    enabled: isDeskRole,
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
    .map((v) => ({ id: v.id, name: v.name, farmers: v.farmerCount }));
  const maxVillageCount = topVillagesChart.length > 0 ? Math.max(...topVillagesChart.map((v) => v.farmers)) : 1;

  const hasError =
    (canReadUsers && usersQuery.isError) ||
    (isDeskRole && (farmersQuery.isError || villagesQuery.isError || bookingsStatsQuery.isError || billingStatsQuery.isError)) ||
    (isOwnerOrManager && mapSummaryQuery.isError);

  if (isFarmerOnly) {
    return <FarmerDashboard />;
  }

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

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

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

          <div className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-white lg:col-span-5">
            {/* Top villages ranked list */}
            <section className="flex-1 p-5">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-[13.5px] font-semibold text-brand-900">
                    {isHi ? 'शीर्ष गांव' : 'Top villages'}
                  </h2>
                  <p className="text-[11.5px] text-brand-900/55">
                    {isHi ? 'किसान संख्या के अनुसार' : 'By registered farmers'}
                  </p>
                </div>
                <Link
                  to="/villages"
                  className="inline-flex items-center gap-0.5 text-[11.5px] font-medium text-brand-700 hover:underline"
                >
                  {isHi ? 'सभी देखें' : 'All villages'}
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </Link>
              </div>

              {topVillagesChart.length === 0 ? (
                <p className="py-10 text-center text-xs text-brand-900/55">No village data yet.</p>
              ) : (
                <div className="mt-3.5 space-y-2">
                  {topVillagesChart.map((v, idx) => {
                    const widthPct = Math.max(8, Math.round((v.farmers / maxVillageCount) * 100));
                    return (
                      <Link
                        key={v.id || v.name}
                        to={`/farmers?search=${encodeURIComponent(v.name)}`}
                        className="group grid grid-cols-[20px_96px_1fr_32px] items-center gap-2.5 rounded-md px-1.5 py-1 transition hover:bg-surface-muted/70"
                      >
                        <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="truncate text-[12.5px] font-medium text-brand-900 group-hover:text-brand-700">
                          {v.name}
                        </span>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all ${
                              idx === 0 ? 'bg-brand-700' : 'bg-brand-600/75'
                            }`}
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="text-right text-[12.5px] font-semibold text-brand-900 tabular-nums">
                          {v.farmers}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Hairline divider + Portal adoption */}
            <section className="border-t border-border-subtle bg-slate-50/60 px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[12.5px] font-semibold text-brand-900">
                  {isHi ? 'खाता पहुंच (लिंक बनाम ऑफ़लाइन)' : 'Account access'}
                </h2>
                <Link
                  to="/farmers"
                  className="text-[11.5px] font-medium text-brand-700 hover:underline"
                >
                  {isHi ? 'प्रबंधित करें' : 'Manage'}
                </Link>
              </div>

              <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className="h-full bg-brand-700 transition-all"
                  style={{ width: `${Math.max(linkedPct, linkedCount > 0 ? 2 : 0)}%` }}
                />
              </div>

              <div className="mt-3 grid grid-cols-2 divide-x divide-border-subtle">
                <div className="pr-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-brand-900/60">
                    <span className="h-2 w-2 rounded-full bg-brand-700" aria-hidden="true" />
                    {isHi ? 'पोर्टल से जुड़े' : 'Portal-linked'}
                  </div>
                  <p className="mt-0.5 text-sm font-semibold text-brand-900 tabular-nums">
                    {linkedCount.toLocaleString('en-IN')}{' '}
                    <span className="text-[11px] font-normal text-brand-900/50">({linkedPct}%)</span>
                  </p>
                </div>
                <div className="pl-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-brand-900/60">
                    <span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden="true" />
                    {isHi ? 'ऑफ़लाइन (डेस्क)' : 'Desk-managed'}
                  </div>
                  <p className="mt-0.5 text-sm font-semibold text-brand-900 tabular-nums">
                    {offlineCount.toLocaleString('en-IN')}{' '}
                    <span className="text-[11px] font-normal text-brand-900/50">
                      ({totalFarmers > 0 ? 100 - linkedPct : 0}%)
                    </span>
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Quick Actions for Desk Roles */}
      {isDeskRole && (
        <section className="rounded-xl border border-border-subtle bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11.5px] font-medium text-brand-900/55">
              {isHi ? 'त्वरित कार्य' : 'Quick actions'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/farmers/new"
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-[12.5px] font-medium text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
              >
                <Plus className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {isHi ? 'किसान जोड़ें' : 'Add Farmer'}
              </Link>
              <Link
                to="/villages"
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-[12.5px] font-medium text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
              >
                <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {isHi ? 'गांव प्रबंधित करें' : 'Villages'}
              </Link>
              <Link
                to="/bookings"
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-[12.5px] font-medium text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
              >
                <CalendarClock className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {isHi ? 'बुकिंग कतार' : 'Bookings Queue'}
              </Link>
              {canReadUsers && (
                <Link
                  to="/settings/users"
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-[12.5px] font-medium text-brand-900 transition hover:border-brand-300 hover:bg-brand-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                  {isHi ? 'उपयोगकर्ता' : 'Users & Access'}
                  {userCounts?.internal?.total != null ? (
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10.5px] font-semibold text-brand-700 tabular-nums">
                      {userCounts.internal.total}
                    </span>
                  ) : null}
                </Link>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Operator Workspace */}
      {isOperatorOnly && (
        <div className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-brand-900">
            <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
            <span>{isHi ? 'ऑपरेटर कार्य क्षेत्र' : 'Operator Workspace'}</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-brand-900/70">
            View your assigned bookings, start field jobs, and record engine meter readings.
          </p>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link to="/bookings" className="inline-flex min-h-10 items-center rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700">
              My Assignments
            </Link>
            <Link to="/jobs" className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-xs font-semibold text-brand-900 hover:bg-surface-muted">
              Field Jobs
            </Link>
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
