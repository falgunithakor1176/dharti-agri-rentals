import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import {
  requireAnyRole,
  requirePasswordChanged,
  requirePermission,
} from '../../middleware/authorize.js';
import {
  consumptionReportQuerySchema,
  createBulkPurchaseSchema,
  createDepotIssueSchema,
  createDirectRefuelSchema,
  createSupplierSchema,
  createTankSchema,
  dateRangeQuerySchema,
  deactivateTankSchema,
  listEligibleEquipmentQuerySchema,
  listFuelLogsQuerySchema,
  listMovementsQuerySchema,
  listPurchasesQuerySchema,
  listSuppliersQuerySchema,
  markPurchasePaidSchema,
  numericIdParamSchema,
  reverseRecordSchema,
  tankAdjustmentSchema,
  updateSupplierSchema,
  updateTankSchema,
} from './fuel.schemas.js';

export function createFuelRouter({ fuelController, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Overview & financial reconciliation (desk only; financial values restricted to OWNER/MANAGER in service)
  router.get(
    '/summary',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: dateRangeQuerySchema }),
    fuelController.getSummary
  );

  // Minimal lookup endpoints for fuel recording forms (no financial exposure)
  router.get(
    '/equipment/eligible',
    requirePermission('fuel_logs:create'),
    validate({ query: listEligibleEquipmentQuerySchema }),
    fuelController.listEligibleEquipment
  );
  router.get(
    '/tanks/options',
    requirePermission('fuel_logs:create'),
    fuelController.listTankOptions
  );

  // Suppliers (Decision D6)
  router.get(
    '/suppliers',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'OPERATOR'),
    requirePermission('fuel_logs:create'),
    validate({ query: listSuppliersQuerySchema }),
    fuelController.listSuppliers
  );
  router.post(
    '/suppliers',
    requirePermission('fuel_suppliers:manage'),
    validate({ body: createSupplierSchema }),
    fuelController.createSupplier
  );
  router.patch(
    '/suppliers/:id',
    requirePermission('fuel_suppliers:manage'),
    validate({ params: numericIdParamSchema, body: updateSupplierSchema }),
    fuelController.updateSupplier
  );
  router.patch(
    '/suppliers/:id/deactivate',
    requirePermission('fuel_suppliers:manage'),
    validate({ params: numericIdParamSchema }),
    fuelController.deactivateSupplier
  );
  router.patch(
    '/suppliers/:id/reactivate',
    requirePermission('fuel_suppliers:manage'),
    validate({ params: numericIdParamSchema }),
    fuelController.reactivateSupplier
  );

  // Optional Central Depot Tanks (Decisions D1, D2, D5)
  router.get('/tanks', requirePermission('fuel_tanks:read'), fuelController.listTanks);
  router.post(
    '/tanks',
    requirePermission('fuel_tanks:manage'),
    validate({ body: createTankSchema }),
    fuelController.createTank
  );
  router.patch(
    '/tanks/:id',
    requirePermission('fuel_tanks:manage'),
    validate({ params: numericIdParamSchema, body: updateTankSchema }),
    fuelController.updateTank
  );
  router.patch(
    '/tanks/:id/deactivate',
    requirePermission('fuel_tanks:manage'),
    validate({ params: numericIdParamSchema, body: deactivateTankSchema }),
    fuelController.deactivateTank
  );
  router.patch(
    '/tanks/:id/reactivate',
    requirePermission('fuel_tanks:manage'),
    validate({ params: numericIdParamSchema }),
    fuelController.reactivateTank
  );
  router.get(
    '/tanks/:id/movements',
    requirePermission('fuel_tanks:read'),
    validate({ params: numericIdParamSchema, query: listMovementsQuerySchema }),
    fuelController.listTankMovements
  );
  router.post(
    '/tanks/:id/adjustments',
    requirePermission('fuel_stock:adjust'),
    validate({ params: numericIdParamSchema, body: tankAdjustmentSchema }),
    fuelController.createStockAdjustment
  );

  // Bulk & Direct Purchases (Decision D7: paid/unpaid tracking)
  router.get(
    '/purchases',
    requirePermission('fuel_purchases:read'),
    validate({ query: listPurchasesQuerySchema }),
    fuelController.listPurchases
  );
  router.post(
    '/purchases',
    requirePermission('fuel_purchases:create'),
    validate({ body: createBulkPurchaseSchema }),
    fuelController.createBulkPurchase
  );
  router.post(
    '/purchases/:id/mark-paid',
    requirePermission('fuel_purchases:manage'),
    validate({ params: numericIdParamSchema, body: markPurchasePaidSchema }),
    fuelController.markPurchasePaid
  );
  router.post(
    '/purchases/:id/reverse',
    requirePermission('fuel_purchases:reverse'),
    validate({ params: numericIdParamSchema, body: reverseRecordSchema }),
    fuelController.reverseBulkPurchase
  );

  // Equipment Refueling / Issuance Logs (strictly scoped for OPERATOR)
  router.get(
    '/logs',
    requirePermission('fuel_logs:read'),
    validate({ query: listFuelLogsQuerySchema }),
    fuelController.listFuelLogs
  );
  router.get(
    '/logs/:id',
    requirePermission('fuel_logs:read'),
    validate({ params: numericIdParamSchema }),
    fuelController.getFuelLogById
  );
  router.post(
    '/logs/depot-issue',
    requirePermission('fuel_logs:create'),
    validate({ body: createDepotIssueSchema }),
    fuelController.createDepotIssue
  );
  router.post(
    '/logs/direct',
    requirePermission('fuel_logs:create'),
    validate({ body: createDirectRefuelSchema }),
    fuelController.createDirectRefuel
  );
  router.post(
    '/logs/:id/reverse',
    requirePermission('fuel_logs:reverse'),
    validate({ params: numericIdParamSchema, body: reverseRecordSchema }),
    fuelController.reverseFuelLog
  );

  // Fill-to-fill consumption & cost report (Decision D8)
  router.get(
    '/reports/consumption',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF'),
    validate({ query: consumptionReportQuerySchema }),
    fuelController.getConsumptionReport
  );

  return router;
}
