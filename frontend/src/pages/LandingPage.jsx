import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Globe,
  Loader2,
  LogOut,
  Menu,
  Scale,
  ShieldCheck,
  Tractor,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { useAuth } from '@/features/auth/authContext';
import { apiRequest } from '@/lib/apiClient';

const UNIT_LABEL = {
  en: { HOUR: 'hour', ACRE: 'acre', DAY: 'day' },
  hi: { HOUR: 'घंटा', ACRE: 'एकड़', DAY: 'दिन' },
};

export default function LandingPage() {
  const { lang, setLang, t } = useLanguage();
  const { isAuthenticated, isBootstrapping, user, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const workspacePath = user?.mustChangePassword ? '/change-password' : '/workspace';

  const overviewQuery = useQuery({
    queryKey: ['public', 'overview'],
    queryFn: ({ signal }) => apiRequest('/api/public/overview', { signal }),
    staleTime: 60_000,
  });

  const liveStats = overviewQuery.data?.stats;
  const liveServices = overviewQuery.data?.services || [];
  const unitLabels = UNIT_LABEL[lang] || UNIT_LABEL.en;

  function handleBookClick() {
    if (isBootstrapping) return;
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    navigate(workspacePath);
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  }

  const stepIcons = [Tractor, CalendarCheck, CheckCircle2];
  const benefitIcons = [Scale, ShieldCheck, ClipboardList];

  return (
    <div className="min-h-screen overflow-x-clip bg-surface-canvas text-brand-900">
      {/* Header */}
      <header className="sticky top-0 z-30 w-full border-b border-border-subtle/80 bg-surface-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            to="/"
            onClick={() => setMenuOpen(false)}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap focus-visible:rounded-lg"
          >
            <Tractor className="h-7 w-7 shrink-0 text-brand-600" aria-hidden="true" />
            <div className="leading-tight">
              <p className="text-base font-semibold tracking-tight text-brand-900">{t.brand}</p>
              <p className="text-[11px] font-medium text-brand-600">{t.brandSub}</p>
            </div>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-4 md:flex lg:gap-6">
            <a
              href="#services"
              className="shrink-0 whitespace-nowrap text-sm font-medium text-brand-900/80 transition hover:text-brand-600"
            >
              {t.nav.services}
            </a>
            <a
              href="#about"
              className="shrink-0 whitespace-nowrap text-sm font-medium text-brand-900/80 transition hover:text-brand-600"
            >
              {t.nav.about}
            </a>
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border-subtle bg-white px-2.5 py-1.5 text-xs font-medium text-brand-900 transition hover:bg-surface-muted"
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
              {lang === 'en' ? 'हिन्दी' : 'English'}
            </button>

            {isBootstrapping ? (
              <div
                aria-label="Checking session"
                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-border-subtle bg-surface-muted px-3.5 text-xs font-medium text-brand-900/60"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-600" aria-hidden="true" />
                <span className="h-3 w-12 rounded bg-brand-900/10" />
              </div>
            ) : isAuthenticated ? (
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  to={workspacePath}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-brand-600 px-3.5 text-sm font-semibold text-white transition hover:bg-brand-700 lg:px-4"
                >
                  {t.nav.goToWorkspace}
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border-subtle bg-white px-3 text-sm font-medium text-brand-900/85 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{loggingOut ? t.nav.signingOut : t.nav.signOut}</span>
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
              >
                {t.nav.signIn}
              </Link>
            )}
          </nav>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle text-brand-900 transition hover:bg-surface-muted md:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-border-subtle bg-surface-card px-4 py-4 shadow-sm md:hidden">
            <div className="flex flex-col gap-2">
              <a
                href="#services"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-brand-900 hover:bg-surface-muted"
              >
                {t.nav.services}
              </a>
              <a
                href="#about"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-10 items-center rounded-lg px-2 text-sm font-medium text-brand-900 hover:bg-surface-muted"
              >
                {t.nav.about}
              </a>
              <button
                type="button"
                onClick={() => {
                  setLang(lang === 'en' ? 'hi' : 'en');
                  setMenuOpen(false);
                }}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-left text-sm font-medium text-brand-700 hover:bg-surface-muted"
              >
                <Globe className="h-4 w-4 shrink-0" aria-hidden="true" />
                {lang === 'en' ? 'Switch to हिन्दी' : 'Switch to English'}
              </button>

              <div className="mt-2 flex flex-col gap-2 border-t border-border-subtle pt-3">
                {isBootstrapping ? (
                  <div className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-surface-muted text-sm text-brand-900/60">
                    <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
                    <span>Checking session...</span>
                  </div>
                ) : isAuthenticated ? (
                  <>
                    <Link
                      to={workspacePath}
                      onClick={() => setMenuOpen(false)}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
                    >
                      {t.nav.goToWorkspace}
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      disabled={loggingOut}
                      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border-subtle bg-white px-4 text-sm font-medium text-brand-900/85 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{loggingOut ? t.nav.signingOut : t.nav.signOut}</span>
                    </button>
                  </>
                ) : (
                  <Link
                    to="/login"
                    onClick={() => setMenuOpen(false)}
                    className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
                  >
                    {t.nav.signIn}
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl space-y-16 px-4 pb-16 pt-6 sm:px-6 sm:pt-8">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-3xl bg-brand-800 shadow-sm">
          <div className="aspect-[16/10] w-full sm:aspect-[16/8] lg:aspect-[16/7]">
            <img
              src="/images/hero-tractor-field.jpg"
              alt={t.hero.imageAlt}
              loading="eager"
              fetchPriority="high"
              className="h-full w-full object-cover object-center"
            />
          </div>

          <div className="bg-brand-800/95 p-6 text-white sm:p-8 md:absolute md:left-6 md:top-1/2 md:max-w-lg md:-translate-y-1/2 md:rounded-2xl md:bg-brand-800/90 md:backdrop-blur-[2px] lg:left-10">
            <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:text-4xl">
              {t.hero.headline}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-brand-100 sm:text-base">
              {t.hero.subtext}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleBookClick}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-5 text-sm font-semibold text-brand-900 transition hover:bg-brand-50"
              >
                {t.hero.bookCta}
              </button>
              <a
                href="#services"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/60 px-5 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                {t.hero.exploreCta}
              </a>
            </div>
          </div>
        </section>

        {/* Stats (live from PostgreSQL) */}
        <section
          aria-label="Business highlights"
          className="grid grid-cols-1 gap-6 border-y border-border-subtle py-8 text-center sm:grid-cols-3"
        >
          <div>
            <p className="text-3xl font-semibold tracking-tight text-brand-600 sm:text-4xl">
              {overviewQuery.isLoading ? '…' : liveStats ? liveStats.farmers.toLocaleString('en-IN') : '—'}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-900/75">{t.stats.farmersLabel}</p>
          </div>
          <div>
            <p className="text-3xl font-semibold tracking-tight text-brand-600 sm:text-4xl">
              {overviewQuery.isLoading ? '…' : liveStats ? liveStats.villages.toLocaleString('en-IN') : '—'}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-900/75">{t.stats.villagesLabel}</p>
          </div>
          <div>
            <p className="text-3xl font-semibold tracking-tight text-brand-600 sm:text-4xl">
              {overviewQuery.isLoading ? '…' : liveStats ? liveStats.operators.toLocaleString('en-IN') : '—'}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-900/75">{t.stats.operatorsLabel}</p>
          </div>
        </section>

        {/* Services (live versioned rates from PostgreSQL) */}
        <section id="services" className="scroll-mt-24 space-y-8">
          <div className="text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-brand-900 sm:text-3xl">
              {t.services.heading}
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-brand-900/70 sm:text-base">
              {t.services.subtext}
            </p>
          </div>

          {overviewQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-brand-900/60">
              <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
              Loading live service rates...
            </div>
          ) : overviewQuery.isError ? (
            <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
              Could not load live service catalog right now. Please refresh in a moment.
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {liveServices.map((item) => (
                <article
                  key={item.id}
                  className="group overflow-hidden rounded-2xl border border-border-subtle bg-surface-card transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  {item.imagePath && (
                    <div className="aspect-[4/3] w-full overflow-hidden bg-surface-muted">
                      <img
                        src={item.imagePath}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                  )}
                  <div className="p-5">
                    <h3 className="text-lg font-semibold text-brand-900">{item.name}</h3>
                    <p className="mt-1 text-base font-semibold text-brand-600">
                      {item.rate != null
                        ? `₹${Number(item.rate).toLocaleString('en-IN')}/${unitLabels[item.billingUnit] || item.billingUnit.toLowerCase()}`
                        : lang === 'hi'
                          ? 'दर निर्धारित होगी'
                          : 'Rate configurable'}
                    </p>
                    {Number(item.depositAmount) > 0 && (
                      <p className="mt-0.5 text-xs font-medium text-brand-900/65">
                        {lang === 'hi'
                          ? `₹${Number(item.depositAmount).toLocaleString('en-IN')} रिफंडेबल जमा`
                          : `₹${Number(item.depositAmount).toLocaleString('en-IN')} refundable deposit`}
                      </p>
                    )}
                    <p className="mt-2 text-sm leading-relaxed text-brand-900/70">
                      {item.description}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* How it works */}
        <section id="about" className="scroll-mt-24 space-y-8">
          <h2 className="text-center text-2xl font-semibold tracking-tight text-brand-900 sm:text-3xl">
            {t.howItWorks.heading}
          </h2>
          <div className="grid gap-8 sm:grid-cols-3">
            {t.howItWorks.steps.map((step, idx) => {
              const Icon = stepIcons[idx];
              return (
                <div key={step.title} className="flex flex-col items-center text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 text-brand-700">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-brand-900">{step.title}</h3>
                  <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-brand-900/70">
                    {step.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Benefits */}
        <section className="grid gap-5 md:grid-cols-3">
          {t.benefits.items.map((benefit, idx) => {
            const Icon = benefitIcons[idx];
            return (
              <div
                key={benefit.title}
                className="rounded-2xl border border-border-subtle bg-surface-card p-6"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-brand-900">{benefit.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-900/70">{benefit.desc}</p>
              </div>
            );
          })}
        </section>

        {/* Final CTA */}
        <section className="rounded-3xl bg-brand-600 px-6 py-12 text-center text-white sm:px-10">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t.cta.heading}</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-brand-100 sm:text-base">
            {t.cta.subtext}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={handleBookClick}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-6 text-sm font-semibold text-brand-900 transition hover:bg-brand-50"
            >
              {t.cta.button}
            </button>
            {!isBootstrapping && !isAuthenticated && (
              <Link
                to="/register"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-white/50 px-6 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                {t.login.createAccount}
              </Link>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border-subtle bg-surface-card">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-sm text-brand-900/70 sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} Dharti Agri Rentals</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`rounded-md px-2 py-1 text-xs font-medium ${
                lang === 'en' ? 'bg-brand-100 text-brand-800' : 'hover:text-brand-900'
              }`}
            >
              English
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`rounded-md px-2 py-1 text-xs font-medium ${
                lang === 'hi' ? 'bg-brand-100 text-brand-800' : 'hover:text-brand-900'
              }`}
            >
              हिन्दी
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
