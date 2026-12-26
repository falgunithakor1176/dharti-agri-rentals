import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Check,
  Copy,
  KeyRound,
  RotateCcw,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import DataTable from '@/components/ui/DataTable';
import FilterBar from '@/components/ui/FilterBar';
import Pagination from '@/components/ui/Pagination';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { useLanguage } from '@/i18n/LanguageContext';
import {
  deactivateUserRequest,
  listUsersRequest,
  reactivateUserRequest,
  resetUserPasswordRequest,
} from './authApi';
import { useAuth } from './authContext';

const INTERNAL_FILTER_ROLES = [
  { code: 'OWNER', label: 'Owner' },
  { code: 'MANAGER', label: 'Manager' },
  { code: 'STAFF', label: 'Staff' },
  { code: 'OPERATOR', label: 'Operator' },
  { code: 'MECHANIC', label: 'Mechanic' },
];

const DEFAULT_PAGE_SIZE = 10;

export default function AdminUsersPage() {
  const { hasPermission } = useAuth();
  const { lang, t } = useLanguage();
  const isHi = lang === 'hi';
  const canManageUsers = hasPermission('users:manage');
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('internal');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [banner, setBanner] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [tempResetInfo, setTempResetInfo] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', { tab, debouncedSearch, roleFilter, statusFilter, page, pageSize }],
    queryFn: ({ signal }) =>
      listUsersRequest(
        {
          tab,
          search: debouncedSearch,
          role: tab === 'internal' ? roleFilter : '',
          status: statusFilter,
          page,
          limit: pageSize,
        },
        { signal }
      ),
    placeholderData: (prev) => prev,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });

  const resetPwdMutation = useMutation({
    mutationFn: resetUserPasswordRequest,
    onSuccess: (data) => {
      setResetTarget(null);
      setTempResetInfo(data);
      setCopied(false);
      setBanner({
        type: 'success',
        text: isHi
          ? `${data.user.fullName} का पासवर्ड रीसेट हो गया। पिछला पासवर्ड तुरंत अमान्य कर दिया गया है — नीचे दिया गया नया अस्थायी पासवर्ड साझा करें।`
          : `Password reset for ${data.user.fullName}. The previous password is now invalid — share the new one-time temporary password shown below.`,
      });
      invalidate();
    },
    onError: (err) => {
      setResetTarget(null);
      setBanner({ type: 'error', text: err.message });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: deactivateUserRequest,
    onSuccess: () => {
      setBanner({ type: 'success', text: 'Account deactivated and active sessions revoked.' });
      invalidate();
    },
    onError: (err) => setBanner({ type: 'error', text: err.message }),
  });

  const reactivateMutation = useMutation({
    mutationFn: reactivateUserRequest,
    onSuccess: () => {
      setBanner({ type: 'success', text: 'Account reactivated.' });
      invalidate();
    },
    onError: (err) => setBanner({ type: 'error', text: err.message }),
  });

  const users = usersQuery.data?.users || [];
  const pagination = usersQuery.data?.pagination || {
    page: 1,
    limit: pageSize,
    total: 0,
    totalPages: 1,
  };
  const counts = usersQuery.data?.counts || {
    internal: { total: 0, active: 0, deactivated: 0, byRole: {} },
    farmers: { total: 0, active: 0, deactivated: 0 },
  };

  function handleTabChange(nextTab) {
    setTab(nextTab);
    setRoleFilter('');
    setStatusFilter('all');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
    setBanner(null);
  }

  async function copyResetPassword() {
    if (!tempResetInfo?.temporaryPassword) return;
    try {
      await navigator.clipboard.writeText(tempResetInfo.temporaryPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Leave selectable text visible
    }
  }

  const columns = useMemo(
    () => [
      {
        key: 'user',
        header: 'User',
        render: (u) => (
          <div>
            <p className="font-medium text-brand-900">{u.fullName}</p>
            <p className="text-xs text-brand-900/60">
              {u.phone}
              {u.villageName ? ` · ${u.villageName}` : ''}
              {u.email ? ` · ${u.email}` : ''}
            </p>
            {u.mustChangePassword && u.isActive && (
              <p className="mt-1 text-[11px] font-medium text-harvest-600">
                Password change required on next sign-in
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'roles',
        header: tab === 'internal' ? 'Role' : 'Account Type',
        render: (u) => (
          <div className="flex flex-wrap gap-1.5">
            {(u.roles || []).map((role) => (
              <span
                key={role}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${
                  role === 'OWNER'
                    ? 'bg-brand-100 text-brand-800 ring-brand-200'
                    : 'bg-brand-50 text-brand-700 ring-brand-200'
                }`}
              >
                {role}
              </span>
            ))}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        render: (u) => (
          <span
            className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
              u.isActive
                ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                : 'bg-slate-100 text-slate-600 ring-slate-200'
            }`}
          >
            {u.isActive ? t.users.active : t.users.deactivated}
          </span>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        headerClassName: 'text-right',
        cellClassName: 'text-right',
        render: (u) => (
          <div className="inline-flex flex-wrap justify-end gap-2">
            {canManageUsers && u.isActive && (
              <button
                type="button"
                disabled={resetPwdMutation.isPending}
                onClick={() => {
                  setBanner(null);
                  setResetTarget(u);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle px-2.5 py-1.5 text-xs font-medium text-brand-900 hover:bg-surface-muted disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                {isHi ? 'पासवर्ड रीसेट' : 'Reset Pwd'}
              </button>
            )}

            {canManageUsers && u.isActive && (
              <button
                type="button"
                disabled={deactivateMutation.isPending}
                onClick={() => {
                  setBanner(null);
                  deactivateMutation.mutate(u.id);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                Deactivate
              </button>
            )}

            {canManageUsers && !u.isActive && (
              <button
                type="button"
                disabled={reactivateMutation.isPending}
                onClick={() => {
                  setBanner(null);
                  reactivateMutation.mutate(u.id);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reactivate
              </button>
            )}
          </div>
        ),
      },
    ],
    [
      tab,
      canManageUsers,
      resetPwdMutation.isPending,
      deactivateMutation.isPending,
      reactivateMutation.isPending,
      t.users.active,
      t.users.deactivated,
      isHi,
    ]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-brand-900">{t.users.title}</h1>
          <p className="mt-1 text-sm text-brand-900/70">{t.users.subtitle}</p>
        </div>

        {canManageUsers && tab === 'internal' && (
          <Link
            to="/settings/users/new"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {t.users.newEmployee}
          </Link>
        )}
      </div>

      {/* Primary Tabs */}
      <div
        role="tablist"
        aria-label="Account categories"
        className="flex gap-2 border-b border-border-subtle"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'internal'}
          onClick={() => handleTabChange('internal')}
          className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition ${
            tab === 'internal'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-brand-900/60 hover:text-brand-900'
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>{t.users.internalTab}</span>
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-brand-900">
            {counts.internal.total}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={tab === 'farmers'}
          onClick={() => handleTabChange('farmers')}
          className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition ${
            tab === 'farmers'
              ? 'border-brand-600 text-brand-700'
              : 'border-transparent text-brand-900/60 hover:text-brand-900'
          }`}
        >
          <span>{t.users.farmersTab}</span>
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-semibold text-brand-900">
            {counts.farmers.total}
          </span>
        </button>
      </div>

      {/* Summary Counts */}
      {tab === 'internal' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-2xl border border-border-subtle bg-surface-card p-3.5">
            <p className="text-xs font-medium text-brand-900/60">Active</p>
            <p className="mt-1 text-xl font-semibold text-brand-900">{counts.internal.active}</p>
          </div>
          {INTERNAL_FILTER_ROLES.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => {
                setRoleFilter((prev) => (prev === r.code ? '' : r.code));
                setPage(1);
              }}
              className={`rounded-2xl border p-3.5 text-left transition ${
                roleFilter === r.code
                  ? 'border-brand-600 bg-brand-50'
                  : 'border-border-subtle bg-surface-card hover:bg-surface-muted/50'
              }`}
            >
              <p className="text-xs font-medium text-brand-900/60">{r.label}</p>
              <p className="mt-1 text-xl font-semibold text-brand-900">
                {counts.internal.byRole?.[r.code] || 0}
              </p>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <div className="rounded-2xl border border-border-subtle bg-surface-card px-4 py-3">
              <p className="text-xs font-medium text-brand-900/60">{t.users.active}</p>
              <p className="mt-0.5 text-xl font-semibold text-brand-900">{counts.farmers.active}</p>
            </div>
            <div className="rounded-2xl border border-border-subtle bg-surface-card px-4 py-3">
              <p className="text-xs font-medium text-brand-900/60">{t.users.deactivated}</p>
              <p className="mt-0.5 text-xl font-semibold text-brand-900">
                {counts.farmers.deactivated}
              </p>
            </div>
          </div>
          <p className="text-xs text-brand-900/65">{t.users.farmersNote}</p>
        </div>
      )}

      {/* One-time Password Reset Reveal */}
      {tempResetInfo && (
        <div
          role="status"
          className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950"
        >
          <p className="text-sm font-semibold">
            Password reset for {tempResetInfo.user.fullName} ({tempResetInfo.user.phone})
          </p>
          <p className="mt-0.5 text-xs text-emerald-900/80">
            All existing sessions were revoked. Share this one-time temporary password securely — it
            will not be shown again.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-white px-3 py-1.5 font-mono text-sm font-semibold text-brand-900 ring-1 ring-emerald-200 select-all">
              {tempResetInfo.temporaryPassword}
            </code>
            <button
              type="button"
              onClick={copyResetPassword}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => setTempResetInfo(null)}
              className="ml-auto text-xs font-medium text-emerald-900 underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <NoticeBanner
        notice={
          banner ? { tone: banner.type === 'error' ? 'error' : 'success', message: banner.text } : null
        }
        onDismiss={() => setBanner(null)}
      />

      {/* Search & Filters */}
      <FilterBar
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder={t.users.searchPlaceholder}
      >
        {tab === 'internal' && (
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by role"
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
          >
            <option value="">{t.users.allRoles}</option>
            {INTERNAL_FILTER_ROLES.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        )}

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
        >
          <option value="all">{t.users.allStatuses}</option>
          <option value="active">{t.users.active}</option>
          <option value="deactivated">{t.users.deactivated}</option>
        </select>
      </FilterBar>

      {/* Table Card */}
      <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        <DataTable
          columns={columns}
          rows={users}
          isLoading={usersQuery.isLoading}
          isError={usersQuery.isError}
          errorMessage={usersQuery.error?.message}
          emptyMessage={tab === 'internal' ? t.users.emptyInternal : t.users.emptyFarmers}
        />
        <Pagination
          page={pagination.page}
          limit={pagination.limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
          onLimitChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      </section>

      <ConfirmDialog
        open={Boolean(resetTarget)}
        title={
          isHi
            ? `${resetTarget?.fullName} का पासवर्ड रीसेट करें?`
            : `Reset password for ${resetTarget?.fullName}?`
        }
        description={
          isHi
            ? 'यह तुरंत पिछला पासवर्ड (किसी भी पूर्व अस्थायी पासवर्ड सहित) अमान्य कर देगा और सभी सक्रिय सत्र समाप्त कर देगा। कर्मचारी को नए उत्पन्न अस्थायी पासवर्ड से साइन इन करना होगा।'
            : 'This immediately invalidates the previous password (including any earlier temporary password) and revokes all active sessions. The user must sign in using the newly generated temporary credentials.'
        }
        confirmLabel={isHi ? 'पासवर्ड रीसेट करें' : 'Reset password'}
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        tone="danger"
        isPending={resetPwdMutation.isPending}
        onConfirm={() => {
          if (resetTarget && !resetPwdMutation.isPending) {
            resetPwdMutation.mutate(resetTarget.id);
          }
        }}
        onClose={() => !resetPwdMutation.isPending && setResetTarget(null)}
      />
    </div>
  );
}
