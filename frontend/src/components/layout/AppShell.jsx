import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  CalendarClock,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Fuel,
  Globe,
  HardHat,
  HelpCircle,
  Home,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  PhoneCall,
  Receipt,
  Search,
  Sprout,
  Tractor,
  User,
  Users,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import { listNotificationsRequest } from '@/features/farmerPortal/farmerPortalApi';

function buildFarmerNavGroups({ isHi, unreadCount = 0 }) {
  return [
    {
      key: 'farmer-main',
      heading: isHi ? 'किसान पोर्टल' : 'FARMER MENU',
      items: [
        { to: '/workspace', label: isHi ? 'होम' : 'Home', icon: Home, end: true },
        { to: '/my-farm', label: isHi ? 'मेरा खेत' : 'My Farm', icon: Sprout, end: true },
        { to: '/book-service', label: isHi ? 'सेवा बुक करें' : 'Book a Service', icon: Tractor, end: false },
        { to: '/bookings', label: isHi ? 'मेरी बुकिंग' : 'My Bookings', icon: CalendarClock, end: false },
        { to: '/jobs', label: isHi ? 'कार्य पुष्टि' : 'Confirm Work', icon: ClipboardCheck, end: false },
        { to: '/tools', label: isHi ? 'उपकरण किराया' : 'Rent Tools', icon: Package, end: false },
      ],
    },
    {
      key: 'farmer-pay',
      heading: isHi ? 'बिल एवं सहायता' : 'PAYMENTS & HELP',
      items: [
        { to: '/billing', label: isHi ? 'बिल और भुगतान' : 'Bills & Payments', icon: Receipt, end: true },
        { to: '/billing/adjustments', label: isHi ? 'रिफंड और क्रेडिट' : 'Refunds & Credits', icon: IndianRupee, end: false },
        {
          to: '/notifications',
          label: isHi ? 'सूचनाएं' : 'Notifications',
          icon: Bell,
          end: false,
          badge: unreadCount > 0 ? unreadCount : null,
        },
        { to: '/support', label: isHi ? 'सहायता व संपर्क' : 'Help & Support', icon: HelpCircle, end: false },
        { to: '/profile', label: isHi ? 'मेरी प्रोफ़ाइल' : 'My Profile', icon: User, end: false },
      ],
    },
  ];
}

