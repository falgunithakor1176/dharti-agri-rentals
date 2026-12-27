import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Tractor,
  Wrench,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import Pagination from '@/components/ui/Pagination';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { useDebouncedValue } from '@/features/masterData/useDebouncedValue';
import {
  createEquipmentRequest,
  deactivateEquipmentRequest,
  listEquipmentCategoriesRequest,
  listEquipmentRequest,
  reactivateEquipmentRequest,
  restoreEquipmentRequest,
  updateEquipmentRequest,
} from './fleetApi';
import { buildEquipmentFormSchema } from './equipmentSchemas';

function getStatusBadge(status, isHi) {
  if (status === 'OUT_OF_SERVICE') {
    return { tone: 'amber', label: isHi ? 'सेवा से बाहर' : 'Out of Service' };
  }
  if (status === 'RETIRED') {
    return { tone: 'slate', label: isHi ? 'सेवानिवृत्त' : 'Retired' };
  }
  return { tone: 'green', label: isHi ? 'सेवा में' : 'In Service' };
}

function getKindLabel(kind, isHi) {
  if (kind === 'MACHINE') return isHi ? 'मशीन' : 'MACHINE';
  if (kind === 'IMPLEMENT') return isHi ? 'यंत्र' : 'IMPLEMENT';
  if (kind === 'TOOL') return isHi ? 'छोटा उपकरण' : 'TOOL';
  return kind;
}

