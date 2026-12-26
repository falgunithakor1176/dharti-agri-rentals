import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  availabilityQuerySchema,
  bookingIdParamSchema,
  cancelBookingSchema,
  createBookingSchema,
  listBookingsQuerySchema,
  priorityOverrideSchema,
  scheduleBookingSchema,
} from './bookings.schemas.js';

export function createBookingsRouter({ bookingsService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Static routes before /:id
  router.get('/my', requireAnyRole('FARMER'), async (req, res) => {
    res.status(200).json(await bookingsService.getMyBookings(req.auth.userId));
  });

  router.get('/operator-assignments', requireAnyRole('OPERATOR'), async (req, res) => {
    res.status(200).json(await bookingsService.getOperatorAssignments(req.auth.userId));
  });

  router.get(
    '/availability',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: availabilityQuerySchema }),
    async (req, res) => {
      res.status(200).json(await bookingsService.getAvailableResources(req.validatedQuery));
    }
  );

  router.get(
    '/',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: listBookingsQuerySchema }),
    async (req, res) => {
      res.status(200).json(await bookingsService.listBookings(req.validatedQuery));
    }
  );

  router.post(
    '/',
    requirePermission('bookings:create'),
    validate({ body: createBookingSchema }),
    async (req, res) => {
      res.status(201).json({ booking: await bookingsService.createBooking(req.validatedBody, req.auth) });
    }
  );

  router.get(
    '/:id',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ params: bookingIdParamSchema }),
    async (req, res) => {
      res.status(200).json({ booking: await bookingsService.getById(req.validatedParams.id) });
    }
  );

  router.post(
    '/:id/schedule',
    requirePermission('schedule:manage'),
    validate({ params: bookingIdParamSchema, body: scheduleBookingSchema }),
    async (req, res) => {
      res.status(200).json({
        booking: await bookingsService.scheduleBooking(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  router.post(
    '/:id/reschedule',
    requirePermission('schedule:manage'),
    validate({ params: bookingIdParamSchema, body: scheduleBookingSchema }),
    async (req, res) => {
      res.status(200).json({
        booking: await bookingsService.rescheduleBooking(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  router.patch(
    '/:id/priority-override',
    requirePermission('queue:override'),
    validate({ params: bookingIdParamSchema, body: priorityOverrideSchema }),
    async (req, res) => {
      res.status(200).json({
        booking: await bookingsService.overridePriority(req.validatedParams.id, req.validatedBody, req.auth.userId),
      });
    }
  );

  router.post(
    '/:id/cancel',
    requirePermission('bookings:update'),
    validate({ params: bookingIdParamSchema, body: cancelBookingSchema }),
    async (req, res) => {
      res.status(200).json({
        booking: await bookingsService.cancelBooking(req.validatedParams.id, req.validatedBody.reason, req.auth.userId),
      });
    }
  );

  return router;
}
