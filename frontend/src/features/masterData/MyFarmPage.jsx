import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  MapPin,
  Phone,
  Sprout,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import StatusBadge from '@/components/ui/StatusBadge';
import EmptyState from '@/components/ui/EmptyState';
import { getMyFarmerFieldsRequest, getMyFarmerProfileRequest } from './masterDataApi';

export default function MyFarmPage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';

  const profileQuery = useQuery({
    queryKey: ['my-farm', 'profile'],
    queryFn: ({ signal }) => getMyFarmerProfileRequest({ signal }),
  });

  const fieldsQuery = useQuery({
    queryKey: ['my-farm', 'fields'],
    queryFn: ({ signal }) => getMyFarmerFieldsRequest({ status: 'active' }, { signal }),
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
        </div>
      </div>
    );
  }

  const farmer = profileQuery.data.farmer;
  const fields = fieldsQuery.data?.fields || [];
  const totalAcres = fields.reduce((sum, f) => sum + Number(f.areaAcres || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'मेरा खेत' : 'My Farm'}
        description={`${farmer.fullName} · ${farmer.villageName}`}
        actions={<StatusBadge tone="green">{isHi ? 'सत्यापित खाता' : 'Linked & Verified'}</StatusBadge>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          label={isHi ? 'मुख्य गांव' : 'Home Village'}
          value={farmer.villageName}
          icon={MapPin}
        />
        <SummaryCard
          label={isHi ? 'सहेजे गए खेत' : 'Saved Fields'}
          value={fields.length}
          icon={Sprout}
        />
        <SummaryCard
          label={isHi ? 'कुल रकबा (एकड़)' : 'Total Area (Acres)'}
          value={totalAcres.toFixed(2)}
          sub="Canonical acreage"
          icon={CheckCircle2}
        />
      </div>

      <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-brand-900">
          {isHi ? 'संपर्क जानकारी' : 'Contact Details'}
        </h2>
        <p className="mt-2 flex items-center gap-2 text-sm text-brand-900/80">
          <Phone className="h-4 w-4 text-brand-600" aria-hidden="true" />
          <span>{farmer.phone}</span>
          {farmer.phoneOwnerNote ? (
            <span className="text-xs text-brand-900/55">({farmer.phoneOwnerNote})</span>
          ) : null}
        </p>
      </section>

      <section className="rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        <div className="border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-semibold text-brand-900">
            {isHi ? 'मेरे कृषि भूखंड' : 'Saved Agricultural Fields'}
          </h2>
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
              <article key={fl.id} className="rounded-2xl border border-border-subtle bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-brand-900">{fl.fieldName}</h3>
                    <p className="text-xs text-brand-900/60">{fl.villageName}</p>
                  </div>
                  <span className="text-sm font-semibold text-brand-700">{fl.areaAcres} ac</span>
                </div>
                <p className="mt-2 text-xs text-brand-900/65">
                  {isHi ? 'मूल माप:' : 'Original:'} {fl.areaValue} {fl.areaUnit}
                </p>
                {fl.landmark && (
                  <p className="mt-1 text-xs text-brand-900/75">
                    {isHi ? 'पहचान चिन्ह:' : 'Landmark:'} {fl.landmark}
                  </p>
                )}
                {fl.latitude !== null && fl.longitude !== null && (
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${fl.latitude}&mlon=${fl.longitude}#map=16/${fl.latitude}/${fl.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                  >
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {isHi ? 'नक्शे पर देखें' : 'View on map'}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
