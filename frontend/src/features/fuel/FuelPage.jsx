import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Fuel,
  History,
  IndianRupee,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Store,
  Tractor,
} from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import PageHeader from '@/components/ui/PageHeader';
import SummaryCard from '@/components/ui/SummaryCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import Pagination from '@/components/ui/Pagination';
import NoticeBanner from '@/components/ui/NoticeBanner';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import FormDrawer from '@/components/ui/FormDrawer';
import { formatDateTimeIST } from '@/lib/dateTime';
import {
  deactivateFuelSupplierRequest,
  deactivateFuelTankRequest,
  formatInr,
  formatLiters,
  getConsumptionReportRequest,
  getFuelSummaryRequest,
  listFuelLogsRequest,
  listFuelPurchasesRequest,
  listFuelSuppliersRequest,
  listFuelTanksRequest,
  listTankMovementsRequest,
  reactivateFuelSupplierRequest,
  reactivateFuelTankRequest,
  reverseBulkPurchaseRequest,
  reverseFuelLogRequest,
} from './fuelApi';
import { FUEL_MOVEMENT_LABELS, getFuelText } from './fuelI18n';
import FuelLogDrawer from './FuelLogDrawer';
import {
  BulkPurchaseDrawer,
  MarkPaidDrawer,
  StockAdjustmentDrawer,
  SupplierDrawer,
  TankDrawer,
} from './FuelDrawers';

