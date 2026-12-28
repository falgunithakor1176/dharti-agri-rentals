import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  MapPin,
  Package,
  Plus,
  Receipt,
  Sprout,
  Tractor,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import SummaryCard from '@/components/ui/SummaryCard';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { formatDateTimeIST } from '@/lib/dateTime';
import { getFarmerDashboardRequest } from './farmerPortalApi';
import { FarmerServiceCard } from './components/FarmerWidgets';

const BOOKING_STATUS_TONE = {
  PENDING: { tone: 'amber', en: 'Waiting for schedule', hi: 'शेड्यूल की प्रतीक्षा' },
  SCHEDULED: { tone: 'blue', en: 'Scheduled', hi: 'शेड्यूल हो गया' },
  IN_PROGRESS: { tone: 'green', en: 'Work in progress', hi: 'कार्य जारी है' },
  COMPLETED: { tone: 'green', en: 'Completed', hi: 'पूर्ण' },
  CANCELLED: { tone: 'slate', en: 'Cancelled', hi: 'रद्द' },
};

export default function FarmerDashboard() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';

  const dashQuery = useQuery({
    queryKey: ['farmer-portal', 'dashboard'],
    queryFn: ({ signal }) => getFarmerDashboardRequest({ signal }),
  });

  if (dashQuery.isLoading) {
    return (
      <div className="space-y-5">
        <div className="h-32 animate-pulse rounded-3xl bg-brand-900/10" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-surface-muted" />
          ))}
        </div>
        <div className="h-56 animate-pulse rounded-2xl bg-surface-muted" />
      </div>
    );
  }

  if (dashQuery.isError) {
    return (
      <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
        <div>
          <p className="font-semibold">
            {isHi ? 'आपका डैशबोर्ड लोड नहीं हो सका' : 'Could not load your farmer dashboard'}
          </p>
          <p className="mt-1 text-xs text-red-800">{dashQuery.error?.message}</p>
          <button
            type="button"
            onClick={() => dashQuery.refetch()}
            className="mt-3 inline-flex min-h-10 items-center rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700"
          >
            {isHi ? 'पुनः प्रयास करें' : 'Try again'}
          </button>
        </div>
      </div>
    );
  }

  const data = dashQuery.data;
  const farmer = data?.farmer;
  const summary = data?.summary || {};
  const services = (data?.availableServices || []).slice(0, 6);
  const upcoming = data?.upcomingServices || [];
  const actions = data?.actionRequired || [];
  const recent = data?.recentActivity || [];

  return (
    <div className="space-y-6">
      {/* Welcome Hero */}
      <section className="overflow-hidden rounded-2xl bg-brand-900 px-5 py-5 text-white sm:px-6 sm:py-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-300/90">
              {isHi ? 'धर्ती किसान पोर्टल' : 'Dharti Farmer Portal'}
            </p>
            <h1 className="mt-0.5 text-[22px] font-semibold tracking-[-0.02em] sm:text-2xl">
              {isHi
                ? `नमस्ते, ${farmer?.fullName || user?.fullName}`
                : `Welcome, ${farmer?.fullName || user?.fullName}`}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-brand-100/90">
              <MapPin className="h-4 w-4 shrink-0 text-brand-200" aria-hidden="true" />
              <span>
                {farmer?.villageName ||
                  user?.villageName ||
                  (isHi ? 'खेत प्रोफ़ाइल जुड़ना शेष' : 'Farm profile pending verification')}
              </span>
              {data?.unreadNotifications > 0 && (
                <Link
                  to="/notifications"
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-white/25"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                  {data.unreadNotifications} {isHi ? 'नई सूचना' : 'new'}
                </Link>
              )}
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Link
              to="/book-service"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-brand-900 shadow-sm transition hover:bg-brand-50"
            >
              <Plus className="h-4 w-4 text-brand-700" aria-hidden="true" />
              {isHi ? 'सेवा बुक करें' : 'Book a Service'}
            </Link>
            <Link
              to="/my-farm"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/20"
            >
              <Sprout className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'मेरा खेत' : 'My Farm'}
            </Link>
          </div>
        </div>
      </section>

      {/* Unlinked Account Alert */}
      {!data?.linked && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
            <div>
              <h2 className="font-semibold">
                {isHi
                  ? 'आपका खाता अभी किसी किसान रिकॉर्ड से नहीं जुड़ा है'
                  : 'Your login is not linked to a farm profile yet'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-amber-900/85">
                {isHi
                  ? 'सुरक्षा कारणों से निजी खेत रिकॉर्ड केवल मोबाइल नंबर से स्वतः नहीं जोड़े जाते। अपने खेत जोड़ने और बुकिंग शुरू करने के लिए धर्ती स्टाफ से संपर्क करें।'
                  : 'For your privacy, farm records are never linked automatically by phone number alone. Visit Help & Support or contact Dharti staff to verify and link your plots.'}
              </p>
              <Link
                to="/support"
                className="mt-3 inline-flex min-h-9 items-center gap-1 rounded-lg bg-amber-600 px-3.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {isHi ? 'सहायता देखें' : 'Contact Support'}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Key Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label={isHi ? 'कुल कृषि भूमि' : 'Total Farm Land'}
          value={`${Number(summary.totalAcres || 0).toFixed(2)} ac`}
          sub={`${summary.totalFields || 0} ${isHi ? 'सक्रिय खेत' : 'active fields'}`}
          icon={Sprout}
        />
        <SummaryCard
          label={isHi ? 'सक्रिय बुकिंग' : 'Active Bookings'}
          value={summary.activeBookings ?? 0}
          sub={
            summary.activeToolRentals > 0
              ? `${summary.activeToolRentals} ${isHi ? 'टूल किराया' : 'tool rentals'}`
              : isHi
                ? 'प्रतीक्षा / शेड्यूल / जारी'
                : 'Pending, scheduled & active'
          }
          icon={CalendarClock}
        />
        <SummaryCard
          label={isHi ? 'पूर्ण कार्य' : 'Completed Work'}
          value={summary.completedJobs ?? 0}
          sub={
            summary.pendingConfirmations > 0
              ? `${summary.pendingConfirmations} ${isHi ? 'पुष्टि बाकी' : 'awaiting confirm'}`
              : isHi
                ? 'कोई पुष्टि लंबित नहीं'
                : 'All confirmed'
          }
          icon={CheckCircle2}
        />
        <SummaryCard
          label={isHi ? 'बकाया भुगतान' : 'Balance Due'}
          value={`₹${Number(summary.outstandingDue || 0).toLocaleString('en-IN')}`}
          sub={
            Number(summary.outstandingDue || 0) > 0
              ? isHi
                ? 'कृपया बिल देखें'
                : 'View bills to settle'
              : isHi
                ? 'कोई बकाया नहीं'
                : 'All bills clear'
          }
          icon={Wallet}
          tone={Number(summary.outstandingDue || 0) > 0 ? 'amber' : 'brand'}
        />
      </div>

      {/* Action Required */}
      {actions.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-amber-950">
              {isHi ? 'आपका ध्यान आवश्यक है' : 'Action Required'} ({actions.length})
            </h2>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {actions.map((item) => (
              <Link
                key={item.id}
                to={item.linkPath}
                className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm transition hover:border-brand-400"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-brand-900">
                    {isHi ? item.titleHi : item.titleEn}
                  </p>
                  <p className="truncate text-xs text-brand-900/60">
                    {isHi ? item.subHi : item.subEn}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Quick Actions */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { to: '/book-service', icon: Tractor, labelEn: 'Book Service', labelHi: 'सेवा बुक करें' },
          { to: '/my-farm', icon: Sprout, labelEn: 'My Farm', labelHi: 'मेरा खेत' },
          { to: '/bookings', icon: CalendarClock, labelEn: 'My Bookings', labelHi: 'मेरी बुकिंग' },
          { to: '/jobs', icon: ClipboardCheck, labelEn: 'Confirm Work', labelHi: 'कार्य पुष्टि' },
          { to: '/billing', icon: Receipt, labelEn: 'Bills & Pay', labelHi: 'बिल व भुगतान' },
          { to: '/tools', icon: Package, labelEn: 'Rent Tools', labelHi: 'उपकरण किराया' },
        ].map((q) => {
          const Icon = q.icon;
          return (
            <Link
              key={q.to}
              to={q.to}
              className="flex min-h-14 items-center gap-2.5 rounded-xl border border-border-subtle bg-white px-3.5 py-2.5 text-[12.5px] font-medium text-brand-900 transition hover:border-brand-300 hover:bg-brand-50/70"
            >
              <Icon className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span className="truncate">{isHi ? q.labelHi : q.labelEn}</span>
            </Link>
          );
        })}
      </section>

      {/* Upcoming Services & Recent Activity */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="overflow-hidden rounded-xl border border-border-subtle bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
            <h2 className="text-[14px] font-semibold text-brand-900">
              {isHi ? 'आगामी एवं सक्रिय सेवाएं' : 'Upcoming Services'}
            </h2>
            <Link to="/bookings" className="text-xs font-semibold text-brand-700 hover:underline">
              {isHi ? 'सभी देखें' : 'View all'}
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title={isHi ? 'कोई आगामी सेवा नहीं है' : 'No upcoming services yet'}
              description={
                isHi
                  ? 'अपने खेत के लिए ट्रैक्टर, रोटावेटर या हार्वेस्टर बुक करें।'
                  : 'Book a tractor, rotavator, seed drill, or harvester for your field.'
              }
              action={
                <Link
                  to="/book-service"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {isHi ? 'सेवा बुक करें' : 'Book a Service'}
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-border-subtle">
              {upcoming.map((u) => {
                const st = BOOKING_STATUS_TONE[u.status] || { tone: 'slate', en: u.status, hi: u.status };
                return (
                  <div key={u.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-brand-900">{u.serviceName}</p>
                        <StatusBadge tone={st.tone}>{isHi ? st.hi : st.en}</StatusBadge>
                      </div>
                      <p className="mt-1 text-xs text-brand-900/65">
                        <span className="font-mono">{u.bookingNo}</span>
                        {u.fieldName ? ` · ${u.fieldName}` : ''} · ₹{Number(u.rateSnapshot).toLocaleString('en-IN')}/{u.billingUnit}
                      </p>
                      <p className="mt-1 text-xs text-brand-900/75">
                        {u.startAt
                          ? `${isHi ? 'तय समय:' : 'Scheduled:'} ${formatDateTimeIST(u.startAt)}`
                          : u.preferredDate
                            ? `${isHi ? 'पसंदीदा तिथि (अस्थायी):' : 'Preferred date (unconfirmed):'} ${new Date(u.preferredDate).toLocaleDateString(isHi ? 'hi-IN' : 'en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}`
                            : isHi
                              ? 'शेड्यूल की प्रतीक्षा'
                              : 'Waiting for schedule'}
                      </p>
                      {(u.equipmentLabel || u.operatorName) && (
                        <p className="mt-0.5 text-[11px] text-brand-900/60">
                          {u.equipmentLabel || ''}
                          {u.equipmentLabel && u.operatorName ? ' · ' : ''}
                          {u.operatorName ? `${isHi ? 'ऑपरेटर:' : 'Operator:'} ${u.operatorName}` : ''}
                        </p>
                      )}
                    </div>
                    <Link
                      to="/bookings"
                      className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1 rounded-xl border border-border-subtle bg-white px-3.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                    >
                      {isHi ? 'विवरण' : 'Details'}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-xl border border-border-subtle bg-white lg:col-span-5">
          <div className="border-b border-border-subtle px-5 py-3.5">
            <h2 className="text-[14px] font-semibold text-brand-900">
              {isHi ? 'हाल की गतिविधि' : 'Recent Activity'}
            </h2>
          </div>
          {recent.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title={isHi ? 'अभी कोई गतिविधि नहीं है' : 'No recent activity yet'}
              description={
                isHi
                  ? 'आपकी बुकिंग, कार्य, बिल और भुगतान यहां दिखेंगे।'
                  : 'Your bookings, completed work, invoices, and payments will appear here.'
              }
            />
          ) : (
            <div className="divide-y divide-border-subtle">
              {recent.map((r) => (
                <Link
                  key={r.id}
                  to={r.linkPath}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-sm transition hover:bg-surface-muted/60"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-brand-900">
                      {isHi ? r.labelHi : r.labelEn}
                    </p>
                    <p className="text-[11px] text-brand-900/55">{formatDateTimeIST(r.at)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    {r.amount ? (
                      <p className="text-xs font-semibold text-brand-700">
                        ₹{Number(r.amount).toLocaleString('en-IN')}
                      </p>
                    ) : null}
                    <p className="text-[10px] font-medium uppercase text-brand-900/55">{r.status}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Available Agricultural Services */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-brand-900">
              {isHi ? 'उपलब्ध कृषि सेवाएं' : 'Available Agricultural Services'}
            </h2>
            <p className="text-xs text-brand-900/60">
              {isHi ? 'वर्तमान निर्धारित किराया दरें (0% GST)' : 'Live configured rental rates (0% GST)'}
            </p>
          </div>
          <Link to="/book-service" className="text-xs font-semibold text-brand-700 hover:underline">
            {isHi ? 'सभी देखें' : 'See catalogue'}
          </Link>
        </div>

        {services.length === 0 ? (
          <div className="rounded-2xl border border-border-subtle bg-white p-6 text-sm text-brand-900/65">
            {isHi ? 'अभी कोई सेवा बुकिंग के लिए कॉन्फ़िगर नहीं है।' : 'No services are currently configured for booking.'}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((svc) => (
              <FarmerServiceCard
                key={svc.id}
                service={svc}
                isHi={isHi}
                actionHref={`/book-service?serviceId=${svc.id}`}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
