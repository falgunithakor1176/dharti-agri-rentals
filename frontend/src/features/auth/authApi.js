import { apiRequest, refreshSessionSingleFlight } from '@/lib/apiClient';

export function registerFarmerRequest(data) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: data,
  });
}

export function loginRequest({ phone, password, deviceLabel }) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: { phone, password, deviceLabel },
  });
}

export function getDemoAccountsRequest() {
  return apiRequest('/api/auth/demo-accounts');
}

export function demoLoginRequest({ roleCode, deviceLabel }) {
  return apiRequest('/api/auth/demo-login', {
    method: 'POST',
    body: { roleCode, deviceLabel },
  });
}

export function changePasswordRequest(data) {
  return apiRequest('/api/auth/change-password', {
    method: 'POST',
    body: data,
  });
}

export function refreshRequest() {
  return refreshSessionSingleFlight();
}

export function logoutRequest() {
  return apiRequest('/api/auth/logout', { method: 'POST' });
}

export function meRequest() {
  return apiRequest('/api/auth/me');
}

export function listUsersRequest(
  { tab = 'internal', search = '', role = '', status = 'all', page = 1, limit = 10 } = {},
  { signal } = {}
) {
  const params = new URLSearchParams();
  params.set('tab', tab);
  if (search) params.set('search', search);
  if (role) params.set('role', role);
  if (status && status !== 'all') params.set('status', status);
  params.set('page', String(page));
  params.set('limit', String(limit));
  return apiRequest(`/api/users?${params.toString()}`, { signal });
}

export function listRolesRequest() {
  return apiRequest('/api/users/roles');
}

export function createUserRequest(data) {
  return apiRequest('/api/users', { method: 'POST', body: data });
}

export function resetUserPasswordRequest(userId) {
  return apiRequest(`/api/users/${userId}/reset-password`, { method: 'POST' });
}

export function verifyFarmerRequest(userId) {
  return apiRequest(`/api/users/${userId}/verify`, { method: 'PATCH' });
}

export function deactivateUserRequest(userId) {
  return apiRequest(`/api/users/${userId}/deactivate`, { method: 'PATCH' });
}

export function reactivateUserRequest(userId) {
  return apiRequest(`/api/users/${userId}/reactivate`, { method: 'PATCH' });
}