export default function EquipmentPage() {
  const { hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const canManage = hasPermission('equipment:manage');
  const isOwner = hasRole('OWNER');
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [categoryId, setCategoryId] = useState('');
  const [kind, setKind] = useState('all');
  const [status, setStatus] = useState('all');
  const [active, setActive] = useState('active');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  const [notice, setNotice] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [formError, setFormError] = useState('');
  const [toggleTarget, setToggleTarget] = useState(null);
  const [restoreTarget, setRestoreTarget] = useState(null);

  const isEdit = Boolean(editing);
  const initialStatus = editing?.status || 'IN_SERVICE';

  const schema = useMemo(
    () => buildEquipmentFormSchema({ isEdit, initialStatus, isHi }),
    [isEdit, initialStatus, isHi]
  );

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      categoryId: '',
      assetCode: '',
      name: '',
      brandModel: '',
      status: 'IN_SERVICE',
      tracksHours: true,
      consumesFuel: true,
      currentHours: '0.00',
      serviceIntervalHours: '',
      purchaseYear: '',
      notes: '',
      reason: '',
    },
  });

  useEffect(() => {
    if (!drawerOpen) return;
    setFormError('');
    reset({
      categoryId: editing?.categoryId || '',
      assetCode: editing?.assetCode || '',
      name: editing?.name || '',
      brandModel: editing?.brandModel || '',
      status: editing?.status || 'IN_SERVICE',
      tracksHours: editing ? Boolean(editing.tracksHours) : true,
      consumesFuel: editing ? Boolean(editing.consumesFuel) : true,
      currentHours: editing?.currentHours ?? '0.00',
      serviceIntervalHours: editing?.serviceIntervalHours ?? '',
      purchaseYear: editing?.purchaseYear ? String(editing.purchaseYear) : '',
      notes: editing?.notes || '',
      reason: '',
    });
  }, [drawerOpen, editing, reset]);

  const categoriesQuery = useQuery({
    queryKey: ['equipment', 'categories'],
    queryFn: ({ signal }) => listEquipmentCategoriesRequest({ signal }),
    staleTime: 60_000,
  });

  const equipmentQuery = useQuery({
    queryKey: ['equipment', 'list', { search: debouncedSearch, categoryId, kind, status, active, page, limit }],
    queryFn: ({ signal }) =>
      listEquipmentRequest(
        { search: debouncedSearch, categoryId, kind, status, active, page, limit },
        { signal }
      ),
    placeholderData: (prev) => prev,
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['equipment'] });
    queryClient.invalidateQueries({ queryKey: ['bookings', 'availability'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const categories = categoriesQuery.data?.categories || [];
  const selectedCategoryId = watch('categoryId');
  const selectedStatus = watch('status');
  const tracksHours = watch('tracksHours');
  const statusChanged = isEdit && selectedStatus !== initialStatus;

  // Auto-default tracksHours from category when creating a new unit
  useEffect(() => {
    if (!drawerOpen || isEdit || !selectedCategoryId) return;
    const cat = categories.find((c) => String(c.id) === String(selectedCategoryId));
    if (cat) {
      setValue('tracksHours', Boolean(cat.tracksHours));
      setValue('consumesFuel', Boolean(cat.consumesFuel));
    }
  }, [selectedCategoryId, drawerOpen, isEdit, categories, setValue]);

  const saveMutation = useMutation({
    mutationFn: (values) => {
      const payload = {
        categoryId: values.categoryId,
        assetCode: values.assetCode.trim().toUpperCase(),
        name: values.name.trim(),
        brandModel: values.brandModel.trim() || null,
        // Keep status unchanged on ordinary edit when unit is RETIRED (restoration uses /restore)
        status: isEdit && initialStatus === 'RETIRED' ? 'RETIRED' : values.status,
        tracksHours: Boolean(values.tracksHours),
        consumesFuel: Boolean(values.consumesFuel),
        currentHours: values.currentHours.trim() === '' ? '0.00' : values.currentHours.trim(),
        serviceIntervalHours:
          values.serviceIntervalHours.trim() === '' ? null : values.serviceIntervalHours.trim(),
        purchaseYear: values.purchaseYear.trim() ? Number(values.purchaseYear.trim()) : null,
        notes: values.notes.trim() || null,
        ...(isEdit && values.reason.trim() ? { reason: values.reason.trim() } : {}),
      };
      return isEdit
        ? updateEquipmentRequest(editing.id, payload)
        : createEquipmentRequest(payload);
    },
    onSuccess: (res) => {
      const eq = res.equipment;
      invalidateAll();
      setNotice({
        tone: 'success',
        message: isEdit
          ? statusChanged
            ? isHi
              ? `${eq.assetCode} की स्थिति "${getStatusBadge(eq.status, true).label}" में अपडेट की गई।`
              : `${eq.assetCode} status updated to ${getStatusBadge(eq.status, false).label}.`
            : isHi
              ? `${eq.assetCode} का विवरण सहेजा गया।`
              : `${eq.assetCode} updated successfully.`
          : isHi
            ? `${eq.assetCode} (${eq.name}) बेड़े में जोड़ा गया।`
            : `${eq.assetCode} (${eq.name}) added to fleet.`,
      });
      setDrawerOpen(false);
      setEditing(null);
    },
    onError: (err) => {
      if (err.code === 'EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS' && err.details?.assignments?.length) {
        const list = err.details.assignments.map((a) => a.bookingNo).join(', ');
        setFormError(
          isHi
            ? `सक्रिय बुकिंग (${list}) होने के कारण यह बदलाव नहीं किया जा सकता। पहले उन्हें पुनर्निर्धारित करें।`
            : `${err.message} Active booking(s): ${list}.`
        );
        return;
      }
      setFormError(err.message || (isHi ? 'उपकरण सहेजा नहीं जा सका।' : 'Could not save equipment.'));
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ unit, reason }) =>
      unit.isActive ? deactivateEquipmentRequest(unit.id, reason) : reactivateEquipmentRequest(unit.id),
    onSuccess: (res, vars) => {
      invalidateAll();
      const eq = res.equipment;
      setToggleTarget(null);
      setNotice({
        tone: 'success',
        message: vars.unit.isActive
          ? isHi
            ? `${eq.assetCode} को निष्क्रिय किया गया।`
            : `${eq.assetCode} deactivated.`
          : eq.status === 'RETIRED'
            ? isHi
              ? `${eq.assetCode} पुनः सक्रिय हुआ, लेकिन स्थिति अभी भी "सेवानिवृत्त" है।`
              : `${eq.assetCode} reactivated. Operational status remains Retired until explicitly restored by the Owner.`
            : isHi
              ? `${eq.assetCode} पुनः सक्रिय किया गया।`
              : `${eq.assetCode} reactivated.`,
      });
    },
    onError: (err) => {
      setToggleTarget(null);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'स्थिति बदली नहीं जा सकी।' : 'Could not update equipment state.'),
      });
    },
  });

  const restoreMutation = useMutation({
    mutationFn: ({ unit, reason }) => restoreEquipmentRequest(unit.id, reason),
    onSuccess: (res) => {
      invalidateAll();
      const eq = res.equipment;
      setRestoreTarget(null);
      setNotice({
        tone: 'success',
        message: isHi
          ? `${eq.assetCode} को सफलतापूर्वक "सेवा में" पुनर्स्थापित किया गया।`
          : `${eq.assetCode} restored to In Service.`,
      });
    },
    onError: (err) => {
      setRestoreTarget(null);
      setNotice({
        tone: 'error',
        message: err.message || (isHi ? 'उपकरण पुनर्स्थापित नहीं हो सका।' : 'Could not restore equipment.'),
      });
    },
  });

  const counts = equipmentQuery.data?.counts;
  const rows = equipmentQuery.data?.equipment || [];
  const pagination = equipmentQuery.data?.pagination || { page: 1, limit, total: 0, totalPages: 1 };

  // Role-based status options inside edit/create drawer
  const allowedStatusOptions = useMemo(() => {
    if (isEdit && initialStatus === 'RETIRED') {
      return [{ value: 'RETIRED', label: isHi ? 'सेवानिवृत्त' : 'Retired' }];
    }
    const opts = [
      { value: 'IN_SERVICE', label: isHi ? 'सेवा में' : 'In Service' },
      { value: 'OUT_OF_SERVICE', label: isHi ? 'सेवा से बाहर' : 'Out of Service' },
    ];
    if (isOwner) {
      opts.push({ value: 'RETIRED', label: isHi ? 'सेवानिवृत्त' : 'Retired' });
    }
    return opts;
  }, [isEdit, initialStatus, isOwner, isHi]);

  const columns = [
    {
      key: 'asset',
      header: isHi ? 'उपकरण' : 'Asset',
      render: (e) => (
        <div className="flex items-center gap-3">
          {e.imagePath && (
            <img
              src={e.imagePath}
              alt={e.categoryName}
              className="h-10 w-12 shrink-0 rounded-lg object-cover ring-1 ring-border-subtle"
              loading="lazy"
            />
          )}
          <div className="min-w-0">
            <p className="font-semibold text-brand-900">
              {e.assetCode} · {e.name}
            </p>
            <p className="text-xs text-brand-900/60">
              {e.brandModel || e.categoryName}
              {e.purchaseYear ? ` · ${e.purchaseYear}` : ''}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: isHi ? 'श्रेणी' : 'Category',
      render: (e) => (
        <div>
          <p className="font-medium text-brand-900">{e.categoryName}</p>
          <p className="text-[11px] uppercase text-brand-900/50">{getKindLabel(e.categoryKind, isHi)}</p>
        </div>
      ),
    },
    {
      key: 'hours',
      header: isHi ? 'इंजन घंटे' : 'Engine Hours',
      render: (e) =>
        e.tracksHours ? (
          <div>
            <p className="font-semibold text-brand-900">
              {e.currentHours} {isHi ? 'घं' : 'hrs'}
            </p>
            {e.serviceIntervalHours ? (
              <p className="text-[11px] text-brand-900/55">
                {isHi
                  ? `हर ${e.serviceIntervalHours} घं में सर्विस`
                  : `Service every ${e.serviceIntervalHours}h`}
              </p>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-brand-900/50">{isHi ? 'मीटर रहित' : 'Not metered'}</span>
        ),
    },
    {
      key: 'status',
      header: isHi ? 'स्थिति' : 'Status',
      render: (e) => {
        const badge = getStatusBadge(e.status, isHi);
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            {!e.isActive && (
              <StatusBadge tone="red">{isHi ? 'निष्क्रिय' : 'Archived'}</StatusBadge>
            )}
          </div>
        );
      },
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: isHi ? 'कार्रवाई' : 'Actions',
            headerClassName: 'text-right',
            cellClassName: 'text-right',
            render: (e) => (
              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(e);
                    setDrawerOpen(true);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted focus:outline-none focus:ring-2 focus:ring-brand-600/30"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {isHi ? 'संपादित' : 'Edit'}
                </button>
                {isOwner && e.status === 'RETIRED' && (
                  <button
                    type="button"
                    onClick={() => setRestoreTarget(e)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 focus:outline-none focus:ring-2 focus:ring-brand-600/30"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    {isHi ? 'पुनर्स्थापित' : 'Restore'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setToggleTarget(e)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-brand-600/30 ${
                    e.isActive
                      ? 'border-border-subtle bg-white text-red-700 hover:border-red-200 hover:bg-red-50'
                      : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" aria-hidden="true" />
                  {e.isActive
                    ? isHi
                      ? 'निष्क्रिय'
                      : 'Deactivate'
                    : isHi
                      ? 'सक्रिय करें'
                      : 'Reactivate'}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'बेड़ा और उपकरण' : 'Fleet & Equipment'}
        description={
          isHi
            ? 'ट्रैक्टर, कृषि यंत्र, कंबाइन हार्वेस्टर, स्ट्रॉ रीपर और छोटे उपकरण प्रबंधित करें।'
            : 'Track tractors, implements, combine harvesters, straw reapers, and small tools.'
        }
        breadcrumbs={[
          { label: isHi ? 'मास्टर डेटा' : 'Master Data' },
          { label: isHi ? 'उपकरण' : 'Equipment' },
        ]}
        actions={
          canManage && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setDrawerOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-600/30"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'उपकरण जोड़ें' : 'Add Equipment'}
            </button>
          )
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={isHi ? 'कुल सक्रिय इकाइयां' : 'Total Fleet Units'}
          value={counts?.total_active}
          sub={isHi ? `${categories.length} श्रेणियां` : `${categories.length} categories`}
          icon={Tractor}
          loading={equipmentQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'सेवा में' : 'In Service'}
          value={counts?.in_service}
          sub={isHi ? 'शेड्यूलिंग के लिए तैयार' : 'Ready for scheduling'}
          icon={CheckCircle2}
          loading={equipmentQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'सेवा से बाहर' : 'Out of Service'}
          value={counts?.out_of_service}
          sub={
            counts
              ? isHi
                ? `सर्विस या खराबी में · ${counts.retired} सेवानिवृत्त`
                : `Under service/breakdown · ${counts.retired} retired`
              : ''
          }
          icon={Wrench}
          tone={counts?.out_of_service > 0 ? 'amber' : 'brand'}
          loading={equipmentQuery.isLoading}
        />
      </div>

      {/* Category strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setCategoryId((prev) => (prev === c.id ? '' : c.id));
              setPage(1);
            }}
            className={`rounded-xl border p-3 text-left transition focus:outline-none focus:ring-2 focus:ring-brand-600/30 ${
              categoryId === c.id
                ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                : 'border-border-subtle bg-surface-card hover:bg-surface-muted/50'
            }`}
          >
            <p className="truncate text-[11px] font-medium text-brand-900/65">{c.name}</p>
            <p className="mt-1 text-lg font-semibold text-brand-900">{c.totalUnits}</p>
          </button>
        ))}
      </div>

      <div className="space-y-3">
        <FilterBar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder={
            isHi ? 'एसेट कोड, नाम या मॉडल खोजें...' : 'Search asset code, name, or model...'
          }
        >
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
            aria-label={isHi ? 'प्रकार फ़िल्टर' : 'Kind filter'}
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
          >
            <option value="all">{isHi ? 'सभी प्रकार' : 'All kinds'}</option>
            <option value="MACHINE">{isHi ? 'मशीनें' : 'Machines'}</option>
            <option value="IMPLEMENT">{isHi ? 'यंत्र' : 'Implements'}</option>
            <option value="TOOL">{isHi ? 'छोटे उपकरण' : 'Small Tools'}</option>
          </select>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label={isHi ? 'संचालन स्थिति फ़िल्टर' : 'Operational status filter'}
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
          >
            <option value="all">{isHi ? 'सभी स्थितियां' : 'All statuses'}</option>
            <option value="IN_SERVICE">{isHi ? 'सेवा में' : 'In Service'}</option>
            <option value="OUT_OF_SERVICE">{isHi ? 'सेवा से बाहर' : 'Out of Service'}</option>
            <option value="RETIRED">{isHi ? 'सेवानिवृत्त' : 'Retired'}</option>
          </select>
          <select
            value={active}
            onChange={(e) => {
              setActive(e.target.value);
              setPage(1);
            }}
            aria-label={isHi ? 'रिकॉर्ड सक्रिय स्थिति फ़िल्टर' : 'Record active filter'}
            className="h-10 rounded-xl border border-border-subtle bg-white px-3 text-xs font-medium text-brand-900 focus:border-brand-600 focus:outline-none"
          >
            <option value="active">{isHi ? 'सक्रिय रिकॉर्ड' : 'Active records'}</option>
            <option value="deactivated">{isHi ? 'निष्क्रिय रिकॉर्ड' : 'Deactivated'}</option>
            <option value="all">{isHi ? 'सभी रिकॉर्ड' : 'All records'}</option>
          </select>
        </FilterBar>

        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
          <DataTable
            columns={columns}
            rows={rows}
            isLoading={equipmentQuery.isLoading}
            isError={equipmentQuery.isError}
            errorMessage={
              equipmentQuery.error?.message ||
              (isHi ? 'उपकरण सूची लोड नहीं हो सकी।' : 'Failed to load fleet.')
            }
            emptyMessage={
              isHi ? 'फ़िल्टर से मेल खाने वाला कोई उपकरण नहीं मिला।' : 'No equipment matches your filters.'
            }
            minWidthClass="min-w-[820px]"
          />
          <Pagination
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            onLimitChange={(next) => {
              setLimit(next);
              setPage(1);
            }}
          />
        </div>
      </div>

      {/* Add / Edit Equipment Drawer */}
      <FormDrawer
        open={drawerOpen}
        title={
          isEdit
            ? isHi
              ? `${editing.assetCode} संपादित करें`
              : `Edit ${editing.assetCode}`
            : isHi
              ? 'नया उपकरण जोड़ें'
              : 'Add Equipment Unit'
        }
        onClose={() => !saveMutation.isPending && setDrawerOpen(false)}
      >
        <form
          onSubmit={handleSubmit((vals) => {
            setFormError('');
            saveMutation.mutate(vals);
          })}
          className="space-y-4"
          noValidate
        >
          {formError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'श्रेणी' : 'Category'} <span className="text-red-600">*</span>
              </label>
              <select
                {...register('categoryId')}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              >
                <option value="">{isHi ? 'श्रेणी चुनें...' : 'Select category...'}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({getKindLabel(c.kind, isHi)})
                  </option>
                ))}
              </select>
              {errors.categoryId && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.categoryId.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'एसेट कोड' : 'Asset Code'} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. TR-09"
                {...register('assetCode')}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm uppercase focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
              {errors.assetCode && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.assetCode.message}</p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'नाम' : 'Name'} <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                placeholder={isHi ? 'जैसे ट्रैक्टर 9' : 'e.g. Tractor 9'}
                {...register('name')}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
              {errors.name && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.name.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'ब्रांड / मॉडल' : 'Brand / Model'}
              </label>
              <input
                type="text"
                placeholder="e.g. Mahindra 575 DI"
                {...register('brandModel')}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
              {errors.brandModel && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.brandModel.message}</p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'संचालन स्थिति' : 'Operational Status'}
              </label>
              <select
                {...register('status')}
                disabled={isEdit && initialStatus === 'RETIRED'}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-brand-900/60"
              >
                {allowedStatusOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {isEdit && initialStatus === 'RETIRED' && (
                <p className="mt-1 text-[11px] text-amber-800">
                  {isHi
                    ? 'सेवानिवृत्त उपकरण को केवल ओनर द्वारा "पुनर्स्थापित" बटन से वापस सेवा में लाया जा सकता है।'
                    : 'Retired equipment can only be restored by the Owner via the Restore action.'}
                </p>
              )}
              {errors.status && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.status.message}</p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'खरीद वर्ष' : 'Purchase Year'}
              </label>
              <input
                type="text"
                inputMode="numeric"
                placeholder="e.g. 2024"
                {...register('purchaseYear')}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
              {errors.purchaseYear && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.purchaseYear.message}</p>
              )}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-muted/40 p-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-brand-900">
              <input
                type="checkbox"
                {...register('tracksHours')}
                className="h-4 w-4 rounded border-border-subtle text-brand-600 focus:ring-brand-600/30"
              />
              <span>{isHi ? 'इंजन मीटर घंटे ट्रैक करें' : 'Track engine hour-meter readings'}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-brand-900">
              <input
                type="checkbox"
                {...register('consumesFuel')}
                className="h-4 w-4 rounded border-border-subtle text-brand-600 focus:ring-brand-600/30"
              />
              <span>{isHi ? 'डीजल / ईंधन का उपयोग करता है (मॉड्यूल 08)' : 'Consumes diesel/fuel (eligible for refueling logs)'}</span>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-brand-900/80">
                  {isHi ? 'वर्तमान इंजन घंटे' : 'Current Engine Hours'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={!tracksHours && !isEdit}
                  {...register('currentHours')}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none disabled:bg-surface-muted"
                />
                {errors.currentHours && (
                  <p className="mt-1 text-xs font-medium text-red-600">{errors.currentHours.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-brand-900/80">
                  {isHi ? 'सर्विस अंतराल (घंटे)' : 'Service Interval (Hours)'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="e.g. 250.00"
                  disabled={!tracksHours && !isEdit}
                  {...register('serviceIntervalHours')}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm focus:border-brand-600 focus:outline-none disabled:bg-surface-muted"
                />
                {errors.serviceIntervalHours && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    {errors.serviceIntervalHours.message}
                  </p>
                )}
              </div>
            </div>
          </div>

          {statusChanged && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
              <label className="mb-1 block text-xs font-semibold uppercase text-amber-950">
                {isHi ? 'स्थिति बदलने का कारण' : 'Status Transition Reason'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                placeholder={
                  isHi
                    ? 'जैसे: क्लच मरम्मत के लिए बाहर / इंजन खराब होने से सेवानिवृत्त'
                    : 'e.g. Clutch repair scheduled / sold after overhaul'
                }
                {...register('reason')}
                className="h-10 w-full rounded-xl border border-amber-300 bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none"
              />
              {errors.reason && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.reason.message}</p>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'नोट्स (वैकल्पिक)' : 'Notes (Optional)'}
            </label>
            <textarea
              rows={2}
              {...register('notes')}
              className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
            {errors.notes && (
              <p className="mt-1 text-xs font-medium text-red-600">{errors.notes.message}</p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              disabled={saveMutation.isPending}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-subtle bg-white px-5 text-sm font-semibold text-brand-900 hover:bg-surface-muted disabled:opacity-60"
            >
              {isHi ? 'रद्द करें' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isEdit
                ? isHi
                  ? 'बदलाव सहेजें'
                  : 'Save changes'
                : isHi
                  ? 'उपकरण जोड़ें'
                  : 'Add Equipment'}
            </button>
          </div>
        </form>
      </FormDrawer>

      {/* Deactivate / Reactivate Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={
          toggleTarget?.isActive
            ? isHi
              ? `${toggleTarget.assetCode} को निष्क्रिय करें?`
              : `Deactivate ${toggleTarget.assetCode}?`
            : isHi
              ? `${toggleTarget?.assetCode} को पुनः सक्रिय करें?`
              : `Reactivate ${toggleTarget?.assetCode}?`
        }
        description={
          toggleTarget?.isActive
            ? isHi
              ? 'यदि कोई सक्रिय बुकिंग या चालू काम है तो सिस्टम इसे रोकेगा। ऐतिहासिक रिकॉर्ड सुरक्षित रहेंगे।'
              : 'Blocked if active bookings or ongoing jobs exist. Historical records remain preserved.'
            : toggleTarget?.status === 'RETIRED'
              ? isHi
                ? 'यह रिकॉर्ड सक्रिय होगा, लेकिन इसकी संचालन स्थिति "सेवानिवृत्त" ही रहेगी।'
                : 'This record will become active again, while its operational status stays Retired until explicitly restored by the Owner.'
              : isHi
                ? 'यह उपकरण रिकॉर्ड पुनः सक्रिय हो जाएगा।'
                : 'This equipment record will become active again.'
        }
        confirmLabel={
          toggleTarget?.isActive
            ? isHi
              ? 'निष्क्रिय करें'
              : 'Deactivate'
            : isHi
              ? 'सक्रिय करें'
              : 'Reactivate'
        }
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'कारण' : 'Reason'}
        reasonPlaceholder={isHi ? 'संक्षिप्त कारण दर्ज करें...' : 'Enter a short reason...'}
        tone={toggleTarget?.isActive ? 'danger' : 'brand'}
        showReason={Boolean(toggleTarget?.isActive)}
        isPending={toggleMutation.isPending}
        onConfirm={(reason) => toggleMutation.mutate({ unit: toggleTarget, reason })}
        onClose={() => setToggleTarget(null)}
      />

      {/* Owner-Only Restore Retired Equipment Dialog */}
      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title={
          isHi
            ? `${restoreTarget?.assetCode} को सेवा में पुनर्स्थापित करें?`
            : `Restore ${restoreTarget?.assetCode} to In Service?`
        }
        description={
          isHi
            ? 'सेवानिवृत्त उपकरण को केवल ओनर स्पष्ट कारण के साथ पुनः "सेवा में" ला सकते हैं।'
            : 'Only the Owner can restore retired equipment back to In Service with a documented reason.'
        }
        confirmLabel={isHi ? 'पुनर्स्थापित करें' : 'Restore'}
        cancelLabel={isHi ? 'रद्द करें' : 'Cancel'}
        reasonLabel={isHi ? 'पुनर्स्थापन कारण' : 'Restoration reason'}
        reasonPlaceholder={
          isHi ? 'जैसे: इंजन ओवरहॉल पूरा हुआ' : 'e.g. Reconditioned engine installed'
        }
        tone="brand"
        requireReason
        isPending={restoreMutation.isPending}
        onConfirm={(reason) => restoreMutation.mutate({ unit: restoreTarget, reason })}
        onClose={() => setRestoreTarget(null)}
      />
    </div>
  );
}
