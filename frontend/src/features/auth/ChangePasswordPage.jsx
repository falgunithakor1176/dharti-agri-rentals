import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, KeyRound, Loader2, LogOut } from 'lucide-react';
import { useAuth } from './authContext';
import { changePasswordFormSchema } from './authSchemas';
import { useLanguage } from '@/i18n/LanguageContext';

export default function ChangePasswordPage() {
  const { user, changePassword, logout } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(changePasswordFormSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  async function onSubmit(values) {
    setServerError(null);
    try {
      await changePassword(values);
      navigate('/workspace', { replace: true });
    } catch (err) {
      setServerError(err.message || 'Unable to update password.');
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-canvas px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-border-subtle bg-surface-card p-6 shadow-sm sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
          <KeyRound className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-brand-900">
          {t.changePassword.title}
        </h1>
        <p className="mt-1 text-sm text-brand-900/70">
          {user?.fullName ? `${user.fullName}: ` : ''}
          {t.changePassword.subtitle}
        </p>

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
              htmlFor="cp-current"
              className="mb-1.5 block text-sm font-medium text-brand-900"
            >
              {t.changePassword.currentPassword}
            </label>
            <input
              id="cp-current"
              type="password"
              autoComplete="current-password"
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              {...register('currentPassword')}
            />
            {errors.currentPassword && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {errors.currentPassword.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="cp-new" className="mb-1.5 block text-sm font-medium text-brand-900">
              {t.changePassword.newPassword}
            </label>
            <input
              id="cp-new"
              type="password"
              autoComplete="new-password"
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              {...register('newPassword')}
            />
            {errors.newPassword && (
              <p className="mt-1 text-xs font-medium text-red-600">{errors.newPassword.message}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="cp-confirm"
              className="mb-1.5 block text-sm font-medium text-brand-900"
            >
              {t.changePassword.confirmNewPassword}
            </label>
            <input
              id="cp-confirm"
              type="password"
              autoComplete="new-password"
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              {...register('confirmNewPassword')}
            />
            {errors.confirmNewPassword && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {errors.confirmNewPassword.message}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-70"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isSubmitting ? t.changePassword.submitting : t.changePassword.submit}
          </button>
        </form>

        <button
          type="button"
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
          className="mt-5 inline-flex w-full items-center justify-center gap-1.5 text-xs font-medium text-brand-900/70 hover:text-brand-900"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign out instead
        </button>
      </div>
    </div>
  );
}
