import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import {
  assignTicketSchema,
  cancelTicketSchema,
  consumePartSchema,
  createSparePartSchema,
  createTicketSchema,
  idParamSchema,
  listTicketsQuerySchema,
  sparePartMovementSchema,
  updateProgressSchema,
  verifyCloseTicketSchema,
} from './maintenance.schemas.js';

export function createMaintenanceRouter({ maintenanceService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/mechanics', requireAnyRole('OWNER', 'MANAGER'), async (_req, res) => {
    res.status(200).json({ mechanics: await maintenanceService.listMechanics() });
  });

  router.get('/alerts', requirePermission('maintenance:read'), async (_req, res) => {
    res.status(200).json({ alerts: await maintenanceService.listPreventiveAlerts() });
  });

  // Spare parts MUST come before /tickets/:id
  router.get('/parts', requirePermission('spare_parts:read'), async (req, res) => {
    res.status(200).json({ parts: await maintenanceService.listSpareParts(req.auth) });
  });
  router.post('/parts', requirePermission('spare_parts:restock'), validate({ body: createSparePartSchema }), async (req, res) => {
    res.status(201).json({ part: await maintenanceService.createSparePart(req.validatedBody, req.auth) });
  });
  router.get('/parts/:id/movements', requirePermission('spare_parts:read'), validate({ params: idParamSchema }), async (req, res) => {
    res.status(200).json({ movements: await maintenanceService.listPartMovements(req.validatedParams.id, req.auth) });
  });
  router.post('/parts/:id/movements', requirePermission('spare_parts:restock'), validate({ params: idParamSchema, body: sparePartMovementSchema }), async (req, res) => {
    const result = await maintenanceService.recordPartMovement(req.validatedParams.id, req.validatedBody, req.auth);
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });

  // Maintenance tickets
  router.get('/tickets', requirePermission('maintenance:read'), validate({ query: listTicketsQuerySchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.listTickets(req.validatedQuery, req.auth));
  });
  router.get('/tickets/:id', requirePermission('maintenance:read'), validate({ params: idParamSchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.getTicketById(req.validatedParams.id, req.auth));
  });
  router.post('/tickets', requirePermission('breakdowns:report'), validate({ body: createTicketSchema }), async (req, res) => {
    res.status(201).json(await maintenanceService.createTicket(req.validatedBody, req.auth));
  });
  router.post('/tickets/:id/assign', requireAnyRole('OWNER', 'MANAGER'), validate({ params: idParamSchema, body: assignTicketSchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.assignMechanic(req.validatedParams.id, req.validatedBody, req.auth));
  });
  router.post('/tickets/:id/start', requirePermission('maintenance:manage'), validate({ params: idParamSchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.startWork(req.validatedParams.id, req.auth));
  });
  router.post('/tickets/:id/ready', requirePermission('maintenance:manage'), validate({ params: idParamSchema, body: updateProgressSchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.markReadyForVerification(req.validatedParams.id, req.validatedBody, req.auth));
  });
  router.post('/tickets/:id/verify-close', requireAnyRole('OWNER', 'MANAGER'), validate({ params: idParamSchema, body: verifyCloseTicketSchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.verifyAndClose(req.validatedParams.id, req.validatedBody, req.auth));
  });
  router.post('/tickets/:id/cancel', requireAnyRole('OWNER', 'MANAGER'), validate({ params: idParamSchema, body: cancelTicketSchema }), async (req, res) => {
    res.status(200).json(await maintenanceService.cancelTicket(req.validatedParams.id, req.validatedBody, req.auth));
  });
  router.post('/tickets/:id/parts', requirePermission('spare_parts:consume'), validate({ params: idParamSchema, body: consumePartSchema }), async (req, res) => {
    const result = await maintenanceService.consumePartOnTicket(req.validatedParams.id, req.validatedBody, req.auth);
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });

  return router;
}
