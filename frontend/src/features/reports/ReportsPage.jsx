import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Fuel, HardHat, IndianRupee, Loader2, Tractor, Wrench } from 'lucide-react';
import { apiRequest, getAccessToken } from '@/lib/apiClient';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import NoticeBanner from '@/components/ui/NoticeBanner';

export default function ReportsPage() {
  const { hasPermission } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const canExport = hasPermission('reports:export');

  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString() ? `?${params.toString()}` : '';

  const reportQuery = useQuery({
    queryKey: ['reports', 'overview', from, to],
    queryFn: ({ signal }) => apiRequest(`/api/reports/overview${qs}`, { signal }),
  });

  async function handleExportCsv() {
    const token = getAccessToken();
    const res = await fetch('/api/reports/export/invoices.csv', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dharti-invoices.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const data = reportQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'रिपोर्ट एवं विश्लेषण' : 'Reports & Analytics'}
        subtitle={isHi ? 'सीधे PostgreSQL रिकॉर्ड पर आधारित लाइव आंकड़े' : 'Live PostgreSQL aggregates scoped to your role'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" />
            <span className="text-xs text-slate-400">→</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" />
            {canExport && (
              <button type="button" onClick={handleExportCsv} className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#245943] px-3.5 text-xs font-medium text-white">
                <Download className="h-3.5 w-3.5" /> Invoices CSV
              </button>
            )}
          </div>
        }
      />

      {reportQuery.isLoading ? (
        <div className="flex justify-center py-12 text-slate-500"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : reportQuery.isError ? (
        <NoticeBanner notice={{ tone: 'error', message: reportQuery.error?.message || 'Could not load reports.' }} />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <SummaryCard label="Pending Bookings" value={data.operations.pendingBookings} sub={`${data.operations.scheduledBookings} scheduled`} icon={Tractor} />
            <SummaryCard label="Active / Disputed Jobs" value={data.operations.activeJobs} sub={`${data.operations.pendingConfirmations} awaiting confirm · ${data.operations.disputedJobs} disputed`} icon={HardHat} />
            <SummaryCard label="Open Maintenance" value={data.operations.openMaintenance} sub={`${data.operations.equipmentOutOfService} out of service`} icon={Wrench} tone="amber" />
            <SummaryCard label="Active Tool Rentals" value={data.operations.activeToolRentals} sub={`${data.operations.pendingFollowUps} follow-ups pending`} icon={Fuel} />
          </div>

          {data.canSeeFinancial && data.financials && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <SummaryCard label="Total Billed (0% GST)" value={`₹${data.financials.totalBilled}`} sub={`Machine: ₹${data.financials.machineRentalBilled} · Tools: ₹${data.financials.toolRentalBilled}`} icon={IndianRupee} />
                <SummaryCard label="Diesel Expense" value={`₹${data.financials.dieselExpense}`} sub={`${data.financials.dieselLiters} L issued/direct`} icon={Fuel} tone="amber" />
                <SummaryCard label="Maintenance + Wages" value={`₹${data.financials.maintenanceExpense} / ₹${data.financials.totalWages}`} sub={`Wages payable: ₹${data.financials.wagesPayable}`} icon={Wrench} tone="amber" />
                <SummaryCard label="Operating Margin*" value={`₹${data.financials.operatingMargin}`} sub={`Subsidy receivable: ₹${data.financials.subsidyReceivable}`} icon={IndianRupee} />
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                <strong>*Operating Margin Disclaimer:</strong> {data.financials.operatingMarginDisclaimer}
              </div>

              <div className="space-y-3">
                <h3 className="text-base font-semibold text-[#172B21]">Machine-Wise Revenue &amp; Running Costs</h3>
                <DataTable
                  columns={[
                    { key: 'eq', header: 'Equipment', render: (m) => <div><p className="font-semibold">{m.assetCode} — {m.name}</p><p className="text-xs text-slate-500">{m.categoryName}</p></div> },
                    { key: 'st', header: 'Status', render: (m) => <StatusBadge tone={m.status === 'IN_SERVICE' ? 'green' : 'amber'}>{m.status}</StatusBadge> },
                    { key: 'jobs', header: 'Jobs', render: (m) => m.jobsCompleted },
                    { key: 'rev', header: 'Billed Revenue', render: (m) => <span className="font-mono font-semibold">₹{m.revenue}</span> },
                    { key: 'fuel', header: 'Fuel Cost', render: (m) => <span className="font-mono">₹{m.fuelCost} ({m.fuelLiters} L)</span> },
                    { key: 'mt', header: 'Maint. Cost', render: (m) => <span className="font-mono">₹{m.maintenanceCost}</span> },
                  ]}
                  rows={data.machinePerformance || []}
                  emptyMessage="No active equipment found."
                />
              </div>
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
