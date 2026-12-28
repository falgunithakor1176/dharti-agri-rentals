import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Loader2, Package, Plus, Wrench } from 'lucide-react';
import { apiRequest } from '@/lib/apiClient';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import FormDrawer from '@/components/ui/FormDrawer';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import NoticeBanner from '@/components/ui/NoticeBanner';
import { listEquipmentRequest } from '@/features/fleet/fleetApi';

const STATUS_TONE = {
  REPORTED: 'amber',
  ASSIGNED: 'blue',
  IN_PROGRESS: 'blue',
  READY_FOR_VERIFICATION: 'amber',
  CLOSED: 'green',
  CANCELLED: 'slate',
};

export default function MaintenancePage() {
  const { hasRole, hasPermission } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();

  const isSupervisor = hasRole('OWNER') || hasRole('MANAGER');
  const isDesk = isSupervisor || hasRole('STAFF');
  const isMechanicOnly = hasRole('MECHANIC') && !isDesk;
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk && !hasRole('MECHANIC');

  const canReadParts = hasPermission('spare_parts:read');
  const canRestock = hasPermission('spare_parts:restock');
  const canConsume = hasPermission('spare_parts:consume');
  const canManageWork = hasPermission('maintenance:manage');

  const [tab, setTab] = useState('tickets');
  const [notice, setNotice] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const [newTicketOpen, setNewTicketOpen] = useState(false);
  const [ticketForm, setTicketForm] = useState({ equipmentId: '', ticketType: 'BREAKDOWN', severity: 'MEDIUM', title: '', description: '', markOutOfService: false });
  const [assignTarget, setAssignTarget] = useState(null);
  const [selectedMechanic, setSelectedMechanic] = useState('');
  const [readyTarget, setReadyTarget] = useState(null);
  const [readyForm, setReadyForm] = useState({ diagnosis: '', repairNotes: '', laborCost: '0', externalServiceCost: '0' });
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [partDrawerOpen, setPartDrawerOpen] = useState(false);
  const [partForm, setPartForm] = useState({ partCode: '', name: '', unit: 'PCS', lowStockThreshold: '' });
  const [stockTarget, setStockTarget] = useState(null);
  const [stockForm, setStockForm] = useState({ movementType: 'PURCHASE_IN', qty: '', unitCost: '', reason: '' });
  const [consumeTarget, setConsumeTarget] = useState(null);
  const [consumeForm, setConsumeForm] = useState({ partId: '', qty: '1' });

  const ticketsQuery = useQuery({
    queryKey: ['maintenance', 'tickets', statusFilter],
    queryFn: ({ signal }) => apiRequest(`/api/maintenance/tickets?status=${statusFilter}&limit=50`, { signal }),
  });
  const alertsQuery = useQuery({
    queryKey: ['maintenance', 'alerts'],
    queryFn: ({ signal }) => apiRequest('/api/maintenance/alerts', { signal }),
    enabled: tab === 'alerts' && !isOperatorOnly,
  });
  const partsQuery = useQuery({
    queryKey: ['maintenance', 'parts'],
    queryFn: ({ signal }) => apiRequest('/api/maintenance/parts', { signal }),
    enabled: canReadParts,
  });
  const mechanicsQuery = useQuery({
    queryKey: ['maintenance', 'mechanics'],
    queryFn: ({ signal }) => apiRequest('/api/maintenance/mechanics', { signal }),
    enabled: isSupervisor,
  });
  const equipQuery = useQuery({
    queryKey: ['equipment', 'all-for-maint'],
    queryFn: ({ signal }) => listEquipmentRequest({ active: 'active', limit: 100 }, { signal }),
    enabled: newTicketOpen && !isOperatorOnly,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['maintenance'] });
    qc.invalidateQueries({ queryKey: ['equipment'] });
    qc.invalidateQueries({ queryKey: ['reports'] });
  };

  const createTicketMut = useMutation({
    mutationFn: () => apiRequest('/api/maintenance/tickets', { method: 'POST', body: ticketForm }),
    onSuccess: () => {
      setNewTicketOpen(false);
      setTicketForm({ equipmentId: '', ticketType: 'BREAKDOWN', severity: 'MEDIUM', title: '', description: '', markOutOfService: false });
      setNotice({ tone: 'success', message: isHi ? 'टिकट दर्ज हो गया।' : 'Maintenance ticket created.' });
      invalidate();
    },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const assignMut = useMutation({
    mutationFn: () => apiRequest(`/api/maintenance/tickets/${assignTarget.id}/assign`, { method: 'POST', body: { mechanicUserId: selectedMechanic } }),
    onSuccess: () => { setAssignTarget(null); setNotice({ tone: 'success', message: 'Mechanic assigned.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const startMut = useMutation({
    mutationFn: (id) => apiRequest(`/api/maintenance/tickets/${id}/start`, { method: 'POST' }),
    onSuccess: () => { setNotice({ tone: 'success', message: 'Repair started.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const readyMut = useMutation({
    mutationFn: () => apiRequest(`/api/maintenance/tickets/${readyTarget.id}/ready`, { method: 'POST', body: readyForm }),
    onSuccess: () => { setReadyTarget(null); setNotice({ tone: 'success', message: 'Marked ready for supervisory verification.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const verifyMut = useMutation({
    mutationFn: ({ id, reason }) => apiRequest(`/api/maintenance/tickets/${id}/verify-close`, { method: 'POST', body: { verificationNote: reason, returnToService: true } }),
    onSuccess: () => { setVerifyTarget(null); setNotice({ tone: 'success', message: 'Ticket verified and closed.' }); invalidate(); },
    onError: (e) => { setVerifyTarget(null); setNotice({ tone: 'error', message: e.message }); },
  });

  const createPartMut = useMutation({
    mutationFn: () => apiRequest('/api/maintenance/parts', { method: 'POST', body: partForm }),
    onSuccess: () => { setPartDrawerOpen(false); setPartForm({ partCode: '', name: '', unit: 'PCS', lowStockThreshold: '' }); setNotice({ tone: 'success', message: 'Spare part added.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const stockMut = useMutation({
    mutationFn: () => apiRequest(`/api/maintenance/parts/${stockTarget.id}/movements`, { method: 'POST', body: stockForm }),
    onSuccess: () => { setStockTarget(null); setStockForm({ movementType: 'PURCHASE_IN', qty: '', unitCost: '', reason: '' }); setNotice({ tone: 'success', message: 'Stock movement posted.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const consumeMut = useMutation({
    mutationFn: () => apiRequest(`/api/maintenance/tickets/${consumeTarget.id}/parts`, { method: 'POST', body: consumeForm }),
    onSuccess: () => { setConsumeTarget(null); setConsumeForm({ partId: '', qty: '1' }); setNotice({ tone: 'success', message: 'Spare part issued to ticket.' }); invalidate(); },
    onError: (e) => setNotice({ tone: 'error', message: e.message }),
  });

  const tabs = [
    { key: 'tickets', label: isHi ? 'मरम्मत टिकट' : 'Tickets' },
    ...(!isOperatorOnly ? [{ key: 'alerts', label: isHi ? 'सर्विस अलर्ट' : 'Service Alerts' }] : []),
    ...(canReadParts ? [{ key: 'parts', label: isHi ? 'स्पेयर पार्ट्स' : 'Spare Parts' }] : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isHi ? 'रखरखाव एवं स्पेयर पार्ट्स' : 'Maintenance Management'}
        subtitle={isHi ? 'ब्रेकडाउन रिपोर्ट, निवारक सर्विस, मैकेनिक कार्य और पार्ट्स स्टॉक' : 'Breakdowns, preventive service alerts, mechanic workflow, and spare parts WAC'}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setNewTicketOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white hover:bg-[#1d4836]"
            >
              <Wrench className="h-4 w-4" />
              {isHi ? 'टिकट / ब्रेकडाउन दर्ज करें' : 'Report Breakdown / Service'}
            </button>
            {canRestock && (
              <button
                type="button"
                onClick={() => setPartDrawerOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-[#172B21]"
              >
                <Plus className="h-4 w-4" />
                {isHi ? 'नया स्पेयर पार्ट' : 'Add Spare Part'}
              </button>
            )}
          </div>
        }
      />

      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`min-h-[38px] rounded-lg px-3.5 text-sm font-medium ${tab === item.key ? 'bg-[#245943] text-white' : 'bg-white text-[#172B21] ring-1 ring-slate-200'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'tickets' && (
        <div className="space-y-4">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">{isHi ? 'सभी स्थिति' : 'All statuses'}</option>
            {Object.keys(STATUS_TONE).map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <DataTable
            columns={[
              {
                key: 'no',
                header: isHi ? 'टिकट / उपकरण' : 'Ticket / Equipment',
                render: (t) => (
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#172B21]">{t.ticketNo}</p>
                    <p className="text-sm font-medium">{t.equipmentAssetCode} · {t.equipmentName}</p>
                  </div>
                ),
              },
              {
                key: 'title',
                header: isHi ? 'विवरण' : 'Issue',
                render: (t) => (
                  <div>
                    <p className="font-medium text-[#172B21]">{t.title}</p>
                    <p className="text-xs text-slate-500">{t.ticketType} · {t.severity}</p>
                  </div>
                ),
              },
              {
                key: 'mech',
                header: isHi ? 'मैकेनिक' : 'Mechanic',
                render: (t) => t.assignedMechanicName || <span className="text-xs text-slate-400">Unassigned</span>,
              },
              {
                key: 'status',
                header: isHi ? 'स्थिति' : 'Status',
                render: (t) => <StatusBadge tone={STATUS_TONE[t.status] || 'slate'}>{t.status}</StatusBadge>,
              },
              ...(isSupervisor
                ? [{ key: 'cost', header: isHi ? 'लागत' : 'Total Cost', render: (t) => `₹${t.totalCost}` }]
                : []),
              {
                key: 'actions',
                header: isHi ? 'कार्रवाई' : 'Actions',
                render: (t) => (
                  <div className="flex flex-wrap gap-1.5">
                    {isSupervisor && (['REPORTED', 'ASSIGNED'].includes(t.status) || (t.status === 'IN_PROGRESS' && !t.assignedMechanicUserId)) && (
                      <button type="button" onClick={() => { setAssignTarget(t); setSelectedMechanic(t.assignedMechanicUserId || ''); }} className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium">Assign</button>
                    )}
                    {canManageWork && t.status === 'ASSIGNED' && t.assignedMechanicUserId && (
                      <button type="button" onClick={() => startMut.mutate(t.id)} className="rounded-md bg-sky-600 px-2 py-1 text-xs font-medium text-white">Start</button>
                    )}
                    {canConsume && t.status === 'IN_PROGRESS' && t.assignedMechanicUserId && (
                      <button type="button" onClick={() => setConsumeTarget(t)} className="rounded-md border border-[#245943]/30 px-2 py-1 text-xs font-medium text-[#245943]">+ Part</button>
                    )}
                    {canManageWork && t.status === 'IN_PROGRESS' && t.assignedMechanicUserId && (
                      <button type="button" onClick={() => setReadyTarget(t)} className="rounded-md bg-amber-600 px-2 py-1 text-xs font-medium text-white">Mark Ready</button>
                    )}
                    {isSupervisor && t.status === 'READY_FOR_VERIFICATION' && (
                      <button type="button" onClick={() => setVerifyTarget(t)} className="inline-flex items-center gap-1 rounded-md bg-[#245943] px-2.5 py-1 text-xs font-medium text-white">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verify & Close
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
            rows={ticketsQuery.data?.tickets || []}
            isLoading={ticketsQuery.isLoading}
            isError={ticketsQuery.isError}
            errorMessage={ticketsQuery.error?.message}
            emptyMessage={isHi ? 'कोई रखरखाव टिकट नहीं है।' : 'No maintenance tickets yet.'}
          />
        </div>
      )}

      {tab === 'alerts' && (
        <DataTable
          columns={[
            { key: 'eq', header: 'Equipment', render: (a) => <span className="font-medium">{a.assetCode} — {a.name}</span> },
            { key: 'hrs', header: 'Current / Interval', render: (a) => `${a.currentHours} hrs / ${a.serviceIntervalHours || '—'} hrs` },
            { key: 'due', header: 'Next Service Due', render: (a) => `${a.nextServiceDueHours ? `${a.nextServiceDueHours} hrs` : '—'} · ${a.nextServiceDueDate || '—'}` },
            { key: 'status', header: 'Alert', render: (a) => <StatusBadge tone={a.alertStatus === 'OVERDUE' ? 'red' : a.alertStatus === 'DUE_SOON' ? 'amber' : 'green'}>{a.alertStatus}</StatusBadge> },
          ]}
          rows={alertsQuery.data?.alerts || []}
          rowKey={(a) => a.equipmentId}
          isLoading={alertsQuery.isLoading}
          isError={alertsQuery.isError}
        />
      )}

      {tab === 'parts' && canReadParts && (
        <DataTable
          columns={[
            { key: 'code', header: 'Part', render: (p) => <div><p className="font-mono text-xs font-semibold">{p.partCode}</p><p className="font-medium">{p.name}</p></div> },
            { key: 'qty', header: 'Stock Qty', render: (p) => <span className="font-mono font-semibold">{p.currentQty} {p.unit}</span> },
            { key: 'alert', header: 'Status', render: (p) => p.isLowStock ? <StatusBadge tone="amber"><AlertTriangle className="mr-1 h-3 w-3" />Low Stock</StatusBadge> : <StatusBadge tone="green">OK</StatusBadge> },
            ...(isSupervisor ? [{ key: 'val', header: 'Avg / Value (WAC)', render: (p) => `₹${p.avgUnitCost} · ₹${p.inventoryValue}` }] : []),
            ...(canRestock ? [{ key: 'act', header: 'Action', render: (p) => <button type="button" onClick={() => setStockTarget(p)} className="inline-flex items-center gap-1 rounded-md border border-[#245943]/30 px-2.5 py-1 text-xs font-medium text-[#245943]"><Package className="h-3.5 w-3.5" />Restock / Adj</button> }] : []),
          ]}
          rows={partsQuery.data?.parts || []}
          isLoading={partsQuery.isLoading}
          isError={partsQuery.isError}
          emptyMessage={isHi ? 'कोई स्पेयर पार्ट नहीं जोड़ा गया है।' : 'No spare parts configured yet.'}
        />
      )}

      <FormDrawer open={newTicketOpen} onClose={() => setNewTicketOpen(false)} title="Report Breakdown / Preventive Service">
        <form onSubmit={(e) => { e.preventDefault(); createTicketMut.mutate(); }} className="space-y-4">
          {!isOperatorOnly ? (
            <select value={ticketForm.equipmentId} onChange={(e) => setTicketForm((f) => ({ ...f, equipmentId: e.target.value }))} required className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
              <option value="">Select equipment...</option>
              {(equipQuery.data?.equipment || []).map((eq) => <option key={eq.id} value={eq.id}>{eq.assetCode} — {eq.name}</option>)}
            </select>
          ) : (
            <input type="text" placeholder="Equipment ID" value={ticketForm.equipmentId} onChange={(e) => setTicketForm((f) => ({ ...f, equipmentId: e.target.value }))} required className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          )}
          <div className="grid grid-cols-2 gap-3">
            <select value={ticketForm.ticketType} onChange={(e) => setTicketForm((f) => ({ ...f, ticketType: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
              <option value="BREAKDOWN">BREAKDOWN</option>
              <option value="PREVENTIVE">PREVENTIVE</option>
              <option value="INSPECTION">INSPECTION</option>
            </select>
            <select value={ticketForm.severity} onChange={(e) => setTicketForm((f) => ({ ...f, severity: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
              <option value="LOW">LOW</option><option value="MEDIUM">MEDIUM</option><option value="HIGH">HIGH</option><option value="CRITICAL">CRITICAL</option>
            </select>
          </div>
          <input placeholder="Short issue title *" required value={ticketForm.title} onChange={(e) => setTicketForm((f) => ({ ...f, title: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <textarea placeholder="Description" rows={3} value={ticketForm.description} onChange={(e) => setTicketForm((f) => ({ ...f, description: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          {isSupervisor && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ticketForm.markOutOfService} onChange={(e) => setTicketForm((f) => ({ ...f, markOutOfService: e.target.checked }))} />Mark equipment OUT_OF_SERVICE (blocked if active bookings exist)</label>
          )}
          <button type="submit" disabled={createTicketMut.isPending} className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#245943] text-sm font-medium text-white">
            {createTicketMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Submit Ticket
          </button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(assignTarget)} onClose={() => setAssignTarget(null)} title={`Assign Mechanic — ${assignTarget?.ticketNo}`}>
        <form onSubmit={(e) => { e.preventDefault(); assignMut.mutate(); }} className="space-y-4">
          <select value={selectedMechanic} onChange={(e) => setSelectedMechanic(e.target.value)} required className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="">Select active mechanic...</option>
            {(mechanicsQuery.data?.mechanics || []).map((m) => <option key={m.id} value={m.id}>{m.fullName} ({m.phone})</option>)}
          </select>
          <button type="submit" disabled={assignMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Confirm Assignment</button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(readyTarget)} onClose={() => setReadyTarget(null)} title={`Complete Repair — ${readyTarget?.ticketNo}`}>
        <form onSubmit={(e) => { e.preventDefault(); readyMut.mutate(); }} className="space-y-4">
          <textarea placeholder="Diagnosis" rows={2} value={readyForm.diagnosis} onChange={(e) => setReadyForm((f) => ({ ...f, diagnosis: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <textarea placeholder="Repair notes" rows={3} value={readyForm.repairNotes} onChange={(e) => setReadyForm((f) => ({ ...f, repairNotes: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          {isSupervisor && (
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="Labor Cost (₹)" value={readyForm.laborCost} onChange={(e) => setReadyForm((f) => ({ ...f, laborCost: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <input placeholder="External Cost (₹)" value={readyForm.externalServiceCost} onChange={(e) => setReadyForm((f) => ({ ...f, externalServiceCost: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          )}
          <button type="submit" disabled={readyMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Mark Ready for Verification</button>
        </form>
      </FormDrawer>

      <FormDrawer open={partDrawerOpen} onClose={() => setPartDrawerOpen(false)} title="Add Spare Part">
        <form onSubmit={(e) => { e.preventDefault(); createPartMut.mutate(); }} className="space-y-4">
          <input placeholder="Part code (e.g. FLT-01) *" required value={partForm.partCode} onChange={(e) => setPartForm((f) => ({ ...f, partCode: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <input placeholder="Name *" required value={partForm.name} onChange={(e) => setPartForm((f) => ({ ...f, name: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Unit (PCS/L)" required value={partForm.unit} onChange={(e) => setPartForm((f) => ({ ...f, unit: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
            <input placeholder="Low stock threshold" value={partForm.lowStockThreshold} onChange={(e) => setPartForm((f) => ({ ...f, lowStockThreshold: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <button type="submit" disabled={createPartMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Save Spare Part</button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(stockTarget)} onClose={() => setStockTarget(null)} title={`Stock Movement — ${stockTarget?.partCode}`}>
        <form onSubmit={(e) => { e.preventDefault(); stockMut.mutate(); }} className="space-y-4">
          <select value={stockForm.movementType} onChange={(e) => setStockForm((f) => ({ ...f, movementType: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="PURCHASE_IN">Purchase In</option>
            <option value="OPENING_STOCK_IN">Opening Stock In</option>
            <option value="ADJUSTMENT_IN">Adjustment In</option>
            <option value="ADJUSTMENT_OUT">Adjustment Out</option>
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input placeholder="Quantity *" required value={stockForm.qty} onChange={(e) => setStockForm((f) => ({ ...f, qty: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
            <input placeholder="Unit Cost (₹)" value={stockForm.unitCost} onChange={(e) => setStockForm((f) => ({ ...f, unitCost: e.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          </div>
          <textarea placeholder="Reason (required for adjustments)" rows={2} value={stockForm.reason} onChange={(e) => setStockForm((f) => ({ ...f, reason: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" disabled={stockMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Post Movement</button>
        </form>
      </FormDrawer>

      <FormDrawer open={Boolean(consumeTarget)} onClose={() => setConsumeTarget(null)} title={`Issue Part — ${consumeTarget?.ticketNo}`}>
        <form onSubmit={(e) => { e.preventDefault(); consumeMut.mutate(); }} className="space-y-4">
          <select value={consumeForm.partId} onChange={(e) => setConsumeForm((f) => ({ ...f, partId: e.target.value }))} required className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm">
            <option value="">Select spare part...</option>
            {(partsQuery.data?.parts || []).filter((p) => Number(p.currentQty) > 0).map((p) => <option key={p.id} value={p.id}>{p.partCode} — {p.name} ({p.currentQty} {p.unit})</option>)}
          </select>
          <input placeholder="Quantity *" required value={consumeForm.qty} onChange={(e) => setConsumeForm((f) => ({ ...f, qty: e.target.value }))} className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
          <button type="submit" disabled={consumeMut.isPending} className="min-h-[42px] w-full rounded-lg bg-[#245943] text-sm font-medium text-white">Issue Part</button>
        </form>
      </FormDrawer>

      <ConfirmDialog
        open={Boolean(verifyTarget)}
        title={`Verify & Close — ${verifyTarget?.ticketNo}`}
        description="Closes repair ticket and restores OUT_OF_SERVICE equipment back to IN_SERVICE."
        confirmLabel="Verify & Close"
        tone="brand"
        requireReason
        reasonLabel="Verification note"
        isPending={verifyMut.isPending}
        onClose={() => setVerifyTarget(null)}
        onConfirm={(reason) => verifyMut.mutate({ id: verifyTarget.id, reason })}
      />
    </div>
  );
}
