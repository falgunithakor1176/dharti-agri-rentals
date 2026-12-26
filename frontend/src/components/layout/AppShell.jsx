import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Globe,
  HardHat,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Receipt,
  Sprout,
  Tractor,
  Users,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';

function buildNavGroups({ hasPermission, hasRole, isHi }) {
  const isDeskRole = hasRole('OWNER') || hasRole('MANAGER') || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDeskRole;

  const general = [
    {
      to: '/workspace',
      label: isHi ? 'वर्कस्पेस' : 'Workspace',
      icon: LayoutDashboard,
      end: true,
    },
  ];
  if (isFarmerOnly) {
    general.push({
      to: '/my-farm',
      label: isHi ? 'मेरा खेत' : 'My Farm',
      icon: Sprout,
      end: true,
    });
  }

  const masterData = [];
  if (isDeskRole) {
    masterData.push({
      to: '/villages',
      label: isHi ? 'गांव' : 'Villages',
      icon: MapPin,
      end: false,
    });
  }
  if (isDeskRole) {
    masterData.push({
      to: '/farmers',
      label: isHi ? 'किसान' : 'Farmers',
      icon: Users,
      end: false,
    });
  }
  if (isDeskRole || hasRole('MECHANIC')) {
    masterData.push({
      to: '/equipment',
      label: isHi ? 'उपकरण' : 'Equipment',
      icon: Tractor,
      end: false,
    });
  }
  if (isDeskRole || isFarmerOnly) {
    masterData.push({
      to: '/services',
      label: isHi ? 'सेवाएं एवं दरें' : 'Services & Rates',
      icon: IndianRupee,
      end: false,
    });
  }
  if (isDeskRole) {
    masterData.push({
      to: '/operators',
      label: isHi ? 'ऑपरेटर' : 'Operators',
      icon: HardHat,
      end: false,
    });
  }

  const operations = [];
  if (isDeskRole || isFarmerOnly || hasRole('OPERATOR')) {
    operations.push({
      to: '/bookings',
      label: isFarmerOnly ? (isHi ? 'मेरी बुकिंग' : 'My Bookings') : isHi ? 'बुकिंग एवं शेड्यूल' : 'Bookings',
      icon: CalendarClock,
      end: false,
    });
  }
  if (isDeskRole || hasRole('OPERATOR') || isFarmerOnly) {
    operations.push({
      to: '/jobs',
      label: isFarmerOnly
        ? isHi
          ? 'कार्य पुष्टि एवं बिल'
          : 'Work Confirmation'
        : isHi
          ? 'खेत कार्य'
          : 'Field Jobs',
      icon: ClipboardCheck,
      end: false,
    });
  }

  const finance = [];
  if (isDeskRole || isFarmerOnly) {
    finance.push({
      to: '/billing',
      label: isFarmerOnly
        ? isHi
          ? 'मेरे बिल एवं रसीदें'
          : 'My Bills & Receipts'
        : isHi
          ? 'बिलिंग एवं भुगतान'
          : 'Billing & Payments',
      icon: Receipt,
      end: false,
    });
  }

  const system = [];
  if (hasPermission('users:read')) {
    system.push({
      to: '/settings/users',
      label: isHi ? 'उपयोगकर्ता एवं पहुंच' : 'Users & Access',
      icon: ShieldCheck,
      end: false,
    });
  }

  return [
    { key: 'general', heading: isHi ? 'सामान्य' : 'GENERAL', items: general },
    ...(masterData.length > 0
      ? [{ key: 'master', heading: isHi ? 'मास्टर डेटा' : 'MASTER DATA', items: masterData }]
      : []),
    ...(operations.length > 0
      ? [{ key: 'ops', heading: isHi ? 'संचालन' : 'OPERATIONS', items: operations }]
      : []),
    ...(finance.length > 0
      ? [{ key: 'finance', heading: isHi ? 'वित्त' : 'FINANCE', items: finance }]
      : []),
    ...(system.length > 0
      ? [{ key: 'system', heading: isHi ? 'सिस्टम' : 'SYSTEM', items: system }]
      : []),
  ];
}

function getBreadcrumbLabel(pathname, isHi) {
  if (pathname === '/workspace') return isHi ? 'ओवरव्यू' : 'Overview';
  if (pathname.startsWith('/villages')) return isHi ? 'गांव' : 'Villages';
  if (pathname.startsWith('/equipment')) return isHi ? 'उपकरण' : 'Equipment';
  if (pathname.startsWith('/services')) return isHi ? 'सेवाएं एवं दरें' : 'Services & Rates';
  if (pathname.startsWith('/operators')) return isHi ? 'ऑपरेटर' : 'Operators';
  if (pathname.startsWith('/bookings')) return isHi ? 'बुकिंग' : 'Bookings';
  if (pathname.startsWith('/jobs')) return isHi ? 'खेत कार्य' : 'Field Jobs';
  if (pathname.startsWith('/billing/invoices/')) return isHi ? 'बिल दस्तावेज़' : 'Invoice Document';
  if (pathname.startsWith('/billing/payments/')) return isHi ? 'भुगतान रसीद' : 'Payment Receipt';
  if (pathname.startsWith('/billing')) return isHi ? 'बिलिंग एवं भुगतान' : 'Billing & Payments';
  if (pathname === '/farmers/new') return isHi ? 'नया किसान' : 'New Farmer';
  if (pathname.startsWith('/farmers/')) return isHi ? 'किसान विवरण' : 'Farmer Details';
  if (pathname.startsWith('/farmers')) return isHi ? 'किसान' : 'Farmers';
  if (pathname.startsWith('/my-farm')) return isHi ? 'मेरा खेत' : 'My Farm';
  if (pathname.startsWith('/settings/users/new')) return isHi ? 'नया कर्मचारी' : 'New Employee';
  if (pathname.startsWith('/settings/users')) return isHi ? 'उपयोगकर्ता एवं पहुंच' : 'Users & Access';
  return isHi ? 'वर्कस्पेस' : 'Workspace';
}

