import { apiRequest } from '@/lib/apiClient';

export function getFarmerDashboardRequest({ signal } = {}) {
  return apiRequest('/api/farmer-portal/dashboard', { signal });
}

export function getFarmerFieldHistoryRequest(fieldId, { signal } = {}) {
  return apiRequest(`/api/farmer-portal/fields/${fieldId}/history`, { signal });
}

export function getFarmerSupportRequest({ signal } = {}) {
  return apiRequest('/api/farmer-portal/support', { signal });
}

export function createFarmerSupportRequest(body) {
  return apiRequest('/api/farmer-portal/support', { method: 'POST', body });
}

export function listNotificationsRequest({ unreadOnly = false } = {}, { signal } = {}) {
  const qs = unreadOnly ? '?unreadOnly=true' : '';
  return apiRequest(`/api/notifications${qs}`, { signal });
}

export function markNotificationReadRequest(id) {
  return apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
}

export function markAllNotificationsReadRequest() {
  return apiRequest('/api/notifications/read-all', { method: 'POST' });
}

export function updateUserPreferencesRequest(preferredLanguage) {
  return apiRequest('/api/auth/me/preferences', {
    method: 'PATCH',
    body: { preferredLanguage },
  });
}

export function changePasswordRequest(body) {
  return apiRequest('/api/auth/change-password', {
    method: 'POST',
    body,
  });
}
