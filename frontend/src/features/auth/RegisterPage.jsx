import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Globe, Loader2, Tractor } from 'lucide-react';
import { registerFarmerRequest } from './authApi';
import { registerFarmerFormSchema } from './authSchemas';
import { useLanguage } from '@/i18n/LanguageContext';

export default function RegisterPage() {
  const { lang, setLang, t } = useLanguage();
  const [serverError, setServerError] = useState(null);
  const [submittedFarmer, setSubmittedFarmer] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerFarmerFormSchema),
    defaultValues: {
      fullName: '',
      phone: '',
      villageName: '',
      password: '',
      confirmPassword: '',
    },
  });

  async function onSubmit(values) {
    setServerError(null);
    try {
      const data = await registerFarmerRequest({
        ...values,
        preferredLanguage: lang,
      });
      setSubmittedFarmer(data.user);
    } catch (err) {
      setServerError(err.message || 'Unable to register account. Please try again.');
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-canvas px-4 py-8 sm:px-6">
      <div className="w-full max-w-lg rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-sm sm:p-9">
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

        <div className="mb-5 flex items-center gap-2.5">
          <Tractor className="h-7 w-7 text-brand-600" aria-hidden="true" />
          <span className="text-base font-semibold text-brand-900">
            {t.brand} {t.brandSub}
          </span>
        </div>

        {submittedFarmer ? (
          <div className="space-y-4 py-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-brand-900">
              {t.register.pendingTitle}
            </h1>
            <p className="text-sm leading-relaxed text-brand-900/75">{t.register.pendingBody}</p>
            <div className="rounded-xl border border-border-subtle bg-surface-muted/60 p-4 text-sm">
              <p className="font-semibold text-brand-900">{submittedFarmer.fullName}</p>
              <p className="mt-0.5 text-brand-900/70">
                {submittedFarmer.phone} · {submittedFarmer.villageName}
              </p>
              <p className="mt-2 inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                Active — Ready to sign in
              </p>
            </div>
            <p className="text-xs text-brand-900/65">{t.register.pendingNote}</p>
            <Link
              to="/login"
              className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {t.register.backToLogin}
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-brand-900">
              {t.register.title}
            </h1>
            <p className="mt-1 text-sm text-brand-900/70">{t.register.subtitle}</p>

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
                  htmlFor="reg-name"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.register.fullName}
                </label>
                <input
                  id="reg-name"
                  type="text"
                  autoComplete="name"
                  placeholder={t.register.fullNamePlaceholder}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                  {...register('fullName')}
                />
                {errors.fullName && (
                  <p className="mt-1 text-xs font-medium text-red-600">{errors.fullName.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-phone"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.register.phone}
                </label>
                <div className="flex overflow-hidden rounded-xl border border-border-subtle bg-white focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
                  <span className="flex items-center border-r border-border-subtle bg-surface-muted px-3 text-sm font-medium text-brand-900/80">
                    +91
                  </span>
                  <input
                    id="reg-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    placeholder={t.register.phonePlaceholder}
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
                  htmlFor="reg-village"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.register.village}
                </label>
                <input
                  id="reg-village"
                  type="text"
                  placeholder={t.register.villagePlaceholder}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                  {...register('villageName')}
                />
                {errors.villageName && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {errors.villageName.message}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-password"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.register.password}
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder={t.register.passwordPlaceholder}
                    aria-invalid={Boolean(errors.password)}
                    className="h-11 w-full rounded-xl border border-border-subtle bg-white pl-3.5 pr-11 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t.login.hidePassword : t.login.showPassword}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-surface-muted hover:text-brand-900 focus:outline-none focus:ring-2 focus:ring-brand-600/30"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {errors.password && (
                  <p className="mt-1 text-xs font-medium text-red-600">{errors.password.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-confirm"
                  className="mb-1.5 block text-sm font-medium text-brand-900"
                >
                  {t.register.confirmPassword}
                </label>
                <div className="relative">
                  <input
                    id="reg-confirm"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder={t.register.confirmPasswordPlaceholder}
                    aria-invalid={Boolean(errors.confirmPassword)}
                    className="h-11 w-full rounded-xl border border-border-subtle bg-white pl-3.5 pr-11 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                    {...register('confirmPassword')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword
                        ? lang === 'hi'
                          ? 'पुष्टि पासवर्ड छिपाएं'
                          : 'Hide confirm password'
                        : lang === 'hi'
                          ? 'पुष्टि पासवर्ड दिखाएं'
                          : 'Show confirm password'
                    }
                    aria-pressed={showConfirmPassword}
                    className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-surface-muted hover:text-brand-900 focus:outline-none focus:ring-2 focus:ring-brand-600/30"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {errors.confirmPassword && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {errors.confirmPassword.message}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-70"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {isSubmitting ? t.register.submitting : t.register.submit}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-brand-900/70">
              {t.register.alreadyHave}{' '}
              <Link to="/login" className="font-semibold text-brand-700 hover:underline">
                {t.register.signIn}
              </Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
