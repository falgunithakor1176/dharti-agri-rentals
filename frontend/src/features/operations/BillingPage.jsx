import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, IndianRupee, Loader2, Receipt, Shield, Wallet } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import { listInvoicesRequest, listPaymentsRequest, recordPaymentRequest } from './opsApi';

export default function BillingPage() {
  const { hasPermission } = useAuth();
  const canPay = hasPermission('payments:record');
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('invoices');
  const [payTarget, setPayTarget] = useState(null);
  const [method, setMethod] = useState('UPI');
  const [amount, setAmount] = useState('');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [payError, setPayError] = useState('');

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
    onSuccess: () => {
      setPayTarget(null);
      setPayError('');
      queryClient.invalidateQueries({ queryKey: ['billing'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setPayError(err.message || 'Could not record payment.'),
  });

  const summary = invoicesQuery.data?.summary;

  const invoiceColumns = [
    {
      key: 'inv',
      header: 'Invoice / Booking',
      render: (i) => (
        <div>
          <p className="font-semibold text-brand-900">{i.invoiceNo}</p>
          <p className="text-xs text-brand-900/60">{i.bookingNo} · {i.serviceName}</p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      render: (i) => (
        <div>
          <p className="font-medium text-brand-900">{i.farmerName}</p>
          <p className="text-xs text-brand-900/60">{i.villageName}</p>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Total (0% GST)',
      render: (i) => <span className="font-semibold text-brand-900">₹{Number(i.totalAmount).toLocaleString('en-IN')}</span>,
    },
    {
      key: 'paid',
      header: 'Paid',
      render: (i) => <span className="text-brand-700">₹{Number(i.paidAmount).toLocaleString('en-IN')}</span>,
    },
    {
      key: 'due',
      header: 'Balance Due',
      render: (i) =>
        Number(i.balanceDue) > 0 ? (
          <StatusBadge tone="amber">₹{Number(i.balanceDue).toLocaleString('en-IN')} due</StatusBadge>
        ) : (
          <StatusBadge tone="green">Paid in full</StatusBadge>
        ),
    },
    {
      key: 'actions',
      header: 'Action',
      headerClassName: 'text-right',
      cellClassName: 'text-right',
      render: (i) =>
        Number(i.balanceDue) > 0 && canPay && i.status === 'ISSUED' ? (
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
            Record Payment
          </button>
        ) : null,
    },
  ];

  const paymentColumns = [
    {
      key: 'rcp',
      header: 'Receipt',
      render: (p) => (
        <div>
          <p className="font-semibold text-brand-900">{p.receiptNo}</p>
          <p className="text-xs text-brand-900/60">{p.invoiceNo || p.bookingNo || '—'}</p>
        </div>
      ),
    },
    {
      key: 'farmer',
      header: 'Farmer',
      render: (p) => <span className="font-medium text-brand-900">{p.farmerName}</span>,
    },
    {
      key: 'kind',
      header: 'Kind / Method',
      render: (p) => (
        <div className="flex flex-wrap gap-1.5">
          <StatusBadge tone={p.paymentKind === 'INVOICE_PAYMENT' ? 'green' : 'blue'}>{p.paymentKind}</StatusBadge>
          <StatusBadge tone="slate">{p.method}</StatusBadge>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (p) => <span className="font-semibold text-brand-900">₹{Number(p.amount).toLocaleString('en-IN')}</span>,
    },
    {
      key: 'ref',
      header: 'Ref / Date',
      render: (p) => (
        <div className="text-xs text-brand-900/70">
          <p>{p.referenceNo || 'Cash receipt'}</p>
          <p>{new Date(p.paidAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}</p>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing, Payments & Dues"
        description="0% GST agricultural rental invoices, Cash/UPI receipts, partial payments, and separated refundable deposits."
        breadcrumbs={[{ label: 'Finance' }, { label: 'Billing & Payments' }]}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryCard label="Total Billed" value={summary ? `₹${Number(summary.totalBilled).toLocaleString('en-IN')}` : '—'} icon={Receipt} loading={invoicesQuery.isLoading} />
        <SummaryCard label="Collected" value={summary ? `₹${Number(summary.totalCollected).toLocaleString('en-IN')}` : '—'} icon={CheckCircle2} loading={invoicesQuery.isLoading} />
        <SummaryCard label="Outstanding Dues" value={summary ? `₹${Number(summary.totalDue).toLocaleString('en-IN')}` : '—'} icon={Wallet} tone={Number(summary?.totalDue) > 0 ? 'amber' : 'brand'} loading={invoicesQuery.isLoading} />
        <SummaryCard label="Deposits Held" value={summary ? `₹${Number(summary.depositsHeld).toLocaleString('en-IN')}` : '—'} sub="Separated from revenue" icon={Shield} tone="slate" loading={invoicesQuery.isLoading} />
      </div>

      <div className="flex items-center gap-2 border-b border-border-subtle">
        <button
          type="button"
          onClick={() => setTab('invoices')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === 'invoices' ? 'border-brand-600 text-brand-700' : 'border-transparent text-brand-900/65'}`}
        >
          Invoices &amp; Dues
        </button>
        <button
          type="button"
          onClick={() => setTab('payments')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === 'payments' ? 'border-brand-600 text-brand-700' : 'border-transparent text-brand-900/65'}`}
        >
          Payment Receipts
        </button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-surface-card shadow-sm">
        {tab === 'invoices' ? (
          <DataTable
            columns={invoiceColumns}
            rows={invoicesQuery.data?.invoices || []}
            isLoading={invoicesQuery.isLoading}
            emptyMessage="No invoices generated yet. Complete a field job and click Generate Invoice."
          />
        ) : (
          <DataTable
            columns={paymentColumns}
            rows={paymentsQuery.data?.payments || []}
            isLoading={paymentsQuery.isLoading}
            emptyMessage="No payment receipts recorded yet."
          />
        )}
      </div>

      <FormDrawer
        open={Boolean(payTarget)}
        title={payTarget ? `Record Payment — ${payTarget.invoiceNo}` : ''}
        subtitle={payTarget ? `${payTarget.farmerName} · Remaining due: ₹${payTarget.balanceDue}` : ''}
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
            <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">Amount (₹, partial or full) *</label>
            <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
          </div>

          {method === 'UPI' && (
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-brand-900/70">UPI Reference / UTR</label>
              <input type="text" value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="e.g. UTR1234567890" className="h-11 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />
            </div>
          )}

          <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Receipt note (optional)" className="h-10 w-full rounded-xl border border-border-subtle bg-white px-3 text-sm" />

          <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
            <button type="button" onClick={() => setPayTarget(null)} className="inline-flex min-h-11 items-center rounded-xl border border-border-subtle bg-white px-4 text-sm font-semibold">Cancel</button>
            <button type="button" disabled={!amount || payMutation.isPending} onClick={() => payMutation.mutate()} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
              {payMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Receipt
            </button>
          </div>
        </div>
      </FormDrawer>
    </div>
  );
}
