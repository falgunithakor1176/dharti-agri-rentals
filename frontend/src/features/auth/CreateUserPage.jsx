import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  UserPlus,
} from 'lucide-react';
import { createUserRequest } from './authApi';
import { createUserFormSchema, EMPLOYEE_ROLE_OPTIONS } from './authSchemas';

export default function CreateUserPage() {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState(null);
  const [createdCredentials, setCreatedCredentials] = useState(null);
  const [copied, setCopied] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createUserFormSchema),
    defaultValues: {
      fullName: '',
      phone: '',
      email: '',
      preferredLanguage: 'en',
      roleCode: '',
    },
  });

  const createMutation = useMutation({
    mutationFn: ({ roleCode, ...rest }) =>
      createUserRequest({
        ...rest,
        roleCodes: [roleCode],
      }),
    onSuccess: (data) => {
      setServerError(null);
      setCreatedCredentials(data);
      setCopied(false);
      reset();
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setServerError(err.message);
    },
  });

  async function copyTempPassword() {
    if (!createdCredentials?.temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(createdCredentials.temporaryPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked; password remains visibly selectable on screen.
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link
          to="/settings/users"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:text-brand-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Users &amp; Access
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-brand-900">
          Create Employee Account
        </h1>
        <p className="mt-1 text-sm text-brand-900/70">
          A secure one-time temporary password is generated automatically. The employee must change
          it on first sign-in.
        </p>
      </div>

      {createdCredentials && (
        <section
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-950"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h2 className="text-base font-semibold">
                  Account created — share temporary password now
                </h2>
                <p className="mt-0.5 text-xs text-emerald-900/80">
                  For security, this temporary password is shown only once and is never stored in
                  plaintext.
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-white p-4 text-sm">
                <p className="text-xs text-slate-500">User</p>
                <p className="font-semibold text-brand-900">
                  {createdCredentials.user.fullName} ({createdCredentials.user.phone})
                </p>
                <p className="mt-3 text-xs text-slate-500">Temporary password</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <code className="rounded-lg bg-surface-muted px-3 py-1.5 font-mono text-sm font-semibold tracking-wide text-brand-900 select-all">
                    {createdCredentials.temporaryPassword}
                  </code>
                  <button
                    type="button"
                    onClick={copyTempPassword}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <section className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
        <form
          onSubmit={handleSubmit((values) => {
            setServerError(null);
            createMutation.mutate(values);
          })}
          className="space-y-5"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cu-name" className="mb-1.5 block text-sm font-medium text-brand-900">
                Full name
              </label>
              <input
                id="cu-name"
                type="text"
                placeholder="Enter full name"
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                {...register('fullName')}
              />
              {errors.fullName && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.fullName.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="cu-phone" className="mb-1.5 block text-sm font-medium text-brand-900">
                Mobile number
              </label>
              <div className="flex overflow-hidden rounded-xl border border-border-subtle bg-white focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
                <span className="flex items-center border-r border-border-subtle bg-surface-muted px-3 text-sm font-medium text-brand-900/80">
                  +91
                </span>
                <input
                  id="cu-phone"
                  type="tel"
                  inputMode="tel"
                  placeholder="Enter 10-digit mobile number"
                  className="h-11 w-full bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:outline-none"
                  {...register('phone')}
                />
              </div>
              {errors.phone && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.phone.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="cu-email" className="mb-1.5 block text-sm font-medium text-brand-900">
                Email (optional)
              </label>
              <input
                id="cu-email"
                type="email"
                placeholder="Enter email address"
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                {...register('email')}
              />
              {errors.email && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="cu-lang" className="mb-1.5 block text-sm font-medium text-brand-900">
                Preferred language
              </label>
              <select
                id="cu-lang"
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                {...register('preferredLanguage')}
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="cu-role" className="mb-1.5 block text-sm font-medium text-brand-900">
              Assigned role
            </label>
            <select
              id="cu-role"
              aria-invalid={Boolean(errors.roleCode)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              {...register('roleCode')}
            >
              <option value="">Select a role</option>
              {EMPLOYEE_ROLE_OPTIONS.map((role) => (
                <option key={role.code} value={role.code}>
                  {role.label}
                </option>
              ))}
            </select>
            {errors.roleCode && (
              <p className="mt-1 text-xs font-medium text-red-600">{errors.roleCode.message}</p>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
            >
              {createMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus className="h-4 w-4" aria-hidden="true" />
              )}
              Create Account &amp; Generate Password
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
