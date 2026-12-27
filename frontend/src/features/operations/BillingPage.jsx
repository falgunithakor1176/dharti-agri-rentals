import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  IndianRupee,
  Loader2,
  Receipt,
  Shield,
  Wallet,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { listInvoicesRequest, listPaymentsRequest, recordPaymentRequest } from './opsApi';
import { apiRequest } from '@/lib/apiClient';

async function openTestCheckout(invoiceId) {
  if (!window.Razorpay) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load Razorpay. Check your connection.'));
      document.head.appendChild(script);
    });
  }
  const order = await apiRequest('/api/billing/invoices/' + invoiceId + '/razorpay/order', { method: 'POST', body: {} });
  return new Promise(resolve => {
    const checkout = new window.Razorpay({
      ...order, name: 'Dharti Agri Rentals · TEST', theme: { color: '#245943' },
      handler: resolve, modal: { ondismiss: () => resolve(null) },
    });
    checkout.open();
  });
}

function getPaymentKindLabel(kind, isHi) {
  if (kind === 'DEPOSIT_RECEIVED') return isHi ? 'जमा प्राप्त' : 'Deposit Received';
  if (kind === 'DEPOSIT_REFUND') return isHi ? 'जमा वापसी' : 'Deposit Refund';
  return isHi ? 'बिल भुगतान' : 'Invoice Payment';
}

