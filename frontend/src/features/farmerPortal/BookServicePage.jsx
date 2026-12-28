import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Loader2,
  MapPin,
  Sprout,
  Tractor,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import { listServicesRequest } from '@/features/fleet/fleetApi';
import { getMyFarmerFieldsRequest, getMyFarmerProfileRequest } from '@/features/masterData/masterDataApi';
import { createBookingRequest } from '@/features/operations/opsApi';
import { getIstDateInput } from '@/lib/dateTime';
import { FarmerServiceCard, getBillingUnitLabel } from './components/FarmerWidgets';

export default function BookServicePage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();

  const initialServiceId = searchParams.get('serviceId') || '';
  const initialFieldId = searchParams.get('fieldId') || '';

  const [step, setStep] = useState(initialServiceId ? 2 : 1);
  const [serviceId, setServiceId] = useState(initialServiceId);
  const [fieldId, setFieldId] = useState(initialFieldId);
  const [preferredDate, setPreferredDate] = useState(getIstDateInput());
  const [estimatedUnits, setEstimatedUnits] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [submitError, setSubmitError] = useState('');

  const profileQuery = useQuery({
    queryKey: ['my-farm', 'profile'],
    queryFn: ({ signal }) => getMyFarmerProfileRequest({ signal }),
  });
  const fieldsQuery = useQuery({
    queryKey: ['my-farm', 'fields'],
    queryFn: ({ signal }) => getMyFarmerFieldsRequest({ status: 'active' }, { signal }),
  });
  const servicesQuery = useQuery({
    queryKey: ['services', 'list'],
    queryFn: ({ signal }) => listServicesRequest({ signal }),
    staleTime: 60_000,
  });

  const bookableServices = useMemo(
    () => (servicesQuery.data?.services || []).filter((s) => s.isActive && s.currentRate),
    [servicesQuery.data]
  );
  const fields = useMemo(() => fieldsQuery.data?.fields || [], [fieldsQuery.data]);
  const selectedService = bookableServices.find((s) => String(s.id) === String(serviceId)) || null;
  const selectedField = fields.find((f) => String(f.id) === String(fieldId)) || null;

  useEffect(() => {
    if (!estimatedUnits && selectedService?.billingUnit === 'ACRE' && selectedField?.areaAcres) {
      setEstimatedUnits(String(selectedField.areaAcres));
    }
  }, [selectedService, selectedField, estimatedUnits]);

  const estimateTotal = useMemo(() => {
    if (!selectedService?.currentRate) return null;
    const rate = Number(selectedService.currentRate.rate || 0);
    const units = Number(estimatedUnits || 0);
    if (!Number.isFinite(units) || units <= 0) return null;
    return (rate * units).toFixed(2);
  }, [selectedService, estimatedUnits]);

  const createMut = useMutation({
    mutationFn: () =>
      createBookingRequest({
        serviceId: String(serviceId),
        fieldId: selectedService?.needsOperator ? (fieldId || null) : (fieldId || null),
        preferredDate: preferredDate || null,
        estimatedUnits: estimatedUnits ? estimatedUnits.trim() : null,
        source: 'FARMER_PORTAL',
        notes: notes.trim() || null,
        idempotencyKey,
      }),
    onSuccess: (res) => {
      setSubmitError('');
      setConfirmedBooking(res?.booking || res);
      setStep(5);
      qc.invalidateQueries({ queryKey: ['bookings'] });
      qc.invalidateQueries({ queryKey: ['farmer-portal'] });
    },
    onError: (err) => {
      setSubmitError(err?.message || (isHi ? 'बुकिंग अनुरोध सबमिट नहीं हो सका।' : 'Could not submit booking request.'));
    },
  });

  function resetWizard() {
    setConfirmedBooking(null);
    setServiceId('');
    setFieldId('');
    setEstimatedUnits('');
    setNotes('');
    setSubmitError('');
    setIdempotencyKey(crypto.randomUUID());
    setStep(1);
  }

  const isLoading = profileQuery.isLoading || fieldsQuery.isLoading || servicesQuery.isLoading;
  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-brand-900/60">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
        {isHi ? 'सेवाएं लोड हो रही हैं...' : 'Loading available services...'}
      </div>
    );
  }

  const linked = Boolean(profileQuery.data?.linked && profileQuery.data?.farmer);
  const steps = [
    { id: 1, en: 'Service', hi: 'सेवा' },
    { id: 2, en: 'Field', hi: 'खेत' },
    { id: 3, en: 'Date & Notes', hi: 'तिथि' },
    { id: 4, en: 'Review', hi: 'समीक्षा' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'कृषि सेवा बुक करें' : 'Book a Service'}
        description={
          isHi
            ? 'सरल चरणों में ट्रैक्टर, उपकरण या हार्वेस्टर का अनुरोध भेजें।'
            : 'Choose a service, pick your field, and send a booking request in a few simple steps.'
        }
      />

      {!linked && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950">
          <p className="font-semibold">
            {isHi
              ? 'बुकिंग के लिए किसान प्रोफ़ाइल लिंक होना आवश्यक है'
              : 'Link your farm profile before booking'}
          </p>
          <p className="mt-1 text-xs text-amber-900/85">
            {isHi
              ? 'आप नीचे सेवाएं और दरें देख सकते हैं, लेकिन अनुरोध भेजने के लिए कृपया धर्ती स्टाफ से अपना खाता लिंक कराएं।'
              : 'You can browse all available services and live rates below, then contact Dharti staff to link your plots before submitting requests.'}
          </p>
        </div>
      )}

      {/* Step Indicator */}
      {step <= 4 && (
        <div className="grid grid-cols-4 gap-2">
          {steps.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={s.id > step && !selectedService}
                onClick={() => s.id < step && setStep(s.id)}
                className={`flex min-h-11 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center text-xs font-semibold transition sm:flex-row sm:gap-2 ${
                  active
                    ? 'border-brand-600 bg-brand-600 text-white'
                    : done
                      ? 'border-brand-200 bg-brand-50 text-brand-700'
                      : 'border-border-subtle bg-white text-brand-900/50'
                }`}
              >
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[11px]">
                  {done ? '✓' : s.id}
                </span>
                <span className="truncate">{isHi ? s.hi : s.en}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Step 1: Select Service */}
      {step === 1 && (
        <section className="space-y-4">
          {bookableServices.length === 0 ? (
            <EmptyState
              icon={Tractor}
              title={isHi ? 'अभी कोई सेवा उपलब्ध नहीं है' : 'No services available right now'}
              description={isHi ? 'कृपया बाद में पुनः प्रयास करें।' : 'Please check back later or contact Dharti staff.'}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {bookableServices.map((svc) => (
                <FarmerServiceCard
                  key={svc.id}
                  service={svc}
                  isHi={isHi}
                  actionLabel={isHi ? 'यह सेवा चुनें' : 'Select Service'}
                  onSelect={() => {
                    setServiceId(String(svc.id));
                    if (svc.billingUnit === 'ACRE' && selectedField?.areaAcres) {
                      setEstimatedUnits(String(selectedField.areaAcres));
                    } else {
                      setEstimatedUnits('');
                    }
                    setStep(2);
                  }}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Step 2: Select Field */}
      {step === 2 && selectedService && (
        <section className="space-y-4 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-4">
            <div>
              <p className="text-xs font-medium text-brand-900/60">
                {isHi ? 'चुनी गई सेवा' : 'Selected service'}
              </p>
              <h2 className="text-base font-semibold text-brand-900">{selectedService.name}</h2>
            </div>
            <span className="text-sm font-bold text-brand-700">
              ₹{Number(selectedService.currentRate.rate).toLocaleString('en-IN')}{' '}
              {getBillingUnitLabel(selectedService.billingUnit, isHi)}
            </span>
          </div>

          <h3 className="text-sm font-semibold text-brand-900">
            {isHi ? 'अपना खेत चुनें' : 'Select your farm field'}
          </h3>

          {fields.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              {selectedService.needsOperator
                ? isHi
                  ? 'अभी कोई खेत दर्ज नहीं है। आप बिना खेत चुने अनुरोध भेज सकते हैं, या धर्ती स्टाफ से अपना खेत जुड़वा सकते हैं।'
                  : 'No fields are saved on your profile yet. Contact Dharti staff to add your plots, or proceed with a note below.'
                : isHi
                  ? 'छोटे उपकरण के लिए खेत चुनना अनिवार्य नहीं है।'
                  : 'Selecting a field is optional for small tool rentals.'}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((fl) => {
                const chosen = String(fieldId) === String(fl.id);
                return (
                  <button
                    key={fl.id}
                    type="button"
                    onClick={() => {
                      setFieldId(String(fl.id));
                      if (selectedService.billingUnit === 'ACRE' && fl.areaAcres) {
                        setEstimatedUnits(String(fl.areaAcres));
                      }
                    }}
                    className={`flex min-h-20 flex-col items-start rounded-2xl border p-4 text-left transition ${
                      chosen
                        ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600/20'
                        : 'border-border-subtle bg-white hover:border-brand-300'
                    }`}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <p className="font-semibold text-brand-900">{fl.fieldName}</p>
                      <span className="text-xs font-bold text-brand-700">{fl.areaAcres} ac</span>
                    </div>
                    <p className="mt-1 flex items-center gap-1 text-xs text-brand-900/60">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {fl.villageName} · {fl.areaValue} {fl.areaUnit}
                    </p>
                  </button>
                );
              })}
            </div>
          )}

          {!selectedService.needsOperator && (
            <button
              type="button"
              onClick={() => setFieldId('')}
              className={`inline-flex min-h-10 items-center rounded-xl border px-3.5 text-xs font-semibold ${
                !fieldId ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-border-subtle bg-white text-brand-900/70'
              }`}
            >
              {isHi ? 'बिना खेत के आगे बढ़ें (छोटा उपकरण)' : 'No specific field (small tool)'}
            </button>
          )}

          <div className="flex flex-wrap justify-between gap-3 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'पीछे' : 'Back'}
            </button>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {isHi ? 'आगे बढ़ें' : 'Next'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Step 3: Date & Work Requirements */}
      {step === 3 && selectedService && (
        <section className="space-y-4 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand-900">
            {isHi ? 'पसंदीदा तिथि और कार्य विवरण' : 'Preferred Date & Work Details'}
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="bk-date" className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'पसंदीदा तिथि' : 'Preferred Date'}
              </label>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-600" aria-hidden="true" />
                <input
                  id="bk-date"
                  type="date"
                  min={getIstDateInput()}
                  value={preferredDate}
                  onChange={(e) => setPreferredDate(e.target.value)}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white pl-10 pr-3 text-sm"
                />
              </div>
              <p className="mt-1 text-[11px] text-brand-900/55">
                {isHi
                  ? 'यह आपकी पसंदीदा तिथि है; अंतिम समय धर्ती टीम द्वारा तय किया जाएगा।'
                  : 'This is a requested preference, not a confirmed slot until scheduled by Dharti staff.'}
              </p>
            </div>

            <div>
              <label htmlFor="bk-units" className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi
                  ? `अनुमानित कार्य (${selectedService.billingUnit})`
                  : `Expected Work (${selectedService.billingUnit})`}
              </label>
              <input
                id="bk-units"
                type="text"
                inputMode="decimal"
                placeholder={selectedService.billingUnit === 'ACRE' ? 'e.g. 3.5' : selectedService.billingUnit === 'HOUR' ? 'e.g. 2' : 'e.g. 1'}
                value={estimatedUnits}
                onChange={(e) => setEstimatedUnits(e.target.value)}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="bk-notes" className="mb-1.5 block text-xs font-semibold uppercase text-brand-900/70">
              {isHi ? 'विशेष निर्देश (वैकल्पिक)' : 'Special Instructions (Optional)'}
            </label>
            <textarea
              id="bk-notes"
              rows={3}
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isHi ? 'जैसे: फसल का नाम, रास्ते की जानकारी...' : 'e.g. crop type, gate landmark, preferred morning time...'}
              className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2.5 text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-between gap-3 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'पीछे' : 'Back'}
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {isHi ? 'समीक्षा करें' : 'Review Request'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Step 4: Review & Submit */}
      {step === 4 && selectedService && (
        <section className="space-y-4 rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
          <h2 className="text-base font-semibold text-brand-900">
            {isHi ? 'बुकिंग अनुरोध की जांच करें' : 'Review Your Booking Request'}
          </h2>

          {submitError && (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <dl className="divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-white text-sm">
            <div className="flex justify-between gap-4 p-4">
              <dt className="text-brand-900/60">{isHi ? 'सेवा' : 'Service'}</dt>
              <dd className="font-semibold text-brand-900">{selectedService.name}</dd>
            </div>
            <div className="flex justify-between gap-4 p-4">
              <dt className="text-brand-900/60">{isHi ? 'खेत' : 'Field'}</dt>
              <dd className="text-right font-semibold text-brand-900">
                {selectedField
                  ? `${selectedField.fieldName} (${selectedField.areaAcres} ac)`
                  : isHi
                    ? 'चयनित नहीं'
                    : 'Not specified'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 p-4">
              <dt className="text-brand-900/60">{isHi ? 'पसंदीदा तिथि' : 'Preferred Date'}</dt>
              <dd className="font-semibold text-brand-900">{preferredDate || '—'}</dd>
            </div>
            <div className="flex justify-between gap-4 p-4">
              <dt className="text-brand-900/60">{isHi ? 'निर्धारित दर (लॉक होगी)' : 'Locked Rate'}</dt>
              <dd className="font-semibold text-brand-700">
                ₹{Number(selectedService.currentRate.rate).toLocaleString('en-IN')}{' '}
                {getBillingUnitLabel(selectedService.billingUnit, isHi)}
              </dd>
            </div>
            {estimateTotal && (
              <div className="flex justify-between gap-4 bg-brand-50/50 p-4">
                <dt className="font-medium text-brand-900">
                  {isHi ? 'अनुमानित लागत (अंतिम बिल नहीं)' : 'Estimated Cost (not final invoice)'}
                </dt>
                <dd className="text-base font-bold text-brand-700">
                  ₹{Number(estimateTotal).toLocaleString('en-IN')}
                </dd>
              </div>
            )}
            {Number(selectedService.currentRate.depositAmount || 0) > 0 && (
              <div className="flex justify-between gap-4 p-4">
                <dt className="text-brand-900/60">{isHi ? 'सुरक्षा जमा (वापसी योग्य)' : 'Refundable Deposit'}</dt>
                <dd className="font-semibold text-brand-900">
                  ₹{Number(selectedService.currentRate.depositAmount).toLocaleString('en-IN')}
                </dd>
              </div>
            )}
          </dl>

          <p className="rounded-xl bg-surface-muted p-3 text-xs leading-relaxed text-brand-900/70">
            {isHi
              ? 'अंतिम बिल वास्तविक मीटर रीडिंग/कार्य क्षेत्र और किसान पुष्टि के बाद बनेगा। मशीन व ऑपरेटर आवंटन धर्ती मैनेजर द्वारा किया जाएगा।'
              : 'Your final invoice is calculated after actual field measurements and your work confirmation. Equipment and operator assignment will be handled by Dharti management.'}
          </p>

          <div className="flex flex-wrap justify-between gap-3 border-t border-border-subtle pt-4">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold text-brand-900"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'पीछे' : 'Back'}
            </button>
            <button
              type="button"
              disabled={!linked || createMut.isPending}
              onClick={() => createMut.mutate()}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-brand-600 px-6 text-sm font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {createMut.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isHi ? 'बुकिंग अनुरोध भेजें' : 'Submit Booking Request'}
            </button>
          </div>
        </section>
      )}

      {/* Step 5: Confirmation */}
      {step === 5 && confirmedBooking && (
        <section className="rounded-3xl border border-brand-200 bg-white p-6 text-center shadow-sm sm:p-10">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-8 ring-brand-50/50">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-2xl font-semibold text-brand-900">
            {isHi ? 'बुकिंग अनुरोध प्राप्त हुआ!' : 'Booking Request Received!'}
          </h2>
          <p className="mt-1.5 text-sm text-brand-900/70">
            {isHi ? 'आपका संदर्भ क्रमांक:' : 'Your booking reference:'}{' '}
            <span className="rounded-lg bg-brand-50 px-2.5 py-1 font-mono font-bold text-brand-700">
              {confirmedBooking.bookingNo}
            </span>
          </p>
          <p className="mx-auto mt-3 max-w-md text-xs leading-relaxed text-brand-900/65">
            {isHi
              ? 'आपका अनुरोध कतार में जुड़ गया है। धर्ती टीम द्वारा समय व ऑपरेटर तय होने पर आपको सूचना मिलेगी।'
              : 'Your request is now in the FIFO queue. You will receive an in-app notification once our team schedules the slot and assigns equipment and an operator.'}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              to="/bookings"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              {isHi ? 'मेरी बुकिंग देखें' : 'Track in My Bookings'}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={resetWizard}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-subtle bg-white px-5 text-sm font-semibold text-brand-900 hover:bg-surface-muted"
            >
              <Sprout className="h-4 w-4 text-brand-600" aria-hidden="true" />
              {isHi ? 'एक और सेवा बुक करें' : 'Book Another Service'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
