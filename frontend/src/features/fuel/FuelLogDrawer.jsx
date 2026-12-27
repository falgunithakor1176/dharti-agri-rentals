import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Fuel, Loader2 } from 'lucide-react';
import { useAuth } from '@/features/auth/authContext';
import { useLanguage } from '@/i18n/LanguageContext';
import FormDrawer from '@/components/ui/FormDrawer';
import {
  createDepotIssueRequest,
  createDirectRefuelRequest,
  listEligibleFuelEquipmentRequest,
  listFuelSuppliersRequest,
  listFuelTankOptionsRequest,
  newIdempotencyKey,
} from './fuelApi';

/**
 * Shared drawer for Direct Pump Refueling and Depot Tank Issuance.
 * Reused in both FuelPage.jsx and JobsPage.jsx.
 * Enforces D3 (credit restricted to OWNER/MANAGER, receipt required for OPERATOR)
 * and D10 (only eligible fuel-consuming equipment shown).
 */
export default function FuelLogDrawer({
  open,
  onClose,
  defaultMode = 'direct',
  presetJob = null,
  onSuccess,
}) {
  const { hasRole } = useAuth();
  const { lang } = useLanguage();
  const isHi = lang === 'hi';
  const queryClient = useQueryClient();

  const isMgmt = hasRole('OWNER') || hasRole('MANAGER');
  const isDesk = isMgmt || hasRole('STAFF');
  const isOperatorOnly = hasRole('OPERATOR') && !isDesk;

  const [mode, setMode] = useState(defaultMode);
  const [equipmentId, setEquipmentId] = useState('');
  const [tankId, setTankId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [liters, setLiters] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [meterValue, setMeterValue] = useState('');
  const [isFullTank, setIsFullTank] = useState(false);
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [idemKey, setIdemKey] = useState(() => newIdempotencyKey());

  const equipmentQuery = useQuery({
    queryKey: ['fuel', 'eligible-equipment'],
    queryFn: ({ signal }) => listEligibleFuelEquipmentRequest({}, { signal }),
    enabled: open,
  });
  const tankOptionsQuery = useQuery({
    queryKey: ['fuel', 'tank-options'],
    queryFn: ({ signal }) => listFuelTankOptionsRequest({ signal }),
    enabled: open,
  });
  const suppliersQuery = useQuery({
    queryKey: ['fuel', 'suppliers', 'options'],
    queryFn: ({ signal }) => listFuelSuppliersRequest({ active: 'active', limit: 100 }, { signal }),
    enabled: open && mode === 'direct',
  });

  const tankOptions = tankOptionsQuery.data?.tanks || [];
  const eligibleEquipment = equipmentQuery.data?.equipment || [];
  const selectedEquipment = eligibleEquipment.find((e) => e.id === equipmentId);

  useEffect(() => {
    if (!open) return;
    setErrorMsg('');
    setIdemKey(newIdempotencyKey());
    setMode(defaultMode === 'depot' ? 'depot' : 'direct');
    setEquipmentId(presetJob?.equipmentId ? String(presetJob.equipmentId) : '');
    setTankId('');
    setSupplierId('');
    setReceiptRef('');
    setLiters('');
    setUnitPrice('');
    setPaymentMethod('CASH');
    setMeterValue('');
    setIsFullTank(false);
    setNotes('');
  }, [open, defaultMode, presetJob]);

  useEffect(() => {
    if (open && mode === 'depot' && !tankId && tankOptions.length === 1) {
      setTankId(tankOptions[0].id);
    }
  }, [open, mode, tankId, tankOptions]);

  const mutation = useMutation({
    mutationFn: () => {
      const common = {
        equipmentId,
        jobId: presetJob?.id ? String(presetJob.id) : null,
        liters: liters.trim(),
        meterValue: selectedEquipment?.tracksHours && meterValue.trim() ? meterValue.trim() : null,
        isFullTank,
        notes: notes.trim() || null,
        idempotencyKey: idemKey,
      };
      if (mode === 'depot') {
        return createDepotIssueRequest({ tankId, ...common });
      }
      return createDirectRefuelRequest({
        supplierId: supplierId || null,
        receiptRef: receiptRef.trim() || null,
        unitPrice: unitPrice.trim(),
        paymentMethod,
        ...common,
      });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['fuel'] });
      queryClient.invalidateQueries({ queryKey: ['equipment'] });
      queryClient.invalidateQueries({ queryKey: ['jobs'] });
      onSuccess?.(res);
      onClose();
    },
    onError: (err) => {
      setErrorMsg(err?.message || (isHi ? 'ईंधन रिकॉर्ड सहेजा नहीं जा सका।' : 'Could not save fuel record.'));
    },
  });

  function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg('');
    if (!equipmentId) {
      setErrorMsg(isHi ? 'कृपया ईंधन उपयोग करने वाला उपकरण चुनें।' : 'Select eligible fuel-consuming equipment.');
      return;
    }
    if (!liters.trim() || Number(liters) <= 0) {
      setErrorMsg(isHi ? 'कृपया सही लीटर मात्रा दर्ज करें।' : 'Enter a valid diesel quantity in litres.');
      return;
    }
    if (mode === 'depot' && !tankId) {
      setErrorMsg(isHi ? 'कृपया डिपो टैंक चुनें।' : 'Select a depot tank.');
      return;
    }
    if (mode === 'direct') {
      if (!unitPrice.trim() || Number(unitPrice) <= 0) {
        setErrorMsg(isHi ? 'कृपया प्रति लीटर दर दर्ज करें।' : 'Enter a valid price per litre.');
        return;
      }
      if (isOperatorOnly && !receiptRef.trim()) {
        setErrorMsg(
          isHi
            ? 'सीधी पंप रिफ्यूलिंग के लिए रसीद या स्लिप संदर्भ आवश्यक है।'
            : 'Receipt or pump slip reference is required for operator direct refueling.'
        );
        return;
      }
    }
    mutation.mutate();
  }

  return (
    <FormDrawer
      open={open}
      onClose={() => !mutation.isPending && onClose()}
      title={
        mode === 'depot'
          ? isHi
            ? 'डिपो से डीजल जारी करें'
            : 'Issue Diesel from Depot'
          : isHi
            ? 'सीधी पंप रिफ्यूलिंग'
            : 'Direct Pump Refueling'
      }
      subtitle={
        presetJob
          ? isHi
            ? `कार्य संदर्भ: ${presetJob.bookingNo || `#${presetJob.id}`}`
            : `Linked to Job #${presetJob.id}${presetJob.bookingNo ? ` · ${presetJob.bookingNo}` : ''}`
          : isHi
            ? 'केवल अधिकृत और ईंधन उपयोग करने वाले उपकरणों के लिए'
            : 'Authorized fuel-consuming equipment only'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Source Toggle */}
        <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-[#F5F7F4] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('direct');
              setErrorMsg('');
            }}
            className={`min-h-[40px] rounded-md text-sm font-medium transition-colors ${
              mode === 'direct' ? 'bg-[#245943] text-white' : 'text-[#172B21] hover:bg-white'
            }`}
          >
            {isHi ? 'सीधा पंप' : 'Direct Pump'}
          </button>
          <button
            type="button"
            disabled={tankOptions.length === 0}
            onClick={() => {
              setMode('depot');
              setErrorMsg('');
            }}
            className={`min-h-[40px] rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              mode === 'depot' ? 'bg-[#245943] text-white' : 'text-[#172B21] hover:bg-white'
            }`}
            title={
              tankOptions.length === 0
                ? isHi
                  ? 'कोई सक्रिय डिपो टैंक नहीं'
                  : 'No active depot tank enabled'
                : undefined
            }
          >
            {isHi ? 'डिपो टैंक' : 'Depot Tank'}
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {mode === 'depot' && (
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              {isHi ? 'डिपो टैंक *' : 'Depot Tank *'}
            </label>
            <select
              value={tankId}
              onChange={(e) => setTankId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
              required
            >
              <option value="">{isHi ? 'टैंक चुनें...' : 'Select depot tank...'}</option>
              {tankOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tankCode} — {t.name}
                  {t.isLowStock ? (isHi ? ' (कम स्टॉक)' : ' (Low Stock)') : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
            {isHi ? 'उपकरण *' : 'Fuel-Consuming Equipment *'}
          </label>
          <select
            value={equipmentId}
            onChange={(e) => setEquipmentId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
            required
          >
            <option value="">
              {equipmentQuery.isLoading
                ? isHi
                  ? 'लोड हो रहा है...'
                  : 'Loading equipment...'
                : isHi
                  ? 'उपकरण चुनें...'
                  : 'Select equipment...'}
            </option>
            {eligibleEquipment.map((eq) => (
              <option key={eq.id} value={eq.id}>
                {eq.assetCode} — {eq.name} ({eq.categoryName})
              </option>
            ))}
          </select>
          {eligibleEquipment.length === 0 && !equipmentQuery.isLoading && (
            <p className="mt-1 text-xs text-amber-700">
              {isOperatorOnly
                ? isHi
                  ? 'वर्तमान में कोई अधिकृत ईंधन उपकरण आपको नहीं सौंपा गया है।'
                  : 'No active fuel-consuming equipment is currently assigned to you.'
                : isHi
                  ? 'कोई सक्रिय ईंधन उपकरण उपलब्ध नहीं है।'
                  : 'No active fuel-consuming equipment available.'}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              {isHi ? 'डीजल (लीटर) *' : 'Litres *'}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={liters}
              onChange={(e) => setLiters(e.target.value)}
              placeholder="e.g. 25.000"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
              required
            />
          </div>

          {mode === 'direct' && (
            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                {isHi ? 'दर (₹/लीटर) *' : 'Unit Price (₹/L) *'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                placeholder="e.g. 94.50"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
                required
              />
            </div>
          )}
        </div>

        {mode === 'direct' && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {isHi ? 'भुगतान विधि *' : 'Payment Method *'}
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
                >
                  <option value="CASH">{isHi ? 'नकद (Cash)' : 'Cash'}</option>
                  <option value="UPI">UPI</option>
                  {isMgmt && (
                    <option value="CREDIT">{isHi ? 'उधार (Credit - Unpaid)' : 'Credit (Unpaid)'}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  {isHi
                    ? `रसीद / स्लिप संदर्भ${isOperatorOnly ? ' *' : ''}`
                    : `Receipt / Slip Ref${isOperatorOnly ? ' *' : ''}`}
                </label>
                <input
                  type="text"
                  value={receiptRef}
                  onChange={(e) => setReceiptRef(e.target.value)}
                  placeholder={isHi ? 'पंप बिल नंबर' : 'Pump bill number'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
                  required={isOperatorOnly}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
                {isHi ? 'पेट्रोल पंप सप्लायर (वैकल्पिक)' : 'Fuel Supplier (Optional)'}
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
              >
                <option value="">{isHi ? 'चयन नहीं किया' : 'Not specified'}</option>
                {(suppliersQuery.data?.suppliers || []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {selectedEquipment?.tracksHours && (
          <div className="rounded-lg border border-slate-200 bg-[#F5F7F4] p-3">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              {isHi
                ? `घंटा मीटर रीडिंग (वर्तमान: ${selectedEquipment.currentHours} hrs)`
                : `Hour Meter Reading (Current: ${selectedEquipment.currentHours} hrs)`}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={meterValue}
              onChange={(e) => setMeterValue(e.target.value)}
              placeholder={isHi ? 'वैकल्पिक (खपत गणना हेतु)' : 'Optional (for fill-to-fill L/hr)'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
            />
            <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-sm text-[#172B21]">
              <input
                type="checkbox"
                checked={isFullTank}
                onChange={(e) => setIsFullTank(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#245943] focus:ring-[#245943]"
              />
              <span>
                {isHi
                  ? 'टैंक पूरा भरा गया (फुल-टैंक खपत एंकर)'
                  : 'Filled to full tank (used for exact fill-to-fill consumption)'}
              </span>
            </label>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">
            {isHi ? 'नोट्स (वैकल्पिक)' : 'Notes (Optional)'}
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#245943] focus:outline-none focus:ring-2 focus:ring-[#245943]/20"
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-[#172B21] hover:bg-slate-50"
          >
            {isHi ? 'रद्द करें' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#245943] px-5 text-sm font-medium text-white hover:bg-[#1d4836] disabled:opacity-60"
          >
            {mutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fuel className="h-4 w-4" />}
            {isHi ? 'डीजल दर्ज करें' : 'Save Fuel Entry'}
          </button>
        </div>
      </form>
    </FormDrawer>
  );
}
