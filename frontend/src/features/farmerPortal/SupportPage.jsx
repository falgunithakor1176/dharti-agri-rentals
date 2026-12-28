import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ClipboardCheck,
  HelpCircle,
  Loader2,
  MapPin,
  Phone,
  Receipt,
  Send,
} from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import NoticeBanner from '@/components/ui/NoticeBanner';
import EmptyState from '@/components/ui/EmptyState';
import { formatDateTimeIST } from '@/lib/dateTime';
import { createFarmerSupportRequest, getFarmerSupportRequest } from './farmerPortalApi';

export default function SupportPage() {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();

  const [followUpType, setFollowUpType] = useState('GENERAL_INQUIRY');
  const [subject, setSubject] = useState('');
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState(null);

  const supportQuery = useQuery({
    queryKey: ['farmer-portal', 'support'],
    queryFn: ({ signal }) => getFarmerSupportRequest({ signal }),
  });

  const submitMut = useMutation({
    mutationFn: () => createFarmerSupportRequest({ followUpType, subject, notes }),
    onSuccess: (res) => {
      setSubject('');
      setNotes('');
      qc.invalidateQueries({ queryKey: ['farmer-portal', 'support'] });
      setNotice({
        tone: 'success',
        message: isHi
          ? `सहायता अनुरोध दर्ज हुआ: ${res?.request?.referenceNo}`
          : `Support request submitted: ${res?.request?.referenceNo}`,
      });
    },
    onError: (err) => setNotice({ tone: 'error', message: err.message }),
  });

  const business = supportQuery.data?.business;
  const linked = Boolean(supportQuery.data?.linked);
  const requests = supportQuery.data?.requests || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'सहायता एवं संपर्क' : 'Help & Support'}
        description={
          isHi
            ? 'बुकिंग, कार्य विवाद, बिल या खाते से जुड़ी सहायता प्राप्त करें।'
            : 'Get help with bookings, work disputes, billing questions, or farm profile linking.'
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      {/* Configured Business Contact & Quick Dispute Links */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm lg:col-span-5">
          <h2 className="text-base font-semibold text-brand-900">
            {business?.name || 'Dharti Agri Rentals'}
          </h2>
          <div className="mt-3 space-y-2.5 text-sm text-brand-900/80">
            <p className="flex items-start gap-2">
              <Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                {business?.phone
                  ? business.phone
                  : isHi
                    ? 'ऑफ़िस फ़ोन नंबर अभी कॉन्फ़िगर नहीं है'
                    : 'Office phone number is not configured in this environment'}
              </span>
            </p>
            <p className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                {business?.address
                  ? business.address
                  : isHi
                    ? 'कृपया अपने नजदीकी धर्ती सेवा केंद्र पर संपर्क करें।'
                    : 'Please visit your nearest Dharti Agri Rentals service desk.'}
              </span>
            </p>
          </div>

          <div className="mt-5 space-y-2 border-t border-border-subtle pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-900/55">
              {isHi ? 'सीधे विवाद विकल्प' : 'Dedicated Dispute Workflows'}
            </p>
            <Link
              to="/jobs"
              className="flex min-h-11 items-center justify-between rounded-xl border border-border-subtle bg-white px-3.5 text-xs font-semibold text-brand-900 hover:bg-brand-50"
            >
              <span className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'कार्य माप पर आपत्ति दर्ज करें' : 'Raise a completed-work dispute'}
              </span>
              <ArrowRight className="h-4 w-4 text-brand-700" aria-hidden="true" />
            </Link>
            <Link
              to="/billing/adjustments"
              className="flex min-h-11 items-center justify-between rounded-xl border border-border-subtle bg-white px-3.5 text-xs font-semibold text-brand-900 hover:bg-brand-50"
            >
              <span className="flex items-center gap-2">
                <Receipt className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {isHi ? 'बिल रिफंड या क्रेडिट देखें' : 'Request a refund or check credits'}
              </span>
              <ArrowRight className="h-4 w-4 text-brand-700" aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* Submit Support Request (reuses farmer_follow_ups!) */}
        <section className="rounded-2xl border border-border-subtle bg-surface-card p-5 shadow-sm lg:col-span-7">
          <h2 className="text-base font-semibold text-brand-900">
            {isHi ? 'नया सहायता अनुरोध भेजें' : 'Send a Support Request'}
          </h2>
          <p className="mt-1 text-xs text-brand-900/60">
            {isHi
              ? 'यह अनुरोध सीधे धर्ती मैनेजर / स्टाफ के फॉलो-अप बोर्ड में जुड़ता है।'
              : 'Submitted requests go directly to the Dharti staff follow-up queue.'}
          </p>

          {!linked && !supportQuery.isLoading ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              {isHi
                ? 'सहायता अनुरोध भेजने के लिए आपका किसान खाता लिंक होना आवश्यक है। कृपया धर्ती कार्यालय से संपर्क करें।'
                : 'Your login must be linked to a verified farm profile before submitting tracked support requests. Please contact the Dharti office directly.'}
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitMut.mutate();
              }}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label htmlFor="sup-type" className="mb-1 block text-xs font-semibold text-brand-900/75">
                  {isHi ? 'विषय प्रकार' : 'Topic'}
                </label>
                <select
                  id="sup-type"
                  value={followUpType}
                  onChange={(e) => setFollowUpType(e.target.value)}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                >
                  <option value="GENERAL_INQUIRY">{isHi ? 'सामान्य सहायता / खेत अपडेट' : 'General Help / Farm Profile Correction'}</option>
                  <option value="BOOKING">{isHi ? 'बुकिंग या शेड्यूल समस्या' : 'Booking or Schedule Issue'}</option>
                  <option value="PAYMENT">{isHi ? 'बिल या भुगतान प्रश्न' : 'Billing or Payment Question'}</option>
                  <option value="SUBSIDY">{isHi ? 'सब्सिडी जानकारी' : 'Subsidy Information'}</option>
                </select>
              </div>
              <div>
                <label htmlFor="sup-subject" className="mb-1 block text-xs font-semibold text-brand-900/75">
                  {isHi ? 'शीर्षक *' : 'Subject *'}
                </label>
                <input
                  id="sup-subject"
                  required
                  minLength={4}
                  maxLength={160}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={isHi ? 'संक्षेप में समस्या लिखें...' : 'Short summary of your question...'}
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="sup-notes" className="mb-1 block text-xs font-semibold text-brand-900/75">
                  {isHi ? 'विवरण *' : 'Details *'}
                </label>
                <textarea
                  id="sup-notes"
                  required
                  rows={3}
                  minLength={8}
                  maxLength={600}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isHi ? 'कृपया बुकिंग या बिल नंबर शामिल करें...' : 'Include booking number, field name, or invoice number if relevant...'}
                  className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submitMut.isPending || !linked}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {submitMut.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
                {isHi ? 'अनुरोध भेजें' : 'Submit Request'}
              </button>
            </form>
          )}
        </section>
      </div>

      {/* Previous Requests */}
      <section className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        <div className="border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-semibold text-brand-900">
            {isHi ? 'मेरे सहायता अनुरोध' : 'My Support Requests'}
          </h2>
        </div>
        {supportQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-brand-900/60">
            <Loader2 className="h-4 w-4 animate-spin text-brand-600" aria-hidden="true" />
            {isHi ? 'लोड हो रहा है...' : 'Loading...'}
          </div>
        ) : requests.length === 0 ? (
          <EmptyState
            icon={HelpCircle}
            title={isHi ? 'अभी कोई सहायता अनुरोध नहीं है' : 'No support requests yet'}
            description={isHi ? 'आपके भेजे गए अनुरोध और उनकी स्थिति यहां दिखेगी।' : 'Requests you submit and staff responses will appear here.'}
          />
        ) : (
          <div className="divide-y divide-border-subtle">
            {requests.map((r) => (
              <div key={r.id} className="p-4 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-brand-900">{r.subject}</p>
                    <p className="mt-0.5 text-xs text-brand-900/60">
                      <span className="font-mono">{r.referenceNo}</span> · {r.type.replace(/_/g, ' ')} · {formatDateTimeIST(r.createdAt)}
                    </p>
                  </div>
                  <StatusBadge tone={r.status === 'COMPLETED' ? 'green' : r.status === 'CANCELLED' ? 'slate' : 'amber'}>
                    {r.status}
                  </StatusBadge>
                </div>
                {r.notes && <p className="mt-2 text-xs text-brand-900/75">{r.notes}</p>}
                {r.outcome && (
                  <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-900">
                    <strong>{isHi ? 'समाधान / टिप्पणी:' : 'Update:'}</strong> {r.outcome}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
