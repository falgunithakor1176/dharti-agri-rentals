import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Globe, Home, LogOut, Menu, Tractor, UserPlus, Users, X } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';

const NAV_ITEMS = [
  { to: '/workspace', label: 'Workspace', icon: Home, end: true, permission: null },
  { to: '/settings/users', label: 'Users & Access', icon: Users, end: true, permission: 'users:read' },
  {
    to: '/settings/users/new',
    label: 'New Employee',
    icon: UserPlus,
    end: true,
    permission: 'users:manage',
  },
];

export default function AppShell() {
  const { user, logout, hasPermission } = useAuth();
  const { lang, setLang } = useLanguage();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.permission || hasPermission(item.permission)
  );

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }

  const navContent = (
    <div className="flex h-full flex-col">
      <Link
        to="/"
        className="flex items-center gap-3 border-b border-border-subtle px-5 py-4 hover:bg-surface-muted/40"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-white">
          <Tractor className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-brand-900">Dharti Agri Rentals</p>
          <p className="truncate text-xs text-brand-600">Operations Portal</p>
        </div>
      </Link>

      <nav aria-label="Main navigation" className="flex-1 space-y-1 p-3">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-200'
                    : 'text-brand-900/80 hover:bg-surface-muted hover:text-brand-900'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-1 border-t border-border-subtle p-3">
        <button
          type="button"
          onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
          className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3.5 py-2 text-xs font-medium text-brand-900/80 hover:bg-surface-muted"
        >
          <Globe className="h-4 w-4 text-brand-600" aria-hidden="true" />
          <span>{lang === 'en' ? 'Switch to हिन्दी' : 'Switch to English'}</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-brand-900/80 transition hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{loggingOut ? 'Signing out...' : 'Sign out'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-surface-canvas">
      <aside className="hidden w-64 shrink-0 border-r border-border-subtle bg-surface-card lg:block">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-brand-900/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] bg-surface-card shadow-xl">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-surface-muted"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            {navContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-border-subtle bg-surface-card/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-border-subtle text-brand-900 hover:bg-surface-muted lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="text-sm font-semibold text-brand-900 lg:hidden">
              Dharti Agri Rentals
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-medium text-brand-900">{user?.fullName}</p>
              <p className="text-xs text-brand-900/60">{user?.phone}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-1.5">
              {(user?.roles || []).map((role) => (
                <span
                  key={role}
                  className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-brand-200"
                >
                  {role}
                </span>
              ))}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