function buildNavGroups({ hasPermission, hasRole, isHi, unreadCount = 0 }) {
  const isDeskRole = hasRole('OWNER') || hasRole('MANAGER') || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDeskRole;

  if (isFarmerOnly) {
    return buildFarmerNavGroups({ isHi, unreadCount });
  }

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
  if (isDeskRole || hasRole('OPERATOR')) {
    operations.push({
      to: '/fuel',
      label: isHi ? 'डीजल एवं ईंधन' : 'Diesel & Fuel',
      icon: Fuel,
      end: false,
    });
  }
  if (isDeskRole || hasRole('OPERATOR') || hasRole('MECHANIC')) {
    operations.push({
      to: '/maintenance',
      label: isHi ? 'रखरखाव' : 'Maintenance',
      icon: Wrench,
      end: false,
    });
  }
  if (isDeskRole || isFarmerOnly) {
    operations.push({
      to: '/tools',
      label: isHi ? 'छोटे उपकरण किराया' : 'Tool Rentals',
      icon: Package,
      end: false,
    });
  }
  if (isDeskRole) {
    operations.push({
      to: '/subsidy',
      label: isHi ? 'सब्सिडी एवं फॉलो-अप' : 'Subsidy & Follow-ups',
      icon: PhoneCall,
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
    finance.push({
      to: '/billing/adjustments',
      label: isHi ? 'रिफंड एवं क्रेडिट नोट' : 'Refunds & Credits',
      icon: IndianRupee,
      end: false,
    });
  }
  if (hasRole('OWNER') || hasRole('MANAGER') || hasRole('OPERATOR')) {
    finance.push({
      to: '/wages',
      label: isHi ? 'ऑपरेटर मजदूरी' : 'Operator Wages',
      icon: HardHat,
      end: false,
    });
  }
  if (isDeskRole) {
    finance.push({
      to: '/reports',
      label: isHi ? 'रिपोर्ट एवं विश्लेषण' : 'Reports & Analytics',
      icon: BarChart3,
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

function getBreadcrumbLabel(pathname, isHi, isFarmerOnly = false) {
  if (pathname === '/workspace') return isFarmerOnly ? (isHi ? 'होम' : 'Home') : isHi ? 'ओवरव्यू' : 'Overview';
  if (pathname.startsWith('/book-service')) return isHi ? 'सेवा बुक करें' : 'Book a Service';
  if (pathname.startsWith('/notifications')) return isHi ? 'सूचनाएं' : 'Notifications';
  if (pathname.startsWith('/support')) return isHi ? 'सहायता व संपर्क' : 'Help & Support';
  if (pathname.startsWith('/profile')) return isHi ? 'मेरी प्रोफ़ाइल' : 'My Profile';
  if (pathname.startsWith('/villages')) return isHi ? 'गांव' : 'Villages';
  if (pathname.startsWith('/equipment')) return isHi ? 'उपकरण' : 'Equipment';
  if (pathname.startsWith('/services')) return isHi ? 'सेवाएं एवं दरें' : 'Services & Rates';
  if (pathname.startsWith('/operators')) return isHi ? 'ऑपरेटर' : 'Operators';
  if (pathname.startsWith('/bookings')) return isHi ? 'बुकिंग' : 'Bookings';
  if (pathname.startsWith('/jobs')) return isHi ? 'खेत कार्य' : 'Field Jobs';
  if (pathname.startsWith('/fuel')) return isHi ? 'डीजल एवं ईंधन' : 'Diesel & Fuel';
  if (pathname.startsWith('/maintenance')) return isHi ? 'रखरखाव' : 'Maintenance';
  if (pathname.startsWith('/tools')) return isHi ? 'छोटे उपकरण किराया' : 'Tool Rentals';
  if (pathname.startsWith('/wages')) return isHi ? 'ऑपरेटर मजदूरी' : 'Operator Wages';
  if (pathname.startsWith('/subsidy')) return isHi ? 'सब्सिडी एवं फॉलो-अप' : 'Subsidy & Follow-ups';
  if (pathname.startsWith('/reports')) return isHi ? 'रिपोर्ट एवं विश्लेषण' : 'Reports & Analytics';
  if (pathname.startsWith('/billing/adjustments')) return isHi ? 'रिफंड एवं क्रेडिट नोट' : 'Refunds & Credits';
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

  const isDeskRole = hasRole('OWNER') || hasRole('MANAGER') || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDeskRole;

  const notifQuery = useQuery({
    queryKey: ['notifications', { unreadOnly: true }],
    queryFn: ({ signal }) => listNotificationsRequest({ unreadOnly: true }, { signal }),
    enabled: isFarmerOnly,
    staleTime: 30_000,
  });
  const unreadCount = isFarmerOnly ? notifQuery.data?.unreadCount ?? 0 : 0;

  const [search, setSearch] = useState('');
  const menu = useRef(null);
  const closeMenu = () => {
    setSearch('');
    setMobileOpen(false);
  };
  useEffect(() => {
    if (!mobileOpen) return;
    const dialog = menu.current;
    const desktop = window.matchMedia('(min-width: 64rem)');
    const resize = () => { if (desktop.matches) closeMenu(); };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    desktop.addEventListener('change', resize);
    return () => {
      desktop.removeEventListener('change', resize);
      document.body.style.overflow = overflow;
      dialog.close();
    };
  }, [mobileOpen]);

  const options = { hasPermission, hasRole, isHi, unreadCount };
  const groups = buildNavGroups(options);
  const query = search.trim().toLowerCase();
  const aliases = query && new Map(buildNavGroups({ ...options, isHi: !isHi })
    .flatMap(group => group.items.map(item => [item.to, item.label])));
  const navGroups = !query ? groups : groups.map(group => ({
    ...group,
    items: group.items.filter(item =>
      [item.label, aliases.get(item.to), group.heading].some(value => value?.toLowerCase().includes(query))
    ),
  })).filter(group => group.items.length);
  const currentCrumb = getBreadcrumbLabel(location.pathname, isHi, isFarmerOnly);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true, state: null });
    } finally {
      setLoggingOut(false);
    }
  }

  const renderSidebar = (isMobile = false) => {
    const isNarrow = !isMobile && collapsed;
    return (
      <div className="flex h-full flex-col bg-[#163526] text-white">
        <div
          className={`flex h-14 shrink-0 items-center border-b border-white/10 ${
            isNarrow ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <Link
            to="/"
            onClick={closeMenu}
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
              onClick={closeMenu}
              aria-label="Close menu"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {!isNarrow && (
          <div className="mx-3 mt-3 flex shrink-0 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 focus-within:border-emerald-300">
            <Search className="size-4 shrink-0 text-emerald-200" aria-hidden="true" />
            <input
              type="search"
              aria-label={isHi ? 'मेन्यू खोजें' : 'Search menu'}
              placeholder={isHi ? 'मेन्यू खोजें' : 'Search menu'}
              value={search}
              onChange={event => setSearch(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape' && search) {
                  event.preventDefault();
                  setSearch('');
                }
                if (event.key === 'Enter' && query && navGroups.length && !event.nativeEvent.isComposing) {
                  navigate(navGroups[0].items[0].to);
                  closeMenu();
                }
              }}
              className="h-10 min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-white/70 lg:text-sm [color-scheme:dark]"
            />
          </div>
        )}
        <nav aria-label="Main navigation" className="sidebar-scroll flex-1 space-y-3 overflow-y-auto px-2 py-3">
          {!navGroups.length && <p role="status" className="px-3 text-sm text-white/80">
            {isHi ? 'कोई विकल्प नहीं मिला' : 'No matching pages'}
          </p>}
          {navGroups.map((group) => (
            <div key={group.key}>
              {!isNarrow && (
                <p className="mb-1 px-2.5 text-[11px] font-semibold tracking-wider text-brand-200/85">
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
                      onClick={closeMenu}
                      className={({ isActive }) =>
                        `relative flex min-h-11 items-center rounded-lg px-2.5 text-sm transition lg:min-h-9 ${
                          isNarrow ? 'justify-center' : 'gap-2.5'
                        } ${
                          isActive
                            ? 'bg-white/12 font-semibold text-white'
                            : 'font-medium text-white/70 hover:bg-white/6 hover:text-white'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && !isNarrow && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-emerald-300"
                            />
                          )}
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {!isNarrow && <span className="truncate">{item.label}</span>}
                          {!isNarrow && item.badge ? (
                            <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-brand-900">
                              {item.badge}
                            </span>
                          ) : null}
                        </>
                      )}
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
              onClick={() => { setSearch(''); setCollapsed(prev => !prev); }}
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
        <dialog
          ref={menu}
          aria-label={isHi ? 'मुख्य मेन्यू' : 'Main menu'}
          onCancel={closeMenu}
          onClick={event => { if (event.target === event.currentTarget) closeMenu(); }}
          className="fixed inset-0 m-0 h-dvh max-h-none w-72 max-w-[85vw] border-0 p-0 shadow-2xl backdrop:bg-brand-900/50"
        >
          {renderSidebar(true)}
        </dialog>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex h-13 items-center justify-between gap-4 border-b border-border-subtle bg-white/95 px-4 backdrop-blur sm:px-6 lg:pr-7">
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

          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-[12.5px] font-semibold text-brand-900">{user?.fullName}</p>
              <p className="text-[11px] text-brand-900/50 tabular-nums">{user?.phone}</p>
            </div>
            <span className="hidden h-5 w-px bg-border-subtle sm:block" aria-hidden="true" />
            {(user?.roles || []).map((role) => (
              <span
                key={role}
                className="inline-flex items-center whitespace-nowrap rounded bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold tracking-wide text-brand-800"
              >
                {role}
              </span>
            ))}
          </div>
        </header>

        <main className={`mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 lg:px-7 ${isFarmerOnly ? 'pb-24 lg:pb-6' : ''}`}>
          <Outlet />
        </main>

        {isFarmerOnly && (
          <nav
            aria-label={isHi ? 'त्वरित मोबाइल नेविगेशन' : 'Quick mobile navigation'}
            className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border-subtle bg-white/95 backdrop-blur lg:hidden"
          >
            {[
              { to: '/workspace', icon: Home, en: 'Home', hi: 'होम', end: true },
              { to: '/book-service', icon: Tractor, en: 'Book', hi: 'बुक', end: false },
              { to: '/bookings', icon: CalendarClock, en: 'Bookings', hi: 'बुकिंग', end: false },
              { to: '/jobs', icon: ClipboardCheck, en: 'Confirm', hi: 'पुष्टि', end: false },
              { to: '/billing', icon: Receipt, en: 'Bills', hi: 'बिल', end: true },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <NavLink
                  key={tab.to}
                  to={tab.to}
                  end={tab.end}
                  className={({ isActive }) =>
                    `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition ${
                      isActive ? 'text-brand-700' : 'text-brand-900/55'
                    }`
                  }
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <span>{isHi ? tab.hi : tab.en}</span>
                </NavLink>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
