import { ZodError } from 'zod';
import { BadRequestError } from '../utils/errors.js';

export function validate({ body, params, query } = {}) {
  return (req, _res, next) => {
    try {
      if (body) {
        req.validatedBody = body.parse(req.body ?? {});
      }
      if (params) {
        req.validatedParams = params.parse(req.params ?? {});
      }
      if (query) {
        req.validatedQuery = query.parse(req.query ?? {});
      }
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        const details = err.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }));
        next(new BadRequestError('Validation failed', details, 'VALIDATION_ERROR'));
        return;
      }
      next(err);
    }
  };
}
