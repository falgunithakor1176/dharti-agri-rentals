import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, Save } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import { useLanguage } from '@/i18n/LanguageContext';
import {
  createFarmerRequest,
  listVillagesRequest,
  updateFarmerRequest,
} from './masterDataApi';
import { farmerFormSchema } from './masterDataSchemas';
import DuplicateWarningPanel from './components/DuplicateWarningPanel';

export function FarmerFormBody({
  initialFarmer = null,
  onSuccess,
  onCancel,
}) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const isEdit = Boolean(initialFarmer);
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState('');
  const [duplicateMatches, setDuplicateMatches] = useState([]);
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);

  const villagesQuery = useQuery({
    queryKey: ['villages', 'options-active'],
    queryFn: ({ signal }) =>
      listVillagesRequest({ status: 'active', page: 1, limit: 100, sort: 'name_asc' }, { signal }),
    staleTime: 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(farmerFormSchema),
    defaultValues: {
      fullName: '',
      phone: '',
      villageId: '',
      preferredLanguage: 'hi',
      phoneOwnerNote: '',
      notes: '',
    },
  });

  useEffect(() => {
    setServerError('');
    setDuplicateMatches([]);
    setDuplicateAcknowledged(false);
    reset({
      fullName: initialFarmer?.fullName || '',
      phone: initialFarmer?.phone ? initialFarmer.phone.replace(/^\+91/, '') : '',
      villageId: initialFarmer?.villageId || '',
      preferredLanguage: initialFarmer?.preferredLanguage || 'hi',
      phoneOwnerNote: initialFarmer?.phoneOwnerNote || '',
      notes: initialFarmer?.notes || '',
    });
  }, [initialFarmer, reset]);

  const mutation = useMutation({
    mutationFn: (values) => {
      const payload = {
        fullName: values.fullName,
        phone: values.phone,
        villageId: values.villageId,
        preferredLanguage: values.preferredLanguage,
        phoneOwnerNote: values.phoneOwnerNote === '' ? null : values.phoneOwnerNote,
        notes: values.notes === '' ? null : values.notes,
        duplicateAcknowledged,
      };
      return isEdit
        ? updateFarmerRequest(initialFarmer.id, payload)
        : createFarmerRequest(payload);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['farmers'] });
      queryClient.invalidateQueries({ queryKey: ['villages'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
      onSuccess(res.farmer);
    },
    onError: (err) => {
      if (err.code === 'DUPLICATE_FARMER_WARNING' && err.details?.matches) {
        setDuplicateMatches(err.details.matches);
        setServerError('');
        return;
      }
      setServerError(
        err.message || (isHi ? 'किसान प्रोफ़ाइल सहेजी नहीं जा सकी।' : 'Could not save farmer profile.')
      );
    },
  });

  const villages = villagesQuery.data?.villages || [];

  return (
    <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="space-y-5" noValidate>
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <DuplicateWarningPanel
        matches={duplicateMatches}
        acknowledged={duplicateAcknowledged}
        onAcknowledgeChange={setDuplicateAcknowledged}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            {isHi ? 'पूरा नाम' : 'Full Name'} <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            placeholder={isHi ? 'जैसे रमेश पाटीदार' : 'e.g. Ramesh Patidar'}
            {...register('fullName')}
            className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
          {errors.fullName && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.fullName.message}</p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            {isHi ? 'मोबाइल नंबर' : 'Mobile Number'} <span className="text-red-600">*</span>
          </label>
          <div className="flex overflow-hidden rounded-xl border border-border-subtle bg-white focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20">
            <span className="flex items-center border-r border-border-subtle bg-surface-muted px-3 text-sm font-medium text-brand-900/80">
              +91
            </span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder={isHi ? '10 अंकों का मोबाइल नंबर' : '10-digit mobile number'}
              {...register('phone')}
              className="h-11 w-full bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          {errors.phone && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.phone.message}</p>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            {isHi ? 'मूल गांव' : 'Home Village'} <span className="text-red-600">*</span>
          </label>
          <select
            {...register('villageId')}
            className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          >
            <option value="">
              {villagesQuery.isLoading
                ? isHi
                  ? 'गांव लोड हो रहे हैं...'
                  : 'Loading villages...'
                : isHi
                  ? 'मूल गांव चुनें'
                  : 'Select home village'}
            </option>
            {villages.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.blockName ? ` (${v.blockName})` : ''}
              </option>
            ))}
          </select>
          {errors.villageId && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.villageId.message}</p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            {isHi ? 'पसंदीदा भाषा' : 'Preferred Language'}
          </label>
          <select
            {...register('preferredLanguage')}
            className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          >
            <option value="hi">हिन्दी (Hindi)</option>
            <option value="en">{isHi ? 'अंग्रेज़ी (English)' : 'English'}</option>
          </select>
        </div>
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
          {isHi ? 'साझा फ़ोन संबंध नोट (वैकल्पिक)' : 'Shared Phone Relationship Note (Optional)'}
        </label>
        <input
          type="text"
          placeholder={
            isHi ? 'जैसे: साझा पारिवारिक मोबाइल — बेटे का फ़ोन' : "e.g. Shared family mobile — son's phone"
          }
          {...register('phoneOwnerNote')}
          className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
        />
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
          {isHi ? 'आंतरिक नोट्स (वैकल्पिक)' : 'Internal Notes (Optional)'}
        </label>
        <textarea
          rows={3}
          placeholder={
            isHi
              ? 'दिशा-निर्देश, कॉल समय या डेस्क नोट्स...'
              : 'Directions, preferred call timings, or desk notes...'
          }
          {...register('notes')}
          className="w-full rounded-xl border border-border-subtle bg-white px-3.5 py-2.5 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
        />
      </div>

      <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={mutation.isPending}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-subtle bg-white px-5 text-sm font-semibold text-brand-900 hover:bg-surface-muted disabled:opacity-60"
        >
          {isHi ? 'रद्द करें' : 'Cancel'}
        </button>
        <button
          type="submit"
          disabled={mutation.isPending || (duplicateMatches.length > 0 && !duplicateAcknowledged)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {mutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="h-4 w-4" aria-hidden="true" />
          )}
          {isEdit
            ? isHi
              ? 'बदलाव सहेजें'
              : 'Save changes'
            : duplicateMatches.length > 0
              ? isHi
                ? 'पुष्टि करें और बनाएं'
                : 'Confirm & Create'
              : isHi
                ? 'किसान जोड़ें'
                : 'Create Farmer'}
        </button>
      </div>
    </form>
  );
}

