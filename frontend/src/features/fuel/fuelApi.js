import { apiRequest } from '@/lib/apiClient';

function qs(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') {
      p.set(k, String(v));
    }
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function getFuelSummaryRequest({ from, to } = {}, { signal } = {}) {
  return apiRequest(`/api/fuel/summary${qs({ from, to })}`, { signal });
}

export function listEligibleFuelEquipmentRequest({ search = '' } = {}, { signal } = {}) {
  return apiRequest(`/api/fuel/equipment/eligible${qs({ search })}`, { signal });
}

export function listFuelTankOptionsRequest({ signal } = {}) {
  return apiRequest('/api/fuel/tanks/options', { signal });
}

export function listFuelSuppliersRequest({ search = '', active = 'active', page = 1, limit = 50 } = {}, { signal } = {}) {
  const p = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (search) p.set('search', search);
  if (active) p.set('active', active);
  return apiRequest(`/api/fuel/suppliers?${p.toString()}`, { signal });
}

export function createFuelSupplierRequest(body) {
  return apiRequest('/api/fuel/suppliers', { method: 'POST', body });
}

export function updateFuelSupplierRequest(id, body) {
  return apiRequest(`/api/fuel/suppliers/${id}`, { method: 'PATCH', body });
}

export function deactivateFuelSupplierRequest(id) {
  return apiRequest(`/api/fuel/suppliers/${id}/deactivate`, { method: 'PATCH' });
}

export function reactivateFuelSupplierRequest(id) {
  return apiRequest(`/api/fuel/suppliers/${id}/reactivate`, { method: 'PATCH' });
}

export function listFuelTanksRequest({ signal } = {}) {
  return apiRequest('/api/fuel/tanks', { signal });
}

export function createFuelTankRequest(body) {
  return apiRequest('/api/fuel/tanks', { method: 'POST', body });
}

export function updateFuelTankRequest(id, body) {
  return apiRequest(`/api/fuel/tanks/${id}`, { method: 'PATCH', body });
}

export function deactivateFuelTankRequest(id, reason) {
  return apiRequest(`/api/fuel/tanks/${id}/deactivate`, { method: 'PATCH', body: { reason } });
}

export function reactivateFuelTankRequest(id) {
  return apiRequest(`/api/fuel/tanks/${id}/reactivate`, { method: 'PATCH' });
}

export function listTankMovementsRequest(tankId, { movementType = 'all', page = 1, limit = 25 } = {}, { signal } = {}) {
  const p = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (movementType && movementType !== 'all') p.set('movementType', movementType);
  return apiRequest(`/api/fuel/tanks/${tankId}/movements?${p.toString()}`, { signal });
}

export function createStockAdjustmentRequest(tankId, body) {
  return apiRequest(`/api/fuel/tanks/${tankId}/adjustments`, { method: 'POST', body });
}

export function listFuelPurchasesRequest(filters = {}, { signal } = {}) {
  return apiRequest(`/api/fuel/purchases${qs(filters)}`, { signal });
}

export function createBulkPurchaseRequest(body) {
  return apiRequest('/api/fuel/purchases', { method: 'POST', body });
}

export function markFuelPurchasePaidRequest(id, body) {
  return apiRequest(`/api/fuel/purchases/${id}/mark-paid`, { method: 'POST', body });
}

export function reverseBulkPurchaseRequest(id, reason) {
  return apiRequest(`/api/fuel/purchases/${id}/reverse`, { method: 'POST', body: { reason } });
}

export function listFuelLogsRequest(filters = {}, { signal } = {}) {
  return apiRequest(`/api/fuel/logs${qs(filters)}`, { signal });
}

export function createDepotIssueRequest(body) {
  return apiRequest('/api/fuel/logs/depot-issue', { method: 'POST', body });
}

export function createDirectRefuelRequest(body) {
  return apiRequest('/api/fuel/logs/direct', { method: 'POST', body });
}

export function reverseFuelLogRequest(id, reason) {
  return apiRequest(`/api/fuel/logs/${id}/reverse`, { method: 'POST', body: { reason } });
}

export function getConsumptionReportRequest({ from, to, equipmentId } = {}, { signal } = {}) {
  return apiRequest(`/api/fuel/reports/consumption${qs({ from, to, equipmentId })}`, { signal });
}

export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function formatInr(val) {
  if (val === undefined || val === null || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return `₹${val}`;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatLiters(val, digits = 2) {
  if (val === undefined || val === null || val === '') return '—';
  const num = Number(val);
  if (!Number.isFinite(num)) return `${val} L`;
  return `${num.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: 3 })} L`;
}
