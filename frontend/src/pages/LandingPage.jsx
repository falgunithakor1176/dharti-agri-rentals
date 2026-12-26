import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Globe,
  Menu,
  Scale,
  ShieldCheck,
  Tractor,
  X,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import { useAuth } from '@/features/auth/authContext';

export default function LandingPage() {
  const { lang, setLang, t } = useLanguage();
  const { isAuthenticated, user } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  function handleBookClick() {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    if (user?.mustChangePassword) {
      navigate('/change-password');
      return;
    }
    navigate('/workspace');
  }

  const stepIcons = [Tractor, CalendarCheck, CheckCircle2];
  const benefitIcons = [Scale, ShieldCheck, ClipboardList];

  return (
    <div className="min-h-screen bg-surface-canvas text-brand-900">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-border-subtle/80 bg-surface-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 focus-visible:rounded-lg">
            <Tractor className="h-7 w-7 text-brand-600" aria-hidden="true" />
            <div className="leading-tight">
              <p className="text-base font-semibold tracking-tight text-brand-900">{t.brand}</p>
              <p className="text-[11px] font-medium text-brand-600">{t.brandSub}</p>
            </div>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
            <a
              href="#services"
              className="text-sm font-medium text-brand-900/80 transition hover:text-brand-600"
            >
              {t.nav.services}
            </a>
            <a
              href="#about"
              className="text-sm font-medium text-brand-900/80 transition hover:text-brand-600"
            >
              {t.nav.about}
            </a>
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle px-2.5 py-1.5 text-xs font-medium text-brand-900 transition hover:bg-surface-muted"
            >
              <Globe className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
              {lang === 'en' ? 'हिन्दी' : 'English'}
            </button>
            <Link
              to={isAuthenticated ? '/workspace' : '/login'}
              className="inline-flex min-h-10 items-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
            >
              {isAuthenticated ? 'Workspace' : t.nav.signIn}
            </Link>
          </nav>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border-subtle text-brand-900 md:hidden"
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-border-subtle bg-surface-card px-4 py-4 md:hidden">
            <div className="flex flex-col gap-3">
              <a
                href="#services"
                onClick={() => setMenuOpen(false)}
                className="min-h-10 py-2 text-sm font-medium text-brand-900"
              >
                {t.nav.services}
              </a>
              <a
                href="#about"
                onClick={() => setMenuOpen(false)}
                className="min-h-10 py-2 text-sm font-medium text-brand-900"
              >
                {t.nav.about}
              </a>
              <button
                type="button"
                onClick={() => {
                  setLang(lang === 'en' ? 'hi' : 'en');
                  setMenuOpen(false);
                }}
                className="inline-flex min-h-10 items-center gap-2 py-2 text-left text-sm font-medium text-brand-700"
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
                {lang === 'en' ? 'Switch to हिन्दी' : 'Switch to English'}
              </button>
              <Link
                to={isAuthenticated ? '/workspace' : '/login'}
                onClick={() => setMenuOpen(false)}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white"
              >
                {isAuthenticated ? 'Workspace' : t.nav.signIn}
              </Link>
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

        {/* Stats */}
        <section
          aria-label="Business highlights"
          className="grid grid-cols-1 gap-6 border-y border-border-subtle py-8 text-center sm:grid-cols-3"
        >
          <div>
            <p className="text-3xl font-semibold tracking-tight text-brand-600 sm:text-4xl">
              {t.stats.farmersValue}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-900/75">{t.stats.farmersLabel}</p>
          </div>
          <div>
            <p className="text-3xl font-semibold tracking-tight text-brand-600 sm:text-4xl">
              {t.stats.villagesValue}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-900/75">{t.stats.villagesLabel}</p>
          </div>
          <div>
            <p className="text-3xl font-semibold tracking-tight text-brand-600 sm:text-4xl">
              {t.stats.operatorsValue}
            </p>
            <p className="mt-1 text-sm font-medium text-brand-900/75">{t.stats.operatorsLabel}</p>
          </div>
        </section>

        {/* Services */}
        <section id="services" className="scroll-mt-24 space-y-8">
          <div className="text-center">
            <h2 className="text-2xl font-semibold tracking-tight text-brand-900 sm:text-3xl">
              {t.services.heading}
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-brand-900/70 sm:text-base">
              {t.services.subtext}
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {t.services.items.map((item) => (
              <article
                key={item.id}
                className="group overflow-hidden rounded-2xl border border-border-subtle bg-surface-card transition duration-200 hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-surface-muted">
                  <img
                    src={item.image}
                    alt={item.alt}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-5">
                  <h3 className="text-lg font-semibold text-brand-900">{item.title}</h3>
                  <p className="mt-1 text-base font-semibold text-brand-600">{item.price}</p>
                  <p className="mt-2 text-sm leading-relaxed text-brand-900/70">
                    {item.description}
                  </p>
                </div>
              </article>
            ))}
          </div>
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
            {!isAuthenticated && (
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
