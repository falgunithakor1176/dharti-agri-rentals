import { apiRequest } from '@/lib/apiClient';

// Equipment & Categories
export function listEquipmentCategoriesRequest({ signal } = {}) {
  return apiRequest('/api/equipment/categories', { signal });
}

export function listEquipmentRequest(
  { search = '', categoryId = '', kind = 'all', status = 'all', active = 'active', page = 1, limit = 25 } = {},
  { signal } = {}
) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  if (categoryId) p.set('categoryId', categoryId);
  if (kind !== 'all') p.set('kind', kind);
  if (status !== 'all') p.set('status', status);
  if (active !== 'all') p.set('active', active);
  p.set('page', String(page));
  p.set('limit', String(limit));
  return apiRequest(`/api/equipment?${p.toString()}`, { signal });
}

export function createEquipmentRequest(body) {
  return apiRequest('/api/equipment', { method: 'POST', body });
}

export function updateEquipmentRequest(id, body) {
  return apiRequest(`/api/equipment/${id}`, { method: 'PATCH', body });
}

export function deactivateEquipmentRequest(id, reason) {
  return apiRequest(`/api/equipment/${id}/deactivate`, {
    method: 'PATCH',
    body: reason ? { reason } : {},
  });
}

export function reactivateEquipmentRequest(id) {
  return apiRequest(`/api/equipment/${id}/reactivate`, { method: 'PATCH' });
}

export function restoreEquipmentRequest(id, reason) {
  return apiRequest(`/api/equipment/${id}/restore`, {
    method: 'PATCH',
    body: { reason },
  });
}

// Services & Versioned Rates
export function listServicesRequest({ signal } = {}) {
  return apiRequest('/api/services', { signal });
}

export function listServiceRatesRequest(serviceId, { signal } = {}) {
  return apiRequest(`/api/services/${serviceId}/rates`, { signal });
}

export function addServiceRateRequest(serviceId, body) {
  return apiRequest(`/api/services/${serviceId}/rates`, { method: 'POST', body });
}

// Operators, Skills, Wages & Availability
export function listOperatorsRequest({ search = '', status = 'all', categoryId = '' } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  if (status !== 'all') p.set('status', status);
  if (categoryId) p.set('categoryId', categoryId);
  return apiRequest(`/api/operators?${p.toString()}`, { signal });
}

export function createOperatorRequest(body) {
  return apiRequest('/api/operators', { method: 'POST', body });
}

export function updateOperatorRequest(id, body) {
  return apiRequest(`/api/operators/${id}`, { method: 'PATCH', body });
}

export function addOperatorWageRequest(operatorId, body) {
  return apiRequest(`/api/operators/${operatorId}/wage-rates`, { method: 'POST', body });
}

export function addOperatorLeaveRequest(operatorId, body) {
  return apiRequest(`/api/operators/${operatorId}/unavailability`, { method: 'POST', body });
}

export function cancelOperatorLeaveRequest(operatorId, unavailId) {
  return apiRequest(`/api/operators/${operatorId}/unavailability/${unavailId}`, { method: 'DELETE' });
}

export function listUnlinkedOperatorUsersRequest({ search = '', page = 1, limit = 10 } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  p.set('page', String(page));
  p.set('limit', String(limit));
  return apiRequest(`/api/operators/unlinked-users?${p.toString()}`, { signal });
}

export function createOperatorFromUserRequest(body) {
  return apiRequest('/api/operators/from-user', { method: 'POST', body });
}

export function linkOperatorUserRequest(operatorId, body) {
  return apiRequest(`/api/operators/${operatorId}/link-user`, { method: 'POST', body });
}

export function unlinkOperatorUserRequest(operatorId, reason) {
  return apiRequest(`/api/operators/${operatorId}/link-user`, {
    method: 'DELETE',
    body: { reason },
  });
}
