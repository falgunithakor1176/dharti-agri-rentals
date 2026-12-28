import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ClipboardList,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  ShieldCheck,
  Sprout,
  Tractor,
  Users,
  Wrench,
} from 'lucide-react';
import { useAuth } from './authContext';
import { getDemoAccountsRequest } from './authApi';
import { loginFormSchema } from './authSchemas';
import { FullPageLoader } from './ProtectedRoute';
import { useLanguage } from '@/i18n/LanguageContext';

const DEMO_ICONS = {
  OWNER: ShieldCheck,
  MANAGER: ClipboardList,
  STAFF: Users,
  OPERATOR: Tractor,
  MECHANIC: Wrench,
  FARMER: Sprout,
};

function canUserAccessPath(user, pathname) {
  if (!pathname || pathname === '/' || pathname === '/login' || pathname === '/register') {
    return false;
  }
  const roles = user?.roles || [];
  const perms = user?.permissions || [];
  const hasAnyRole = (...allowed) => allowed.some((r) => roles.includes(r));
  const hasPerm = (p) => perms.includes(p);

  if (pathname === '/workspace') return true;
  if (pathname.startsWith('/villages') || pathname.startsWith('/farmers') || pathname.startsWith('/operators')) {
    return hasAnyRole('OWNER', 'MANAGER', 'STAFF');
  }
  if (pathname.startsWith('/my-farm')) return hasAnyRole('FARMER');
  if (pathname.startsWith('/equipment')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'MECHANIC');
  if (pathname.startsWith('/services')) return hasPerm('rates:read');
  if (pathname.startsWith('/bookings')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER', 'OPERATOR');
  if (pathname.startsWith('/jobs')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'FARMER');
  if (pathname.startsWith('/fuel')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR');
  if (pathname.startsWith('/maintenance')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC');
  if (pathname.startsWith('/tools')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER');
  if (pathname.startsWith('/wages')) return hasAnyRole('OWNER', 'MANAGER', 'OPERATOR');
  if (pathname.startsWith('/subsidy') || pathname.startsWith('/reports')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF');
  if (pathname.startsWith('/billing')) return hasAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER');
  if (pathname.startsWith('/settings/users/new')) return hasPerm('users:manage');
  if (pathname.startsWith('/settings/users')) return hasPerm('users:read');
  return false;
}

function resolvePostLoginPath(user, requestedFrom) {
  return canUserAccessPath(user, requestedFrom) ? requestedFrom : '/workspace';
}

export default function LoginPage() {
  const { login, demoLogin, user, isAuthenticated, isBootstrapping } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const isHi = lang === 'hi';
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [inputsUnlocked, setInputsUnlocked] = useState(false);
  const [serverError, setServerError] = useState(null);
  const [demoPersonas, setDemoPersonas] = useState([]);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [demoLoadingRole, setDemoLoadingRole] = useState(null);

  useEffect(() => {
    let active = true;
    getDemoAccountsRequest()
      .then((res) => {
        if (!active || !res?.enabled || !Array.isArray(res.personas)) return;
        setDemoEnabled(true);
        setDemoPersonas(res.personas);
      })
      .catch(() => {
        if (!active) return;
        setDemoEnabled(false);
        setDemoPersonas([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      phone: '',
      password: '',
    },
  });

  if (isBootstrapping) {
    return <FullPageLoader />;
  }

  const requestedFrom = location.state?.from?.pathname;
  if (isAuthenticated) {
    if (user?.mustChangePassword) {
      return <Navigate to="/change-password" replace />;
    }
    const target = resolvePostLoginPath(user, requestedFrom);
    return <Navigate to={target} replace />;
  }

  async function onSubmit(values) {
    if (demoLoadingRole) return;
    setServerError(null);
    try {
      const signedInUser = await login(values);
      if (signedInUser?.mustChangePassword) {
        navigate('/change-password', { replace: true });
        return;
      }
      const target = resolvePostLoginPath(signedInUser, requestedFrom);
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(err.message || 'Unable to sign in. Please try again.');
    }
  }

  async function handleDemoLogin(roleCode) {
    if (isSubmitting || demoLoadingRole) return;
    setServerError(null);
    setDemoLoadingRole(roleCode);
    try {
      const signedInUser = await demoLogin(roleCode);
      if (signedInUser?.mustChangePassword) {
        navigate('/change-password', { replace: true });
        return;
      }
      const target = resolvePostLoginPath(signedInUser, requestedFrom);
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(
        err?.message ||
          (isHi ? 'डेमो साइन-इन उपलब्ध नहीं है।' : 'Demo sign-in failed. Please try again.')
      );
    } finally {
      setDemoLoadingRole(null);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-canvas px-4 py-8 sm:px-6">
      <div className="w-full max-w-4xl overflow-hidden rounded-3xl border border-border-subtle bg-surface-card shadow-sm md:grid md:grid-cols-12">
        {/* Left photographic panel */}
        <div className="relative hidden md:col-span-6 md:block">
          <img
            src="/images/login-farmer-portrait.jpg"
            alt={t.login.panelImageAlt}
            loading="eager"
            className="h-full min-h-[540px] w-full object-cover object-top"
          />
          <div className="absolute inset-x-5 bottom-5 rounded-2xl bg-brand-800/92 p-5 text-white backdrop-blur-[2px]">
            <p className="text-xl font-semibold leading-snug tracking-tight">
              {t.login.panelTitle}
            </p>
            <p className="mt-2 text-xs font-medium text-brand-100">{t.login.panelBrand}</p>
          </div>
        </div>

        {/* Right form panel */}
        <div className="flex flex-col justify-between p-6 sm:p-10 md:col-span-6">
          <div>
            <div className="mb-6 flex items-center justify-between">
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:text-brand-900"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                {t.nav.home}
              </Link>
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle px-2.5 py-1 text-xs font-medium text-brand-900 hover:bg-surface-muted"
              >
                <Globe className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {lang === 'en' ? 'हिन्दी' : 'English'}
              </button>
            </div>

            <div className="mb-6 flex items-center gap-2.5">
              <Tractor className="h-7 w-7 text-brand-600" aria-hidden="true" />
              <span className="text-base font-semibold text-brand-900">
                {t.brand} {t.brandSub}
              </span>
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-brand-900">
              {t.login.title}
            </h1>
            <p className="mt-1 text-sm text-brand-900/70">{t.login.subtitle}</p>

            {serverError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{serverError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" autoComplete="off" noValidate>
              <div>
                <label
                  htmlFor="login-phone"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.login.phoneLabel}
                </label>
                <div className="flex overflow-hidden rounded-xl border border-border-subtle bg-white transition focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
                  <span className="flex items-center border-r border-border-subtle bg-surface-muted px-3 text-sm font-medium text-brand-900/80">
                    +91
                  </span>
                  <input
                    id="login-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    readOnly={!inputsUnlocked}
                    onFocus={() => setInputsUnlocked(true)}
                    onPointerDown={() => setInputsUnlocked(true)}
                    placeholder={t.login.phonePlaceholder}
                    aria-invalid={Boolean(errors.phone)}
                    className="h-11 w-full bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:outline-none"
                    {...register('phone')}
                  />
                </div>
                {errors.phone && (
                  <p className="mt-1 text-xs font-medium text-red-600">{errors.phone.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.login.passwordLabel}
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    readOnly={!inputsUnlocked}
                    onFocus={() => setInputsUnlocked(true)}
                    onPointerDown={() => setInputsUnlocked(true)}
                    placeholder={t.login.passwordPlaceholder}
                    aria-invalid={Boolean(errors.password)}
                    className="h-11 w-full rounded-xl border border-border-subtle bg-white pl-3.5 pr-11 text-sm text-brand-900 placeholder:text-slate-400 transition focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t.login.hidePassword : t.login.showPassword}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-surface-muted hover:text-brand-900"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {errors.password.message}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting || Boolean(demoLoadingRole)}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {isSubmitting ? t.login.submitting : t.login.submit}
              </button>
            </form>

            {demoEnabled && demoPersonas.length > 0 && (
              <section
                aria-label={isHi ? 'डेमो खातों का अन्वेषण करें' : 'Explore Demo'}
                className="mt-5 rounded-2xl border border-border-subtle bg-surface-muted/55 p-3.5"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-900/80">
                    {isHi ? 'डेमो देखें (Explore Demo)' : 'Explore Demo'}
                  </h2>
                  <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                    {isHi ? 'सिंथेटिक डेटा' : 'Synthetic Data'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {demoPersonas.map((persona) => {
                    const Icon = DEMO_ICONS[persona.roleCode] || ShieldCheck;
                    const isLoading = demoLoadingRole === persona.roleCode;
                    const label = isHi ? persona.labelHi : persona.labelEn;
                    const desc = isHi ? persona.descHi : persona.descEn;
                    return (
                      <button
                        key={persona.roleCode}
                        type="button"
                        disabled={isSubmitting || Boolean(demoLoadingRole)}
                        onClick={() => handleDemoLogin(persona.roleCode)}
                        title={desc}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-border-subtle bg-white px-2.5 py-2 text-xs font-semibold text-brand-900 shadow-[0_1px_1px_rgba(0,0,0,0.03)] transition hover:border-brand-600 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/30 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isLoading ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-600" aria-hidden="true" />
                        ) : (
                          <Icon className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-hidden="true" />
                        )}
                        <span className="truncate">{label}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-center text-[10.5px] text-brand-900/55">
                  {isHi
                    ? 'समर्पित डेमो खातों के माध्यम से पूर्ण JWT और RBAC प्रमाणीकरण।'
                    : 'Dedicated evaluator accounts · full JWT, session & RBAC auth.'}
                </p>
              </section>
            )}
          </div>

          <div className="mt-8 space-y-2 border-t border-border-subtle pt-5 text-center text-xs text-brand-900/70">
            <p>
              {t.login.newFarmer}{' '}
              <Link to="/register" className="font-semibold text-brand-700 hover:underline">
                {t.login.createAccount}
              </Link>
            </p>
            <p className="text-[11px] text-brand-900/60">{t.login.staffHint}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

