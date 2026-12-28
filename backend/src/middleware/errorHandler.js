import { AppError, NotFoundError } from '../utils/errors.js';

export function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, req, res, _next) {
  // Handle PostgreSQL constraint errors safely without leaking raw SQL
  if (err?.code === '23505') {
    res.status(409).json({
      error: {
        code: 'DUPLICATE_RESOURCE',
        message: 'A record with this unique value already exists.',
      },
      requestId: req.id,
    });
    return;
  }

  if (err?.code === '23503') {
    res.status(409).json({
      error: {
        code: 'FOREIGN_KEY_VIOLATION',
        message: 'Referenced record does not exist or is still in use by related records.',
      },
      requestId: req.id,
    });
    return;
  }

  if (err?.code === '22P02') {
    res.status(400).json({
      error: {
        code: 'INVALID_INPUT',
        message: 'Invalid identifier or value format.',
      },
      requestId: req.id,
    });
    return;
  }

  if (err?.code === '55000') {
    res.status(409).json({
      error: {
        code: 'IMMUTABLE_RECORD',
        message: err.message || 'This record cannot be modified because dependent records reference it.',
      },
      requestId: req.id,
    });
    return;
  }

  if (err instanceof AppError) {
    const body = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      requestId: req.id,
    };
    res.status(err.statusCode).json(body);
    return;
  }

  if (req.log) {
    req.log.error({ err }, 'Unhandled request error');
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
    },
    requestId: req.id,
  });
}
