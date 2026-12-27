import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import NoticeBanner from '@/components/ui/NoticeBanner';
import FormDrawer from '@/components/ui/FormDrawer';
import { listInvoicesRequest } from './opsApi';

export default function BillingAdjustmentsPage() {
  const { hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const isOwner = hasRole('OWNER');
  const isDesk = isOwner || hasRole('MANAGER') || hasRole('STAFF');
  const isFarmerOnly = hasRole('FARMER') && !isDesk;
  const qc = useQueryClient();

  const [notice, setNotice] = useState(null);
  const [reqOpen, setReqOpen] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  const capQuery = useQuery({
    queryKey: ['billing', 'capabilities'],
    queryFn: ({ signal }) => apiRequest('/api/billing/payment-capabilities', { signal }),
  });
  const refundsQuery = useQuery({
    queryKey: ['billing', 'refunds'],
    queryFn: ({ signal }) => apiRequest('/api/billing/refunds', { signal }),
  });
  const creditNotesQuery = useQuery({
    queryKey: ['billing', 'credit-notes'],
    queryFn: ({ signal }) => apiRequest('/api/billing/credit-notes', { signal }),
  });
  const invoicesQuery = useQuery({
    queryKey: ['billing', 'invoices'],
    queryFn: ({ signal }) => listInvoicesRequest({ signal }),
    enabled: reqOpen && isFarmerOnly,
  });

  const actionMut = useMutation({
    mutationFn: ({ url, body }) => apiRequest(url, { method: 'POST', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['billing'] });
      qc.invalidateQueries({ queryKey: ['farmer-portal'] });
      setNotice({ tone: 'success', message: isHi ? 'सफलतापूर्वक अपडेट हुआ।' : 'Updated successfully.' });
    },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const requestMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/billing/refunds', {
        method: 'POST',
        body: {
          invoiceId: invoiceId || null,
          amount: amount.trim(),
          reason: reason.trim(),
          idempotencyKey: crypto.randomUUID(),
        },
      }),
    onSuccess: (res) => {
      setReqOpen(false);
      setInvoiceId('');
      setAmount('');
      setReason('');
      qc.invalidateQueries({ queryKey: ['billing'] });
      qc.invalidateQueries({ queryKey: ['farmer-portal'] });
      setNotice({
        tone: 'success',
        message: isHi
          ? `रिफंड अनुरोध दर्ज हुआ: ${res?.refund?.refundNo}`
          : `Refund request submitted: ${res?.refund?.refundNo}`,
      });
    },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const farmerInvoices = (invoicesQuery.data?.invoices || []).filter((i) => Number(i.paidAmount) > 0 || Number(i.creditedAmount || 0) > 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'रिफंड एवं क्रेडिट नोट' : 'Refunds & Credit Notes'}
        subtitle={
          isHi
            ? 'आपके बिलों पर जारी क्रेडिट नोट और रिफंड अनुरोधों की स्थिति।'
            : 'Audit-safe invoice adjustments and Owner-approved refund workflow.'
        }
        actions={
          isFarmerOnly ? (
            <button
              type="button"
              onClick={() => setReqOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {isHi ? 'रिफंड अनुरोध' : 'Request Refund'}
            </button>
          ) : null
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      {capQuery.data && !capQuery.data.onlineGatewayEnabled && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
          <strong>{isHi ? 'भुगतान गेटवे स्थिति:' : 'Payment Gateway Status:'}</strong>{' '}
          {isHi
            ? 'इस वातावरण में ऑनलाइन भुगतान गेटवे कॉन्फ़िगर नहीं है। स्वीकृत रिफंड नकद या मैनुअल UPI रिकॉर्ड के रूप में पूरा किया जाता है।'
            : capQuery.data.note}
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-base font-semibold text-[#172B21]">
          {isHi ? 'रिफंड अनुरोध' : 'Refund Requests'}
        </h3>
        <DataTable
          columns={[
            {
              key: 'no',
              header: isHi ? 'रिफंड #' : 'Refund #',
              render: (r) => <span className="font-mono text-xs font-semibold">{r.refundNo}</span>,
            },
            {
              key: 'farmer',
              header: isDesk ? (isHi ? 'किसान / बिल' : 'Farmer / Invoice') : isHi ? 'बिल' : 'Invoice',
              render: (r) => (
                <div>
                  {isDesk && <p className="font-medium">{r.farmerName}</p>}
                  <p className="text-xs text-slate-600">{r.invoiceNo || '—'}</p>
                </div>
              ),
            },
            {
              key: 'amt',
              header: isHi ? 'राशि' : 'Amount',
              render: (r) => <span className="font-mono font-semibold">₹{Number(r.amount).toLocaleString('en-IN')}</span>,
            },
            {
              key: 'reason',
              header: isHi ? 'कारण / टिप्पणी' : 'Reason / Review',
              render: (r) => (
                <div className="text-xs">
                  <p>{r.reason}</p>
                  {r.reviewNote && (
                    <p className="mt-0.5 text-slate-500">
                      <strong>{isHi ? 'टिप्पणी:' : 'Note:'}</strong> {r.reviewNote}
                    </p>
                  )}
                </div>
              ),
            },
            {
              key: 'status',
              header: isHi ? 'स्थिति' : 'Status',
              render: (r) => (
                <StatusBadge tone={r.status === 'EXECUTED' ? 'green' : r.status === 'REJECTED' ? 'red' : r.status === 'APPROVED' ? 'blue' : 'amber'}>
                  {r.status}
                </StatusBadge>
              ),
            },
            ...(isOwner
              ? [
                  {
                    key: 'act',
                    header: 'Actions',
                    render: (r) => (
                      <div className="flex gap-1.5">
                        {r.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => actionMut.mutate({ url: `/api/billing/refunds/${r.id}/approve`, body: { note: 'Approved' } })}
                              className="rounded-md bg-[#245943] px-2 py-1 text-xs text-white"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => actionMut.mutate({ url: `/api/billing/refunds/${r.id}/reject`, body: { note: 'Rejected' } })}
                              className="rounded-md border border-red-200 px-2 py-1 text-xs text-red-700"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {r.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => actionMut.mutate({ url: `/api/billing/refunds/${r.id}/execute`, body: { method: 'CASH' } })}
                            className="rounded-md bg-sky-600 px-2 py-1 text-xs text-white"
                          >
                            Execute Cash
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
          rows={refundsQuery.data?.refunds || []}
          isLoading={refundsQuery.isLoading}
          isError={refundsQuery.isError}
          emptyMessage={isHi ? 'अभी कोई रिफंड अनुरोध नहीं है।' : 'No refund requests yet.'}
        />
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-semibold text-[#172B21]">
          {isHi ? 'जारी क्रेडिट नोट' : 'Issued Credit Notes'}
        </h3>
        <DataTable
          columns={[
            {
              key: 'no',
              header: isHi ? 'क्रेडिट नोट #' : 'Credit Note #',
              render: (c) => <span className="font-mono text-xs font-semibold">{c.creditNoteNo}</span>,
            },
            {
              key: 'inv',
              header: isDesk ? (isHi ? 'बिल / किसान' : 'Invoice / Farmer') : isHi ? 'बिल' : 'Invoice',
              render: (c) => (
                <div>
                  <p className="font-mono text-xs">{c.invoiceNo}</p>
                  {isDesk && <p className="text-xs text-slate-600">{c.farmerName}</p>}
                </div>
              ),
            },
            {
              key: 'amt',
              header: isHi ? 'राशि' : 'Amount',
              render: (c) => <span className="font-mono font-semibold">₹{Number(c.amount).toLocaleString('en-IN')}</span>,
            },
            { key: 'reason', header: isHi ? 'कारण' : 'Reason', render: (c) => c.reason },
          ]}
          rows={creditNotesQuery.data?.creditNotes || []}
          isLoading={creditNotesQuery.isLoading}
          isError={creditNotesQuery.isError}
          emptyMessage={isHi ? 'अभी कोई क्रेडिट नोट जारी नहीं हुआ है।' : 'No credit notes issued yet.'}
        />
      </div>

      {isFarmerOnly && (
        <FormDrawer
          open={reqOpen}
          onClose={() => setReqOpen(false)}
          title={isHi ? 'रिफंड अनुरोध भेजें' : 'Request a Refund'}
          subtitle={isHi ? 'ओनर की स्वीकृति के बाद रिफंड प्रोसेस किया जाएगा।' : 'Refund eligibility is verified on the server and requires Owner approval.'}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestMut.mutate();
            }}
            className="space-y-4"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-brand-900/75">
                {isHi ? 'संबंधित बिल (वैकल्पिक)' : 'Related Invoice'}
              </label>
              <select
                value={invoiceId}
                onChange={(e) => setInvoiceId(e.target.value)}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              >
                <option value="">{isHi ? 'बिल चुनें...' : 'Select paid/credited invoice...'}</option>
                {farmerInvoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNo} · Paid ₹{Number(i.paidAmount).toLocaleString('en-IN')}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-brand-900/75">
                {isHi ? 'राशि (₹) *' : 'Amount (₹) *'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 500.00"
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-brand-900/75">
                {isHi ? 'कारण *' : 'Reason *'}
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={400}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={isHi ? 'रिफंड का कारण स्पष्ट लिखें...' : 'Describe why you are requesting a refund...'}
                className="w-full rounded-xl border border-border-subtle bg-white px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={requestMut.isPending}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {requestMut.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {isHi ? 'अनुरोध जमा करें' : 'Submit Refund Request'}
            </button>
          </form>
        </FormDrawer>
      )}
    </div>
  );
}
