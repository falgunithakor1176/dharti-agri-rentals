import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Tractor,
} from 'lucide-react';
import { useAuth } from './authContext';
import { loginFormSchema } from './authSchemas';
import { FullPageLoader } from './ProtectedRoute';
import { useLanguage } from '@/i18n/LanguageContext';

export default function LoginPage() {
  const { login, user, isAuthenticated, isBootstrapping } = useAuth();
  const { lang, setLang, t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState(null);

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
    const target = requestedFrom && requestedFrom !== '/login' ? requestedFrom : '/workspace';
    return <Navigate to={target} replace />;
  }

  async function onSubmit(values) {
    setServerError(null);
    try {
      const signedInUser = await login(values);
      if (signedInUser?.mustChangePassword) {
        navigate('/change-password', { replace: true });
        return;
      }
      const target = requestedFrom && requestedFrom !== '/login' ? requestedFrom : '/workspace';
      navigate(target, { replace: true });
    } catch (err) {
      setServerError(err.message || 'Unable to sign in. Please try again.');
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

            <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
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
                    autoComplete="tel-national"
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
                    autoComplete="current-password"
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
                disabled={isSubmitting}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {isSubmitting ? t.login.submitting : t.login.submit}
              </button>
            </form>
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

