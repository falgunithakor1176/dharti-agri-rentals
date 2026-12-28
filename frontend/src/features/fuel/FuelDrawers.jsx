import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useLanguage } from '@/i18n/LanguageContext';
import FormDrawer from '@/components/ui/FormDrawer';
import {
  createBulkPurchaseRequest,
  createFuelSupplierRequest,
  createFuelTankRequest,
  createStockAdjustmentRequest,
  markFuelPurchasePaidRequest,
  newIdempotencyKey,
  updateFuelSupplierRequest,
  updateFuelTankRequest,
} from './fuelApi';

function ErrorAlert({ message }) {
  if (!message) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function SupplierDrawer({ open, onClose, editing, onSuccess }) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    setName(editing?.name || '');
    setPhone(editing?.phone || '');
    setAddress(editing?.address || '');
    setNotes(editing?.notes || '');
  }, [open, editing]);

  const mutation = useMutation({
    mutationFn: () => {
      const body = {
        name: name.trim(),
        phone: phone.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
      };
      return editing ? updateFuelSupplierRequest(editing.id, body) : createFuelSupplierRequest(body);
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      onSuccess?.(res);
      onClose();
    },
    onError: (e) => setErr(e?.message || 'Failed to save supplier.'),
  });

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={editing ? (isHi ? 'सप्लायर संपादित करें' : 'Edit Supplier') : isHi ? 'नया पेट्रोल पंप सप्लायर' : 'New Fuel Supplier'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <ErrorAlert message={err} />
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'नाम *' : 'Supplier Name *'}
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'मोबाइल नंबर (वैकल्पिक)' : 'Phone (Optional)'}
          </label>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'पता (वैकल्पिक)' : 'Address (Optional)'}
          </label>
          <textarea
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'नोट्स (वैकल्पिक)' : 'Notes (Optional)'}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-sm font-medium">
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-5 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isHi ? 'सहेजें' : 'Save Supplier'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}

