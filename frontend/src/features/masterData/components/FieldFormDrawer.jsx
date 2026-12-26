import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, AlertTriangle, Loader2 } from 'lucide-react';
import FormDrawer from '@/components/ui/FormDrawer';
import { useLanguage } from '@/i18n/LanguageContext';
import { areDecimalsEqual } from '@/lib/decimal';
import LocationPicker from './LocationPicker';
import {
  createFieldRequest,
  listVillagesRequest,
  updateFieldRequest,
} from '../masterDataApi';
import { fieldFormSchema } from '../masterDataSchemas';

export default function FieldFormDrawer({
  open,
  farmerId,
  defaultVillageId = '',
  field = null,
  onClose,
  onSaved = null,
}) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const isEdit = Boolean(field);
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState('');

  const villagesQuery = useQuery({
    queryKey: ['villages', 'options-active'],
    queryFn: ({ signal }) =>
      listVillagesRequest({ status: 'active', page: 1, limit: 100, sort: 'name_asc' }, { signal }),
    enabled: open,
    staleTime: 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(fieldFormSchema),
    defaultValues: {
      fieldName: '',
      villageId: defaultVillageId || '',
      areaValue: '',
      areaUnit: 'BIGHA',
      landmark: '',
      soilType: '',
      latitude: '',
      longitude: '',
      locationAccuracyM: '',
      locationSource: '',
      reason: '',
    },
  });

  useEffect(() => {
    if (!open) return;
    setServerError('');
    reset({
      fieldName: field?.fieldName || '',
      villageId: field?.villageId || defaultVillageId || '',
      areaValue: field?.areaValue ?? '',
      areaUnit: field?.areaUnit || 'BIGHA',
      landmark: field?.landmark || '',
      soilType: field?.soilType || '',
      latitude: field?.latitude ?? '',
      longitude: field?.longitude ?? '',
      locationAccuracyM: field?.locationAccuracyM ?? '',
      locationSource: field?.locationSource || '',
      reason: '',
    });
  }, [open, field, defaultVillageId, reset]);

  const mutation = useMutation({
    mutationFn: (values) => {
      const hasCoords = values.latitude !== '' && values.longitude !== '';
      const payload = {
        fieldName: values.fieldName,
        villageId: values.villageId,
        areaValue: values.areaValue,
        areaUnit: values.areaUnit,
        landmark: values.landmark === '' ? null : values.landmark,
        soilType: values.soilType === '' ? null : values.soilType,
        latitude: hasCoords ? values.latitude : null,
        longitude: hasCoords ? values.longitude : null,
        locationAccuracyM: hasCoords && values.locationAccuracyM !== '' ? values.locationAccuracyM : null,
        locationSource: hasCoords ? values.locationSource : null,
        ...(isEdit && values.reason ? { reason: values.reason } : {}),
      };
      return isEdit
        ? updateFieldRequest(field.id, payload)
        : createFieldRequest(farmerId, payload);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['farmers', 'detail', String(farmerId)] });
      queryClient.invalidateQueries({ queryKey: ['farmers', 'fields', String(farmerId)] });
      queryClient.invalidateQueries({ queryKey: ['farmers', 'list'] });
      queryClient.invalidateQueries({ queryKey: ['villages'] });
      queryClient.invalidateQueries({ queryKey: ['fields'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      if (onSaved) {
        const name = res?.field?.fieldName || field?.fieldName || '';
        onSaved(
          isEdit
            ? isHi
              ? `खेत "${name}" अपडेट किया गया।`
              : `Field "${name}" updated.`
            : isHi
              ? `खेत "${name}" जोड़ा गया।`
              : `Field "${name}" added.`
        );
      }
      onClose();
    },
    onError: (err) => {
      setServerError(err.message || (isHi ? 'खेत सहेजा नहीं जा सका।' : 'Could not save field.'));
    },
  });

  const villages = villagesQuery.data?.villages || [];
  const selectedVillageId = watch('villageId');
  const selectedUnit = watch('areaUnit');
  const areaValue = watch('areaValue');
  const latitude = watch('latitude');
  const longitude = watch('longitude');
  const locationAccuracyM = watch('locationAccuracyM');
  const locationSource = watch('locationSource');

  const selectedVillage = villages.find((v) => String(v.id) === String(selectedVillageId));
  const unchangedBighaSnapshot =
    isEdit &&
    field?.areaUnit === 'BIGHA' &&
    selectedUnit === 'BIGHA' &&
    String(selectedVillageId) === String(field?.villageId) &&
    areDecimalsEqual(areaValue, field?.areaValue);

  const effectiveFactor = unchangedBighaSnapshot
    ? field?.acrePerBighaUsed
    : selectedVillage?.acrePerBigha;

  const numericArea = Number(areaValue);
  const previewAcres =
    areaValue && Number.isFinite(numericArea) && numericArea > 0
      ? selectedUnit === 'ACRE'
        ? numericArea.toFixed(3)
        : effectiveFactor
          ? (numericArea * Number(effectiveFactor)).toFixed(3)
          : null
      : null;

  const missingFactorWarning =
    selectedUnit === 'BIGHA' &&
    selectedVillage &&
    !unchangedBighaSnapshot &&
    !selectedVillage.acrePerBigha;

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={isEdit ? (isHi ? `${field.fieldName} संपादित करें` : `Edit ${field.fieldName}`) : isHi ? 'नया खेत जोड़ें' : 'Add Agricultural Field'}
      subtitle={
        isHi
          ? 'मूल माप सुरक्षित रहता है; प्रमाणिक एकड़ गणना सर्वर द्वारा की जाती है।'
          : 'Original measurement is preserved; authoritative acreage is calculated by the server.'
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

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            {isHi ? 'खेत का नाम' : 'Field Name'} <span className="text-red-600">*</span>
          </label>
          <input
            type="text"
            placeholder={isHi ? 'जैसे उत्तर सड़क वाला खेत' : 'e.g. North Highway Plot'}
            {...register('fieldName')}
            className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
          {errors.fieldName && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.fieldName.message}</p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
            {isHi ? 'खेत का गांव' : 'Plot Village'} <span className="text-red-600">*</span>
          </label>
          <select
            {...register('villageId')}
            className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          >
            <option value="">{isHi ? 'गांव चुनें...' : 'Select village...'}</option>
            {villages.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.acrePerBigha
                  ? ` · 1 ${isHi ? 'बीघा' : 'bigha'} = ${v.acrePerBigha} ac`
                  : isHi ? ' · दर लंबित' : ' · Factor pending'}
              </option>
            ))}
          </select>
          {errors.villageId && (
            <p className="mt-1 text-xs font-medium text-red-600">{errors.villageId.message}</p>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              {isHi ? 'क्षेत्रफल मान' : 'Area Value'} <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 5.5"
              {...register('areaValue')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
            {errors.areaValue && (
              <p className="mt-1 text-xs font-medium text-red-600">{errors.areaValue.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              {isHi ? 'इकाई' : 'Unit'} <span className="text-red-600">*</span>
            </label>
            <div className="grid grid-cols-2 gap-2">
              {['BIGHA', 'ACRE'].map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setValue('areaUnit', u, { shouldValidate: true })}
                  className={`h-11 rounded-xl border text-xs font-semibold transition ${
                    selectedUnit === u
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-border-subtle bg-white text-brand-900 hover:bg-surface-muted'
                  }`}
                >
                  {u === 'BIGHA' ? (isHi ? 'बीघा' : 'BIGHA') : isHi ? 'एकड़' : 'ACRE'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {missingFactorWarning ? (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <span>
              {isHi ? (
                <>
                  <strong>{selectedVillage.name}</strong> के लिए बीघा-से-एकड़ दर अभी तय नहीं है।
                  कृपया <strong>एकड़</strong> चुनें या पहले गांव की दर सेट करें।
                </>
              ) : (
                <>
                  <strong>{selectedVillage.name}</strong> has no configured bigha-to-acre factor yet.
                  Switch unit to <strong>ACRE</strong> or configure the village factor first.
                </>
              )}
            </span>
          </div>
        ) : previewAcres ? (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2.5 text-xs text-brand-900">
            {isHi ? 'अनुमान:' : 'Preview:'}{' '}
            <strong className="text-brand-800">
              {previewAcres} {isHi ? 'एकड़' : 'acres'}
            </strong>
            {selectedUnit === 'BIGHA' && effectiveFactor ? (
              <span className="text-brand-900/70">
                {' '}
                ({effectiveFactor} ac/{isHi ? 'बीघा' : 'bigha'}
                {unchangedBighaSnapshot ? (isHi ? ' · सहेजा गया स्नैपशॉट' : ' · saved snapshot') : ''})
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              {isHi ? 'पहचान चिन्ह (वैकल्पिक)' : 'Landmark (Optional)'}
            </label>
            <input
              type="text"
              placeholder={isHi ? 'जैसे शिव मंदिर के पास' : 'e.g. Near Shiv temple'}
              {...register('landmark')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              {isHi ? 'मिट्टी का प्रकार (वैकल्पिक)' : 'Soil Type (Optional)'}
            </label>
            <input
              type="text"
              placeholder={isHi ? 'जैसे काली मिट्टी' : 'e.g. Black cotton'}
              {...register('soilType')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
            />
          </div>
        </div>

        <LocationPicker
          latitude={latitude}
          longitude={longitude}
          locationAccuracyM={locationAccuracyM}
          locationSource={locationSource}
          errors={{
            latitude: errors.latitude,
            longitude: errors.longitude,
            locationSource: errors.locationSource,
          }}
          onChange={(next) => {
            setValue('latitude', next.latitude, { shouldValidate: false, shouldDirty: true });
            setValue('longitude', next.longitude, { shouldValidate: false, shouldDirty: true });
            setValue('locationAccuracyM', next.locationAccuracyM, { shouldValidate: false, shouldDirty: true });
            setValue('locationSource', next.locationSource, { shouldValidate: false, shouldDirty: true });
            trigger(['latitude', 'longitude', 'locationAccuracyM', 'locationSource']);
          }}
        />

        {isEdit && (
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-brand-900/75">
              {isHi ? 'बदलाव का कारण (वैकल्पिक)' : 'Edit Reason (Optional)'}
            </label>
            <input
              type="text"
              placeholder={isHi ? 'जैसे लैंडमार्क या सीमा अपडेट' : 'e.g. Updated landmark or field boundary'}
              {...register('reason')}
              className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm text-brand-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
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
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending || missingFactorWarning}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {isEdit ? (isHi ? 'खेत सहेजें' : 'Save field') : isHi ? 'खेत जोड़ें' : 'Add field'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}