function TankMovementsDrawer({ open, onClose, tank, isHi, canSeeFinancial }) {
  const [page, setPage] = useState(1);
  const [movementType, setMovementType] = useState('all');

  const movQuery = useQuery({
    queryKey: ['fuel', 'movements', tank?.id, movementType, page],
    queryFn: ({ signal }) =>
      listTankMovementsRequest(tank.id, { movementType, page, limit: 20 }, { signal }),
    enabled: open && Boolean(tank?.id),
  });

  if (!tank) return null;
  const movements = movQuery.data?.movements || [];
  const pagination = movQuery.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 };

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={isHi ? `स्टॉक मूवमेंट — ${tank.tankCode}` : `Stock Movements — ${tank.tankCode}`}
      subtitle={isHi ? 'अपेंड-ओनली ऑडिट लेजर (कोई डिलीट/एडिट नहीं)' : 'Append-only immutable audit ledger'}
      size="xl"
    >
      <div className="space-y-4">
        <select
          value={movementType}
          onChange={(e) => {
            setMovementType(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">{isHi ? 'सभी प्रकार' : 'All movement types'}</option>
          {Object.entries(FUEL_MOVEMENT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {isHi ? v.hi : v.en}
            </option>
          ))}
        </select>

        {movQuery.isLoading ? (
          <div className="flex justify-center py-8 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : movements.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            {isHi ? 'कोई मूवमेंट दर्ज नहीं है।' : 'No stock movements recorded yet.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {movements.map((m) => {
              const label = FUEL_MOVEMENT_LABELS[m.movementType] || { en: m.movementType, hi: m.movementType };
              const isPos = Number(m.litersDelta) > 0;
              return (
                <div key={m.id} className="space-y-1 p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#172B21]">{isHi ? label.hi : label.en}</span>
                    <span className={`font-mono font-semibold ${isPos ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {isPos ? '+' : ''}
                      {formatLiters(m.litersDelta, 3)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span>{formatDateTimeIST(m.createdAt)}</span>
                    <span>
                      {isHi ? 'शेष:' : 'Balance:'} {formatLiters(m.balanceAfter, 3)}
                    </span>
                    {canSeeFinancial && (
                      <span>
                        {isHi ? 'दर:' : 'Unit:'} ₹{m.unitCost}/L · {isHi ? 'मूल्य शेष:' : 'Val Bal:'} ₹{m.valueBalanceAfter}
                      </span>
                    )}
                    {m.purchaseNo && <span className="font-mono">{m.purchaseNo}</span>}
                    {m.fuelLogNo && <span className="font-mono">{m.fuelLogNo}</span>}
                  </div>
                  {m.reason && <p className="text-xs italic text-slate-600">{m.reason}</p>}
                  {m.createdByName && (
                    <p className="text-[11px] text-slate-400">{isHi ? 'दर्जकर्ता:' : 'By:'} {m.createdByName}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <Pagination
          page={pagination.page}
          totalPages={pagination.totalPages}
          total={pagination.total}
          limit={pagination.limit}
          onPageChange={setPage}
        />
      </div>
    </FormDrawer>
  );
}

export default function FuelPage() {
  const { hasPermission, hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const t = getFuelText(isHi);
  const qc = useQueryClient();

  const isOwner = hasRole('OWNER');
  const isMgmt = isOwner || hasRole('MANAGER');
  const isDesk = isMgmt || hasRole('STAFF');
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk;

  const canManageTanks = hasPermission('fuel_tanks:manage');
  const canAdjustStock = hasPermission('fuel_stock:adjust');
  const canManageSuppliers = hasPermission('fuel_suppliers:manage');
  const canCreatePurchase = hasPermission('fuel_purchases:create');
  const canManagePurchase = hasPermission('fuel_purchases:manage');
  const canReversePurchase = hasPermission('fuel_purchases:reverse');
  const canReverseLog = hasPermission('fuel_logs:reverse');

  const [tab, setTab] = useState(isOperatorOnly ? 'logs' : 'overview');
  const [notice, setNotice] = useState(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Logs filters
  const [logSearch, setLogSearch] = useState('');
  const [logSource, setLogSource] = useState('all');
  const [logStatus, setLogStatus] = useState('all');
  const [logPage, setLogPage] = useState(1);

  // Purchases filters
  const [purSearch, setPurSearch] = useState('');
  const [purType, setPurType] = useState('all');
  const [purPayStatus, setPurPayStatus] = useState('all');
  const [purPage, setPurPage] = useState(1);

  // Suppliers filters
  const [supSearch, setSupSearch] = useState('');
  const [supActive, setSupActive] = useState('active');

  // Drawers & dialogs
  const [logDrawerOpen, setLogDrawerOpen] = useState(false);
  const [logDrawerMode, setLogDrawerMode] = useState('direct');
  const [supplierDrawer, setSupplierDrawer] = useState({ open: false, editing: null });
  const [tankDrawer, setTankDrawer] = useState({ open: false, editing: null });
  const [bulkDrawerOpen, setBulkDrawerOpen] = useState(false);
  const [adjustTank, setAdjustTank] = useState(null);
  const [movementsTank, setMovementsTank] = useState(null);
  const [markPaidTarget, setMarkPaidTarget] = useState(null);
  const [reverseLogTarget, setReverseLogTarget] = useState(null);
  const [reversePurchaseTarget, setReversePurchaseTarget] = useState(null);
  const [deactivateTankTarget, setDeactivateTankTarget] = useState(null);

  const summaryQuery = useQuery({
    queryKey: ['fuel', 'summary', dateFrom, dateTo],
    queryFn: ({ signal }) => getFuelSummaryRequest({ from: dateFrom, to: dateTo }, { signal }),
    enabled: isDesk,
  });

  const tanksQuery = useQuery({
    queryKey: ['fuel', 'tanks'],
    queryFn: ({ signal }) => listFuelTanksRequest({ signal }),
    enabled: isDesk,
  });

  const suppliersQuery = useQuery({
    queryKey: ['fuel', 'suppliers', supSearch, supActive],
    queryFn: ({ signal }) =>
      listFuelSuppliersRequest({ search: supSearch, active: supActive, limit: 100 }, { signal }),
    enabled: isDesk,
  });

  const logsQuery = useQuery({
    queryKey: ['fuel', 'logs', logSearch, logSource, logStatus, dateFrom, dateTo, logPage],
    queryFn: ({ signal }) =>
      listFuelLogsRequest(
        {
          search: logSearch,
          sourceType: logSource,
          status: logStatus,
          from: dateFrom,
          to: dateTo,
          page: logPage,
          limit: 20,
        },
        { signal }
      ),
    enabled: tab === 'logs' || tab === 'overview',
  });

  const purchasesQuery = useQuery({
    queryKey: ['fuel', 'purchases', purSearch, purType, purPayStatus, dateFrom, dateTo, purPage],
    queryFn: ({ signal }) =>
      listFuelPurchasesRequest(
        {
          search: purSearch,
          purchaseType: purType,
          paymentStatus: purPayStatus,
          from: dateFrom,
          to: dateTo,
          page: purPage,
          limit: 20,
        },
        { signal }
      ),
    enabled: isDesk && tab === 'purchases',
  });

  const reportQuery = useQuery({
    queryKey: ['fuel', 'consumption', dateFrom, dateTo],
    queryFn: ({ signal }) =>
      getConsumptionReportRequest({ from: dateFrom, to: dateTo }, { signal }),
    enabled: isDesk && tab === 'reports',
  });

  const reverseLogMutation = useMutation({
    mutationFn: ({ id, reason }) => reverseFuelLogRequest(id, reason),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setReverseLogTarget(null);
      setNotice({
        tone: res?.requiresExternalRefundCheck ? 'amber' : 'green',
        text: res?.requiresExternalRefundCheck
          ? isHi
            ? 'लॉग रिवर्स हुआ। यह पहले से भुगतान किया गया था — कृपया पंप से रिफंड/समायोजन अलग से सत्यापित करें।'
            : 'Fuel log reversed. Original direct purchase was PAID — verify any supplier refund externally (no automatic refund ledger exists).'
          : isHi
            ? 'ईंधन लॉग सफलतापूर्वक रिवर्स हो गया।'
            : 'Fuel log reversed safely.',
      });
    },
    onError: (e) => {
      setNotice({ tone: 'red', text: e?.message || 'Reversal failed.' });
      setReverseLogTarget(null);
    },
  });

  const reversePurchaseMutation = useMutation({
    mutationFn: ({ id, reason }) => reverseBulkPurchaseRequest(id, reason),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setReversePurchaseTarget(null);
      setNotice({
        tone: res?.requiresExternalRefundCheck ? 'amber' : 'green',
        text: res?.requiresExternalRefundCheck
          ? isHi
            ? 'थोक खरीद रिवर्स हुई। यह पहले से भुगतान की गई थी — कृपया सप्लायर रिफंड अलग से सत्यापित करें।'
            : 'Bulk purchase reversed. Original bill was PAID — verify any supplier refund externally (not recorded as a refund automatically).'
          : isHi
            ? 'थोक खरीद रिवर्स हो गई।'
            : 'Bulk purchase reversed safely.',
      });
    },
    onError: (e) => {
      setNotice({ tone: 'red', text: e?.message || 'Purchase reversal blocked.' });
      setReversePurchaseTarget(null);
    },
  });

  const deactivateTankMutation = useMutation({
    mutationFn: ({ id, reason }) => deactivateFuelTankRequest(id, reason),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setDeactivateTankTarget(null);
      setNotice({ tone: 'green', text: isHi ? 'टैंक निष्क्रिय कर दिया गया।' : 'Depot tank deactivated.' });
    },
    onError: (e) => {
      setNotice({ tone: 'red', text: e?.message || 'Cannot deactivate tank.' });
      setDeactivateTankTarget(null);
    },
  });

  const reactivateTankMutation = useMutation({
    mutationFn: (id) => reactivateFuelTankRequest(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      setNotice({ tone: 'green', text: isHi ? 'टैंक पुनः सक्रिय हुआ।' : 'Depot tank reactivated.' });
    },
    onError: (e) => setNotice({ tone: 'red', text: e?.message || 'Failed to reactivate tank.' }),
  });

  const toggleSupplierMutation = useMutation({
    mutationFn: ({ id, nextActive }) =>
      nextActive ? reactivateFuelSupplierRequest(id) : deactivateFuelSupplierRequest(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fuel'] }),
    onError: (e) => setNotice({ tone: 'red', text: e?.message || 'Failed to update supplier.' }),
  });

  const tanks = tanksQuery.data?.tanks || [];
  const suppliers = suppliersQuery.data?.suppliers || [];
  const summary = summaryQuery.data;
  const activeTanksExist = tanks.some((tk) => tk.isActive);

  const visibleTabs = isOperatorOnly
    ? [{ key: 'logs', label: t.tabs.logs }]
    : [
        { key: 'overview', label: t.tabs.overview },
        { key: 'logs', label: t.tabs.logs },
        { key: 'purchases', label: t.tabs.purchases },
        { key: 'depot', label: t.tabs.depot },
        { key: 'suppliers', label: t.tabs.suppliers },
        { key: 'reports', label: t.tabs.reports },
      ];

  const logColumns = [
    {
      key: 'doc',
      header: isHi ? 'लॉग संख्या / समय' : 'Log # / Time',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-[#172B21]">{r.fuelLogNo}</p>
          <p className="text-xs text-slate-500">{formatDateTimeIST(r.fueledAt)}</p>
        </div>
      ),
    },
    {
      key: 'equipment',
      header: isHi ? 'उपकरण' : 'Equipment',
      render: (r) => (
        <div>
          <p className="font-medium text-[#172B21]">
            {r.equipmentAssetCode} · {r.equipmentName}
          </p>
          {r.bookingNo && (
            <p className="text-xs text-slate-500">
              {r.bookingNo}
              {r.farmerName ? ` · ${r.farmerName}` : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'source',
      header: isHi ? 'स्रोत' : 'Source',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge tone={r.sourceType === 'DEPOT_TANK' ? 'blue' : 'green'}>
            {r.sourceType === 'DEPOT_TANK' ? (r.tankCode || 'Depot') : isHi ? 'सीधा पंप' : 'Direct Pump'}
          </StatusBadge>
          {r.receiptRef && <p className="text-xs text-slate-500">#{r.receiptRef}</p>}
          {r.supplierName && <p className="text-xs text-slate-500">{r.supplierName}</p>}
        </div>
      ),
    },
    {
      key: 'liters',
      header: isHi ? 'मात्रा / मीटर' : 'Litres / Meter',
      render: (r) => (
        <div>
          <p className="font-mono font-semibold text-[#172B21]">{formatLiters(r.liters, 3)}</p>
          <p className="text-xs text-slate-500">
            {r.meterValue ? `${r.meterValue} hrs` : '—'}
            {r.isFullTank ? (isHi ? ' · फुल' : ' · Full') : ''}
          </p>
        </div>
      ),
    },
    ...(isMgmt
      ? [
          {
            key: 'cost',
            header: isHi ? 'लागत' : 'Cost',
            render: (r) => (
              <div>
                <p className="font-mono text-sm font-semibold text-[#172B21]">
                  {formatInr(r.totalCostSnapshot)}
                </p>
                <p className="text-xs text-slate-500">
                  ₹{r.unitCostSnapshot}/L
                  {r.paymentStatus === 'UNPAID' ? ' · UNPAID' : ''}
                </p>
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'status',
      header: isHi ? 'स्थिति' : 'Status',
      render: (r) => (
        <div>
          <StatusBadge tone={r.status === 'POSTED' ? 'green' : 'slate'}>{r.status}</StatusBadge>
          {r.reversalReason && <p className="mt-1 max-w-[160px] text-[11px] text-slate-500">{r.reversalReason}</p>}
        </div>
      ),
    },
    ...(canReverseLog
      ? [
          {
            key: 'actions',
            header: isHi ? 'कार्रवाई' : 'Actions',
            render: (r) =>
              r.status === 'POSTED' && !(r.sourceType === 'DIRECT_PURCHASE' && r.paymentStatus === 'PAID') ? (
                <button
                  type="button"
                  onClick={() => setReverseLogTarget(r)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t.actions.reverse}
                </button>
              ) : r.status === 'POSTED' && r.paymentStatus === 'PAID' ? (
                <span className="text-[11px] font-medium text-slate-500" title={isHi ? 'भुगतान की गई सीधी खरीद बिना रिफंड वर्कफ़्लो के रिवर्स नहीं हो सकती' : 'Paid direct purchase cannot be reversed without a supplier refund workflow'}>
                  {isHi ? 'भुगतान लॉक' : 'Paid (Locked)'}
                </span>
              ) : (
                <span className="text-xs text-slate-400">—</span>
              ),
          },
        ]
      : []),
  ];

  const purchaseColumns = [
    {
      key: 'no',
      header: isHi ? 'खरीद संख्या' : 'Purchase #',
      render: (r) => (
        <div>
          <p className="font-mono text-xs font-semibold text-[#172B21]">{r.purchaseNo}</p>
          <p className="text-xs text-slate-500">{formatDateTimeIST(r.purchasedAt)}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: isHi ? 'प्रकार / सप्लायर' : 'Type / Supplier',
      render: (r) => (
        <div>
          <StatusBadge tone={r.purchaseType === 'DEPOT_BULK' ? 'blue' : 'green'}>
            {r.purchaseType === 'DEPOT_BULK' ? `Bulk · ${r.tankCode || ''}` : 'Direct Fill'}
          </StatusBadge>
          <p className="mt-1 text-xs text-slate-600">{r.supplierName || '—'}</p>
          {r.receiptRef && <p className="text-xs text-slate-500">#{r.receiptRef}</p>}
        </div>
      ),
    },
    {
      key: 'qty',
      header: isHi ? 'मात्रा' : 'Litres',
      render: (r) => <span className="font-mono font-semibold text-[#172B21]">{formatLiters(r.liters, 3)}</span>,
    },
    ...(isMgmt
      ? [
          {
            key: 'total',
            header: isHi ? 'कुल राशि' : 'Total Cost',
            render: (r) => (
              <div>
                <p className="font-mono font-semibold text-[#172B21]">{formatInr(r.totalCost)}</p>
                <p className="text-xs text-slate-500">₹{r.unitPrice}/L</p>
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'pay',
      header: isHi ? 'भुगतान' : 'Payment',
      render: (r) => (
        <div className="space-y-0.5">
          <StatusBadge tone={r.paymentStatus === 'PAID' ? 'green' : 'amber'}>
            {`${r.paymentStatus} · ${r.paymentMethod}`}
          </StatusBadge>
          {r.settledRef && <p className="text-[11px] text-slate-500">{r.settledRef}</p>}
        </div>
      ),
    },
    {
      key: 'status',
      header: isHi ? 'स्थिति' : 'Status',
      render: (r) => <StatusBadge tone={r.status === 'POSTED' ? 'green' : 'slate'} label={r.status} />,
    },
    {
      key: 'actions',
      header: isHi ? 'कार्रवाई' : 'Actions',
      render: (r) => (
        <div className="flex flex-wrap gap-1.5">
          {canManagePurchase && r.status === 'POSTED' && r.paymentStatus === 'UNPAID' && (
            <button
              type="button"
              onClick={() => setMarkPaidTarget(r)}
              className="min-h-[34px] rounded-md border border-[#245943]/30 bg-[#245943]/10 px-2.5 text-xs font-medium text-[#245943] hover:bg-[#245943]/20"
            >
              {t.actions.markPaid}
            </button>
          )}
          {canReversePurchase && r.status === 'POSTED' && r.purchaseType === 'DEPOT_BULK' && r.paymentStatus === 'UNPAID' && (
            <button
              type="button"
              onClick={() => setReversePurchaseTarget(r)}
              className="min-h-[34px] rounded-md border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              {t.actions.reverse}
            </button>
          )}
          {canReversePurchase && r.status === 'POSTED' && r.purchaseType === 'DEPOT_BULK' && r.paymentStatus === 'PAID' && (
            <span className="text-[11px] font-medium text-slate-500" title={isHi ? 'भुगतान की गई खरीद बिना रिफंड वर्कफ़्लो के रिवर्स नहीं हो सकती' : 'Paid purchases cannot be reversed without a supplier refund workflow'}>
              {isHi ? 'भुगतान लॉक' : 'Paid (Locked)'}
            </span>
          )}
        </div>
      ),
    },
  ];

  const reportColumns = [
    {
      key: 'eq',
      header: isHi ? 'उपकरण' : 'Equipment',
      render: (r) => (
        <div>
          <p className="font-semibold text-[#172B21]">
            {r.assetCode} — {r.name}
          </p>
          <p className="text-xs text-slate-500">{r.categoryName}</p>
        </div>
      ),
    },
    {
      key: 'issued',
      header: isHi ? 'जारी डीजल' : 'Issued Fuel',
      render: (r) => (
        <div>
          <p className="font-mono font-semibold text-[#172B21]">{formatLiters(r.issuedLiters, 2)}</p>
          <p className="text-xs text-slate-500">{r.fillCount} fills</p>
        </div>
      ),
    },
    {
      key: 'measured',
      header: isHi ? 'मापी गई खपत (फुल-टू-फुल)' : 'Measured Consumption',
      render: (r) =>
        r.measuredSegments > 0 ? (
          <div>
            <p className="font-mono font-semibold text-[#245943]">{r.avgLitersPerHour} L/hr</p>
            <p className="text-xs text-slate-500">
              {formatLiters(r.measuredLiters, 2)} / {r.measuredHours} hrs ({r.measuredSegments} seg)
            </p>
          </div>
        ) : (
          <span className="text-xs italic text-slate-500">{t.labels.insufficientFullTank}</span>
        ),
    },
    {
      key: 'unmeasured',
      header: isHi ? 'अमापी जारी मात्रा' : 'Unmeasured Issued',
      render: (r) => <span className="font-mono text-sm text-slate-700">{formatLiters(r.unmeasuredLiters, 2)}</span>,
    },
    ...(isMgmt
      ? [
          {
            key: 'cost',
            header: isHi ? 'कुल व्यय / प्रति घंटा' : 'Fuel Cost / Cost/Hr',
            render: (r) => (
              <div>
                <p className="font-mono font-semibold text-[#172B21]">{formatInr(r.fuelCost)}</p>
                <p className="text-xs text-slate-500">
                  {r.avgCostPerHour ? `${formatInr(r.avgCostPerHour)}/hr` : '—'}
                </p>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={isOperatorOnly ? t.operatorTitle : t.title}
        subtitle={isOperatorOnly ? t.operatorSubtitle : t.subtitle}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setLogDrawerMode('direct');
                setLogDrawerOpen(true);
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white hover:bg-[#1d4836]"
            >
              <Fuel className="h-4 w-4" />
              {t.actions.directRefuel}
            </button>
            {activeTanksExist && (
              <button
                type="button"
                onClick={() => {
                  setLogDrawerMode('depot');
                  setLogDrawerOpen(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#245943] bg-white px-4 text-sm font-medium text-[#245943] hover:bg-[#F5F7F4]"
              >
                <Droplets className="h-4 w-4" />
                {t.actions.depotIssue}
              </button>
            )}
            {canCreatePurchase && activeTanksExist && (
              <button
                type="button"
                onClick={() => setBulkDrawerOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-[#172B21] hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" />
                {t.actions.bulkPurchase}
              </button>
            )}
          </div>
        }
      />

      {notice && (
        <NoticeBanner
          notice={{ tone: notice.tone === 'red' ? 'error' : notice.tone === 'amber' ? 'warning' : 'success', message: notice.text }}
          onDismiss={() => setNotice(null)}
        />
      )}

      {isOperatorOnly && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          {t.labels.fuelNotCostedNote}
        </div>
      )}

      {/* Tabs + Date Filter */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {visibleTabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`min-h-[38px] rounded-lg px-3.5 text-sm font-medium transition-colors ${
                tab === item.key
                  ? 'bg-[#245943] text-white'
                  : 'bg-white text-[#172B21] ring-1 ring-slate-200 hover:bg-[#F5F7F4]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {isDesk && ['overview', 'logs', 'purchases', 'reports'].includes(tab) && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setLogPage(1);
                setPurPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            <span className="text-xs text-slate-400">→</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setLogPage(1);
                setPurPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            />
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="text-xs font-medium text-[#245943] hover:underline"
              >
                {isHi ? 'साफ़ करें' : 'Clear'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* OVERVIEW TAB */}
      {isDesk && tab === 'overview' && (
        <div className="space-y-6">
          {summaryQuery.isLoading ? (
            <div className="flex justify-center py-12 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : summaryQuery.isError ? (
            <NoticeBanner notice={{ tone: 'error', message: summaryQuery.error?.message || 'Could not load fuel summary.' }} />
          ) : summary ? (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <SummaryCard
                  label={t.labels.issuedToFleet}
                  value={formatLiters(summary.equipmentFuel.totalIssuedLiters, 2)}
                  sub={`${summary.equipmentFuel.logCount} logs`}
                  icon={Tractor}
                />
                {summary.canSeeFinancial && (
                  <SummaryCard
                    label={t.labels.machineFuelExpense}
                    value={formatInr(summary.equipmentFuel.totalMachineFuelExpense)}
                    sub={`${formatInr(summary.equipmentFuel.directIssuedValue)} direct · ${formatInr(summary.equipmentFuel.depotIssuedValue)} depot`}
                    icon={Fuel}
                  />
                )}
                {summary.canSeeFinancial && (
                  <SummaryCard
                    label={t.labels.cashPaid}
                    value={formatInr(summary.purchases.actualCashPaid)}
                    sub={`${t.labels.totalPurchased}: ${formatInr(summary.purchases.totalPurchasedValue)} · ${isHi ? 'भुगतान तिथि अनुसार' : 'by paid date'}`}
                    icon={IndianRupee}
                  />
                )}
                {summary.canSeeFinancial && (
                  <SummaryCard
                    label={t.labels.unpaidCredit}
                    value={formatInr(summary.purchases.unpaidSupplierLiabilities)}
                    sub={`${summary.purchases.unpaidPurchaseCount} unpaid bill(s)`}
                    icon={AlertTriangle}
                  />
                )}
                <SummaryCard
                  label={t.labels.depotStock}
                  value={
                    summary.depot.activeTankCount > 0
                      ? formatLiters(summary.depot.currentLiters, 2)
                      : isHi ? 'सक्षम नहीं' : 'Not enabled'
                  }
                  sub={
                    summary.depot.activeTankCount > 0
                      ? `${summary.depot.activeTankCount} tank(s) · ${summary.depot.lowStockTankCount} low`
                      : isHi ? 'सीधी रिफ्यूलिंग सक्रिय' : 'Direct refueling mode'
                  }
                  icon={Droplets}
                />
                {summary.canSeeFinancial && summary.depot.activeTankCount > 0 && (
                  <SummaryCard
                    label={t.labels.inventoryValue}
                    value={formatInr(summary.depot.inventoryValue)}
                    sub={`${formatLiters(summary.depot.currentLiters, 2)} / ${formatLiters(summary.depot.totalCapacityLiters, 0)}`}
                    icon={CheckCircle2}
                  />
                )}
              </div>

              {summary.depot.lowStockTankCount > 0 && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      {isHi
                        ? `${summary.depot.lowStockTankCount} डिपो टैंक कम स्टॉक सीमा पर हैं`
                        : `${summary.depot.lowStockTankCount} depot tank(s) at or below low-stock threshold`}
                    </p>
                    <button
                      type="button"
                      onClick={() => setTab('depot')}
                      className="mt-1 text-xs font-semibold underline"
                    >
                      {isHi ? 'डिपो टैंक देखें →' : 'View Depot Tanks →'}
                    </button>
                  </div>
                </div>
              )}

              {summary.canSeeFinancial && summary.reconciliation && (
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[#172B21]">
                      {isHi ? 'वित्तीय एवं डिपो स्टॉक मिलान' : 'Financial & Depot Inventory Reconciliation'}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge tone={summary.reconciliation.isTankLedgerBalanced ? 'green' : 'red'}>
                        {summary.reconciliation.isTankLedgerBalanced
                          ? `Ledger ${t.labels.balanced}`
                          : `Ledger ${t.labels.mismatch}`}
                      </StatusBadge>
                      <StatusBadge tone={summary.reconciliation.isPurchaseCashBalanced ? 'green' : 'red'}>
                        {summary.reconciliation.isPurchaseCashBalanced
                          ? `Cash/Credit ${t.labels.balanced}`
                          : `Cash/Credit ${t.labels.mismatch}`}
                      </StatusBadge>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      [isHi ? 'प्रारंभिक स्टॉक' : 'Opening Stock', formatLiters(summary.reconciliation.openingLiters, 2), formatInr(summary.reconciliation.openingValue)],
                      [isHi ? 'शुद्ध थोक खरीद' : 'Net Bulk In', formatLiters(summary.reconciliation.netBulkLiters, 2), formatInr(summary.reconciliation.netBulkValue)],
                      [isHi ? 'स्टॉक वृद्धि' : 'Gains', formatLiters(summary.reconciliation.gainLiters, 2), formatInr(summary.reconciliation.gainValue)],
                      [isHi ? 'शुद्ध जारी' : 'Net Issued', formatLiters(summary.reconciliation.netIssuedLiters, 2), formatInr(summary.reconciliation.netIssuedValue)],
                      [isHi ? 'कमी / रिसाव' : 'Shortage/Spill', formatLiters(summary.reconciliation.shortageLiters, 2), formatInr(summary.reconciliation.shortageValue)],
                      [isHi ? 'सप्लायर वापसी' : 'Supplier Return', formatLiters(summary.reconciliation.returnLiters, 2), formatInr(summary.reconciliation.returnValue)],
                    ].map(([lbl, ltrs, inr]) => (
                      <div key={lbl} className="rounded-lg bg-[#F5F7F4] p-3">
                        <p className="text-slate-500">{lbl}</p>
                        <p className="mt-1 font-mono font-semibold text-[#172B21]">{ltrs}</p>
                        <p className="font-mono text-slate-600">{inr}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.legacy?.deprecatedJobCount > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                  <p className="font-semibold text-[#172B21]">{t.labels.legacyNoticeTitle}</p>
                  <p className="mt-1">{t.labels.legacyNoticeDesc}</p>
                  <p className="mt-1 font-mono font-semibold">
                    {formatLiters(summary.legacy.deprecatedJobEstimateLiters, 2)} across {summary.legacy.deprecatedJobCount} legacy job(s)
                  </p>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* REFUELING LOGS TAB */}
      {tab === 'logs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={logSearch}
              onChange={(e) => {
                setLogSearch(e.target.value);
                setLogPage(1);
              }}
              placeholder={isHi ? 'लॉग #, उपकरण, बुकिंग खोजें...' : 'Search log #, equipment, booking...'}
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={logSource}
              onChange={(e) => {
                setLogSource(e.target.value);
                setLogPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">{isHi ? 'सभी स्रोत' : 'All sources'}</option>
              <option value="DIRECT_PURCHASE">{isHi ? 'सीधा पंप' : 'Direct Pump'}</option>
              <option value="DEPOT_TANK">{isHi ? 'डिपो टैंक' : 'Depot Tank'}</option>
            </select>
            <select
              value={logStatus}
              onChange={(e) => {
                setLogStatus(e.target.value);
                setLogPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">{isHi ? 'सभी स्थिति' : 'All statuses'}</option>
              <option value="POSTED">POSTED</option>
              <option value="REVERSED">REVERSED</option>
            </select>
          </div>

          <DataTable
            columns={logColumns}
            rows={logsQuery.data?.logs || []}
            isLoading={logsQuery.isLoading}
            isError={logsQuery.isError}
            errorMessage={logsQuery.error?.message}
            emptyMessage={t.labels.noLogs}
            rowKey={(r) => r.id}
          />
          {logsQuery.data?.pagination && (
            <Pagination
              page={logsQuery.data.pagination.page}
              totalPages={logsQuery.data.pagination.totalPages}
              total={logsQuery.data.pagination.total}
              limit={logsQuery.data.pagination.limit}
              onPageChange={setLogPage}
            />
          )}
        </div>
      )}

      {/* PURCHASES TAB */}
      {isDesk && tab === 'purchases' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="search"
              value={purSearch}
              onChange={(e) => {
                setPurSearch(e.target.value);
                setPurPage(1);
              }}
              placeholder={isHi ? 'खरीद #, बिल संदर्भ, सप्लायर...' : 'Search purchase #, receipt ref, supplier...'}
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={purType}
              onChange={(e) => {
                setPurType(e.target.value);
                setPurPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">{isHi ? 'सभी प्रकार' : 'All types'}</option>
              <option value="DEPOT_BULK">DEPOT_BULK</option>
              <option value="DIRECT_FILL">DIRECT_FILL</option>
            </select>
            <select
              value={purPayStatus}
              onChange={(e) => {
                setPurPayStatus(e.target.value);
                setPurPage(1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="all">{isHi ? 'सभी भुगतान स्थिति' : 'All payment states'}</option>
              <option value="PAID">PAID</option>
              <option value="UNPAID">UNPAID (Credit)</option>
            </select>
          </div>

          <DataTable
            columns={purchaseColumns}
            rows={purchasesQuery.data?.purchases || []}
            isLoading={purchasesQuery.isLoading}
            isError={purchasesQuery.isError}
            errorMessage={purchasesQuery.error?.message}
            emptyMessage={t.labels.noPurchases}
            rowKey={(r) => r.id}
          />
          {purchasesQuery.data?.pagination && (
            <Pagination
              page={purchasesQuery.data.pagination.page}
              totalPages={purchasesQuery.data.pagination.totalPages}
              total={purchasesQuery.data.pagination.total}
              limit={purchasesQuery.data.pagination.limit}
              onPageChange={setPurPage}
            />
          )}
        </div>
      )}

      {/* DEPOT TANKS TAB */}
      {isDesk && tab === 'depot' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            {canManageTanks && (
              <button
                type="button"
                onClick={() => setTankDrawer({ open: true, editing: null })}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white hover:bg-[#1d4836]"
              >
                <Plus className="h-4 w-4" />
                {t.actions.addTank}
              </button>
            )}
          </div>

          {tanksQuery.isLoading ? (
            <div className="flex justify-center py-10 text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : tanks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Droplets className="mx-auto h-10 w-10 text-slate-300" />
              <h3 className="mt-3 text-base font-semibold text-[#172B21]">{t.labels.noDepotTitle}</h3>
              <p className="mx-auto mt-1 max-w-lg text-sm text-slate-500">{t.labels.noDepotDesc}</p>
              {canManageTanks && (
                <button
                  type="button"
                  onClick={() => setTankDrawer({ open: true, editing: null })}
                  className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white"
                >
                  <Plus className="h-4 w-4" />
                  {t.actions.enableDepot}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {tanks.map((tk) => {
                const pct =
                  Number(tk.capacityLiters) > 0
                    ? Math.min(100, Math.round((Number(tk.currentLiters) / Number(tk.capacityLiters)) * 100))
                    : 0;
                return (
                  <div key={tk.id} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs font-semibold text-[#245943]">{tk.tankCode}</p>
                        <h3 className="text-lg font-semibold text-[#172B21]">{tk.name}</h3>
                        {tk.locationNote && <p className="text-xs text-slate-500">{tk.locationNote}</p>}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <StatusBadge tone={tk.isActive ? 'green' : 'slate'}>{tk.isActive ? 'Active' : 'Inactive'}</StatusBadge>
                        {tk.isLowStock && (
                          <StatusBadge tone="amber">{isHi ? 'कम स्टॉक' : 'Low Stock'}</StatusBadge>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-xs text-slate-600">
                        <span className="font-mono font-semibold text-[#172B21]">
                          {formatLiters(tk.currentLiters, 3)} / {formatLiters(tk.capacityLiters, 0)}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full ${tk.isLowStock ? 'bg-amber-500' : 'bg-[#245943]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      {tk.lowStockThresholdLiters && (
                        <p className="mt-1 text-[11px] text-slate-500">
                          {isHi ? 'अलर्ट सीमा:' : 'Low-stock threshold:'} {formatLiters(tk.lowStockThresholdLiters, 0)}
                        </p>
                      )}
                    </div>

                    {isMgmt && (
                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F5F7F4] p-3 text-xs">
                        <div>
                          <p className="text-slate-500">{t.labels.inventoryValue}</p>
                          <p className="font-mono text-sm font-semibold text-[#172B21]">₹{tk.inventoryValue}</p>
                        </div>
                        <div>
                          <p className="text-slate-500">{isHi ? 'औसत दर (WAC)' : 'Avg Cost (WAC)'}</p>
                          <p className="font-mono text-sm font-semibold text-[#172B21]">₹{tk.avgUnitCost}/L</p>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => setMovementsTank(tk)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-[#172B21] hover:bg-slate-50"
                      >
                        <History className="h-3.5 w-3.5" />
                        {t.actions.movements}
                      </button>
                      {canAdjustStock && tk.isActive && (
                        <button
                          type="button"
                          onClick={() => setAdjustTank(tk)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#245943]/30 bg-[#245943]/10 px-3 text-xs font-medium text-[#245943]"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          {t.actions.adjustStock}
                        </button>
                      )}
                      {canManageTanks && (
                        <>
                          <button
                            type="button"
                            onClick={() => setTankDrawer({ open: true, editing: tk })}
                            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-[#172B21]"
                          >
                            {isHi ? 'संपादित' : 'Edit'}
                          </button>
                          {tk.isActive ? (
                            <button
                              type="button"
                              onClick={() => setDeactivateTankTarget(tk)}
                              className="min-h-[36px] rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700"
                            >
                              {t.actions.deactivate}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => reactivateTankMutation.mutate(tk.id)}
                              className="min-h-[36px] rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-medium text-emerald-700"
                            >
                              {t.actions.reactivate}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUPPLIERS TAB */}
      {isDesk && tab === 'suppliers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={supSearch}
              onChange={(e) => setSupSearch(e.target.value)}
              placeholder={isHi ? 'पंप नाम या मोबाइल खोजें...' : 'Search supplier name or phone...'}
              className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              value={supActive}
              onChange={(e) => setSupActive(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="active">{isHi ? 'सक्रिय' : 'Active'}</option>
              <option value="inactive">{isHi ? 'निष्क्रिय' : 'Inactive'}</option>
              <option value="all">{isHi ? 'सभी' : 'All'}</option>
            </select>
            {canManageSuppliers && (
              <button
                type="button"
                onClick={() => setSupplierDrawer({ open: true, editing: null })}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#245943] px-4 text-sm font-medium text-white"
              >
                <Store className="h-4 w-4" />
                {t.actions.addSupplier}
              </button>
            )}
          </div>

          <DataTable
            columns={[
              {
                key: 'name',
                header: isHi ? 'सप्लायर नाम' : 'Supplier Name',
                render: (s) => (
                  <div>
                    <p className="font-semibold text-[#172B21]">{s.name}</p>
                    {s.address && <p className="text-xs text-slate-500">{s.address}</p>}
                  </div>
                ),
              },
              { key: 'phone', header: isHi ? 'मोबाइल' : 'Phone', render: (s) => s.phone || '—' },
              {
                key: 'purchases',
                header: isHi ? 'खरीद संख्या' : 'Posted Bills',
                render: (s) => s.purchaseCount ?? 0,
              },
              {
                key: 'status',
                header: isHi ? 'स्थिति' : 'Status',
                render: (s) => <StatusBadge tone={s.isActive ? 'green' : 'slate'}>{s.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
              },
              ...(canManageSuppliers
                ? [
                    {
                      key: 'actions',
                      header: isHi ? 'कार्रवाई' : 'Actions',
                      render: (s) => (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setSupplierDrawer({ open: true, editing: s })}
                            className="min-h-[34px] rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-[#172B21]"
                          >
                            {isHi ? 'संपादित' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSupplierMutation.mutate({ id: s.id, nextActive: !s.isActive })}
                            className="min-h-[34px] rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
                          >
                            {s.isActive ? t.actions.deactivate : t.actions.reactivate}
                          </button>
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
            rows={suppliers}
            isLoading={suppliersQuery.isLoading}
            isError={suppliersQuery.isError}
            errorMessage={suppliersQuery.error?.message}
            emptyMessage={t.labels.noSuppliers}
            rowKey={(s) => s.id}
          />
        </div>
      )}

      {/* CONSUMPTION REPORT TAB */}
      {isDesk && tab === 'reports' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-[#F5F7F4] p-4 text-xs text-slate-700">
            {isHi
              ? 'वास्तविक खपत (L/hr) केवल दो क्रमिक फुल-टैंक मीटर रीडिंग के बीच (मध्यवर्ती आंशिक भराव सहित) गणना की जाती है। बिना फुल-टैंक रीडिंग के ईंधन को "अमापी जारी मात्रा" में अलग रखा जाता है।'
              : 'Measured consumption (L/hr) is computed strictly between consecutive full-tank fills with valid hour meter readings (including all intervening partial fills). Unbounded fills stay explicitly under Unmeasured Issued.'}
          </div>
          <DataTable
            columns={reportColumns}
            rows={reportQuery.data?.equipment || []}
            isLoading={reportQuery.isLoading}
            isError={reportQuery.isError}
            errorMessage={reportQuery.error?.message}
            emptyMessage={t.labels.noConsumption}
            rowKey={(r) => r.equipmentId}
          />
        </div>
      )}

      {/* Shared Drawers & Dialogs */}
      <FuelLogDrawer
        open={logDrawerOpen}
        onClose={() => setLogDrawerOpen(false)}
        defaultMode={logDrawerMode}
        onSuccess={() =>
          setNotice({ tone: 'green', text: isHi ? 'डीजल एंट्री सुरक्षित रूप से दर्ज हुई।' : 'Fuel entry recorded.' })
        }
      />
      <SupplierDrawer
        open={supplierDrawer.open}
        editing={supplierDrawer.editing}
        onClose={() => setSupplierDrawer({ open: false, editing: null })}
        onSuccess={() =>
          setNotice({ tone: 'green', text: isHi ? 'सप्लायर सहेजा गया।' : 'Supplier saved.' })
        }
      />
      <TankDrawer
        open={tankDrawer.open}
        editing={tankDrawer.editing}
        onClose={() => setTankDrawer({ open: false, editing: null })}
        onSuccess={() =>
          setNotice({ tone: 'green', text: isHi ? 'डिपो टैंक सहेजा गया।' : 'Depot tank saved.' })
        }
      />
      <BulkPurchaseDrawer
        open={bulkDrawerOpen}
        onClose={() => setBulkDrawerOpen(false)}
        tanks={tanks}
        suppliers={suppliers}
        onSuccess={() =>
          setNotice({ tone: 'green', text: isHi ? 'थोक डीजल खरीद दर्ज हो गई।' : 'Bulk diesel purchase posted.' })
        }
      />
      <StockAdjustmentDrawer
        open={Boolean(adjustTank)}
        tank={adjustTank}
        suppliers={suppliers}
        onClose={() => setAdjustTank(null)}
        onSuccess={() =>
          setNotice({ tone: 'green', text: isHi ? 'स्टॉक समायोजन पूरा हुआ।' : 'Stock adjustment recorded.' })
        }
      />
      <TankMovementsDrawer
        open={Boolean(movementsTank)}
        tank={movementsTank}
        isHi={isHi}
        canSeeFinancial={isMgmt}
        onClose={() => setMovementsTank(null)}
      />
      <MarkPaidDrawer
        open={Boolean(markPaidTarget)}
        purchase={markPaidTarget}
        onClose={() => setMarkPaidTarget(null)}
        onSuccess={() =>
          setNotice({ tone: 'green', text: isHi ? 'उधार खरीद भुगतान के रूप में चिह्नित।' : 'Credit purchase marked paid.' })
        }
      />
      <ConfirmDialog
        open={Boolean(reverseLogTarget)}
        title={isHi ? `लॉग रिवर्स करें — ${reverseLogTarget?.fuelLogNo}` : `Reverse Fuel Log — ${reverseLogTarget?.fuelLogNo}`}
        description={
          reverseLogTarget?.sourceType === 'DIRECT_PURCHASE' && reverseLogTarget?.paymentStatus === 'PAID'
            ? isHi
              ? 'यह गलत रिकॉर्ड को रिवर्स करेगा। मूल सीधी खरीद पहले से भुगतान की गई है — यह सप्लायर रिफंड दर्ज नहीं करता, कृपया रिफंड अलग से सत्यापित करें।'
              : 'This reverses an erroneous fuel record. Note: the paired direct purchase was ALREADY PAID — reversing does NOT record a supplier refund. Verify refund externally.'
            : isHi
              ? 'यह गलत ईंधन रिकॉर्ड को रिवर्स करेगा और डिपो स्टॉक या जुड़ी सीधी खरीद को स्वतः समायोजित करेगा। रिकॉर्ड हटाया नहीं जाएगा।'
              : 'This reverses an erroneous fuel record and atomically restores depot stock or reverses the paired direct purchase. Records are never deleted.'
        }
        confirmLabel={t.actions.reverse}
        tone="danger"
        requireReason
        reasonLabel={isHi ? 'रिवर्स करने का कारण (न्यूनतम 5 अक्षर)' : 'Reversal reason (min 5 chars)'}
        isPending={reverseLogMutation.isPending}
        onClose={() => setReverseLogTarget(null)}
        onConfirm={(reason) => reverseLogMutation.mutate({ id: reverseLogTarget.id, reason })}
      />
      <ConfirmDialog
        open={Boolean(reversePurchaseTarget)}
        title={
          isHi
            ? `थोक खरीद रिवर्स करें — ${reversePurchaseTarget?.purchaseNo}`
            : `Reverse Bulk Purchase — ${reversePurchaseTarget?.purchaseNo}`
        }
        description={
          reversePurchaseTarget?.paymentStatus === 'PAID'
            ? isHi
              ? 'चेतावनी: यह बिल पहले से भुगतान किया गया है। रिवर्स करने से केवल गलत रिकॉर्ड निरस्त होगा, सप्लायर रिफंड स्वतः दर्ज नहीं होगा।'
              : 'Warning: this bill is ALREADY PAID. Reversing corrects the erroneous entry only — it does NOT record a supplier refund. Verify any refund externally. Blocked if subsequent movements used its WAC.'
            : isHi
              ? 'यह केवल गलत प्रविष्टि के लिए है। यदि इसके बाद डीजल जारी हो चुका है, तो सिस्टम सुरक्षित WAC के लिए रिवर्स रोक देगा (सप्लायर वापसी का उपयोग करें)।'
              : 'For erroneous purchase entries only. Blocked automatically if subsequent issues or adjustments used its WAC (use Supplier Return for physical returns).'
        }
        confirmLabel={t.actions.reverse}
        tone="danger"
        requireReason
        reasonLabel={isHi ? 'रिवर्स कारण (न्यूनतम 5 अक्षर)' : 'Reversal reason (min 5 chars)'}
        isPending={reversePurchaseMutation.isPending}
        onClose={() => setReversePurchaseTarget(null)}
        onConfirm={(reason) => reversePurchaseMutation.mutate({ id: reversePurchaseTarget.id, reason })}
      />
      <ConfirmDialog
        open={Boolean(deactivateTankTarget)}
        title={isHi ? `टैंक निष्क्रिय करें — ${deactivateTankTarget?.tankCode}` : `Deactivate Tank — ${deactivateTankTarget?.tankCode}`}
        description={
          isHi
            ? 'केवल शून्य स्टॉक वाले टैंक को निष्क्रिय किया जा सकता है।'
            : 'Only tanks with 0.000 L current stock can be deactivated.'
        }
        confirmLabel={t.actions.deactivate}
        tone="danger"
        requireReason
        reasonLabel={isHi ? 'निष्क्रिय करने का कारण' : 'Deactivation reason'}
        isPending={deactivateTankMutation.isPending}
        onClose={() => setDeactivateTankTarget(null)}
        onConfirm={(reason) => deactivateTankMutation.mutate({ id: deactivateTankTarget.id, reason })}
      />
    </div>
  );
}
