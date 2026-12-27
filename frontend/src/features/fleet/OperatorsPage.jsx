import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CalendarOff,
  CheckCircle2,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Unlink2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import { isValidPhoneInput } from '@/lib/phone';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import DataTable from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import { useDebouncedValue } from '@/features/masterData/useDebouncedValue';
import {
  addOperatorLeaveRequest,
  cancelOperatorLeaveRequest,
  createOperatorFromUserRequest,
  createOperatorRequest,
  linkOperatorUserRequest,
  listEquipmentCategoriesRequest,
  listOperatorsRequest,
  listUnlinkedOperatorUsersRequest,
  unlinkOperatorUserRequest,
  updateOperatorRequest,
} from './fleetApi';

function getStatusBadge(status, isHi) {
  if (status === 'ON_LEAVE') return { tone: 'amber', label: isHi ? 'छुट्टी पर' : 'On Leave' };
  if (status === 'INACTIVE') return { tone: 'slate', label: isHi ? 'निष्क्रिय' : 'Inactive' };
  return { tone: 'green', label: isHi ? 'सक्रिय' : 'Active' };
}

export default function OperatorsPage() {
  const { hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const canManage = hasPermission('operators:manage');
  const isOwner = hasRole('OWNER');
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('operators');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [status, setStatus] = useState('all');
  const [categoryId, setCategoryId] = useState('');
  const [unlinkedPage, setUnlinkedPage] = useState(1);
  const [unlinkedLimit, setUnlinkedLimit] = useState(10);

  const [notice, setNotice] = useState(null);

  // Manage existing operator drawer
  const [editing, setEditing] = useState(null);
  const [skillIds, setSkillIds] = useState([]);
  const [empStatus, setEmpStatus] = useState('ACTIVE');
  const [licenseNo, setLicenseNo] = useState('');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [drawerError, setDrawerError] = useState('');

  // Create offline operator drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLicense, setNewLicense] = useState('');
  const [newSkills, setNewSkills] = useState([]);
  const [createError, setCreateError] = useState('');

  // Connect existing login drawer
  const [linkTarget, setLinkTarget] = useState(null);
  const [userSearch, setUserSearch] = useState('');
  const debouncedUserSearch = useDebouncedValue(userSearch, 300);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [linkError, setLinkError] = useState('');

  // Create operator from unlinked login drawer
  const [fromUserTarget, setFromUserTarget] = useState(null);
  const [fromUserLicense, setFromUserLicense] = useState('');
  const [fromUserSkills, setFromUserSkills] = useState([]);
  const [fromUserError, setFromUserError] = useState('');

  // Owner-only unlink confirm dialog
  const [unlinkTarget, setUnlinkTarget] = useState(null);

  const categoriesQuery = useQuery({
    queryKey: ['equipment', 'categories'],
    queryFn: ({ signal }) => listEquipmentCategoriesRequest({ signal }),
    staleTime: 60_000,
  });

  const operatorsQuery = useQuery({
    queryKey: ['operators', 'list', { search: debouncedSearch, status, categoryId }],
    queryFn: ({ signal }) => listOperatorsRequest({ search: debouncedSearch, status, categoryId }, { signal }),
    enabled: tab === 'operators',
  });

  const unlinkedTabQuery = useQuery({
    queryKey: ['operators', 'unlinked-users', { search: debouncedSearch, page: unlinkedPage, limit: unlinkedLimit }],
    queryFn: ({ signal }) =>
      listUnlinkedOperatorUsersRequest(
        { search: debouncedSearch, page: unlinkedPage, limit: unlinkedLimit },
        { signal }
      ),
    enabled: canManage && tab === 'unlinked',
    placeholderData: (prev) => prev,
  });

  const hasLinkSearch = debouncedUserSearch.trim().length >= 2;
  const linkSearchQuery = useQuery({
    queryKey: ['operators', 'unlinked-users', { search: debouncedUserSearch.trim(), page: 1, limit: 10 }],
    queryFn: ({ signal }) =>
      listUnlinkedOperatorUsersRequest({ search: debouncedUserSearch.trim(), page: 1, limit: 10 }, { signal }),
    enabled: canManage && Boolean(linkTarget) && hasLinkSearch,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['operators'] });
    queryClient.invalidateQueries({ queryKey: ['bookings', 'availability'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      createOperatorRequest({
        fullName: newName.trim(),
        phone: newPhone.trim(),
        licenseNo: newLicense.trim() || null,
        employmentStatus: 'ACTIVE',
        skillCategoryIds: newSkills,
      }),
    onSuccess: (res) => {
      invalidateAll();
      setCreateOpen(false);
      setNotice({
        tone: 'success',
        message: isHi
          ? `ऑपरेटर "${res.operator.fullName}" जोड़ा गया।`
          : `Offline operator "${res.operator.fullName}" created.`,
      });
    },
    onError: (err) =>
      setCreateError(err.message || (isHi ? 'ऑपरेटर जोड़ा नहीं जा सका।' : 'Could not create operator.')),
  });

  const fromUserMutation = useMutation({
    mutationFn: () =>
      createOperatorFromUserRequest({
        userId: fromUserTarget.id,
        licenseNo: fromUserLicense.trim() || null,
        skillCategoryIds: fromUserSkills,
      }),
    onSuccess: (res) => {
      invalidateAll();
      setFromUserTarget(null);
      setNotice({
        tone: 'success',
        message: isHi
          ? `ऑपरेटर प्रोफ़ाइल "${res.operator.fullName}" बनाई और लॉगिन से जोड़ी गई।`
          : `Operator profile "${res.operator.fullName}" created and linked.`,
      });
    },
    onError: (err) =>
      setFromUserError(
        err.message || (isHi ? 'ऑपरेटर प्रोफ़ाइल बनाई नहीं जा सकी।' : 'Could not create operator profile.')
      ),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      updateOperatorRequest(editing.id, {
        employmentStatus: empStatus,
        licenseNo: licenseNo.trim() || null,
        skillCategoryIds: skillIds,
      }),
    onSuccess: (res) => {
      invalidateAll();
      setEditing(null);
      setNotice({
        tone: 'success',
        message: isHi
          ? `${res.operator.fullName} की जानकारी अपडेट हुई।`
          : `${res.operator.fullName} updated successfully.`,
      });
    },
    onError: (err) =>
      setDrawerError(err.message || (isHi ? 'ऑपरेटर अपडेट नहीं हो सका।' : 'Could not update operator.')),
  });

  const linkMutation = useMutation({
    mutationFn: () =>
      linkOperatorUserRequest(linkTarget.id, {
        userId: selectedUserId,
        identityConfirmed: true,
      }),
    onSuccess: (res) => {
      invalidateAll();
      setLinkTarget(null);
      setLinkError('');
      setNotice({
        tone: 'success',
        message: isHi
          ? `${res.operator.fullName} का लॉगिन खाता सफलतापूर्वक जोड़ा गया।`
          : `Login account linked to ${res.operator.fullName}.`,
      });
    },
    onError: (err) =>
      setLinkError(err.message || (isHi ? 'लॉगिन खाता जोड़ा नहीं जा सका।' : 'Could not link login account.')),
  });

  const unlinkMutation = useMutation({
    mutationFn: ({ op, reason }) => unlinkOperatorUserRequest(op.id, reason),
    onSuccess: (res) => {
      invalidateAll();
      setUnlinkTarget(null);
      setNotice({
        tone: 'success',
        message: isHi
          ? `${res.operator.fullName} से लॉगिन खाता अलग कर दिया गया।`
          : `Login account unlinked from ${res.operator.fullName}.`,
      });
    },
    onError: (err) => {
      setUnlinkTarget(null);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'लॉगिन खाता अलग नहीं हो सका।' : 'Could not unlink login account.'),
      });
    },
  });

  const addLeaveMutation = useMutation({
    mutationFn: () =>
      addOperatorLeaveRequest(editing.id, {
        startAt: new Date(leaveStart).toISOString(),
        endAt: new Date(leaveEnd).toISOString(),
        kind: 'LEAVE',
        reason: leaveReason.trim() || null,
      }),
    onSuccess: () => {
      setLeaveStart('');
      setLeaveEnd('');
      setLeaveReason('');
      setDrawerError('');
      invalidateAll();
      setEditing(null);
      setNotice({
        tone: 'success',
        message: isHi ? 'छुट्टी ब्लॉक सहेजा गया।' : 'Leave block added.',
      });
    },
    onError: (err) =>
      setDrawerError(err.message || (isHi ? 'छुट्टी ब्लॉक नहीं हो सकी।' : 'Could not add leave block.')),
  });

  const cancelLeaveMutation = useMutation({
    mutationFn: ({ opId, unavailId }) => cancelOperatorLeaveRequest(opId, unavailId),
    onSuccess: () => {
      invalidateAll();
      setNotice({
        tone: 'success',
        message: isHi ? 'छुट्टी ब्लॉक रद्द किया गया।' : 'Leave block cancelled.',
      });
    },
  });

  const operators = operatorsQuery.data?.operators || [];
  const categories = categoriesQuery.data?.categories || [];
  const activeCount = operators.filter((o) => o.employmentStatus === 'ACTIVE').length;
  const linkedCount = operators.filter((o) => o.hasLogin).length;
  const leaveBlocksCount = operators.reduce((s, o) => s + (o.upcomingUnavailability?.length || 0), 0);

  function handleCreateSubmit() {
    setCreateError('');
    if (newName.trim().length < 2) {
      setCreateError(isHi ? 'पूरा नाम कम से कम 2 अक्षरों का हो।' : 'Full name must be at least 2 characters.');
      return;
    }
    if (!isValidPhoneInput(newPhone.trim())) {
      setCreateError(
        isHi
          ? '6–9 से शुरू होने वाला मान्य 10 अंकों का भारतीय मोबाइल नंबर दर्ज करें।'
          : 'Enter a valid 10-digit Indian mobile number starting with 6–9.'
      );
      return;
    }
    createMutation.mutate();
  }

  const unlinkedColumns = [
    {
      key: 'user',
      header: isHi ? 'पंजीकृत ऑपरेटर खाता' : 'Registered Operator Login',
      render: (u) => (
        <div>
          <p className="font-semibold text-brand-900">{u.fullName}</p>
          <p className="text-xs text-brand-900/60">{u.phone}</p>
        </div>
      ),
    },
    {
      key: 'created',
      header: isHi ? 'बनाने की तिथि' : 'Created',
      render: (u) => (
        <span className="text-xs text-brand-900/65">
          {new Date(u.createdAt).toLocaleDateString('en-IN')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: isHi ? 'कार्रवाई' : 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (u) => (
        <button
          type="button"
          onClick={() => {
            setFromUserTarget(u);
            setFromUserLicense('');
            setFromUserSkills([]);
            setFromUserError('');
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
        >
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          {isHi ? 'ऑपरेटर प्रोफ़ाइल बनाएं' : 'Create Operator Profile'}
        </button>
      ),
    },
  ];

  const unlinkedPagination = unlinkedTabQuery.data?.pagination || {
    page: 1,
    limit: unlinkedLimit,
    total: 0,
    totalPages: 1,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'ऑपरेटर, कौशल और उपलब्धता' : 'Operators, Skills & Availability'}
        description={
          isHi
            ? 'प्रमाणित मशीन कौशल, छुट्टी ब्लॉक और ऑपरेटर लॉगिन खाते जोड़ें।'
            : 'Manage certified equipment skills, leave blocks, and linked operator login accounts.'
        }
        breadcrumbs={[
          { label: isHi ? 'मास्टर डेटा' : 'Master Data' },
          { label: isHi ? 'ऑपरेटर' : 'Operators' },
        ]}
        actions={
          canManage && (
            <button
              type="button"
              onClick={() => {
                setNewName('');
                setNewPhone('');
                setNewLicense('');
                setNewSkills([]);
                setCreateError('');
                setCreateOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'ऑपरेटर जोड़ें' : 'Add Operator'}
            </button>
          )
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={isHi ? 'कुल ऑपरेटर' : 'Total Operators'}
          value={operatorsQuery.data ? operators.length : undefined}
          sub={
            operatorsQuery.data
              ? isHi
                ? `${linkedCount} लॉगिन से जुड़े`
                : `${linkedCount} linked logins`
              : ''
          }
          icon={Users}
          loading={operatorsQuery.isLoading && tab === 'operators'}
        />
        <SummaryCard
          label={isHi ? 'सक्रिय' : 'Active'}
          value={operatorsQuery.data ? activeCount : undefined}
          icon={CheckCircle2}
          loading={operatorsQuery.isLoading && tab === 'operators'}
        />
        <SummaryCard
          label={isHi ? 'आगामी छुट्टी ब्लॉक' : 'Upcoming Leave Blocks'}
          value={operatorsQuery.data ? leaveBlocksCount : undefined}
          icon={CalendarOff}
          tone={leaveBlocksCount > 0 ? 'amber' : 'slate'}
          loading={operatorsQuery.isLoading && tab === 'operators'}
        />
      </div>

      {canManage && (
        <div className="flex items-center gap-2 border-b border-border-subtle">
          <button
            type="button"
            onClick={() => setTab('operators')}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === 'operators'
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-brand-900/65 hover:text-brand-900'
            }`}
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            {isHi ? 'ऑपरेटर' : 'Operators'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('unlinked');
              setUnlinkedPage(1);
            }}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === 'unlinked'
                ? 'border-brand-600 text-brand-700'
                : 'border-transparent text-brand-900/65 hover:text-brand-900'
            }`}
          >
            <Link2 className="h-4 w-4" aria-hidden="true" />
            {isHi ? 'अनलिंक्ड लॉगिन' : 'Unlinked Logins'}
          </button>
        </div>
      )}

      <FilterBar
        searchValue={search}
        onSearchChange={(val) => {
          setSearch(val);
          setUnlinkedPage(1);
        }}
        searchPlaceholder={
          tab === 'operators'
            ? isHi
              ? 'ऑपरेटर का नाम या फ़ोन खोजें...'
              : 'Search operator name or phone...'
            : isHi
              ? 'अनलिंक्ड ऑपरेटर लॉगिन खोजें...'
              : 'Search unlinked operator logins by name or phone...'
        }
      >
        {tab === 'operators' && (
          <>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label={isHi ? 'कौशल फ़िल्टर' : 'Skill filter'}
              className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
            >
              <option value="">{isHi ? 'सभी मशीन कौशल' : 'All machine skills'}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label={isHi ? 'स्थिति फ़िल्टर' : 'Status filter'}
              className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900"
            >
              <option value="all">{isHi ? 'सभी स्थितियां' : 'All statuses'}</option>
              <option value="ACTIVE">{isHi ? 'सक्रिय' : 'Active'}</option>
              <option value="ON_LEAVE">{isHi ? 'छुट्टी पर' : 'On Leave'}</option>
              <option value="INACTIVE">{isHi ? 'निष्क्रिय' : 'Inactive'}</option>
            </select>
          </>
        )}
      </FilterBar>

      {tab === 'unlinked' && canManage ? (
        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
          <DataTable
            columns={unlinkedColumns}
            rows={unlinkedTabQuery.data?.users || []}
            isLoading={unlinkedTabQuery.isLoading}
            isError={unlinkedTabQuery.isError}
            errorMessage={
              unlinkedTabQuery.error?.message ||
              (isHi ? 'अनलिंक्ड ऑपरेटर लॉगिन लोड नहीं हो सके।' : 'Failed to load unlinked operator logins.')
            }
            emptyMessage={
              isHi
                ? 'सभी सक्रिय ऑपरेटर लॉगिन पहले से ही प्रोफ़ाइल से जुड़े हैं।'
                : 'All active OPERATOR logins are already linked to operator profiles.'
            }
          />
          <Pagination
            page={unlinkedPagination.page}
            limit={unlinkedPagination.limit}
            total={unlinkedPagination.total}
            totalPages={unlinkedPagination.totalPages}
            onPageChange={setUnlinkedPage}
            onLimitChange={(next) => {
              setUnlinkedLimit(next);
              setUnlinkedPage(1);
            }}
          />
        </div>
      ) : operatorsQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-brand-900/60">
          <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
          {isHi ? 'ऑपरेटर लोड हो रहे हैं...' : 'Loading operators...'}
        </div>
      ) : operatorsQuery.isError ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
          {operatorsQuery.error?.message || (isHi ? 'ऑपरेटर लोड नहीं हो सके।' : 'Failed to load operators.')}
        </div>
      ) : operators.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border-subtle bg-surface-card p-10 text-center text-sm text-brand-900/60">
          {isHi ? 'कोई ऑपरेटर नहीं मिला।' : 'No operators match your filters.'}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
          <DataTable
            columns={[
              {
                key: 'operator',
                header: isHi ? 'ऑपरेटर' : 'Operator',
                headerClassName: 'whitespace-nowrap',
                render: (op) => (
                  <div className="min-w-[180px] space-y-0.5">
                    <p className="text-[13px] font-semibold text-brand-900">{op.fullName}</p>
                    <p className="text-[11.5px] text-brand-900/55 tabular-nums">
                      {op.phone}
                      {op.licenseNo ? ` · ${op.licenseNo}` : ''}
                    </p>
                    {op.hasLogin && op.linkedUser && op.linkedUser.phone !== op.phone && (
                      <p className="text-[11px] font-medium text-amber-700">
                        {isHi ? 'लॉगिन फ़ोन अलग:' : 'Login phone differs:'} {op.linkedUser.phone}
                      </p>
                    )}
                    {op.upcomingUnavailability.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {op.upcomingUnavailability.map((u) => (
                          <span
                            key={u.id}
                            className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-800"
                          >
                            {isHi ? 'छुट्टी:' : 'Leave:'} {new Date(u.startAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => cancelLeaveMutation.mutate({ opId: op.id, unavailId: u.id })}
                                className="text-red-700 hover:text-red-900"
                                aria-label={isHi ? 'छुट्टी रद्द करें' : 'Cancel leave'}
                              >
                                <Trash2 className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'skills',
                header: isHi ? 'मशीन कौशल' : 'Skills',
                render: (op) =>
                  op.skills.length === 0 ? (
                    <span className="text-xs text-slate-400">—</span>
                  ) : (
                    <div className="flex max-w-[260px] flex-wrap items-center gap-1">
                      {op.skills.slice(0, 3).map((s) => (
                        <span
                          key={s.categoryId}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700"
                        >
                          {s.name}
                        </span>
                      ))}
                      {op.skills.length > 3 && (
                        <span
                          title={op.skills.slice(3).map((s) => s.name).join(', ')}
                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500"
                        >
                          +{op.skills.length - 3}
                        </span>
                      )}
                    </div>
                  ),
              },
              {
                key: 'wages',
                header: isHi ? 'मज़दूरी दर' : 'Wage Rate',
                headerClassName: 'whitespace-nowrap',
                cellClassName: 'whitespace-nowrap',
                render: (op) =>
                  op.currentWages.length === 0 ? (
                    <span className="text-xs text-slate-400">—</span>
                  ) : (
                    <span className="text-[12.5px] font-medium text-brand-900/80 tabular-nums">
                      {op.currentWages.map((w) => `₹${Number(w.rate)}/${w.basis === 'HOUR' ? 'hr' : w.basis === 'ACRE' ? 'ac' : 'day'}`).join(' · ')}
                    </span>
                  ),
              },
              {
                key: 'status',
                header: isHi ? 'स्थिति' : 'Status',
                headerClassName: 'whitespace-nowrap',
                cellClassName: 'whitespace-nowrap',
                render: (op) => {
                  const badge = getStatusBadge(op.employmentStatus, isHi);
                  return (
                    <div className="flex flex-col items-start gap-1">
                      <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                      <span className="text-[10.5px] text-brand-900/50">
                        {op.hasLogin ? (isHi ? 'लॉगिन जुड़ा' : 'Login linked') : isHi ? 'ऑफ़लाइन प्रोफ़ाइल' : 'Offline profile'}
                      </span>
                    </div>
                  );
                },
              },
              ...(canManage
                ? [
                    {
                      key: 'actions',
                      header: isHi ? 'कार्रवाई' : 'Actions',
                      headerClassName: 'whitespace-nowrap text-right',
                      cellClassName: 'whitespace-nowrap text-right',
                      render: (op) => (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(op);
                              setSkillIds(op.skills.map((s) => s.categoryId));
                              setEmpStatus(op.employmentStatus);
                              setLicenseNo(op.licenseNo || '');
                              setLeaveStart('');
                              setLeaveEnd('');
                              setLeaveReason('');
                              setDrawerError('');
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-medium text-brand-900 transition hover:bg-surface-muted"
                          >
                            <Pencil className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
                            {isHi ? 'प्रबंधित करें' : 'Manage'}
                          </button>
                          {!op.hasLogin && (
                            <button
                              type="button"
                              disabled={!op.isActive}
                              onClick={() => {
                                setLinkTarget(op);
                                setUserSearch(op.phone || '');
                                setSelectedUserId(null);
                                setIdentityConfirmed(false);
                                setLinkError('');
                              }}
                              title={isHi ? 'लॉगिन जोड़ें' : 'Connect login account'}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-brand-200 bg-brand-50 text-brand-700 transition hover:bg-brand-100 disabled:opacity-50"
                            >
                              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {op.hasLogin && isOwner && (
                            <button
                              type="button"
                              onClick={() => setUnlinkTarget(op)}
                              title={isHi ? 'लॉगिन अलग करें' : 'Unlink login account'}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-slate-400 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              <Unlink2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
            rows={operators}
            isLoading={operatorsQuery.isLoading}
            isError={operatorsQuery.isError}
            errorMessage={operatorsQuery.error?.message || (isHi ? 'ऑपरेटर लोड नहीं हो सके।' : 'Failed to load operators.')}
            emptyMessage={isHi ? 'कोई ऑपरेटर नहीं मिला।' : 'No operators match your filters.'}
            minWidthClass="min-w-[820px]"
          />
        </div>
      )}

      {/* Create Offline Operator Drawer */}
      <FormDrawer
        open={createOpen}
        title={isHi ? 'नया ऑपरेटर जोड़ें' : 'Add Offline Operator'}
        subtitle={
          isHi
            ? 'बिना लॉगिन खाते के ऑपरेटर प्रोफ़ाइल बनाएं। बाद में लॉगिन खाता जोड़ा जा सकता है।'
            : 'Create an operator business profile without a login account. A login can be linked later.'
        }
        onClose={() => !createMutation.isPending && setCreateOpen(false)}
      >
        <div className="space-y-4">
          {createError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{createError}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'पूरा नाम' : 'Full Name'} <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'मोबाइल नंबर' : 'Mobile Number'} <span className="text-red-600">*</span>
            </label>
            <div className="flex overflow-hidden rounded-xl border border-border-subtle bg-white focus-within:border-brand-600">
              <span className="flex items-center border-r border-border-subtle bg-surface-muted px-3 text-sm font-medium text-brand-900/80">
                +91
              </span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder={isHi ? '10 अंकों का मोबाइल नंबर' : '10-digit mobile number'}
                className="h-11 w-full px-3 text-sm focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'लाइसेंस नंबर (वैकल्पिक)' : 'License No. (Optional)'}
            </label>
            <input
              type="text"
              value={newLicense}
              onChange={(e) => setNewLicense(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'प्रमाणित मशीन कौशल' : 'Certified Equipment Skills'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((c) => {
                const checked = newSkills.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                      checked ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-border-subtle bg-white text-brand-900/75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setNewSkills((prev) =>
                          checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                        )
                      }
                      className="h-4 w-4 rounded border-border-subtle text-brand-600"
                    />
                    <span>{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={createMutation.isPending}
              className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900"
            >
              {isHi ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={createMutation.isPending}
              onClick={handleCreateSubmit}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isHi ? 'ऑपरेटर बनाएं' : 'Create Operator'}
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Create Operator Profile from Unlinked Login Drawer */}
      <FormDrawer
        open={Boolean(fromUserTarget)}
        title={isHi ? 'ऑपरेटर प्रोफ़ाइल बनाएं' : 'Create Operator Profile'}
        subtitle={fromUserTarget ? `${fromUserTarget.fullName} · ${fromUserTarget.phone}` : ''}
        onClose={() => !fromUserMutation.isPending && setFromUserTarget(null)}
      >
        <div className="space-y-4">
          {fromUserError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{fromUserError}</span>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'लाइसेंस नंबर (वैकल्पिक)' : 'License No. (Optional)'}
            </label>
            <input
              type="text"
              value={fromUserLicense}
              onChange={(e) => setFromUserLicense(e.target.value)}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'प्रमाणित मशीन कौशल' : 'Certified Equipment Skills'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {categories.map((c) => {
                const checked = fromUserSkills.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                      checked ? 'border-brand-600 bg-brand-50 text-brand-900' : 'border-border-subtle bg-white text-brand-900/75'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setFromUserSkills((prev) =>
                          checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                        )
                      }
                      className="h-4 w-4 rounded border-border-subtle text-brand-600"
                    />
                    <span>{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setFromUserTarget(null)}
              disabled={fromUserMutation.isPending}
              className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900"
            >
              {isHi ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={fromUserMutation.isPending}
              onClick={() => fromUserMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {fromUserMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isHi ? 'बनाएं और जोड़ें' : 'Create & Link'}
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Connect Login Account Drawer */}
      <FormDrawer
        open={Boolean(linkTarget)}
        title={isHi ? 'लॉगिन खाता जोड़ें' : 'Connect Login Account'}
        subtitle={
          linkTarget
            ? isHi
              ? `${linkTarget.fullName} (${linkTarget.phone}) से जोड़ने हेतु OPERATOR लॉगिन खोजें।`
              : `Search eligible OPERATOR logins to connect to ${linkTarget.fullName} (${linkTarget.phone}).`
            : ''
        }
        onClose={() => !linkMutation.isPending && setLinkTarget(null)}
      >
        {linkTarget && (
          <div className="space-y-4">
            {linkError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{linkError}</span>
              </div>
            )}

            <input
              type="search"
              value={userSearch}
              onChange={(e) => {
                setUserSearch(e.target.value);
                setSelectedUserId(null);
                setIdentityConfirmed(false);
              }}
              placeholder={isHi ? 'फ़ोन या नाम से खोजें (न्यूनतम 2 अक्षर)...' : 'Search by phone or name (min 2 chars)...'}
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none"
            />

            {!hasLinkSearch ? (
              <p className="rounded-xl border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-brand-900/60">
                {isHi
                  ? 'मिलते हुए OPERATOR खाते खोजने के लिए फ़ोन या नाम दर्ज करें।'
                  : 'Enter a phone number or name to search eligible OPERATOR login accounts.'}
              </p>
            ) : linkSearchQuery.isLoading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-brand-900/60">
                <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
                {isHi ? 'खोजा जा रहा है...' : 'Searching...'}
              </div>
            ) : (linkSearchQuery.data?.users || []).length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-subtle px-4 py-6 text-center text-xs text-brand-900/60">
                {isHi
                  ? `“${debouncedUserSearch.trim()}” से मेल खाने वाला कोई अनलिंक्ड OPERATOR खाता नहीं मिला।`
                  : `No unlinked OPERATOR login matches “${debouncedUserSearch.trim()}”.`}
              </p>
            ) : (
              <div className="space-y-3">
                <ul className="space-y-2">
                  {(linkSearchQuery.data?.users || []).map((u) => {
                    const phoneMatch = u.phone === linkTarget.phone;
                    const nameMatch =
                      String(u.fullName || '').trim().toLowerCase() ===
                      String(linkTarget.fullName || '').trim().toLowerCase();
                    const isSelected = selectedUserId === u.id;
                    return (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUserId(u.id);
                            setIdentityConfirmed(false);
                          }}
                          className={`w-full rounded-xl border px-3.5 py-3 text-left transition ${
                            isSelected
                              ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600'
                              : 'border-border-subtle bg-white hover:bg-surface-muted/40'
                          }`}
                        >
                          <p className="text-sm font-semibold text-brand-900">{u.fullName}</p>
                          <p className="text-xs text-brand-900/65">{u.phone}</p>
                          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                            <StatusBadge tone={phoneMatch ? 'green' : 'amber'}>
                              {isHi
                                ? phoneMatch
                                  ? 'फ़ोन मेल खाता है'
                                  : 'फ़ोन अलग है (दोनों रिकॉर्ड अपरिवर्तित रहेंगे)'
                                : phoneMatch
                                  ? 'Phone matches'
                                  : 'Phone differs (neither record overwritten)'}
                            </StatusBadge>
                            <StatusBadge tone={nameMatch ? 'green' : 'amber'}>
                              {isHi
                                ? nameMatch
                                  ? 'नाम मेल खाता है'
                                  : 'नाम अलग है'
                                : nameMatch
                                  ? 'Name matches'
                                  : 'Name differs'}
                            </StatusBadge>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {selectedUserId && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-950">
                    <input
                      type="checkbox"
                      checked={identityConfirmed}
                      onChange={(e) => setIdentityConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-amber-400 text-brand-600"
                    />
                    <span>
                      {isHi ? (
                        <>
                          मैंने स्पष्ट रूप से सत्यापित किया है कि यह OPERATOR लॉगिन खाता{' '}
                          <strong>{linkTarget.fullName}</strong> का ही है।
                        </>
                      ) : (
                        <>
                          I explicitly verified this OPERATOR login account belongs to{' '}
                          <strong>{linkTarget.fullName}</strong>.
                        </>
                      )}
                    </span>
                  </label>
                )}

                <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
                  <button
                    type="button"
                    onClick={() => setLinkTarget(null)}
                    disabled={linkMutation.isPending}
                    className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900"
                  >
                    {isHi ? 'रद्द करें' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={!selectedUserId || !identityConfirmed || linkMutation.isPending}
                    onClick={() => linkMutation.mutate()}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
                  >
                    {linkMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    {isHi ? 'लॉगिन जोड़ें' : 'Connect Login Account'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </FormDrawer>

      {/* Manage Skills & Leave Drawer */}
      <FormDrawer
        open={Boolean(editing)}
        title={editing ? `${editing.fullName}` : ''}
        subtitle={
          isHi
            ? 'प्रमाणित कौशल, स्थिति या छुट्टी ब्लॉक अपडेट करें।'
            : 'Update certified skills, status, or add a leave/unavailability block.'
        }
        onClose={() => setEditing(null)}
      >
        <div className="space-y-6">
          {drawerError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{drawerError}</span>
            </div>
          )}

          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                  {isHi ? 'स्थिति' : 'Status'}
                </label>
                <select
                  value={empStatus}
                  onChange={(e) => setEmpStatus(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                >
                  <option value="ACTIVE">{isHi ? 'सक्रिय' : 'Active'}</option>
                  <option value="ON_LEAVE">{isHi ? 'छुट्टी पर' : 'On Leave'}</option>
                  <option value="INACTIVE">{isHi ? 'निष्क्रिय' : 'Inactive'}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                  {isHi ? 'लाइसेंस नंबर' : 'License No.'}
                </label>
                <input
                  type="text"
                  value={licenseNo}
                  onChange={(e) => setLicenseNo(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'प्रमाणित मशीन कौशल' : 'Certified Equipment Skills'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {categories.map((c) => {
                  const checked = skillIds.includes(c.id);
                  return (
                    <label
                      key={c.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                        checked
                          ? 'border-brand-600 bg-brand-50 text-brand-900'
                          : 'border-border-subtle bg-white text-brand-900/75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSkillIds((prev) =>
                            checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                          )
                        }
                        className="h-4 w-4 rounded border-border-subtle text-brand-600"
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              disabled={updateMutation.isPending}
              onClick={() => updateMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {updateMutation.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isHi ? 'कौशल और स्थिति सहेजें' : 'Save Skills & Status'}
            </button>
          </div>

          <div className="space-y-3 border-t border-border-subtle pt-5">
            <h3 className="text-sm font-semibold text-brand-900">
              {isHi ? 'छुट्टी / अनुपलब्धता ब्लॉक जोड़ें' : 'Add Leave / Unavailability Block'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-brand-900/75">
                  {isHi ? 'प्रारंभ' : 'From'}
                </label>
                <input
                  type="datetime-local"
                  value={leaveStart}
                  onChange={(e) => setLeaveStart(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-brand-900/75">
                  {isHi ? 'समाप्ति' : 'To'}
                </label>
                <input
                  type="datetime-local"
                  value={leaveEnd}
                  onChange={(e) => setLeaveEnd(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-xs"
                />
              </div>
            </div>
            <input
              type="text"
              placeholder={isHi ? 'कारण (वैकल्पिक)' : 'Reason (optional)'}
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />
            <button
              type="button"
              disabled={!leaveStart || !leaveEnd || addLeaveMutation.isPending}
              onClick={() => addLeaveMutation.mutate()}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-600 bg-white px-4 text-xs font-semibold text-brand-700 hover:bg-brand-50 disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {isHi ? 'छुट्टी ब्लॉक करें' : 'Block Availability'}
            </button>
          </div>
        </div>
      </FormDrawer>

      {/* Owner-only Unlink Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(unlinkTarget)}
        title={
          isHi
            ? `${unlinkTarget?.fullName} से लॉगिन अलग करें?`
            : `Unlink login from ${unlinkTarget?.fullName}?`
        }
        description={
          isHi
            ? 'कौशल, मज़दूरी दरें, छुट्टी रिकॉर्ड और ऐतिहासिक कार्य सुरक्षित रहेंगे। चालू (IN_PROGRESS) कार्य होने पर अलग करना अवरुद्ध रहेगा। भविष्य के निर्धारित कार्य प्रोफ़ाइल पर रहेंगे, लेकिन यह लॉगिन उन्हें नहीं देख पाएगा।'
            : 'Skills, wage rates, leave records, and historical jobs are preserved. Unlinking is blocked during any IN_PROGRESS job. Future scheduled assignments stay on the operator profile, but this login immediately loses access to them.'
        }
        confirmLabel={isHi ? 'लॉगिन अलग करें' : 'Unlink Login'}
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'कारण' : 'Reason'}
        reasonPlaceholder={
          isHi ? 'जैसे: गलत कर्मचारी से जुड़ा खाता' : 'e.g. Linked to wrong employee account'
        }
        tone="danger"
        requireReason
        isPending={unlinkMutation.isPending}
        onConfirm={(reason) => unlinkMutation.mutate({ op: unlinkTarget, reason })}
        onClose={() => !unlinkMutation.isPending && setUnlinkTarget(null)}
      />
    </div>
  );
}
