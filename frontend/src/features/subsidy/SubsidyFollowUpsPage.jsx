import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, PhoneCall, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import NoticeBanner from '@/components/ui/NoticeBanner';

export default function SubsidyFollowUpsPage() {
  const { hasPermission } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const canSubsidy = hasPermission('subsidy:read');
  const canManageSubsidy = hasPermission('subsidy:manage');
  const canFollowUp = hasPermission('follow_ups:manage');
  const qc = useQueryClient();

  const [tab, setTab] = useState(canSubsidy ? 'claims' : 'follow-ups');
  const [notice, setNotice] = useState(null);
  const [claimOpen, setClaimOpen] = useState(false);
  const [fuOpen, setFuOpen] = useState(false);
  const [claimForm, setClaimForm] = useState({ schemeName: '', referenceNo: '', applicationDate: '', claimedAmount: '', nextFollowUpDate: '', notes: '' });
  const [fuForm, setFuForm] = useState({ followUpType: 'STRAW_REAPER', subject: '', contactName: '', contactPhone: '', nextFollowUpDate: '', notes: '' });

  const claimsQuery = useQuery({
    queryKey: ['subsidy', 'claims'],
    queryFn: ({ signal }) => apiRequest('/api/subsidy/claims', { signal }),
    enabled: canSubsidy,
  });
  const fuQuery = useQuery({
    queryKey: ['subsidy', 'follow-ups'],
    queryFn: ({ signal }) => apiRequest('/api/subsidy/follow-ups', { signal }),
  });

  const addClaimMut = useMutation({
    mutationFn: () => apiRequest('/api/subsidy/claims', { method: 'POST', body: claimForm }),
    onSuccess: () => { setClaimOpen(false); qc.invalidateQueries({ queryKey: ['subsidy'] }); setNotice({ tone: 'success', message: 'Subsidy claim record created.' }); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const addFuMut = useMutation({
    mutationFn: () => apiRequest('/api/subsidy/follow-ups', { method: 'POST', body: fuForm }),
    onSuccess: () => { setFuOpen(false); qc.invalidateQueries({ queryKey: ['subsidy'] }); setNotice({ tone: 'success', message: 'Follow-up created.' }); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const completeFuMut = useMutation({
    mutationFn: (id) => apiRequest(`/api/subsidy/follow-ups/${id}`, { method: 'PATCH', body: { status: 'COMPLETED', outcome: 'Completed' } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['subsidy'] }); setNotice({ tone: 'success', message: 'Follow-up marked completed.' }); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'सब्सिडी एवं फॉलो-अप प्रबंधन' : 'Subsidy & Follow-ups'}
        subtitle={isHi ? 'आंतरिक व्यवसाय ट्रैकिंग (कोई सरकारी पोर्टल सबमिशन दावा नहीं)' : 'Internal record tracking for subsidy claims and post-harvest straw reaper follow-ups'}
        actions={
          <div className="flex flex-wrap gap-2">
            {canManageSubsidy && (
              <button type="button" onClick={() => setClaimOpen(true)} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white">
                <Plus className="h-4 w-4" /> New Subsidy Record
              </button>
            )}
            {canFollowUp && (
              <button type="button" onClick={() => setFuOpen(true)} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#245943] bg-white px-4 text-sm font-medium text-[#245943]">
                <PhoneCall className="h-4 w-4" /> New Follow-up
              </button>
            )}
          </div>
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="flex gap-2 border-b border-slate-200 pb-3">
        {canSubsidy && (
          <button type="button" onClick={() => setTab('claims')} className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'claims' ? 'bg-[#245943] text-white' : 'bg-white ring-1 ring-slate-200'}`}>
            Subsidy Claims
          </button>
        )}
        <button type="button" onClick={() => setTab('follow-ups')} className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'follow-ups' ? 'bg-[#245943] text-white' : 'bg-white ring-1 ring-slate-200'}`}>
          Follow-ups &amp; Inquiries
        </button>
      </div>

      {tab === 'claims' && canSubsidy && (
        <DataTable
          columns={[
            { key: 'no', header: 'Claim # / Scheme', render: (c) => <div><p className="font-mono text-xs font-semibold">{c.claimNo}</p><p className="font-medium">{c.schemeName}</p></div> },
            { key: 'date', header: 'Applied / Next FU', render: (c) => `${c.applicationDate} · ${c.nextFollowUpDate || '—'}` },
            { key: 'amt', header: 'Claimed / Received / Due', render: (c) => <span className="font-mono text-xs">₹{c.claimedAmount} / ₹{c.receivedAmount} / ₹{c.outstandingAmount}</span> },
            { key: 'status', header: 'Status', render: (c) => <StatusBadge tone={c.status === 'RECEIVED' ? 'green' : c.status === 'REJECTED' ? 'red' : 'amber'}>{c.status}</StatusBadge> },
          ]}
          rows={claimsQuery.data?.claims || []}
          isLoading={claimsQuery.isLoading}
          isError={claimsQuery.isError}
          emptyMessage="No subsidy claims tracked yet."
        />
      )}

      {tab === 'follow-ups' && (
        <DataTable
          columns={[
            { key: 'no', header: 'Ref / Subject', render: (f) => <div><p className="font-mono text-xs font-semibold">{f.followUpNo}</p><p className="font-medium">{f.subject}</p><p className="text-xs text-slate-500">{f.followUpType}</p></div> },
            { key: 'contact', header: 'Contact', render: (f) => `${f.farmerName || '—'} ${f.contactPhone ? `· ${f.contactPhone}` : ''}` },
            { key: 'next', header: 'Next Date', render: (f) => f.nextFollowUpDate || '—' },
            { key: 'status', header: 'Status', render: (f) => <StatusBadge tone={f.status === 'COMPLETED' ? 'green' : f.status === 'CANCELLED' ? 'slate' : 'amber'}>{f.status}</StatusBadge> },
            ...(canFollowUp ? [{
              key: 'act',
              header: 'Action',
              render: (f) => f.status === 'PENDING' ? (
                <button type="button" onClick={() => completeFuMut.mutate(f.id)} className="inline-flex items-center gap-1 rounded-md bg-[#245943] px-2.5 py-1 text-xs font-medium text-white">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                </button>
              ) : '—',
            }] : []),
          ]}
          rows={fuQuery.data?.followUps || []}
          isLoading={fuQuery.isLoading}
          isError={fuQuery.isError}
          emptyMessage="No follow-ups recorded yet."
        />
      )}

      <FormDrawer open={claimOpen} onClose={() => setClaimOpen(false)} title="Track Subsidy Claim (Internal Record)">
        <form onSubmit={(e) => { e.preventDefault(); addClaimMut.mutate(); }} className="space-y-4">
          <input placeholder="Scheme name (user-entered) *" required value={claimForm.schemeName} onChange={(e) => setClaimForm((f) => ({ ...f, schemeName: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="External application reference" value={claimForm.referenceNo} onChange={(e) => setClaimForm((f) => ({ ...f, referenceNo: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={claimForm.applicationDate} onChange={(e) => setClaimForm((f) => ({ ...f, applicationDate: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
            <input placeholder="Claimed amount (₹) *" required value={claimForm.claimedAmount} onChange={(e) => setClaimForm((f) => ({ ...f, claimedAmount: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <input type="date" value={claimForm.nextFollowUpDate} onChange={(e) => setClaimForm((f) => ({ ...f, nextFollowUpDate: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <textarea placeholder="Notes" rows={2} value={claimForm.notes} onChange={(e) => setClaimForm((f) => ({ ...f, notes: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={addClaimMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Save Claim Record</button>
        </form>
      </FormDrawer>

      <FormDrawer open={fuOpen} onClose={() => setFuOpen(false)} title="New Follow-up / Inquiry">
        <form onSubmit={(e) => { e.preventDefault(); addFuMut.mutate(); }} className="space-y-4">
          <select value={fuForm.followUpType} onChange={(e) => setFuForm((f) => ({ ...f, followUpType: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="STRAW_REAPER">STRAW_REAPER</option>
            <option value="GENERAL_INQUIRY">GENERAL_INQUIRY</option>
            <option value="SUBSIDY">SUBSIDY</option>
            <option value="PAYMENT">PAYMENT</option>
            <option value="BOOKING">BOOKING</option>
          </select>
          <input placeholder="Subject *" required value={fuForm.subject} onChange={(e) => setFuForm((f) => ({ ...f, subject: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Contact name" value={fuForm.contactName} onChange={(e) => setFuForm((f) => ({ ...f, contactName: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
            <input placeholder="Phone" value={fuForm.contactPhone} onChange={(e) => setFuForm((f) => ({ ...f, contactPhone: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <input type="date" value={fuForm.nextFollowUpDate} onChange={(e) => setFuForm((f) => ({ ...f, nextFollowUpDate: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <textarea placeholder="Notes" rows={2} value={fuForm.notes} onChange={(e) => setFuForm((f) => ({ ...f, notes: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={addFuMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Save Follow-up</button>
        </form>
      </FormDrawer>
    </div>
  );
}