export function TankDrawer({ open, onClose, editing, onSuccess }) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();
  const [tankCode, setTankCode] = useState('');
  const [name, setName] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [capacityLiters, setCapacityLiters] = useState('');
  const [lowStock, setLowStock] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    setTankCode(editing?.tankCode || '');
    setName(editing?.name || '');
    setLocationNote(editing?.locationNote || '');
    setCapacityLiters(editing?.capacityLiters || '');
    setLowStock(editing?.lowStockThresholdLiters || '');
  }, [open, editing]);

  const mutation = useMutation({
    mutationFn: () => {
      if (editing) {
        return updateFuelTankRequest(editing.id, {
          name: name.trim(),
          locationNote: locationNote.trim() || null,
          capacityLiters: capacityLiters.trim(),
          lowStockThresholdLiters: lowStock.trim() || null,
        });
      }
      return createFuelTankRequest({
        tankCode: tankCode.trim(),
        name: name.trim(),
        locationNote: locationNote.trim() || null,
        capacityLiters: capacityLiters.trim(),
        lowStockThresholdLiters: lowStock.trim() || null,
      });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      onSuccess?.(res);
      onClose();
    },
    onError: (e) => setErr(e?.message || 'Failed to save depot tank.'),
  });

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={editing ? (isHi ? 'डिपो टैंक संपादित करें' : 'Edit Depot Tank') : isHi ? 'नया केंद्रीय डिपो टैंक' : 'Add Central Depot Tank'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <ErrorAlert message={err} />
        {!editing && (
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'टैंक कोड *' : 'Tank Code *'}
            </label>
            <input
              value={tankCode}
              onChange={(e) => setTankCode(e.target.value)}
              placeholder="e.g. DT-01"
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'टैंक नाम *' : 'Tank Name *'}
          </label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'क्षमता (लीटर) *' : 'Capacity (L) *'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={capacityLiters}
              onChange={(e) => setCapacityLiters(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'कम स्टॉक सीमा (L)' : 'Low-Stock Threshold (L)'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={lowStock}
              onChange={(e) => setLowStock(e.target.value)}
              placeholder={isHi ? 'वैकल्पिक' : 'Optional'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'स्थान विवरण (वैकल्पिक)' : 'Location Note (Optional)'}
          </label>
          <input
            value={locationNote}
            onChange={(e) => setLocationNote(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-sm font-medium">
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-5 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isHi ? 'सहेजें' : 'Save Tank'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}

export function BulkPurchaseDrawer({ open, onClose, tanks = [], suppliers = [], onSuccess }) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();
  const [tankId, setTankId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [liters, setLiters] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdempotencyKey());

  const activeTanks = tanks.filter((t) => t.isActive);

  useEffect(() => {
    if (!open) return;
    setErr('');
    setIdemKey(newIdempotencyKey());
    setTankId(activeTanks[0]?.id || '');
    setSupplierId('');
    setReceiptRef('');
    setLiters('');
    setUnitPrice('');
    setPaymentMethod('CASH');
    setNotes('');
  }, [open]);

  const mutation = useMutation({
    mutationFn: () =>
      createBulkPurchaseRequest({
        tankId,
        supplierId: supplierId || null,
        receiptRef: receiptRef.trim() || null,
        liters: liters.trim(),
        unitPrice: unitPrice.trim(),
        paymentMethod,
        notes: notes.trim() || null,
        idempotencyKey: idemKey,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      onSuccess?.(res);
      onClose();
    },
    onError: (e) => setErr(e?.message || 'Failed to record bulk purchase.'),
  });

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={isHi ? 'थोक डीजल खरीद (डिपो)' : 'Bulk Diesel Purchase (Depot)'}
      subtitle={isHi ? 'टैंक में स्टॉक और WAC स्वतः अपडेट होगा' : 'Updates depot stock & Weighted Average Cost atomically'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <ErrorAlert message={err} />
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'डिपो टैंक *' : 'Target Depot Tank *'}
          </label>
          <select
            value={tankId}
            onChange={(e) => setTankId(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          >
            <option value="">{isHi ? 'टैंक चुनें...' : 'Select tank...'}</option>
            {activeTanks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.tankCode} — {t.name} ({t.currentLiters} / {t.capacityLiters} L)
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'लीटर *' : 'Litres *'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={liters}
              onChange={(e) => setLiters(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'दर (₹/L) *' : 'Unit Price (₹/L) *'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'भुगतान विधि *' : 'Payment Method *'}
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            >
              <option value="CASH">{isHi ? 'नकद (Cash)' : 'Cash (Paid)'}</option>
              <option value="UPI">UPI (Paid)</option>
              <option value="CREDIT">{isHi ? 'उधार (Credit - Unpaid)' : 'Credit (Unpaid)'}</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'बिल / चालान संदर्भ' : 'Invoice / Slip Ref'}
            </label>
            <input
              value={receiptRef}
              onChange={(e) => setReceiptRef(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'सप्लायर' : 'Fuel Supplier'}
          </label>
          <select
            value={supplierId}
            onChange={(e) => setSupplierId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          >
            <option value="">{isHi ? 'चयन नहीं किया' : 'Not specified'}</option>
            {suppliers.filter((s) => s.isActive).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'नोट्स' : 'Notes'}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-sm font-medium">
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-5 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isHi ? 'खरीद दर्ज करें' : 'Post Bulk Purchase'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}

export function StockAdjustmentDrawer({ open, onClose, tank, suppliers = [], onSuccess }) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();
  const [movementType, setMovementType] = useState('ADJUSTMENT_OUT');
  const [liters, setLiters] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdempotencyKey());

  useEffect(() => {
    if (!open) return;
    setErr('');
    setIdemKey(newIdempotencyKey());
    setMovementType(tank && Number(tank.currentLiters) === 0 ? 'OPENING_STOCK_IN' : 'ADJUSTMENT_OUT');
    setLiters('');
    setUnitCost('');
    setSupplierId('');
    setReason('');
  }, [open, tank]);

  const mutation = useMutation({
    mutationFn: () =>
      createStockAdjustmentRequest(tank.id, {
        movementType,
        liters: liters.trim(),
        unitCost: unitCost.trim() || null,
        supplierId: movementType === 'SUPPLIER_RETURN_OUT' ? supplierId || null : null,
        reason: reason.trim(),
        idempotencyKey: idemKey,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      onSuccess?.(res);
      onClose();
    },
    onError: (e) => setErr(e?.message || 'Stock adjustment failed.'),
  });

  if (!tank) return null;

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={isHi ? `स्टॉक समायोजन — ${tank.tankCode}` : `Stock Adjustment — ${tank.tankCode}`}
      subtitle={isHi ? 'केवल ओनर अनुमति · कारण अनिवार्य' : 'Owner-only · Mandatory audit reason'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <ErrorAlert message={err} />
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'समायोजन प्रकार *' : 'Movement Type *'}
          </label>
          <select
            value={movementType}
            onChange={(e) => setMovementType(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
          >
            <option value="OPENING_STOCK_IN">{isHi ? 'प्रारंभिक स्टॉक (Opening Stock)' : 'Opening Stock (First Entry Only)'}</option>
            <option value="ADJUSTMENT_IN">{isHi ? 'स्टॉक वृद्धि (Dipstick Gain)' : 'Stock Gain (Dipstick Surplus)'}</option>
            <option value="ADJUSTMENT_OUT">{isHi ? 'कमी / रिसाव (Shortage / Spillage)' : 'Shortage / Evaporation / Spillage'}</option>
            <option value="SUPPLIER_RETURN_OUT">{isHi ? 'सप्लायर को भौतिक वापसी' : 'Physical Supplier Return'}</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'लीटर *' : 'Litres *'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={liters}
              onChange={(e) => setLiters(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
            />
          </div>
          {(movementType === 'OPENING_STOCK_IN' || movementType === 'ADJUSTMENT_IN') && (
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
                {movementType === 'OPENING_STOCK_IN'
                  ? isHi ? 'दर (₹/L) *' : 'Unit Cost (₹/L) *'
                  : isHi ? 'दर (₹/L, वैकल्पिक)' : 'Unit Cost (₹/L, opt.)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                required={movementType === 'OPENING_STOCK_IN'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none"
              />
            </div>
          )}
        </div>
        {movementType === 'SUPPLIER_RETURN_OUT' && (
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
              {isHi ? 'सप्लायर (वैकल्पिक)' : 'Supplier (Optional)'}
            </label>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
            >
              <option value="">{isHi ? 'चयन नहीं किया' : 'Not specified'}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'अनिवार्य कारण *' : 'Mandatory Reason *'}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={3}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#245943] focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-sm font-medium">
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-5 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isHi ? 'समायोजन सहेजें' : 'Post Adjustment'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}

export function MarkPaidDrawer({ open, onClose, purchase, onSuccess }) {
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const qc = useQueryClient();
  const [settledMethod, setSettledMethod] = useState('CASH');
  const [settledRef, setSettledRef] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    setSettledMethod('CASH');
    setSettledRef('');
    setNotes('');
  }, [open, purchase]);

  const mutation = useMutation({
    mutationFn: () =>
      markFuelPurchasePaidRequest(purchase.id, {
        settledMethod,
        settledRef: settledRef.trim() || null,
        notes: notes.trim() || null,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['fuel'] });
      onSuccess?.(res);
      onClose();
    },
    onError: (e) => setErr(e?.message || 'Could not settle purchase.'),
  });

  if (!purchase) return null;

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={isHi ? `उधार भुगतान — ${purchase.purchaseNo}` : `Mark Paid — ${purchase.purchaseNo}`}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <ErrorAlert message={err} />
        <div className="rounded-lg bg-[#F5F7F4] p-3 text-sm text-[#172B21]">
          {isHi ? 'कुल राशि:' : 'Amount:'} <strong>₹{purchase.totalCost}</strong> ({purchase.liters} L)
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'भुगतान माध्यम *' : 'Settlement Method *'}
          </label>
          <select
            value={settledMethod}
            onChange={(e) => setSettledMethod(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
          >
            <option value="CASH">{isHi ? 'नकद (Cash)' : 'Cash'}</option>
            <option value="UPI">UPI</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'संदर्भ / UTR (वैकल्पिक)' : 'Reference / UTR (Optional)'}
          </label>
          <input
            value={settledRef}
            onChange={(e) => setSettledRef(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-600">
            {isHi ? 'नोट्स' : 'Notes'}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button type="button" onClick={onClose} className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-sm font-medium">
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-5 text-sm font-medium text-white disabled:opacity-60"
          >
            {mutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {isHi ? 'भुगतान पक्का करें' : 'Confirm Paid'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}
