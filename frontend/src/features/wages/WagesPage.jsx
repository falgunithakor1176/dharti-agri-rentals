import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IndianRupee, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import NoticeBanner from '@/components/ui/NoticeBanner';

export default function WagesPage() {
  const { hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const isOwner = hasRole('OWNER');
  const isMgmt = isOwner || hasRole('MANAGER');
  const isOperatorOnly = hasRole('OPERATOR') && !isMgmt;
  const qc = useQueryClient();

  const [notice, setNotice] = useState(null);
  const [genOpen, setGenOpen] = useState(false);
  const [jobId, setJobId] = useState('');
  const [approveTarget, setApproveTarget] = useState(null);
  const [adjForm, setAdjForm] = useState({ adjustmentAmount: '0', reason: '' });
  const [payTarget, setPayTarget] = useState(null);
  const [payForm, setPayForm] = useState({ paymentMethod: 'CASH', paymentRef: '' });

  const wagesQuery = useQuery({
    queryKey: ['wages', isOperatorOnly ? 'my' : 'all'],
    queryFn: ({ signal }) => apiRequest(isOperatorOnly ? '/api/wages/my' : '/api/wages', { signal }),
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['wages'] });
    qc.invalidateQueries({ queryKey: ['reports'] });
  };

  const genMut = useMutation({
    mutationFn: () => apiRequest('/api/wages/generate', { method: 'POST', body: { jobId: jobId.trim() } }),
    onSuccess: () => { setGenOpen(false); setJobId(''); setNotice({ tone: 'success', message: 'Wage entry calculated from historical rate.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const reviewMut = useMutation({
    mutationFn: (id) => apiRequest(`/api/wages/${id}/review`, { method: 'POST' }),
    onSuccess: () => { setNotice({ tone: 'success', message: 'Wage entry reviewed.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const approveMut = useMutation({
    mutationFn: () => apiRequest(`/api/wages/${approveTarget.id}/approve`, { method: 'POST', body: adjForm }),
    onSuccess: () => { setApproveTarget(null); setNotice({ tone: 'success', message: 'Wage entry approved.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const payMut = useMutation({
    mutationFn: () => apiRequest(`/api/wages/${payTarget.id}/pay`, { method: 'POST', body: payForm }),
    onSuccess: () => { setPayTarget(null); setNotice({ tone: 'success', message: 'Wage payment recorded.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const summary = wagesQuery.data?.summary || { pending_total: '0.00', paid_total: '0.00' };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isOperatorOnly ? (isHi ? 'मेरी मजदूरी' : 'My Wages') : (isHi ? 'ऑपरेटर मजदूरी एवं भुगतान' : 'Operator Wages & Payouts')}
        subtitle={isHi ? 'पूर्ण कार्यों और ऐतिहासिक मजदूरी दरों पर आधारित' : 'Calculated from completed work and versioned operator wage rates'}
        actions={isMgmt ? (
          <button type="button" onClick={() => setGenOpen(true)} className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white">
            <Plus className="h-4 w-4" /> Calculate from Job
          </button>
        ) : null}
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <SummaryCard label={isHi ? 'बकाया मजदूरी' : 'Pending Wages'} value={`₹${summary.pending_total}`} icon={IndianRupee} tone="amber" />
        <SummaryCard label={isHi ? 'भुगतान की गई मजदूरी' : 'Paid Wages'} value={`₹${summary.paid_total}`} icon={IndianRupee} />
      </div>

      <DataTable
        columns={[
          { key: 'no', header: 'Wage # / Work Date', render: (w) => <div><p className="font-mono text-xs font-semibold">{w.wageEntryNo}</p><p className="text-xs text-slate-500">{w.workDate}</p></div> },
          { key: 'op', header: 'Operator / Job', render: (w) => <div><p className="font-medium">{w.operatorName}</p><p className="text-xs text-slate-500">{w.bookingNo} · {w.serviceName}</p></div> },
          { key: 'calc', header: 'Basis × Qty × Rate', render: (w) => <span className="font-mono text-xs">{w.basis} · {w.quantity} × ₹{w.unitRateSnapshot}</span> },
          { key: 'net', header: 'Net Amount', render: (w) => <div><p className="font-mono font-semibold">₹{w.netAmount}</p>{Number(w.adjustmentAmount) !== 0 && <p className="text-[11px] text-slate-500">Adj: ₹{w.adjustmentAmount}</p>}</div> },
          { key: 'status', header: 'Status', render: (w) => <StatusBadge tone={w.status === 'PAID' ? 'green' : w.status === 'APPROVED' ? 'blue' : 'amber'}>{w.status}</StatusBadge> },
          ...(isMgmt ? [{
            key: 'act',
            header: 'Actions',
            render: (w) => (
              <div className="flex flex-wrap gap-1.5">
                {w.status === 'CALCULATED' && <button type="button" onClick={() => reviewMut.mutate(w.id)} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium">Review</button>}
                {isOwner && ['CALCULATED', 'REVIEWED'].includes(w.status) && <button type="button" onClick={() => { setApproveTarget(w); setAdjForm({ adjustmentAmount: '0', reason: 'Verified for payout' }); }} className="rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white">Approve / Adj</button>}
                {isOwner && w.status === 'APPROVED' && <button type="button" onClick={() => { setPayTarget(w); setPayForm({ paymentMethod: 'CASH', paymentRef: '' }); }} className="rounded-md bg-[#245943] px-2.5 py-1 text-xs font-medium text-white">Pay</button>}
              </div>
            ),
          }] : []),
        ]}
        rows={wagesQuery.data?.entries || []}
        isLoading={wagesQuery.isLoading}
        isError={wagesQuery.isError}
        emptyMessage="No wage entries yet."
      />

      <FormDrawer open={genOpen} onClose={() => setGenOpen(false)} title="Calculate Wage from Completed Job">
        <form onSubmit={(e) => { e.preventDefault(); genMut.mutate(); }} className="space-y-4">
          <input placeholder="Completed Job ID *" required value={jobId} onChange={(e) => setJobId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <button type="submit" disabled={genMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Generate Wage Entry</button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(approveTarget)} onClose={() => setApproveTarget(null)} title={`Approve / Adjust — ${approveTarget?.wageEntryNo}`}>
        <form onSubmit={(e) => { e.preventDefault(); approveMut.mutate(); }} className="space-y-4">
          <input placeholder="Adjustment (+/- ₹)" value={adjForm.adjustmentAmount} onChange={(e) => setAdjForm((f) => ({ ...f, adjustmentAmount: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <textarea placeholder="Reason (required)" required rows={2} value={adjForm.reason} onChange={(e) => setAdjForm((f) => ({ ...f, reason: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={approveMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Approve Wage</button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title={`Pay Wage — ${payTarget?.wageEntryNo}`}>
        <form onSubmit={(e) => { e.preventDefault(); payMut.mutate(); }} className="space-y-4">
          <p className="rounded-lg bg-[#F5F7F4] p-3 text-sm">Payable: <strong>₹{payTarget?.netAmount}</strong></p>
          <select value={payForm.paymentMethod} onChange={(e) => setPayForm((f) => ({ ...f, paymentMethod: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="CASH">Cash</option><option value="UPI">UPI</option>
          </select>
          <input placeholder="Reference / UTR (optional)" value={payForm.paymentRef} onChange={(e) => setPayForm((f) => ({ ...f, paymentRef: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <button type="submit" disabled={payMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Confirm Payout</button>
        </form>
      </FormDrawer>
    </div>
  );
}