export default function AppShell() {
  const { user, logout, hasPermission, hasRole } = useAuth();
  const { lang, setLang } = useLanguage();
  const isHi = lang === 'hi';
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const navGroups = buildNavGroups({ hasPermission, hasRole, isHi });
  const currentCrumb = getBreadcrumbLabel(location.pathname, isHi);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }

  const renderSidebar = (isMobile = false) => {
    const isNarrow = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col bg-brand-900 text-white">
        <div
          className={`flex h-14 shrink-0 items-center border-b border-white/10 ${
            isNarrow ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex min-w-0 items-center gap-2.5"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white ring-1 ring-white/15">
              <Tractor className="h-5 w-5" aria-hidden="true" />
            </div>
            {!isNarrow && (
              <div className="min-w-0 leading-tight">
                <p className="truncate text-sm font-semibold text-white">Dharti</p>
                <p className="truncate text-[11px] text-brand-200">Agri Rentals</p>
              </div>
            )}
          </Link>
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav aria-label="Main navigation" className="sidebar-scroll flex-1 space-y-2.5 overflow-y-auto px-2.5 py-2.5">
          {navGroups.map((group) => (
            <div key={group.key}>
              {!isNarrow && (
                <p className="mb-0.5 px-3 text-[10px] font-semibold tracking-wider text-brand-200/70">
                  {group.heading}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={isNarrow ? item.label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        `flex h-8.5 items-center rounded-lg px-3 text-[13px] font-medium transition ${
                          isNarrow ? 'justify-center' : 'gap-2.5'
                        } ${
                          isActive
                            ? 'bg-brand-600 text-white shadow-sm ring-1 ring-white/15'
                            : 'text-white/80 hover:bg-white/10 hover:text-white'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!isNarrow && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 space-y-0.5 border-t border-white/10 p-2.5">
          {!isMobile && (
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`flex h-8 w-full items-center rounded-lg px-3 text-xs font-medium text-white/70 hover:bg-white/10 hover:text-white ${
                isNarrow ? 'justify-center' : 'gap-2.5'
              }`}
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <>
                  <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isHi ? 'छोटा करें' : 'Collapse'}</span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
            title={isNarrow ? (lang === 'en' ? 'हिन्दी' : 'English') : undefined}
            className={`flex h-8 w-full items-center rounded-lg px-3 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white ${
              isNarrow ? 'justify-center' : 'gap-2.5'
            }`}
          >
            <Globe className="h-4 w-4 shrink-0 text-brand-200" aria-hidden="true" />
            {!isNarrow && <span>{lang === 'en' ? 'English / हिन्दी' : 'हिन्दी / English'}</span>}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title={isNarrow ? (isHi ? 'साइन आउट' : 'Sign out') : undefined}
            className={`flex h-9 w-full items-center rounded-lg px-3 text-[13px] font-medium text-white/85 transition hover:bg-red-500/20 hover:text-red-100 disabled:opacity-60 ${
              isNarrow ? 'justify-center' : 'gap-2.5'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isNarrow && <span>{loggingOut ? (isHi ? 'साइन आउट...' : 'Signing out...') : isHi ? 'साइन आउट' : 'Sign out'}</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen overflow-x-clip bg-surface-canvas">
      <aside
        className={`no-print hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[72px]' : 'w-[250px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-brand-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] shadow-2xl">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-border-subtle bg-surface-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle text-brand-900 hover:bg-surface-muted lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-xs text-brand-900/60 sm:text-sm">
              <Link to="/workspace" className="hidden shrink-0 hover:text-brand-700 sm:inline">
                {isHi ? 'वर्कस्पेस' : 'Workspace'}
              </Link>
              <span className="hidden text-slate-300 sm:inline">/</span>
              <span className="truncate font-semibold text-brand-900">{currentCrumb}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-xs font-semibold text-brand-900">{user?.fullName}</p>
              <p className="text-[11px] text-brand-900/55">{user?.phone}</p>
            </div>
            {(user?.roles || []).map((role) => (
              <span
                key={role}
                className="inline-flex items-center whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-200"
              >
                {role}
              </span>
            ))}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
