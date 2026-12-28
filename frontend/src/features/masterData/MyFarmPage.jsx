import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  History,
  Loader2,
  MapPin,
  Phone,
  Plus,
  Sprout,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import FormDrawer from '@/components/ui/FormDrawer';
import { getFarmerFieldHistoryRequest } from '@/features/farmerPortal/farmerPortalApi';
import { getMyFarmerFieldsRequest, getMyFarmerProfileRequest } from './masterDataApi';

export default function MyFarmPage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [historyField, setHistoryField] = useState(null);

  const profileQuery = useQuery({
    queryKey: ['my-farm', 'profile'],
    queryFn: ({ signal }) => getMyFarmerProfileRequest({ signal }),
  });

  const fieldsQuery = useQuery({
    queryKey: ['my-farm', 'fields'],
    queryFn: ({ signal }) => getMyFarmerFieldsRequest({ status: 'all' }, { signal }),
  });

  const historyQuery = useQuery({
    queryKey: ['farmer-portal', 'field-history', historyField?.id],
    queryFn: ({ signal }) => getFarmerFieldHistoryRequest(historyField.id, { signal }),
    enabled: Boolean(historyField?.id),
  });

  if (profileQuery.isLoading || fieldsQuery.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-brand-900/60">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" aria-hidden="true" />
        {isHi ? 'आपका खेत विवरण लोड हो रहा है...' : 'Loading your farm details...'}
      </div>
    );
  }

  if (!profileQuery.data?.linked || !profileQuery.data?.farmer) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={isHi ? 'मेरा खेत' : 'My Farm'}
          description={isHi ? 'आपके जुड़े हुए किसान रिकॉर्ड और खेत' : 'Your linked farm profile and saved fields'}
        />
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
          <h2 className="text-base font-semibold">
            {isHi
              ? 'आपका खाता अभी किसी किसान रिकॉर्ड से नहीं जुड़ा है'
              : 'Your login is not linked to a farm record yet'}
          </h2>
          <p className="mt-2 leading-relaxed text-amber-900/85">
            {isHi
              ? 'सुरक्षा कारणों से निजी खेत रिकॉर्ड स्वचालित रूप से नहीं जोड़े जाते। अपने गांव और मोबाइल नंबर का सत्यापन कराने के लिए धर्ती स्टाफ से संपर्क करें।'
              : 'For your privacy, existing farm records are never linked automatically by phone number alone. Please contact Dharti Agri Rentals staff to verify your details and link your plots.'}
          </p>
          <Link
            to="/support"
            className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700"
          >
            {isHi ? 'सहायता से संपर्क करें' : 'Contact Support'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  const farmer = profileQuery.data.farmer;
  const fields = fieldsQuery.data?.fields || [];
  const activeFields = fields.filter((f) => f.isActive !== false);
  const totalAcres = activeFields.reduce((sum, f) => sum + Number(f.areaAcres || 0), 0);
  const gpsMappedCount = activeFields.filter((f) => f.latitude !== null && f.longitude !== null).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'मेरा खेत' : 'My Farm'}
        description={`${farmer.fullName} · ${farmer.villageName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="green">{isHi ? 'सत्यापित खाता' : 'Linked & Verified'}</StatusBadge>
            <Link
              to="/book-service"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'सेवा बुक करें' : 'Book Service'}
            </Link>
          </div>
        }
      />

      {/* Land Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={isHi ? 'सक्रिय खेत' : 'Active Fields'}
          value={activeFields.length}
          sub={fields.length > activeFields.length ? `${fields.length - activeFields.length} inactive` : undefined}
          icon={Sprout}
        />
        <SummaryCard
          label={isHi ? 'कुल रकबा (एकड़)' : 'Total Area (Acres)'}
          value={`${totalAcres.toFixed(2)} ac`}
          sub={isHi ? 'मानक एकड़ गणना' : 'Canonical acreage'}
          icon={CheckCircle2}
        />
        <SummaryCard
          label={isHi ? 'GPS चिन्हित खेत' : 'GPS-Mapped Fields'}
          value={gpsMappedCount}
          sub={`${Math.max(activeFields.length - gpsMappedCount, 0)} ${isHi ? 'बिना GPS' : 'without GPS'}`}
          icon={MapPin}
        />
      </div>

      {/* Farmer Profile Card */}
      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-brand-900">
              {isHi ? 'किसान प्रोफ़ाइल' : 'Farmer Profile'}
            </h2>
            <p className="mt-1 text-base font-semibold text-brand-900">{farmer.fullName}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-brand-900/75">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {farmer.phone}
                {farmer.phoneOwnerNote ? ` (${farmer.phoneOwnerNote})` : ''}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                {farmer.villageName}
              </span>
              <span>
                {isHi ? 'भाषा:' : 'Language:'} {farmer.preferredLanguage === 'hi' ? 'हिन्दी' : 'English'}
              </span>
            </p>
          </div>
          <Link
            to="/support"
            className="inline-flex min-h-10 items-center rounded-xl border border-border-subtle bg-white px-3.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
          >
            {isHi ? 'खेत/प्रोफ़ाइल सुधार अनुरोध' : 'Request Field Correction'}
          </Link>
        </div>
      </section>

      {/* Field Cards */}
      <section className="rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-semibold text-brand-900">
            {isHi ? 'मेरे कृषि भूखंड' : 'Saved Agricultural Fields'}
          </h2>
          <p className="text-[11px] text-brand-900/55">
            {isHi
              ? 'नया खेत जोड़ने या माप बदलने के लिए धर्ती स्टाफ अनुमोदन आवश्यक है।'
              : 'Adding or modifying land records requires Dharti staff verification.'}
          </p>
        </div>

        {fields.length === 0 ? (
          <EmptyState
            icon={Sprout}
            title={isHi ? 'अभी कोई खेत दर्ज नहीं है' : 'No fields recorded yet'}
            description={
              isHi
                ? 'खेत जोड़ने या रकबा अपडेट करने के लिए धर्ती स्टाफ से संपर्क करें।'
                : 'Contact Dharti staff to add or update your agricultural plots.'
            }
          />
        ) : (
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            {fields.map((fl) => (
              <article key={fl.id} className="flex flex-col rounded-2xl border border-border-subtle bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-brand-900">{fl.fieldName}</h3>
                      <StatusBadge tone={fl.isActive === false ? 'slate' : 'green'}>
                        {fl.isActive === false ? (isHi ? 'निष्क्रिय' : 'Inactive') : isHi ? 'सक्रिय' : 'Active'}
                      </StatusBadge>
                    </div>
                    <p className="mt-0.5 text-xs text-brand-900/60">{fl.villageName}</p>
                  </div>
                  <span className="shrink-0 rounded-lg bg-brand-50 px-2.5 py-1 text-sm font-bold text-brand-700">
                    {fl.areaAcres} ac
                  </span>
                </div>

                <dl className="mt-3 space-y-1 text-xs text-brand-900/75">
                  <div className="flex justify-between gap-2">
                    <dt className="text-brand-900/55">{isHi ? 'मूल माप' : 'Original measurement'}</dt>
                    <dd className="font-medium">
                      {fl.areaValue} {fl.areaUnit}
                    </dd>
                  </div>
                  {fl.acrePerBighaUsed && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-brand-900/55">{isHi ? 'बीघा-एकड़ गुणांक' : 'Conversion snapshot'}</dt>
                      <dd className="font-mono">{fl.acrePerBighaUsed} ac/bigha</dd>
                    </div>
                  )}
                  {fl.soilType && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-brand-900/55">{isHi ? 'मिट्टी प्रकार' : 'Soil type'}</dt>
                      <dd className="font-medium">{fl.soilType}</dd>
                    </div>
                  )}
                  {fl.landmark && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-brand-900/55">{isHi ? 'पहचान चिन्ह' : 'Landmark'}</dt>
                      <dd className="text-right font-medium">{fl.landmark}</dd>
                    </div>
                  )}
                </dl>

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3.5">
                  {fl.isActive !== false && (
                    <Link
                      to={`/book-service?fieldId=${fl.id}`}
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {isHi ? 'इस खेत के लिए बुकिंग' : 'Book for Field'}
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setHistoryField(fl)}
                    className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-border-subtle bg-white px-3 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
                  >
                    <History className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
                    {isHi ? 'सेवा इतिहास' : 'History'}
                  </button>
                  {fl.latitude !== null && fl.longitude !== null && (
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${fl.latitude}&mlon=${fl.longitude}#map=16/${fl.latitude}/${fl.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-brand-700 hover:underline"
                    >
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {isHi ? 'नक्शा' : 'Map'}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Field-Specific Service History Drawer */}
      <FormDrawer
        open={Boolean(historyField)}
        title={historyField ? `${isHi ? 'सेवा इतिहास' : 'Service History'} — ${historyField.fieldName}` : ''}
        subtitle={historyField ? `${historyField.villageName} · ${historyField.areaAcres} ac` : ''}
        onClose={() => setHistoryField(null)}
      >
        {historyQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-brand-900/60">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
            {isHi ? 'इतिहास लोड हो रहा है...' : 'Loading field history...'}
          </div>
        ) : (historyQuery.data?.history || []).length === 0 ? (
          <EmptyState
            icon={History}
            title={isHi ? 'इस खेत पर अभी कोई सेवा नहीं हुई है' : 'No service history for this field yet'}
            description={isHi ? 'इस खेत की सभी बुकिंग और बिल यहां दिखेंगे।' : 'Bookings and completed work for this field will appear here.'}
          />
        ) : (
          <div className="space-y-3">
            {historyQuery.data.history.map((h) => (
              <div key={h.bookingId} className="rounded-xl border border-border-subtle bg-white p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-brand-900">{h.serviceName}</p>
                    <p className="font-mono text-[11px] text-brand-900/60">{h.bookingNo}</p>
                  </div>
                  <StatusBadge tone={h.status === 'COMPLETED' ? 'green' : h.status === 'CANCELLED' ? 'slate' : 'amber'}>
                    {h.status}
                  </StatusBadge>
                </div>
                <p className="mt-2 text-brand-900/70">
                  {isHi ? 'दर:' : 'Rate:'} ₹{Number(h.rateSnapshot).toLocaleString('en-IN')}/{h.billingUnit}
                  {h.preferredDate ? ` · ${h.preferredDate}` : ''}
                </p>
                {h.invoiceId && (
                  <Link
                    to={`/billing/invoices/${h.invoiceId}`}
                    className="mt-2 inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline"
                  >
                    {h.invoiceNo} · ₹{Number(h.invoiceTotal).toLocaleString('en-IN')}
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </FormDrawer>
    </div>
  );
}
