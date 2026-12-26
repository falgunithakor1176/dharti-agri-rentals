import { apiRequest } from '@/lib/apiClient';

// --- Villages ---
export function listVillagesRequest(
  { search = '', status = 'all', factorStatus = 'all', gpsStatus = 'all', sort = 'name_asc', page = 1, limit = 10 } = {},
  { signal } = {}
) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  if (status && status !== 'all') p.set('status', status);
  if (factorStatus && factorStatus !== 'all') p.set('factorStatus', factorStatus);
  if (gpsStatus && gpsStatus !== 'all') p.set('gpsStatus', gpsStatus);
  if (sort) p.set('sort', sort);
  p.set('page', String(page));
  p.set('limit', String(limit));
  return apiRequest(`/api/villages?${p.toString()}`, { signal });
}

export function getVillageMapSummaryRequest({ status = 'active', configuredOnly = false } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (status) p.set('status', status);
  if (configuredOnly) p.set('configuredOnly', 'true');
  return apiRequest(`/api/villages/map-summary?${p.toString()}`, { signal });
}

export function createVillageRequest(body) {
  return apiRequest('/api/villages', { method: 'POST', body });
}

export function updateVillageRequest(id, body) {
  return apiRequest(`/api/villages/${id}`, { method: 'PATCH', body });
}

export function deactivateVillageRequest(id, reason) {
  return apiRequest(`/api/villages/${id}/deactivate`, {
    method: 'PATCH',
    body: reason ? { reason } : {},
  });
}

export function reactivateVillageRequest(id) {
  return apiRequest(`/api/villages/${id}/reactivate`, { method: 'PATCH' });
}

// --- Farmers ---
export function listFarmersRequest(
  { search = '', villageId = '', status = 'all', linkStatus = 'all', sort = 'name_asc', page = 1, limit = 10 } = {},
  { signal } = {}
) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  if (villageId) p.set('villageId', villageId);
  if (status && status !== 'all') p.set('status', status);
  if (linkStatus && linkStatus !== 'all') p.set('linkStatus', linkStatus);
  if (sort) p.set('sort', sort);
  p.set('page', String(page));
  p.set('limit', String(limit));
  return apiRequest(`/api/farmers?${p.toString()}`, { signal });
}

export function getFarmerRequest(id, { signal } = {}) {
  return apiRequest(`/api/farmers/${id}`, { signal });
}

export function listUnlinkedUsersRequest({ search = '', page = 1, limit = 10 } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  p.set('page', String(page));
  p.set('limit', String(limit));
  return apiRequest(`/api/farmers/unlinked-users?${p.toString()}`, { signal });
}

export function duplicateCheckRequest(body) {
  return apiRequest('/api/farmers/duplicate-check', { method: 'POST', body });
}

export function createFarmerRequest(body) {
  return apiRequest('/api/farmers', { method: 'POST', body });
}

export function createFarmerFromUserRequest(body) {
  return apiRequest('/api/farmers/from-user', { method: 'POST', body });
}

export function updateFarmerRequest(id, body) {
  return apiRequest(`/api/farmers/${id}`, { method: 'PATCH', body });
}

export function deactivateFarmerRequest(id, reason) {
  return apiRequest(`/api/farmers/${id}/deactivate`, {
    method: 'PATCH',
    body: reason ? { reason } : {},
  });
}

export function reactivateFarmerRequest(id) {
  return apiRequest(`/api/farmers/${id}/reactivate`, { method: 'PATCH' });
}

export function linkFarmerUserRequest(farmerId, body) {
  return apiRequest(`/api/farmers/${farmerId}/link-user`, { method: 'POST', body });
}

export function unlinkFarmerUserRequest(farmerId, reason) {
  return apiRequest(`/api/farmers/${farmerId}/link-user`, {
    method: 'DELETE',
    body: { reason },
  });
}

// --- Farmer Self-Service ---
export function getMyFarmerProfileRequest({ signal } = {}) {
  return apiRequest('/api/farmers/me', { signal });
}

export function getMyFarmerFieldsRequest({ status = 'active' } = {}, { signal } = {}) {
  return apiRequest(`/api/farmers/me/fields?status=${encodeURIComponent(status)}`, { signal });
}

// --- Fields ---
export function listFieldsByFarmerRequest(farmerId, { status = 'all' } = {}, { signal } = {}) {
  return apiRequest(`/api/farmers/${farmerId}/fields?status=${encodeURIComponent(status)}`, { signal });
}

export function createFieldRequest(farmerId, body) {
  return apiRequest(`/api/farmers/${farmerId}/fields`, { method: 'POST', body });
}

export function updateFieldRequest(fieldId, body) {
  return apiRequest(`/api/fields/${fieldId}`, { method: 'PATCH', body });
}

export function deactivateFieldRequest(fieldId, reason) {
  return apiRequest(`/api/fields/${fieldId}/deactivate`, {
    method: 'PATCH',
    body: reason ? { reason } : {},
  });
}

export function reactivateFieldRequest(fieldId) {
  return apiRequest(`/api/fields/${fieldId}/reactivate`, { method: 'PATCH' });
}

export function getFieldMapPinsRequest({ villageId = '', limit = 2000 } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (villageId) p.set('villageId', villageId);
  p.set('limit', String(limit));
  return apiRequest(`/api/fields/map-pins?${p.toString()}`, { signal });
}
