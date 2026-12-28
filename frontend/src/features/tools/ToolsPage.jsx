import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, PackageCheck, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { formatDateTimeIST, toIstDateTimeInput, istDateTimeInputToIso } from '@/lib/dateTime';

const field = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm';
const nextMinute = () => toIstDateTimeInput(new Date(Date.now() + 60000));

function RequestReview({ rental, onClose, onDone, isHi }) {
  const [decline, setDecline] = useState(false);
  const [paid, setPaid] = useState(false);
  const review = useMutation({
    mutationFn: body => apiRequest(`/api/tools/${rental.id}/${decline ? 'decline' : 'checkout'}`, { method: 'POST', body }),
    onSuccess: () => onDone(decline),
  });
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (!decline) {
      data.expectedReturnAt = istDateTimeInputToIso(data.expectedReturnAt);
      data.collectDeposit = paid;
    }
    review.mutate(data);
  }
  return (
    <FormDrawer open title={isHi ? 'अनुरोध की समीक्षा' : 'Review request'} subtitle={rental.rentalNo}
      onClose={() => { if (!review.isPending) onClose(); }}>
      <form onSubmit={submit} className="space-y-5 text-sm text-brand-900">
        <div className="rounded-xl bg-slate-50 p-4">
          <strong>{rental.equipmentAssetCode} · {rental.equipmentName}</strong>
          <p>{rental.farmerName} · {rental.farmerPhone}</p>
          <p className="mt-2">{rental.serviceName} · ₹{Number(rental.rateSnapshot)}/{rental.billingUnit}</p>
        </div>
        {decline ? <label className="block">{isHi ? 'किसान के लिए कारण' : 'Reason shown to farmer'}
          <textarea className={field} name="reason" required maxLength={300} />
        </label> : <>
          <label className="block">{isHi ? 'वापसी की तारीख और समय' : 'Expected return'} (IST)
            <input className={field} type="datetime-local" name="expectedReturnAt" required min={nextMinute()} defaultValue={toIstDateTimeInput(rental.expectedReturnAt)} />
          </label>
          <label className="block">{isHi ? 'देते समय उपकरण की स्थिति' : 'Condition at handover'}
            <input className={field} name="conditionOut" required pattern=".*\S.*" maxLength={400} placeholder={isHi ? 'जैसे, बैटरी चार्ज है' : 'e.g. Battery charged, no leaks'} />
          </label>
          {Number(rental.depositSnapshot) > 0 && <div className="rounded-xl border border-border-subtle p-4">
            <label className="flex items-center gap-2"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} />
              {isHi ? 'जमा राशि प्राप्त हुई' : 'Refundable deposit received'} · ₹{Number(rental.depositSnapshot).toLocaleString('en-IN')}
            </label>
            {paid && <select aria-label="Deposit method" className={field} name="depositMethod"><option value="CASH">{isHi ? 'नकद' : 'Cash'}</option><option>UPI</option></select>}
          </div>}
        </>}
        {review.isError && <p role="alert" className="text-red-700">{review.error.message}</p>}
        <button disabled={review.isPending} className={`w-full rounded-lg py-3 font-semibold text-white disabled:opacity-60 ${decline ? 'bg-red-700' : 'bg-brand-800'}`}>
          {decline ? (isHi ? 'अस्वीकार करें' : 'Confirm decline') : (isHi ? 'उपकरण जारी करें' : 'Confirm checkout')}
        </button>
        <button type="button" disabled={review.isPending} className="w-full font-medium underline" onClick={() => { review.reset(); setPaid(false); setDecline(!decline); }}>
          {decline ? (isHi ? 'वापस' : 'Back to checkout') : (isHi ? 'अनुरोध अस्वीकार करें' : 'Decline request')}
        </button>
      </form>
    </FormDrawer>
  );
}