export default function FarmerFormPage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={isHi ? 'नया किसान जोड़ें' : 'Add Farmer'}
        description={
          isHi
            ? 'बिना लॉगिन वाले ऑफ़लाइन किसान का व्यावसायिक रिकॉर्ड बनाएं। डुप्लीकेट जांच अपने आप चलेगी।'
            : 'Create a farmer customer profile (no login account required). Potential duplicates are checked automatically.'
        }
        breadcrumbs={[
          { label: isHi ? 'मास्टर डेटा' : 'Master Data' },
          { label: isHi ? 'किसान' : 'Farmers', to: '/farmers' },
          { label: isHi ? 'नया किसान' : 'New' },
        ]}
        actions={
          <Link
            to="/farmers"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-3.5 text-sm font-medium text-brand-900 hover:bg-surface-muted"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {isHi ? 'वापस' : 'Back'}
          </Link>
        }
      />

      <div className="rounded-2xl border border-border-subtle bg-surface-card p-6 shadow-sm">
        <FarmerFormBody
          onSuccess={(farmer) =>
            navigate(`/farmers/${farmer.id}`, {
              state: {
                notice: {
                  tone: 'success',
                  message: isHi
                    ? `किसान "${farmer.fullName}" सफलतापूर्वक जोड़ा गया।`
                    : `Farmer "${farmer.fullName}" created successfully.`,
                },
              },
            })
          }
          onCancel={() => navigate('/farmers')}
        />
      </div>
    </div>
  );
}
