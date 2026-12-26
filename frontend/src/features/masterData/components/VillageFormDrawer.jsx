import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import FormDrawer from '@/components/ui/FormDrawer';
import LocationPicker from './LocationPicker';
import { createVillageRequest, updateVillageRequest } from '../masterDataApi';
import { villageFormSchema } from '../masterDataSchemas';

const toPayload = (values, isEdit) => ({
  name: values.name,
  blockName: values.blockName,
  district: values.district,
  state: values.state,
  acrePerBigha: values.acrePerBigha === '' ? null : values.acrePerBigha,
  bighaLabel: values.bighaLabel === '' ? null : values.bighaLabel,
  latitude: values.latitude === '' ? null : values.latitude,
  longitude: values.longitude === '' ? null : values.longitude,
  locationNote: values.locationNote === '' ? null : values.locationNote,
  ...(isEdit && values.reason ? { reason: values.reason } : {}),
});

export default function VillageFormDrawer({ open, village = null, onClose }) {
  const isEdit = Boolean(village);
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(villageFormSchema),
    defaultValues: {
      name: '',
      blockName: '',
      district: 'Indore',
      state: 'Madhya Pradesh',
      acrePerBigha: '',
      bighaLabel: '',
      latitude: '',
      longitude: '',
      locationNote: '',
      reason: '',
    },
  });

  useEffect(() => {
    if (!open) return;
    setServerError('');
    reset({
      name: village?.name || '',
      blockName: village?.blockName || '',
      district: village?.district || 'Indore',
      state: village?.state || 'Madhya Pradesh',
      acrePerBigha: village?.acrePerBigha ?? '',
      bighaLabel: village?.bighaLabel || '',
      latitude: village?.latitude ?? '',
      longitude: village?.longitude ?? '',
      locationNote: village?.locationNote || '',
      reason: '',
    });
  }, [open, village, reset]);

  const mutation = useMutation({
    mutationFn: (values) =>
      isEdit
        ? updateVillageRequest(village.id, toPayload(values, true))
        : createVillageRequest(toPayload(values, false)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['villages'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['public', 'overview'] });
      onClose();
    },
    onError: (err) => {
      setServerError(err.message || 'Could not save village.');
    },
  });

  const latitude = watch('latitude');
  const longitude = watch('longitude');

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={isEdit ? `Edit ${village.name}` : 'Add Village'}
      subtitle={
        isEdit
          ? 'Updating the conversion factor applies only to future field entries; historical snapshots remain preserved.'
          : 'Add a service village with optional local bigha-to-acre conversion factor and GPS pin.'
      }
    >
      <form onSubmit={handleSubmit((v) => mutation.mutate(v))} className="space-y-4" noValidate>
        {serverError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              Village Name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              placeholder="e.g. Sanwer"
              {...register('name')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
            {errors.name && <p className="mt-1 text-xs font-medium text-red-600">{errors.name.message}</p>}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              Block / Tehsil
            </label>
            <input
              type="text"
              placeholder="e.g. Sanwer"
              {...register('blockName')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              District <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              {...register('district')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              State <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              {...register('state')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-border-subtle bg-brand-50/40 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            Local Bigha Conversion (Optional)
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-brand-900/80">
                1 Bigha in Acres
              </label>
              <input
                type="text"
                inputMode="decimal"
                placeholder="Leave blank if unverified"
                {...register('acrePerBigha')}
                className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
              {errors.acrePerBigha && (
                <p className="mt-1 text-xs font-medium text-red-600">{errors.acrePerBigha.message}</p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-brand-900/80">
                Label / Note
              </label>
              <input
                type="text"
                placeholder="e.g. Local pakka bigha"
                {...register('bighaLabel')}
                className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
              />
            </div>
          </div>
        </div>

        <LocationPicker
          latitude={latitude}
          longitude={longitude}
          showSource={false}
          errors={{ latitude: errors.latitude, longitude: errors.longitude }}
          onChange={({ latitude: lat, longitude: lng }) => {
            setValue('latitude', lat, { shouldValidate: true });
            setValue('longitude', lng, { shouldValidate: true });
          }}
        />

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            Location Note (Optional)
          </label>
          <input
            type="text"
            placeholder="e.g. Main panchayat square"
            {...register('locationNote')}
            className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
        </div>

        {isEdit && (
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              Edit Reason (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Confirmed local patwari conversion factor"
              {...register('reason')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
        )}

        <div className="flex flex-col-reverse gap-2.5 border-t border-border-subtle pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border-subtle bg-white px-5 text-sm font-semibold text-brand-900 hover:bg-surface-muted disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isEdit ? 'Save changes' : 'Create village'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}