export default function ToolsPage() {
  const { hasRole, hasPermission } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const isDesk = hasRole('OWNER') || hasRole('MANAGER') || hasRole('STAFF');
  const canCheckin = hasPermission('tools:checkin');
  const qc = useQueryClient();

  const [notice, setNotice] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [form, setForm] = useState({ farmerId: '', equipmentId: '', serviceId: '', qty: '1', expectedReturnAt: '', conditionOut: '', collectDeposit: true, depositMethod: 'CASH' });
  const [retForm, setRetForm] = useState({ returnQty: '1', conditionIn: 'Good', damageNotes: '', damageFeeAmount: '0', refundDepositAmount: '0', refundMethod: 'CASH' });

  const rentalsQuery = useQuery({
    queryKey: ['tools', 'rentals'],
    queryFn: ({ signal }) => apiRequest('/api/tools', { signal }),
  });
  const availQuery = useQuery({
    queryKey: ['tools', 'available'],
    queryFn: ({ signal }) => apiRequest('/api/tools/available', { signal }),
  });
  const servicesQuery = useQuery({
    queryKey: ['services', 'for-tools'],
    queryFn: ({ signal }) => apiRequest('/api/services', { signal }),
    staleTime: 60_000,
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiRequest('/api/tools', {
        method: 'POST',
        body: {
          ...form,
          qty: Number(form.qty || 1),
          farmerId: isDesk ? form.farmerId : undefined,
          expectedReturnAt: istDateTimeInputToIso(form.expectedReturnAt),
          checkoutImmediately: isDesk,
        },
      }),
    onSuccess: () => {
      setNewOpen(false);
      setForm(f => ({ ...f, farmerId: '', equipmentId: '', serviceId: '', expectedReturnAt: '', conditionOut: '' }));
      qc.invalidateQueries({ queryKey: ['tools'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
      setNotice({ tone: 'success', message: isDesk ? 'Tool checked out successfully.' : 'Tool rental request submitted.' });
    },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const returnMut = useMutation({
    mutationFn: () =>
      apiRequest(`/api/tools/${returnTarget.id}/return`, {
        method: 'POST',
        body: { ...retForm, returnQty: Number(retForm.returnQty || 1) },
      }),
    onSuccess: () => {
      setReturnTarget(null);
      qc.invalidateQueries({ queryKey: ['tools'] });
      qc.invalidateQueries({ queryKey: ['billing'] });
      setNotice({ tone: 'success', message: 'Tool returned. Invoice generated inside Billing & Payments.' });
    },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const toolServices = (servicesQuery.data?.services || []).filter((s) => s.needsOperator === false);
  const rentals = rentalsQuery.data?.rentals || [];
  const pending = rentals.filter(r => r.status === 'REQUESTED');
  const history = rentals.filter(r => r.status !== 'REQUESTED');

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'छोटे उपकरण किराया (Tool Rentals)' : 'Small Tool Rentals'}
        subtitle={isHi ? 'चेकआउट, आंशिक वापसी, रिफंडेबल सिक्योरिटी डिपॉजिट और साझा बिलिंग' : 'Checkout, return inspection, refundable deposits, and shared 0% GST invoicing'}
        actions={
          <button type="button" onClick={() => setNewOpen(true)} className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white">
            <Plus className="h-4 w-4" />
            {isDesk ? (isHi ? 'टूल चेकआउट' : 'Checkout Tool') : (isHi ? 'किराया अनुरोध' : 'Request Tool')}
          </button>
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />
      {pending.length > 0 && <section className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
        <h2 className="flex items-center gap-2 bg-amber-50 px-5 py-3 font-semibold text-amber-950">
          {isHi ? 'लंबित अनुरोध' : 'Pending requests'}
          <span className="rounded-full bg-amber-200 px-2 text-xs leading-6">{pending.length}</span>
        </h2>
        <div className="divide-y divide-slate-100">
          {pending.map(r => <div key={r.id} className="flex flex-wrap items-center gap-4 px-5 py-4 text-sm">
            <div className="min-w-44 flex-1"><strong>{r.equipmentName}</strong><p className="text-xs text-slate-600">{r.equipmentAssetCode} · {r.rentalNo}</p></div>
            {isDesk && <div className="min-w-36 flex-1">{r.farmerName}<p className="text-xs text-slate-600">{r.farmerPhone}</p></div>}
            <div className="min-w-48 flex-1">
              <p className="text-xs text-slate-600">{isHi ? 'अपेक्षित वापसी' : 'Expected return'}</p>{formatDateTimeIST(r.expectedReturnAt)}
              {Date.parse(r.expectedReturnAt) <= Date.now() && <p className="text-xs font-medium text-red-700">{isHi ? 'नई तारीख आवश्यक है' : 'Return date needs updating'}</p>}
            </div>
            {isDesk && hasPermission('tools:checkout') ?
              <button onClick={() => setReviewTarget(r)} className="w-full rounded-lg bg-brand-800 px-4 py-3 font-semibold text-white hover:bg-brand-700 sm:w-auto">
                {isHi ? 'समीक्षा करें' : 'Review request'}
              </button> : <StatusBadge tone="amber">{isHi ? 'समीक्षा बाकी है' : 'Awaiting review'}</StatusBadge>}
          </div>)}
        </div>
      </section>}
      {reviewTarget && <RequestReview rental={reviewTarget} isHi={isHi} onClose={() => setReviewTarget(null)} onDone={declined => {
        setReviewTarget(null);
        qc.invalidateQueries({ queryKey: ['tools'] });
        qc.invalidateQueries({ queryKey: ['billing'] });
        setNotice({ tone: 'success', message: declined ? (isHi ? 'अनुरोध अस्वीकार हुआ' : 'Request declined.') : (isHi ? 'उपकरण जारी हुआ' : 'Tool checked out.') });
      }} />}
      <h2 className="font-semibold text-brand-900">{isHi ? 'उपकरण' : 'Tool inventory'}</h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(availQuery.data?.tools || []).map((tl) => {
          const matchingService = toolServices.find((s) =>
            (s.requirements || []).some((req) => String(req.categoryId) === String(tl.categoryId))
          );
          const rate = matchingService?.currentRate;
          return (
            <div key={tl.id} className="flex flex-col justify-between rounded-2xl border border-border-subtle bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#245943]">{tl.assetCode}</p>
                  <p className="font-semibold text-[#172B21]">{tl.name}</p>
                  <p className="text-xs text-slate-500">{tl.categoryName}</p>
                </div>
                <StatusBadge tone={tl.isAvailable ? 'green' : 'amber'}>
                  {tl.isAvailable ? (isHi ? 'उपलब्ध' : 'Available') : tl.isCheckedOut ? (isHi ? 'किराए पर' : 'Checked Out') : tl.status}
                </StatusBadge>
              </div>
              {rate && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                  <span className="font-semibold text-[#245943]">
                    ₹{Number(rate.rate).toLocaleString('en-IN')}/{matchingService.billingUnit}
                  </span>
                  {Number(rate.depositAmount || 0) > 0 && (
                    <span className="text-slate-500">
                      {isHi ? 'जमा:' : 'Deposit:'} ₹{Number(rate.depositAmount).toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <h2 className="font-semibold text-brand-900">{isHi ? 'किराये का विवरण' : 'Active rentals & history'}</h2>
      <DataTable
        columns={[
          { key: 'no', header: 'Rental #', render: (r) => <div><p className="font-mono text-xs font-semibold">{r.rentalNo}</p><p className="text-xs text-slate-500">{r.equipmentAssetCode} · {r.equipmentName}</p></div> },
          ...(isDesk ? [{ key: 'farmer', header: 'Farmer', render: (r) => <div><p className="font-medium">{r.farmerName}</p><p className="text-xs text-slate-500">{r.farmerPhone}</p></div> }] : []),
          { key: 'due', header: 'Expected Return', render: (r) => <div><p className="text-xs">{formatDateTimeIST(r.expectedReturnAt)}</p>{r.returnedAt && <p className="text-[11px] text-slate-500">Returned: {formatDateTimeIST(r.returnedAt)}</p>}{r.isOverdue && <StatusBadge tone="red">Overdue</StatusBadge>}</div> },
          { key: 'fees', header: 'Late / Damage', render: (r) => <span className="font-mono text-xs">₹{r.lateFeeAmount} / ₹{r.damageFeeAmount}</span> },
          { key: 'dep', header: 'Deposit (Held/Ref/Ded)', render: (r) => <span className="font-mono text-xs">₹{r.depositCollected} / ₹{r.depositRefunded} / ₹{r.depositDeducted}</span> },
          { key: 'inv', header: 'Invoice', render: (r) => r.invoiceId ? <Link to={`/billing/invoices/${r.invoiceId}`} className="font-mono text-xs font-semibold text-[#245943] hover:underline">{r.invoiceNo}</Link> : '—' },
          { key: 'status', header: 'Status', render: (r) => <div><StatusBadge tone={r.status === 'RETURNED' ? 'green' : r.status === 'CHECKED_OUT' ? 'blue' : 'amber'}>{r.status}</StatusBadge>{r.status === 'CANCELLED' && <p className="max-w-52 whitespace-normal break-words text-xs">{r.notes}</p>}</div> },
          ...(canCheckin ? [{
            key: 'act',
            header: 'Action',
            render: (r) => ['CHECKED_OUT', 'PARTIALLY_RETURNED'].includes(r.status) ? (
              <button
                type="button"
                onClick={() => {
                  setReturnTarget(r);
                  setRetForm({
                    returnQty: String(r.qty - r.returnedQty),
                    conditionIn: 'Good',
                    damageNotes: '',
                    damageFeeAmount: '0',
                    refundDepositAmount: String(Math.max(Number(r.depositCollected) - Number(r.depositRefunded), 0).toFixed(2)),
                    refundMethod: 'CASH',
                  });
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[#245943] px-2.5 py-1 text-xs font-medium text-white"
              >
                <PackageCheck className="h-3.5 w-3.5" /> Return
              </button>
            ) : '—',
          }] : []),
        ]}
        rows={history}
        isLoading={rentalsQuery.isLoading}
        isError={rentalsQuery.isError}
        emptyMessage={isHi ? 'अभी कोई टूल किराया रिकॉर्ड नहीं है।' : 'No tool rentals recorded yet.'}
      />

      <FormDrawer open={newOpen} onClose={() => setNewOpen(false)} title={isDesk ? 'Checkout Small Tool' : 'Request Tool Rental'}>
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(); }} className="space-y-4">
          {isDesk && (
            <input placeholder="Farmer ID *" required value={form.farmerId} onChange={(e) => setForm((f) => ({ ...f, farmerId: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          )}
          <select value={form.equipmentId} onChange={(e) => setForm((f) => ({ ...f, equipmentId: e.target.value }))} required className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="">Select available tool...</option>
            {(availQuery.data?.tools || []).filter((t) => t.isAvailable).map((t) => <option key={t.id} value={t.id}>{t.assetCode} — {t.name}</option>)}
          </select>
          <select value={form.serviceId} onChange={(e) => setForm((f) => ({ ...f, serviceId: e.target.value }))} required className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="">Select rental rate service...</option>
            {toolServices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <label className="block text-sm">{isHi ? 'वापसी की तारीख और समय' : 'Expected return'} (IST)
            <input type="datetime-local" required min={nextMinute()} value={form.expectedReturnAt} onChange={(e) => setForm((f) => ({ ...f, expectedReturnAt: e.target.value }))} className={field} />
          </label>
          {isDesk && <label className="block text-sm">{isHi ? 'देते समय उपकरण की स्थिति' : 'Condition at handover'}
            <input required maxLength={400} value={form.conditionOut} onChange={(e) => setForm((f) => ({ ...f, conditionOut: e.target.value }))} className={field} />
          </label>}
          {createMut.isError && <p role="alert" className="text-sm text-red-700">{createMut.error.message}</p>}
          {isDesk && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.collectDeposit} onChange={(e) => setForm((f) => ({ ...f, collectDeposit: e.target.checked }))} />Collect configured refundable security deposit</label>
          )}
          <button type="submit" disabled={createMut.isPending} className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#245943] text-sm font-medium text-white">
            {createMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Submit
          </button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(returnTarget)} onClose={() => setReturnTarget(null)} title={`Return Tool — ${returnTarget?.rentalNo}`}>
        <form onSubmit={(e) => { e.preventDefault(); returnMut.mutate(); }} className="space-y-4">
          <input placeholder="Return Qty *" required value={retForm.returnQty} onChange={(e) => setRetForm((f) => ({ ...f, returnQty: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="Condition at return" value={retForm.conditionIn} onChange={(e) => setRetForm((f) => ({ ...f, conditionIn: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="Damage Fee (₹)" value={retForm.damageFeeAmount} onChange={(e) => setRetForm((f) => ({ ...f, damageFeeAmount: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="Refund Deposit Amount (₹)" value={retForm.refundDepositAmount} onChange={(e) => setRetForm((f) => ({ ...f, refundDepositAmount: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <textarea placeholder="Damage notes (optional)" rows={2} value={retForm.damageNotes} onChange={(e) => setRetForm((f) => ({ ...f, damageNotes: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={returnMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Complete Return & Generate Invoice</button>
        </form>
      </FormDrawer>
    </div>
  );
}
