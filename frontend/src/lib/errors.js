export class ApiError extends Error {
  constructor({ status, code, message, details = null, requestId = null }) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'REQUEST_FAILED';
    this.details = details;
    this.requestId = requestId;
  }
}

export function normalizeApiError(response, payload) {
  const errObj = payload?.error || {};
  return new ApiError({
    status: response?.status || 0,
    code: errObj.code || (response?.status === 401 ? 'UNAUTHORIZED' : 'REQUEST_FAILED'),
    message:
      errObj.message ||
      (response?.status === 0
        ? 'Unable to reach the server. Check your connection and try again.'
        : 'Something went wrong. Please try again.'),
    details: errObj.details || null,
    requestId: payload?.requestId || null,
  });
}

