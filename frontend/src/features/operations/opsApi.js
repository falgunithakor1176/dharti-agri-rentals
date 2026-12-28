import { apiRequest } from '@/lib/apiClient';

// --- Bookings & Scheduling ---
export function listBookingsRequest({ search = '', status = 'all', serviceId = '', page = 1, limit = 25 } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (search) p.set('search', search);
  if (status !== 'all') p.set('status', status);
  if (serviceId) p.set('serviceId', serviceId);
  p.set('page', String(page));
  p.set('limit', String(limit));
  return apiRequest(`/api/bookings?${p.toString()}`, { signal });
}

export function getMyBookingsRequest({ signal } = {}) {
  return apiRequest('/api/bookings/my', { signal });
}

export function getOperatorAssignmentsRequest({ signal } = {}) {
  return apiRequest('/api/bookings/operator-assignments', { signal });
}

export function getAvailabilityRequest({ serviceId, startAt, endAt, travelBufferMins = 30, excludeSlotId = null }, { signal } = {}) {
  const p = new URLSearchParams({
    serviceId: String(serviceId),
    startAt,
    endAt,
    travelBufferMins: String(travelBufferMins),
  });
  if (excludeSlotId) p.set('excludeSlotId', String(excludeSlotId));
  return apiRequest(`/api/bookings/availability?${p.toString()}`, { signal });
}

export function createBookingRequest(body) {
  return apiRequest('/api/bookings', { method: 'POST', body });
}

export function scheduleBookingRequest(id, body) {
  return apiRequest(`/api/bookings/${id}/schedule`, { method: 'POST', body });
}

export function rescheduleBookingRequest(id, body) {
  return apiRequest(`/api/bookings/${id}/reschedule`, { method: 'POST', body });
}

export function overrideBookingPriorityRequest(id, body) {
  return apiRequest(`/api/bookings/${id}/priority-override`, { method: 'PATCH', body });
}

export function cancelBookingRequest(id, reason) {
  return apiRequest(`/api/bookings/${id}/cancel`, { method: 'POST', body: { reason } });
}

export function requestCancelBookingRequest(id, reason) {
  return apiRequest(`/api/bookings/${id}/cancel-request`, { method: 'POST', body: { reason } });
}

export function approveCancelBookingRequest(id, reason) {
  return apiRequest(`/api/bookings/${id}/cancel-approve`, { method: 'POST', body: { reason } });
}

export function rejectCancelBookingRequest(id, note) {
  return apiRequest(`/api/bookings/${id}/cancel-reject`, { method: 'POST', body: { note } });
}

// --- Field Jobs ---
export function listJobsRequest({ status = 'all' } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (status !== 'all') p.set('status', status);
  return apiRequest(`/api/jobs?${p.toString()}`, { signal });
}

export function getMyJobsRequest({ status = 'all' } = {}, { signal } = {}) {
  const p = new URLSearchParams();
  if (status !== 'all') p.set('status', status);
  return apiRequest(`/api/jobs/my?${p.toString()}`, { signal });
}

export function startJobRequest(body) {
  return apiRequest('/api/jobs/start', { method: 'POST', body });
}

export function assistedStartJobRequest(body) {
  return apiRequest('/api/jobs/assisted-start', { method: 'POST', body });
}

export function completeJobRequest(jobId, body) {
  return apiRequest(`/api/jobs/${jobId}/complete`, { method: 'POST', body });
}

export function assistedCompleteJobRequest(jobId, body) {
  return apiRequest(`/api/jobs/${jobId}/assisted-complete`, { method: 'POST', body });
}

export function farmerConfirmJobRequest(jobId, body = {}) {
  return apiRequest(`/api/jobs/${jobId}/farmer-confirm`, { method: 'POST', body });
}

export function farmerDisputeJobRequest(jobId, reason) {
  return apiRequest(`/api/jobs/${jobId}/farmer-dispute`, { method: 'POST', body: { reason } });
}

export function assistedConfirmJobRequest(jobId, body) {
  return apiRequest(`/api/jobs/${jobId}/assisted-confirm`, { method: 'POST', body });
}

export function reviewAdjustJobRequest(jobId, body) {
  return apiRequest(`/api/jobs/${jobId}/review-adjust`, { method: 'PATCH', body });
}

// --- Billing & Payments ---
export function listInvoicesRequest({ signal } = {}) {
  return apiRequest('/api/billing/invoices', { signal });
}

export function getInvoiceRequest(id, { signal } = {}) {
  return apiRequest(`/api/billing/invoices/${id}`, { signal });
}

export function createInvoiceFromJobRequest(jobId, body = { autoIssue: true }) {
  return apiRequest(`/api/billing/invoices/from-job/${jobId}`, { method: 'POST', body });
}

export function listPaymentsRequest({ signal } = {}) {
  return apiRequest('/api/billing/payments', { signal });
}

export function getPaymentRequest(id, { signal } = {}) {
  return apiRequest(`/api/billing/payments/${id}`, { signal });
}

export function recordPaymentRequest(body) {
  return apiRequest('/api/billing/payments', { method: 'POST', body });
}