export default function BillingPage() {
  const { hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const isDesk = hasRole('OWNER') || hasRole('MANAGER') || hasRole('STAFF');
  const canPay = isDesk && hasPermission('payments:record');
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('invoices');
  const [payTarget, setPayTarget] = useState(null);
  const [method, setMethod] = useState('UPI');
  const [amount, setAmount] = useState('');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [payError, setPayError] = useState('');
  const [lastReceipt, setLastReceipt] = useState(null);
  const [pendingProof, setPendingProof] = useState(null);
  const gateway = useQuery({
    queryKey: ['razorpay', 'status'],
    enabled: !isDesk && hasRole('FARMER'),
    queryFn: ({ signal }) => apiRequest('/api/billing/razorpay/status', { signal }),
    retry: false,
  });
  const online = useMutation({
    mutationFn: async id => {
      const proof = pendingProof?.proof || await openTestCheckout(id);
      if (!proof) return null;
      setPendingProof({ id, proof });
      return apiRequest('/api/billing/invoices/' + id + '/razorpay/verify', { method: 'POST', body: proof });
    },
    onSuccess: result => {
      if (!result) return;
      setPendingProof(null);
      setLastReceipt(result.payment);
      queryClient.invalidateQueries({ queryKey: ['billing'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const invoicesQuery = useQuery({
    queryKey: ['billing', 'invoices'],
    queryFn: ({ signal }) => listInvoicesRequest({ signal }),
  });

  const paymentsQuery = useQuery({
    queryKey: ['billing', 'payments'],
    queryFn: ({ signal }) => listPaymentsRequest({ signal }),
    enabled: tab === 'payments',
  });

  const payMutation = useMutation({
    mutationFn: () =>
      recordPaymentRequest({
        invoiceId: payTarget.id,
        paymentKind: 'INVOICE_PAYMENT',
        method,
        amount: amount.trim(),
        referenceNo: refNo.trim() || null,
        notes: notes.trim() || null,
        idempotencyKey: crypto.randomUUID(),
      }),
    onSuccess: (res) => {
      setPayTarget(null);
      setPayError('');
      setLastReceipt(res?.payment || null);
      queryClient.invalidateQueries({ queryKey: ['billing'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setPayError(err.message || (isHi ? 'भुगतान दर्ज नहीं हो सका।' : 'Could not record payment.')),
  });

  const summary = invoicesQuery.data?.summary;

  const invoiceColumns = [
    {
      key: 'inv',
      header: isHi ? 'बिल / बुकिंग' : 'Invoice / Booking',
      render: (i) => (
        <div>
          <Link
            to={`/billing/invoices/${i.id}`}
            className="font-semibold text-brand-700 hover:underline"
          >
            {i.invoiceNo}
          </Link>
          <p className="text-xs text-brand-900/60">
            {i.bookingNo} · {i.serviceName}
          </p>
        </div>
      ),
    },
    ...(isDesk
      ? [
          {
            key: 'farmer',
            header: isHi ? 'किसान' : 'Farmer',
            render: (i) => (
              <div>
                <p className="font-medium text-brand-900">{i.farmerName}</p>
                <p className="text-xs text-brand-900/60">{i.villageName}</p>
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'total',
      header: isHi ? 'कुल (0% GST)' : 'Total (0% GST)',
      render: (i) => (
        <span className="font-semibold text-brand-900">
          ₹{Number(i.totalAmount).toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      key: 'paid',
      header: isHi ? 'प्राप्त' : 'Paid',
      render: (i) => (
        <span className="text-brand-700">₹{Number(i.paidAmount).toLocaleString('en-IN')}</span>
      ),
    },
    {
      key: 'due',
      header: isHi ? 'स्थिति / बकाया' : 'Status / Balance Due',
      render: (i) => {
        if (i.status === 'CANCELLED') {
          return <StatusBadge tone="slate">{isHi ? 'रद्द' : 'Cancelled'}</StatusBadge>;
        }
        const due = Number(i.balanceDue || 0);
        const paid = Number(i.paidAmount || 0);
        const credited = Number(i.creditedAmount || 0);
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {due > 0 && paid > 0 ? (
              <StatusBadge tone="amber">
                {isHi ? 'आंशिक भुगतान' : 'Partially Paid'} · ₹{due.toLocaleString('en-IN')}
              </StatusBadge>
            ) : due > 0 ? (
              <StatusBadge tone="red">
                {isHi ? 'अवैतनिक' : 'Unpaid'} · ₹{due.toLocaleString('en-IN')}
              </StatusBadge>
            ) : (
              <StatusBadge tone="green">{isHi ? 'पूर्ण भुगतान' : 'Paid'}</StatusBadge>
            )}
            {credited > 0 && (
              <StatusBadge tone="blue">
                {isHi ? 'क्रेडिट' : 'Credited'} ₹{credited.toLocaleString('en-IN')}
              </StatusBadge>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: isHi ? 'कार्य' : 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (i) => (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Link
            to={`/billing/invoices/${i.id}`}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
          >
            <Eye className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
            {isHi ? 'देखें' : 'View'}
          </Link>
          {!isDesk && gateway.data?.enabled && Number(i.balanceDue) >= 1 && i.status === 'ISSUED' && (
            <button type="button" disabled={online.isPending || Boolean(pendingProof)}
              onClick={() => online.mutate(i.id)}
              className="rounded-lg bg-brand-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {online.isPending && online.variables === i.id ? '…' : isHi ? 'भुगतान करें (टेस्ट)' : 'Pay now · Test'}
            </button>
          )}
          {Number(i.balanceDue) > 0 && canPay && i.status === 'ISSUED' && (
            <button
              type="button"
              onClick={() => {
                setPayTarget(i);
                setMethod('UPI');
                setAmount(i.balanceDue);
                setRefNo('');
                setNotes('');
                setPayError('');
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
            >
              <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
              {isHi ? 'भुगतान दर्ज करें' : 'Record Payment'}
            </button>
          )}
        </div>
      ),
    },
  ];

  const paymentColumns = [
    {
      key: 'rcp',
      header: isHi ? 'रसीद' : 'Receipt',
      render: (p) => (
        <div>
          <Link
            to={`/billing/payments/${p.id}`}
            className="font-semibold text-brand-700 hover:underline"
          >
            {p.receiptNo}
          </Link>
          <p className="text-xs text-brand-900/60">{p.invoiceNo || p.bookingNo || '—'}</p>
        </div>
      ),
    },
    ...(isDesk
      ? [
          {
            key: 'farmer',
            header: isHi ? 'किसान' : 'Farmer',
            render: (p) => <span className="font-medium text-brand-900">{p.farmerName}</span>,
          },
        ]
      : []),
    {
      key: 'kind',
      header: isHi ? 'प्रकार / माध्यम' : 'Kind / Method',
      render: (p) => (
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge
            tone={
              p.paymentKind === 'DEPOSIT_RECEIVED'
                ? 'blue'
                : p.paymentKind === 'DEPOSIT_REFUND'
                  ? 'amber'
                  : 'green'
            }
          >
            {getPaymentKindLabel(p.paymentKind, isHi)}
          </StatusBadge>
          <StatusBadge tone="slate">
            {p.method}
            {p.method === 'UPI' ? (isHi ? ' · मैनुअल' : ' · manual') : ''}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: 'amount',
      header: isHi ? 'राशि' : 'Amount',
      render: (p) => (
        <span className="font-semibold text-brand-900">
          ₹{Number(p.amount).toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      key: 'ref',
      header: isHi ? 'संदर्भ / दिनांक' : 'Ref / Date',
      render: (p) => (
        <div className="text-xs text-brand-900/70">
          <p>
            {p.referenceNo
              ? p.referenceNo
              : isHi
                ? 'संदर्भ दर्ज नहीं'
                : 'No reference entered'}
          </p>
          <p>
            {new Date(p.paidAt).toLocaleString(isHi ? 'hi-IN' : 'en-IN', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: isHi ? 'कार्य' : 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (p) => (
        <Link
          to={`/billing/payments/${p.id}`}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-surface-muted"
        >
          <Eye className="h-3.5 w-3.5 text-brand-700" aria-hidden="true" />
          {isHi ? 'रसीद देखें' : 'View Receipt'}
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isDesk ? (isHi ? 'बिलिंग, भुगतान एवं बकाया' : 'Billing, Payments & Dues') : isHi ? 'मेरे बिल एवं रसीदें' : 'My Bills & Receipts'}
        description={
          isDesk
            ? isHi
              ? '0% GST कृषि किराया बिल, नकद/UPI रसीदें, आंशिक भुगतान और अलग वापसी योग्य जमा।'
              : '0% GST agricultural rental invoices, Cash/UPI receipts, partial payments, and separated refundable deposits.'
            : isHi
              ? 'अपने सभी किराया बिल और भुगतान रसीदें देखें, प्रिंट करें या PDF सेव करें।'
              : 'View, print, or save PDF copies of your own rental invoices and payment receipts.'
        }
        breadcrumbs={[
          { label: isHi ? 'वित्त' : 'Finance' },
          { label: isDesk ? (isHi ? 'बिलिंग एवं भुगतान' : 'Billing & Payments') : isHi ? 'मेरे बिल' : 'My Bills' },
        ]}
      />

      {lastReceipt && (
        <NoticeBanner
          tone="success"
          message={
            <span className="flex flex-wrap items-center gap-2">
              <span>
                {isHi
                  ? `रसीद ${lastReceipt.receiptNo} दर्ज की गई (₹${Number(lastReceipt.amount).toLocaleString('en-IN')})।`
                  : `Receipt ${lastReceipt.receiptNo} recorded (₹${Number(lastReceipt.amount).toLocaleString('en-IN')}).`}
              </span>
              <Link
                to={`/billing/payments/${lastReceipt.id}`}
                className="font-semibold text-brand-700 underline"
              >
                {isHi ? 'रसीद खोलें / प्रिंट करें' : 'View / Print Receipt'}
              </Link>
            </span>
          }
          onDismiss={() => setLastReceipt(null)}
        />
      )}

      {!isDesk && gateway.data?.enabled && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Razorpay · Test mode</strong>
          <p>{isHi ? 'असली पैसे नहीं कटेंगे। टेस्ट भुगतान से इस बिल का बकाया बदल जाएगा।' : 'No real money moves. A successful test payment updates this invoice balance.'}</p>
          {online.isError && <p role="alert" className="mt-2 text-red-800">{online.error.message}</p>}
          {pendingProof && !online.isPending && <button className="mt-2 font-semibold underline" onClick={() => online.mutate(pendingProof.id)}>Retry verification</button>}
        </div>
      )}
      {!isDesk && !gateway.data?.enabled && (
        <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4 text-xs leading-relaxed text-brand-900">
          <p className="font-semibold text-brand-900">
            {isHi ? 'भुगतान कैसे करें (ऑफ़लाइन प्रक्रिया)' : 'How to Pay (Offline Workflow)'}
          </p>
          <p className="mt-1 text-brand-900/80">
            {isHi
              ? 'इस वातावरण में ऑनलाइन पेमेंट गेटवे सक्रिय नहीं है। कृपया नकद या UPI द्वारा धर्ती कार्यालय / स्टाफ को भुगतान करें और अपनी आधिकारिक रसीद यहां डाउनलोड करें।'
              : 'Online payment gateway is not enabled in this environment. Pay via Cash or UPI directly to Dharti Agri Rentals staff; your official receipt will appear under Payment Receipts once recorded.'}
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard
          label={isHi ? 'कुल बिल' : 'Total Billed'}
          value={summary ? `₹${Number(summary.totalBilled).toLocaleString('en-IN')}` : '—'}
          icon={Receipt}
          loading={invoicesQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'कुल प्राप्त' : 'Collected'}
          value={summary ? `₹${Number(summary.totalCollected).toLocaleString('en-IN')}` : '—'}
          icon={CheckCircle2}
          loading={invoicesQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'बकाया राशि' : 'Outstanding Dues'}
          value={summary ? `₹${Number(summary.totalDue).toLocaleString('en-IN')}` : '—'}
          icon={Wallet}
          tone={Number(summary?.totalDue) > 0 ? 'amber' : 'brand'}
          loading={invoicesQuery.isLoading}
        />
        <SummaryCard
          label={isHi ? 'जमा राशि (Deposit)' : 'Deposits Held'}
          value={summary ? `₹${Number(summary.depositsHeld).toLocaleString('en-IN')}` : '—'}
          sub={isHi ? 'राजस्व से अलग' : 'Separated from revenue'}
          icon={Shield}
          tone="slate"
          loading={invoicesQuery.isLoading}
        />
      </div>

      <div className="flex items-center gap-2 border-b border-border-subtle">
        <button
          type="button"
          onClick={() => setTab('invoices')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === 'invoices' ? 'border-brand-600 text-brand-700' : 'border-transparent text-brand-900/65'
          }`}
        >
          {isHi ? 'बिल एवं बकाया' : 'Invoices & Dues'}
        </button>
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${
            tab === 'payments' ? 'border-brand-600 text-brand-700' : 'border-transparent text-brand-900/65'
          }`}
        >
          {isHi ? 'भुगतान रसीदें' : 'Payment Receipts'}
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        {tab === 'invoices' ? (
          <DataTable
            columns={invoiceColumns}
            rows={invoicesQuery.data?.invoices || []}
            isLoading={invoicesQuery.isLoading}
            emptyMessage={
              isDesk
                ? isHi
                  ? 'अभी कोई बिल नहीं बना है। खेत कार्य पूर्ण करके Generate Invoice पर क्लिक करें।'
                  : 'No invoices generated yet. Complete a field job and click Generate Invoice.'
                : isHi
                  ? 'आपके लिए अभी कोई बिल उपलब्ध नहीं है।'
                  : 'No invoices available for your account yet.'
            }
          />
        ) : (
          <DataTable
            columns={paymentColumns}
            rows={paymentsQuery.data?.payments || []}
            isLoading={paymentsQuery.isLoading}
            emptyMessage={
              isHi ? 'अभी कोई भुगतान रसीद दर्ज नहीं है।' : 'No payment receipts recorded yet.'
            }
          />
        )}
      </div>

      {canPay && (
        <FormDrawer
          open={Boolean(payTarget)}
          title={payTarget ? `${isHi ? 'भुगतान दर्ज करें' : 'Record Payment'} — ${payTarget.invoiceNo}` : ''}
          subtitle={
            payTarget
              ? `${payTarget.farmerName} · ${isHi ? 'शेष बकाया' : 'Remaining due'}: ₹${payTarget.balanceDue}`
              : ''
          }
          onClose={() => setPayTarget(null)}
        >
          <div className="space-y-4">
            {payError && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{payError}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {['UPI', 'CASH'].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`h-11 rounded-xl border text-sm font-semibold ${
                    method === m ? 'border-brand-600 bg-brand-600 text-white' : 'border-border-subtle bg-white text-brand-900'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                {isHi ? 'राशि (₹, आंशिक या पूर्ण) *' : 'Amount (₹, partial or full) *'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
              />
            </div>

            {method === 'UPI' && (
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">
                  {isHi ? 'UPI संदर्भ / UTR (वैकल्पिक)' : 'UPI Reference / UTR (Optional)'}
                </label>
                <input
                  type="text"
                  value={refNo}
                  onChange={(e) => setRefNo(e.target.value)}
                  placeholder="e.g. UTR1234567890"
                  className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
                />
                <p className="mt-1 text-[11px] text-brand-900/55">
                  {isHi
                    ? 'यह मैनुअल प्रविष्टि है; पेमेंट गेटवे से स्वतः सत्यापित नहीं होती।'
                    : 'Manual entry only; not independently verified by a payment gateway.'}
                </p>
              </div>
            )}

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={isHi ? 'रसीद टिप्पणी (वैकल्पिक)' : 'Receipt note (optional)'}
              className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm"
            />

            <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold"
              >
                {isHi ? 'रद्द करें' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={!amount || payMutation.isPending}
                onClick={() => payMutation.mutate()}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
              >
                {payMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                {isHi ? 'रसीद सेव करें' : 'Save Receipt'}
              </button>
            </div>
          </div>
        </FormDrawer>
      )}
    </div>
  );
}
