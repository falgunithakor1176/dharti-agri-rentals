import { withTransaction } from '../../db/pool.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import {
  computeExactMultiply,
  computeRequestHash,
  fetchAllTanks,
  fetchConsumptionReport,
  fetchEligibleEquipment,
  fetchFuelLogById,
  fetchFuelLogs,
  fetchFuelReconciliationSummary,
  fetchPurchases,
  fetchStockMovements,
  fetchSuppliers,
  fetchTankById,
  generateFuelLogNo,
  generateFuelPurchaseNo,
} from './fuel.repository.js';

function isDeskRole(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
}

function isManagementRole(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER'].includes(r));
}

function isOperatorOnly(roles = []) {
  return roles.includes('OPERATOR') && !isDeskRole(roles);
}

function toSupplierDto(r) {
  return {
    id: String(r.id),
    name: r.name,
    phone: r.phone || null,
    address: r.address || null,
    notes: r.notes || null,
    isActive: Boolean(r.is_active),
    deactivatedAt: r.deactivated_at || null,
    purchaseCount: r.purchase_count !== undefined ? Number(r.purchase_count) : undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toTankDto(r) {
  return {
    id: String(r.tank_id ?? r.id),
    tankCode: r.tank_code,
    name: r.name,
    locationNote: r.location_note || null,
    capacityLiters: String(r.capacity_liters),
    currentLiters: String(r.current_liters),
    inventoryValue: String(r.inventory_value),
    avgUnitCost: String(r.avg_unit_cost),
    lowStockThresholdLiters:
      r.low_stock_threshold_liters !== null && r.low_stock_threshold_liters !== undefined
        ? String(r.low_stock_threshold_liters)
        : null,
    isLowStock: Boolean(r.is_low_stock),
    isActive: Boolean(r.is_active),
    deactivatedAt: r.deactivated_at || null,
    deactivatedReason: r.deactivated_reason || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toPurchaseDto(r) {
  return {
    id: String(r.id),
    purchaseNo: r.purchase_no,
    purchaseType: r.purchase_type,
    tankId: r.tank_id ? String(r.tank_id) : null,
    tankCode: r.tank_code || null,
    tankName: r.tank_name || null,
    supplierId: r.supplier_id ? String(r.supplier_id) : null,
    supplierName: r.supplier_name || null,
    receiptRef: r.receipt_ref || null,
    liters: String(r.liters),
    unitPrice: String(r.unit_price),
    totalCost: String(r.total_cost),
    paymentMethod: r.payment_method,
    paymentStatus: r.payment_status,
    settledMethod: r.settled_method || null,
    settledRef: r.settled_ref || null,
    paidAt: r.paid_at || null,
    purchasedAt: r.purchased_at,
    status: r.status,
    reversalReason: r.reversal_reason || null,
    reversedByName: r.reversed_by_name || null,
    reversedAt: r.reversed_at || null,
    notes: r.notes || null,
    recordedByName: r.recorded_by_name || null,
    linkedFuelLogId: r.linked_fuel_log_id ? String(r.linked_fuel_log_id) : null,
    linkedFuelLogNo: r.linked_fuel_log_no || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toFuelLogDto(r, { stripFinancials = false } = {}) {
  const base = {
    id: String(r.id),
    fuelLogNo: r.fuel_log_no,
    sourceType: r.source_type,
    tankId: r.tank_id ? String(r.tank_id) : null,
    tankCode: r.tank_code || null,
    tankName: r.tank_name || null,
    purchaseId: r.purchase_id ? String(r.purchase_id) : null,
    purchaseNo: r.purchase_no || null,
    receiptRef: r.receipt_ref || null,
    supplierName: r.supplier_name || null,
    equipmentId: String(r.equipment_id),
    equipmentAssetCode: r.equipment_asset_code,
    equipmentName: r.equipment_name,
    equipmentCategoryName: r.equipment_category_name,
    equipmentTracksHours: Boolean(r.equipment_tracks_hours),
    operatorId: r.operator_id ? String(r.operator_id) : null,
    operatorName: r.operator_name || null,
    jobId: r.job_id ? String(r.job_id) : null,
    bookingId: r.job_booking_id ? String(r.job_booking_id) : null,
    bookingNo: r.booking_no || null,
    farmerName: stripFinancials ? null : r.farmer_name || null,
    meterReadingId: r.meter_reading_id ? String(r.meter_reading_id) : null,
    meterValue: r.meter_value !== null && r.meter_value !== undefined ? String(r.meter_value) : null,
    liters: String(r.liters),
    isFullTank: Boolean(r.is_full_tank),
    fueledAt: r.fueled_at,
    status: r.status,
    reversalReason: r.reversal_reason || null,
    reversedByName: r.reversed_by_name || null,
    reversedAt: r.reversed_at || null,
    notes: r.notes || null,
    recordedByName: r.recorded_by_name || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

  if (!stripFinancials) {
    base.unitCostSnapshot = String(r.unit_cost_snapshot);
    base.totalCostSnapshot = String(r.total_cost_snapshot);
    base.paymentMethod = r.payment_method || null;
    base.paymentStatus = r.payment_status || null;
  }

  return base;
}

function toMovementDto(r) {
  return {
    id: String(r.id),
    tankId: String(r.tank_id),
    movementType: r.movement_type,
    litersDelta: String(r.liters_delta),
    valueDelta: String(r.value_delta),
    balanceAfter: String(r.balance_after),
    valueBalanceAfter: String(r.value_balance_after),
    unitCost: String(r.unit_cost),
    purchaseId: r.purchase_id ? String(r.purchase_id) : null,
    purchaseNo: r.purchase_no || null,
    fuelLogId: r.fuel_log_id ? String(r.fuel_log_id) : null,
    fuelLogNo: r.fuel_log_no || null,
    reversesMovementId: r.reverses_movement_id ? String(r.reverses_movement_id) : null,
    reason: r.reason || null,
    createdByName: r.created_by_name || null,
    createdAt: r.created_at,
  };
}

/**
 * Resolves the active, eligible operator profile linked to `userId`.
 * Uses `FOR SHARE` inside transactions to serialize safely against unlinking.
 */
async function resolveActiveOperator(clientOrDb, userId, { lock = false } = {}) {
  const { rows } = await clientOrDb.query(
    `SELECT o.id, o.user_id, o.full_name, o.is_active, o.employment_status
       FROM operators o
      WHERE o.user_id = $1
      ${lock ? 'FOR SHARE' : ''}`,
    [userId]
  );
  if (rows.length === 0) {
    throw new ForbiddenError(
      'Your login account is not linked to an operator profile.',
      'OPERATOR_NOT_LINKED'
    );
  }
  const op = rows[0];
  if (!op.is_active || op.employment_status === 'INACTIVE') {
    throw new ForbiddenError(
      'Your operator profile is inactive or ineligible for fuel operations.',
      'OPERATOR_INELIGIBLE'
    );
  }
  return op;
}

/**
 * Validates equipment eligibility (active, not retired, consumes_fuel = true) and
 * locks `equipment` row FOR UPDATE when meter readings or assignments need serialization.
 */
async function lockAndValidateFuelEquipment(client, equipmentId) {
  const { rows } = await client.query(
    `SELECT e.*, ec.name AS category_name, ec.kind AS category_kind
       FROM equipment e
       JOIN equipment_categories ec ON ec.id = e.category_id
      WHERE e.id = $1
      FOR UPDATE OF e`,
    [equipmentId]
  );
  if (rows.length === 0) {
    throw new NotFoundError('Equipment unit not found.', 'EQUIPMENT_NOT_FOUND');
  }
  const eq = rows[0];
  if (!eq.is_active || eq.status === 'RETIRED') {
    throw new ConflictError(
      `Cannot record fuel for inactive or retired equipment (${eq.asset_code}).`,
      'FUEL_EQUIPMENT_INELIGIBLE'
    );
  }
  if (!eq.consumes_fuel) {
    throw new BadRequestError(
      `${eq.asset_code} (${eq.name}) is not configured as fuel-consuming equipment.`,
      undefined,
      'FUEL_EQUIPMENT_INELIGIBLE'
    );
  }
  return eq;
}

/**
 * Validates job/booking/equipment/operator consistency and returns resolved { jobId, operatorId }.
 * Enforces strict operator-level ownership inside the transaction.
 */
async function validateFuelRelationships(
  client,
  { equipmentId, jobId, bookingId, requestedOperatorId, auth }
) {
  const opOnly = isOperatorOnly(auth.roles);
  let resolvedOperatorId = requestedOperatorId || null;
  let resolvedJob = null;

  if (jobId) {
    const { rows: jobRows } = await client.query(
      `SELECT j.id, j.slot_id, j.booking_id, j.status, j.assigned_operator_id
         FROM jobs j
        WHERE j.id = $1
        FOR SHARE`,
      [jobId]
    );
    if (jobRows.length === 0) {
      throw new NotFoundError('Field job not found.', 'JOB_NOT_FOUND');
    }
    resolvedJob = jobRows[0];

    if (bookingId && String(bookingId) !== String(resolvedJob.booking_id)) {
      throw new BadRequestError(
        'Selected booking does not match the selected field job.',
        undefined,
        'BOOKING_JOB_MISMATCH'
      );
    }

    const { rows: eqAssign } = await client.query(
      `SELECT id FROM equipment_assignments WHERE slot_id = $1 AND equipment_id = $2 LIMIT 1`,
      [resolvedJob.slot_id, equipmentId]
    );
    if (eqAssign.length === 0) {
      throw new BadRequestError(
        'Selected equipment is not assigned to this field job.',
        undefined,
        'EQUIPMENT_NOT_ASSIGNED_TO_JOB'
      );
    }
  } else if (bookingId) {
    // Booking without job_id: verify booking exists and reject ambiguous orphan linkage
    throw new BadRequestError(
      'To associate fuel with a booking, select the corresponding field job.',
      undefined,
      'JOB_REQUIRED_FOR_BOOKING'
    );
  }

  if (opOnly) {
    const actorOp = await resolveActiveOperator(client, auth.userId, { lock: true });
    if (requestedOperatorId && String(requestedOperatorId) !== String(actorOp.id)) {
      throw new ForbiddenError(
        'Operators cannot log fuel on behalf of another operator.',
        'CROSS_OPERATOR_FORBIDDEN'
      );
    }

    if (resolvedJob) {
      const { rows: oaRows } = await client.query(
        `SELECT id FROM operator_assignments WHERE slot_id = $1 AND operator_id = $2 LIMIT 1`,
        [resolvedJob.slot_id, actorOp.id]
      );
      if (oaRows.length === 0) {
        throw new ForbiddenError(
          'You are not assigned to this field job.',
          'JOB_NOT_ASSIGNED_TO_OPERATOR'
        );
      }
    } else {
      // No job_id: operator must hold an ACTIVE assignment or IN_PROGRESS job on this equipment
      const { rows: authEqRows } = await client.query(
        `SELECT ea.id
           FROM equipment_assignments ea
           JOIN operator_assignments oa ON oa.slot_id = ea.slot_id
           JOIN schedule_slots ss ON ss.id = ea.slot_id
           LEFT JOIN jobs j ON j.slot_id = ss.id
          WHERE ea.equipment_id = $1
            AND oa.operator_id = $2
            AND (
              (oa.status = 'ACTIVE' AND ea.status = 'ACTIVE' AND ss.status = 'ACTIVE')
              OR (j.status = 'IN_PROGRESS' AND ea.status = 'ACTIVE')
            )
          LIMIT 1`,
        [equipmentId, actorOp.id]
      );
      if (authEqRows.length === 0) {
        throw new ForbiddenError(
          'You are not currently assigned to this equipment.',
          'EQUIPMENT_NOT_ASSIGNED_TO_OPERATOR'
        );
      }
    }

    resolvedOperatorId = String(actorOp.id);
  } else if (resolvedOperatorId) {
    const { rows: opRows } = await client.query(
      `SELECT id, is_active FROM operators WHERE id = $1 FOR SHARE`,
      [resolvedOperatorId]
    );
    if (opRows.length === 0) {
      throw new NotFoundError('Operator not found.', 'OPERATOR_NOT_FOUND');
    }
    if (!opRows[0].is_active) {
      throw new ConflictError('Cannot assign fuel record to an inactive operator.', 'OPERATOR_INACTIVE');
    }
    if (resolvedJob) {
      const { rows: oaRows } = await client.query(
        `SELECT id FROM operator_assignments WHERE slot_id = $1 AND operator_id = $2 LIMIT 1`,
        [resolvedJob.slot_id, resolvedOperatorId]
      );
      if (
        oaRows.length === 0 &&
        resolvedJob.assigned_operator_id &&
        String(resolvedJob.assigned_operator_id) !== String(resolvedOperatorId)
      ) {
        throw new BadRequestError(
          'Selected operator is not assigned to the selected field job.',
          undefined,
          'OPERATOR_NOT_ASSIGNED_TO_JOB'
        );
      }
    }
  } else if (resolvedJob?.assigned_operator_id) {
    resolvedOperatorId = String(resolvedJob.assigned_operator_id);
  }

  return {
    jobId: resolvedJob ? String(resolvedJob.id) : null,
    operatorId: resolvedOperatorId ? String(resolvedOperatorId) : null,
  };
}

/**
 * Validates hour meter reading chronologically against ALL prior/subsequent readings
 * on the locked equipment row, inserts the REFUEL reading, and updates current_hours monotonically.
 */
async function recordChronologicalRefuelMeter(
  client,
  { equipment, meterValue, fueledAt, jobId, actorUserId }
) {
  if (meterValue === null || meterValue === undefined) {
    return null;
  }
  if (!equipment.tracks_hours) {
    throw new BadRequestError(
      `${equipment.asset_code} does not track engine hours. Leave meter reading blank.`,
      undefined,
      'EQUIPMENT_NOT_METERED'
    );
  }

  const effectiveTime = fueledAt || new Date().toISOString();

  // Check previous reading at or before fueled_at
  const { rows: prevRows } = await client.query(
    `SELECT id, reading_value, recorded_at,
            ($2::numeric < reading_value) AS is_regression
       FROM hour_meter_readings
      WHERE equipment_id = $1
        AND recorded_at <= $3::timestamptz
      ORDER BY recorded_at DESC, id DESC
      LIMIT 1`,
    [equipment.id, meterValue, effectiveTime]
  );
  if (prevRows.length > 0 && prevRows[0].is_regression) {
    throw new ConflictError(
      `Meter reading (${meterValue} hrs) cannot be less than the previous reading (${prevRows[0].reading_value} hrs).`,
      'METER_READING_REGRESSION',
      { previousReading: prevRows[0].reading_value, previousAt: prevRows[0].recorded_at }
    );
  }

  // Check next reading strictly after fueled_at (protects backdated chronology)
  const { rows: nextRows } = await client.query(
    `SELECT id, reading_value, recorded_at,
            ($2::numeric > reading_value) AS is_above_next
       FROM hour_meter_readings
      WHERE equipment_id = $1
        AND recorded_at > $3::timestamptz
      ORDER BY recorded_at ASC, id ASC
      LIMIT 1`,
    [equipment.id, meterValue, effectiveTime]
  );
  if (nextRows.length > 0 && nextRows[0].is_above_next) {
    throw new ConflictError(
      `Backdated meter reading (${meterValue} hrs) exceeds a later recorded reading (${nextRows[0].reading_value} hrs).`,
      'METER_READING_CHRONOLOGY_CONFLICT',
      { nextReading: nextRows[0].reading_value, nextAt: nextRows[0].recorded_at }
    );
  }

  // If no prior meter rows exist yet, still ensure reading doesn't fall below configured equipment.current_hours
  // when not backdated.
  if (prevRows.length === 0 && nextRows.length === 0) {
    const { rows: curCheck } = await client.query(
      `SELECT ($1::numeric < $2::numeric) AS is_lower`,
      [meterValue, equipment.current_hours]
    );
    if (curCheck[0].is_lower) {
      throw new ConflictError(
        `Meter reading (${meterValue} hrs) cannot be less than current recorded hours (${equipment.current_hours} hrs).`,
        'METER_READING_REGRESSION',
        { currentHours: equipment.current_hours }
      );
    }
  }

  const { rows: meterRows } = await client.query(
    `INSERT INTO hour_meter_readings
       (equipment_id, job_id, reading_value, reading_type, recorded_by, recorded_at)
     VALUES ($1, $2, $3::numeric, 'REFUEL', $4, $5::timestamptz)
     RETURNING id`,
    [equipment.id, jobId || null, meterValue, actorUserId, effectiveTime]
  );

  await client.query(
    `UPDATE equipment
        SET current_hours = GREATEST(current_hours, $2::numeric)
      WHERE id = $1`,
    [equipment.id, meterValue]
  );

  return meterRows[0].id;
}

async function assertSupplierActive(client, supplierId) {
  if (!supplierId) return null;
  const { rows } = await client.query(
    `SELECT id, name, is_active FROM fuel_suppliers WHERE id = $1`,
    [supplierId]
  );
  if (rows.length === 0) {
    throw new NotFoundError('Fuel supplier not found.', 'SUPPLIER_NOT_FOUND');
  }
  if (!rows[0].is_active) {
    throw new ConflictError(`Supplier "${rows[0].name}" is deactivated.`, 'SUPPLIER_INACTIVE');
  }
  return rows[0];
}

export function createFuelService({ db }) {
  return {
    // --- Summary & Reconciliation ---
    async getSummary({ from, to } = {}, auth) {
      if (isOperatorOnly(auth.roles)) {
        throw new ForbiddenError('Business fuel summary is restricted to desk roles.');
      }
      const raw = await fetchFuelReconciliationSummary(db, { from, to });
      const canSeeFinancial = isManagementRole(auth.roles);

      return {
        canSeeFinancial,
        period: { from: from || null, to: to || null },
        purchases: {
          bulkPurchasedLiters: raw.purchase.bulk_purchased_liters,
          directPurchasedLiters: raw.purchase.direct_purchased_liters,
          totalPurchasedLiters: raw.purchase.total_purchased_liters,
          unpaidPurchaseCount: raw.purchase.unpaid_purchase_count,
          ...(canSeeFinancial
            ? {
                bulkPurchasedValue: raw.purchase.bulk_purchased_value,
                directPurchasedValue: raw.purchase.direct_purchased_value,
                totalPurchasedValue: raw.purchase.total_purchased_value,
                paidPurchaseValue: raw.purchase.paid_purchase_value,
                actualCashPaid: raw.cashOutflow.actual_cash_paid,
                cashPaid: raw.cashOutflow.cash_paid,
                upiPaid: raw.cashOutflow.upi_paid,
                paidOutflowCount: raw.cashOutflow.paid_purchase_count,
                unpaidSupplierLiabilities: raw.purchase.unpaid_supplier_liabilities,
              }
            : {}),
        },
        equipmentFuel: {
          depotIssuedLiters: raw.logs.depot_issued_liters,
          directIssuedLiters: raw.logs.direct_issued_liters,
          totalIssuedLiters: raw.logs.total_issued_liters,
          logCount: raw.logs.log_count,
          ...(canSeeFinancial
            ? {
                depotIssuedValue: raw.logs.depot_issued_value,
                directIssuedValue: raw.logs.direct_issued_value,
                totalMachineFuelExpense: raw.logs.total_machine_fuel_expense,
              }
            : {}),
        },
        depot: {
          activeTankCount: raw.tanks.active_tank_count,
          totalTankCount: raw.tanks.total_tank_count,
          lowStockTankCount: raw.tanks.low_stock_tank_count,
          totalCapacityLiters: raw.tanks.total_capacity_liters,
          currentLiters: raw.tanks.current_liters,
          ...(canSeeFinancial ? { inventoryValue: raw.tanks.inventory_value } : {}),
        },
        ...(canSeeFinancial
          ? {
              reconciliation: {
                openingLiters: raw.ledger.opening_liters,
                openingValue: raw.ledger.opening_value,
                netBulkLiters: raw.ledger.net_bulk_liters,
                netBulkValue: raw.ledger.net_bulk_value,
                gainLiters: raw.ledger.gain_liters,
                gainValue: raw.ledger.gain_value,
                netIssuedLiters: raw.ledger.net_issued_liters,
                netIssuedValue: raw.ledger.net_issued_value,
                shortageLiters: raw.ledger.shortage_liters,
                shortageValue: raw.ledger.shortage_value,
                returnLiters: raw.ledger.return_liters,
                returnValue: raw.ledger.return_value,
                litersVariance: raw.checks.liters_variance,
                valueVariance: raw.checks.value_variance,
                isTankLedgerBalanced: Boolean(raw.checks.is_tank_ledger_balanced),
                isPurchaseCashBalanced: Boolean(raw.checks.is_purchase_cash_balanced),
              },
            }
          : {}),
        legacy: {
          deprecatedJobEstimateLiters: raw.legacy.legacy_job_estimate_liters,
          deprecatedJobCount: raw.legacy.legacy_job_count,
        },
      };
    },

    // --- Suppliers ---
    async listSuppliers(filters) {
      const { rows, total } = await fetchSuppliers(db, filters);
      return {
        suppliers: rows.map(toSupplierDto),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async createSupplier(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows } = await client.query(
            `INSERT INTO fuel_suppliers (name, phone, address, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $5)
             RETURNING *`,
            [data.name, data.phone ?? null, data.address ?? null, data.notes ?? null, actorUserId]
          );
          await recordMasterDataAudit(client, {
            entityType: 'FUEL_SUPPLIER',
            entityId: rows[0].id,
            action: 'FUEL_SUPPLIER_CREATED',
            actorUserId,
            changes: { after: { name: rows[0].name, phone: rows[0].phone } },
          });
          return toSupplierDto(rows[0]);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('A fuel supplier with this name already exists.', 'DUPLICATE_SUPPLIER');
        }
        throw err;
      }
    },

    async updateSupplier(id, patch, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows: curRows } = await client.query(
            `SELECT * FROM fuel_suppliers WHERE id = $1 FOR UPDATE`,
            [id]
          );
          if (curRows.length === 0) throw new NotFoundError('Fuel supplier not found.', 'SUPPLIER_NOT_FOUND');
          const cur = curRows[0];
          const nextName = patch.name ?? cur.name;
          const nextPhone = patch.phone !== undefined ? patch.phone : cur.phone;
          const nextAddress = patch.address !== undefined ? patch.address : cur.address;
          const nextNotes = patch.notes !== undefined ? patch.notes : cur.notes;

          const { rows } = await client.query(
            `UPDATE fuel_suppliers
                SET name = $2, phone = $3, address = $4, notes = $5, updated_by = $6
              WHERE id = $1
              RETURNING *`,
            [id, nextName, nextPhone, nextAddress, nextNotes, actorUserId]
          );
          await recordMasterDataAudit(client, {
            entityType: 'FUEL_SUPPLIER',
            entityId: id,
            action: 'FUEL_SUPPLIER_UPDATED',
            actorUserId,
            changes: {
              before: { name: cur.name, phone: cur.phone, address: cur.address, notes: cur.notes },
              after: { name: nextName, phone: nextPhone, address: nextAddress, notes: nextNotes },
            },
          });
          return toSupplierDto(rows[0]);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('A fuel supplier with this name already exists.', 'DUPLICATE_SUPPLIER');
        }
        throw err;
      }
    },

    async setSupplierActive(id, isActive, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(
          `SELECT * FROM fuel_suppliers WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (curRows.length === 0) throw new NotFoundError('Fuel supplier not found.', 'SUPPLIER_NOT_FOUND');
        const { rows } = await client.query(
          `UPDATE fuel_suppliers
              SET is_active = $2,
                  deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
                  updated_by = $3
            WHERE id = $1
            RETURNING *`,
          [id, isActive, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'FUEL_SUPPLIER',
          entityId: id,
          action: isActive ? 'FUEL_SUPPLIER_REACTIVATED' : 'FUEL_SUPPLIER_DEACTIVATED',
          actorUserId,
          changes: { after: { isActive } },
        });
        return toSupplierDto(rows[0]);
      }, db);
    },

    // --- Depot Tanks ---
    async listTanks(auth) {
      const rows = await fetchAllTanks(db);
      const canSeeFinancial = isManagementRole(auth.roles);
      return rows.map((r) => {
        const dto = toTankDto(r);
        if (!canSeeFinancial) {
          delete dto.inventoryValue;
          delete dto.avgUnitCost;
        }
        return dto;
      });
    },

    async listTankOptions() {
      const { rows } = await db.query(
        `SELECT tank_id, tank_code, name, is_low_stock
           FROM v_fuel_tank_summary
          WHERE is_active = true
          ORDER BY tank_code ASC`
      );
      return rows.map((r) => ({
        id: String(r.tank_id),
        tankCode: r.tank_code,
        name: r.name,
        isLowStock: Boolean(r.is_low_stock),
      }));
    },

    async createTank(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          if (data.lowStockThresholdLiters !== null && data.lowStockThresholdLiters !== undefined) {
            const { rows: cmp } = await client.query(
              `SELECT ($1::numeric > $2::numeric) AS exceeds`,
              [data.lowStockThresholdLiters, data.capacityLiters]
            );
            if (cmp[0].exceeds) {
              throw new BadRequestError(
                'Low-stock threshold cannot exceed tank capacity.',
                undefined,
                'INVALID_THRESHOLD'
              );
            }
          }

          const { rows } = await client.query(
            `INSERT INTO fuel_tanks
               (tank_code, name, location_note, capacity_liters, low_stock_threshold_liters, created_by, updated_by)
             VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6, $6)
             RETURNING id`,
            [
              data.tankCode.toUpperCase(),
              data.name,
              data.locationNote ?? null,
              data.capacityLiters,
              data.lowStockThresholdLiters ?? null,
              actorUserId,
            ]
          );
          await recordMasterDataAudit(client, {
            entityType: 'FUEL_TANK',
            entityId: rows[0].id,
            action: 'FUEL_TANK_CREATED',
            actorUserId,
            changes: {
              after: {
                tankCode: data.tankCode.toUpperCase(),
                name: data.name,
                capacityLiters: data.capacityLiters,
                lowStockThresholdLiters: data.lowStockThresholdLiters ?? null,
              },
            },
          });
          return toTankDto(await fetchTankById(client, rows[0].id));
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('A depot tank with this code or name already exists.', 'DUPLICATE_TANK');
        }
        throw err;
      }
    },

    async updateTank(id, patch, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows: curRows } = await client.query(
            `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
            [id]
          );
          if (curRows.length === 0) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
          const cur = curRows[0];

          const nextName = patch.name ?? cur.name;
          const nextLocation = patch.locationNote !== undefined ? patch.locationNote : cur.location_note;
          const nextCapacity = patch.capacityLiters ?? String(cur.capacity_liters);
          const nextThreshold =
            patch.lowStockThresholdLiters !== undefined
              ? patch.lowStockThresholdLiters
              : cur.low_stock_threshold_liters !== null
                ? String(cur.low_stock_threshold_liters)
                : null;

          const { rows: checks } = await client.query(
            `SELECT
               ($1::numeric < $2::numeric) AS below_current,
               ($3::numeric IS NOT NULL AND $3::numeric > $1::numeric) AS threshold_exceeds`,
            [nextCapacity, cur.current_liters, nextThreshold]
          );
          if (checks[0].below_current) {
            throw new ConflictError(
              `Capacity cannot be reduced below current stock (${cur.current_liters} L).`,
              'TANK_CAPACITY_BELOW_STOCK'
            );
          }
          if (checks[0].threshold_exceeds) {
            throw new BadRequestError(
              'Low-stock threshold cannot exceed tank capacity.',
              undefined,
              'INVALID_THRESHOLD'
            );
          }

          await client.query(
            `UPDATE fuel_tanks
                SET name = $2, location_note = $3, capacity_liters = $4::numeric,
                    low_stock_threshold_liters = $5::numeric, updated_by = $6
              WHERE id = $1`,
            [id, nextName, nextLocation, nextCapacity, nextThreshold, actorUserId]
          );
          await recordMasterDataAudit(client, {
            entityType: 'FUEL_TANK',
            entityId: id,
            action: 'FUEL_TANK_UPDATED',
            actorUserId,
            changes: {
              before: {
                name: cur.name,
                capacityLiters: String(cur.capacity_liters),
                lowStockThresholdLiters: cur.low_stock_threshold_liters ? String(cur.low_stock_threshold_liters) : null,
              },
              after: {
                name: nextName,
                capacityLiters: nextCapacity,
                lowStockThresholdLiters: nextThreshold,
              },
            },
          });
          return toTankDto(await fetchTankById(client, id));
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('A depot tank with this name already exists.', 'DUPLICATE_TANK');
        }
        throw err;
      }
    },

    async deactivateTank(id, { reason }, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(
          `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (curRows.length === 0) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
        const cur = curRows[0];
        if (!cur.is_active) throw new ConflictError('Tank is already deactivated.', 'ALREADY_DEACTIVATED');

        const { rows: stockCheck } = await client.query(
          `SELECT ($1::numeric > 0) AS has_stock`,
          [cur.current_liters]
        );
        if (stockCheck[0].has_stock) {
          throw new ConflictError(
            `Cannot deactivate tank ${cur.tank_code} while it still holds ${cur.current_liters} L. Issue or adjust stock to zero first.`,
            'TANK_HAS_STOCK'
          );
        }

        await client.query(
          `UPDATE fuel_tanks
              SET is_active = false, deactivated_at = now(), deactivated_reason = $2, updated_by = $3
            WHERE id = $1`,
          [id, reason, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'FUEL_TANK',
          entityId: id,
          action: 'FUEL_TANK_DEACTIVATED',
          actorUserId,
          reason,
          changes: { after: { isActive: false } },
        });
        return toTankDto(await fetchTankById(client, id));
      }, db);
    },

    async reactivateTank(id, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(
          `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
          [id]
        );
        if (curRows.length === 0) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
        if (curRows[0].is_active) throw new ConflictError('Tank is already active.', 'ALREADY_ACTIVE');

        await client.query(
          `UPDATE fuel_tanks
              SET is_active = true, deactivated_at = NULL, deactivated_reason = NULL, updated_by = $2
            WHERE id = $1`,
          [id, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'FUEL_TANK',
          entityId: id,
          action: 'FUEL_TANK_REACTIVATED',
          actorUserId,
          changes: { after: { isActive: true } },
        });
        return toTankDto(await fetchTankById(client, id));
      }, db);
    },

    async listTankMovements(tankId, query, auth) {
      const tank = await fetchTankById(db, tankId);
      if (!tank) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
      const { rows, total } = await fetchStockMovements(db, tankId, query);
      const canSeeFinancial = isManagementRole(auth.roles);
      return {
        movements: rows.map((r) => {
          const dto = toMovementDto(r);
          if (!canSeeFinancial) {
            delete dto.valueDelta;
            delete dto.valueBalanceAfter;
            delete dto.unitCost;
          }
          return dto;
        }),
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.limit)),
        },
      };
    },

    /**
     * Owner-only stock movements: OPENING_STOCK_IN, ADJUSTMENT_IN (gain),
     * ADJUSTMENT_OUT (shortage/spillage), SUPPLIER_RETURN_OUT (physical return — distinct from error reversal).
     */
    async createStockAdjustment(tankId, data, actorUserId) {
      const requestHash = data.idempotencyKey
        ? computeRequestHash({
            op: 'ADJUST',
            tankId,
            movementType: data.movementType,
            liters: data.liters,
            unitCost: data.unitCost ?? null,
            supplierId: data.supplierId ?? null,
            reason: data.reason,
          })
        : null;

      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: existing } = await client.query(
            `SELECT * FROM fuel_stock_movements WHERE idempotency_key = $1`,
            [data.idempotencyKey]
          );
          if (existing.length > 0) {
            if (existing[0].request_hash !== requestHash) {
              throw new ConflictError(
                'This idempotency key was already used with a different adjustment payload.',
                'IDEMPOTENCY_KEY_REUSE_MISMATCH'
              );
            }
            return {
              idempotentReplay: true,
              movement: toMovementDto(existing[0]),
              tank: toTankDto(await fetchTankById(client, existing[0].tank_id)),
            };
          }
        }

        const { rows: tankRows } = await client.query(
          `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
          [tankId]
        );
        if (tankRows.length === 0) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
        const tank = tankRows[0];
        if (!tank.is_active) {
          throw new ConflictError('Cannot adjust a deactivated depot tank.', 'TANK_INACTIVE');
        }

        let calc;
        if (data.movementType === 'OPENING_STOCK_IN') {
          const { rows: priorCount } = await client.query(
            `SELECT COUNT(*)::int AS cnt FROM fuel_stock_movements WHERE tank_id = $1`,
            [tankId]
          );
          if (priorCount[0].cnt > 0) {
            throw new ConflictError(
              'Opening stock can only be recorded on a tank with no prior movements. Use Stock Gain (ADJUSTMENT_IN) instead.',
              'OPENING_STOCK_ALREADY_INITIALIZED'
            );
          }
          if (!data.unitCost) {
            throw new BadRequestError(
              'Explicit unit cost (₹/L) is required for opening stock valuation.',
              undefined,
              'UNIT_COST_REQUIRED'
            );
          }
          const { rows } = await client.query(
            `SELECT
               ($1::numeric > $2::numeric) AS over_capacity,
               ($1::numeric)::NUMERIC(10,3)::text AS liters_delta,
               ROUND($1::numeric * $3::numeric, 4)::NUMERIC(14,4)::text AS value_delta,
               ($3::numeric)::NUMERIC(12,4)::text AS unit_cost,
               ($1::numeric)::NUMERIC(10,3)::text AS balance_after,
               ROUND($1::numeric * $3::numeric, 4)::NUMERIC(14,4)::text AS value_balance_after`,
            [data.liters, tank.capacity_liters, data.unitCost]
          );
          if (rows[0].over_capacity) {
            throw new ConflictError('Opening stock exceeds tank capacity.', 'TANK_CAPACITY_EXCEEDED');
          }
          calc = rows[0];
        } else if (data.movementType === 'ADJUSTMENT_IN') {
          const { rows: emptyCheck } = await client.query(
            `SELECT ($1::numeric = 0) AS is_empty`,
            [tank.current_liters]
          );
          if (emptyCheck[0].is_empty && !data.unitCost) {
            throw new BadRequestError(
              'Tank is currently empty. Provide an explicit unit cost (₹/L) for this stock gain.',
              undefined,
              'UNIT_COST_REQUIRED'
            );
          }
          const { rows } = await client.query(
            `WITH basis AS (
               SELECT
                 CASE
                   WHEN $3::numeric IS NOT NULL THEN ROUND($3::numeric, 4)
                   ELSE ROUND(inventory_value / current_liters, 4)
                 END AS eff_unit_cost,
                 current_liters,
                 inventory_value,
                 capacity_liters
               FROM fuel_tanks WHERE id = $1
             )
             SELECT
               (current_liters + $2::numeric > capacity_liters) AS over_capacity,
               ($2::numeric)::NUMERIC(10,3)::text AS liters_delta,
               ROUND($2::numeric * eff_unit_cost, 4)::NUMERIC(14,4)::text AS value_delta,
               eff_unit_cost::NUMERIC(12,4)::text AS unit_cost,
               (current_liters + $2::numeric)::NUMERIC(10,3)::text AS balance_after,
               (inventory_value + ROUND($2::numeric * eff_unit_cost, 4))::NUMERIC(14,4)::text AS value_balance_after
             FROM basis`,
            [tankId, data.liters, data.unitCost ?? null]
          );
          if (rows[0].over_capacity) {
            throw new ConflictError('Adjustment would exceed tank capacity.', 'TANK_CAPACITY_EXCEEDED');
          }
          calc = rows[0];
        } else {
          // ADJUSTMENT_OUT (shortage/spillage) or SUPPLIER_RETURN_OUT (valued at tank WAC; sweeps exact value on full drain)
          const { rows } = await client.query(
            `WITH basis AS (
               SELECT
                 current_liters,
                 inventory_value,
                 CASE WHEN current_liters = 0 THEN 0::numeric ELSE inventory_value / current_liters END AS exact_avg
               FROM fuel_tanks WHERE id = $1
             ),
             deduct AS (
               SELECT
                 current_liters,
                 inventory_value,
                 ($2::numeric > current_liters) AS insufficient,
                 ($2::numeric = current_liters) AS full_drain,
                 ROUND(exact_avg, 4) AS unit_cost,
                 CASE
                   WHEN current_liters = 0 THEN 0::numeric
                   WHEN $2::numeric = current_liters THEN -inventory_value
                   ELSE -LEAST(ROUND(exact_avg * $2::numeric, 4), inventory_value)
                 END AS value_delta
               FROM basis
             )
             SELECT
               insufficient,
               (-$2::numeric)::NUMERIC(10,3)::text AS liters_delta,
               value_delta::NUMERIC(14,4)::text AS value_delta,
               unit_cost::NUMERIC(12,4)::text AS unit_cost,
               (current_liters - $2::numeric)::NUMERIC(10,3)::text AS balance_after,
               (inventory_value + value_delta)::NUMERIC(14,4)::text AS value_balance_after
             FROM deduct`,
            [tankId, data.liters]
          );
          if (rows[0].insufficient) {
            throw new ConflictError(
              `Insufficient tank stock. Available: ${tank.current_liters} L, requested: ${data.liters} L.`,
              'INSUFFICIENT_TANK_STOCK'
            );
          }
          calc = rows[0];
        }

        await client.query(
          `UPDATE fuel_tanks
              SET current_liters = $2::numeric,
                  inventory_value = $3::numeric,
                  updated_by = $4
            WHERE id = $1`,
          [tankId, calc.balance_after, calc.value_balance_after, actorUserId]
        );

        const { rows: movRows } = await client.query(
          `INSERT INTO fuel_stock_movements
             (tank_id, movement_type, liters_delta, value_delta, balance_after, value_balance_after,
              unit_cost, reason, idempotency_key, request_hash, created_by)
           VALUES ($1, $2, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7::numeric, $8, $9, $10, $11)
           RETURNING *`,
          [
            tankId,
            data.movementType,
            calc.liters_delta,
            calc.value_delta,
            calc.balance_after,
            calc.value_balance_after,
            calc.unit_cost,
            data.reason,
            data.idempotencyKey ?? null,
            requestHash,
            actorUserId,
          ]
        );

        await recordMasterDataAudit(client, {
          entityType: 'FUEL_STOCK_ADJUSTMENT',
          entityId: movRows[0].id,
          action: data.movementType,
          actorUserId,
          reason: data.reason,
          changes: {
            after: {
              tankId: String(tankId),
              movementType: data.movementType,
              litersDelta: calc.liters_delta,
              valueDelta: calc.value_delta,
              balanceAfter: calc.balance_after,
              valueBalanceAfter: calc.value_balance_after,
              unitCost: calc.unit_cost,
              supplierId: data.supplierId ?? null,
            },
          },
        });

        return {
          idempotentReplay: false,
          movement: toMovementDto(movRows[0]),
          tank: toTankDto(await fetchTankById(client, tankId)),
        };
      }, db);
    },

    // --- Purchases ---
    async listPurchases(filters, auth) {
      const { rows, total } = await fetchPurchases(db, filters);
      const canSeeFinancial = isManagementRole(auth.roles);
      return {
        purchases: rows.map((r) => {
          const dto = toPurchaseDto(r);
          if (!canSeeFinancial) {
            delete dto.unitPrice;
            delete dto.totalCost;
          }
          return dto;
        }),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async createBulkPurchase(data, auth) {
      const requestHash = data.idempotencyKey
        ? computeRequestHash({
            op: 'BULK_PURCHASE',
            tankId: data.tankId,
            supplierId: data.supplierId ?? null,
            receiptRef: data.receiptRef ?? null,
            liters: data.liters,
            unitPrice: data.unitPrice,
            paymentMethod: data.paymentMethod,
            purchasedAt: data.purchasedAt ?? null,
            notes: data.notes ?? null,
          })
        : null;

      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: existing } = await client.query(
            `SELECT p.*, t.tank_code, t.name AS tank_name, fs.name AS supplier_name
               FROM fuel_purchases p
               LEFT JOIN fuel_tanks t ON t.id = p.tank_id
               LEFT JOIN fuel_suppliers fs ON fs.id = p.supplier_id
              WHERE p.idempotency_key = $1`,
            [data.idempotencyKey]
          );
          if (existing.length > 0) {
            if (existing[0].request_hash !== requestHash) {
              throw new ConflictError(
                'This idempotency key was already used with a different purchase payload.',
                'IDEMPOTENCY_KEY_REUSE_MISMATCH'
              );
            }
            return {
              idempotentReplay: true,
              purchase: toPurchaseDto(existing[0]),
              tank: toTankDto(await fetchTankById(client, existing[0].tank_id)),
            };
          }
        }

        // Lock order #1: fuel_tanks FOR UPDATE
        const { rows: tankRows } = await client.query(
          `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
          [data.tankId]
        );
        if (tankRows.length === 0) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
        const tank = tankRows[0];
        if (!tank.is_active) throw new ConflictError('Cannot purchase into a deactivated depot tank.', 'TANK_INACTIVE');

        await assertSupplierActive(client, data.supplierId);

        const totalCost = await computeExactMultiply(client, data.liters, data.unitPrice, 2);
        const { rows: tankCalc } = await client.query(
          `SELECT
             ($1::numeric + $2::numeric > $3::numeric) AS over_capacity,
             ($1::numeric + $2::numeric)::NUMERIC(10,3)::text AS new_liters,
             ($4::numeric + $5::numeric)::NUMERIC(14,4)::text AS new_value,
             ($5::numeric)::NUMERIC(14,4)::text AS value_delta`,
          [tank.current_liters, data.liters, tank.capacity_liters, tank.inventory_value, totalCost]
        );
        if (tankCalc[0].over_capacity) {
          throw new ConflictError(
            `Purchase exceeds tank ${tank.tank_code} capacity (${tank.capacity_liters} L). Current stock: ${tank.current_liters} L.`,
            'TANK_CAPACITY_EXCEEDED'
          );
        }

        const purchasedAt = data.purchasedAt || new Date().toISOString();
        const purchaseNo = await generateFuelPurchaseNo(client, purchasedAt);
        const isCredit = data.paymentMethod === 'CREDIT';

        const { rows: pRows } = await client.query(
          `INSERT INTO fuel_purchases
             (purchase_no, purchase_type, tank_id, supplier_id, receipt_ref,
              liters, unit_price, total_cost, payment_method, payment_status,
              settled_method, paid_at, purchased_at, status, idempotency_key, request_hash, notes, recorded_by)
           VALUES ($1, 'DEPOT_BULK', $2, $3, $4,
                   $5::numeric, $6::numeric, $7::numeric, $8, $9,
                   $10, $11, $12::timestamptz, 'POSTED', $13, $14, $15, $16)
           RETURNING *`,
          [
            purchaseNo,
            data.tankId,
            data.supplierId ?? null,
            data.receiptRef ?? null,
            data.liters,
            data.unitPrice,
            totalCost,
            data.paymentMethod,
            isCredit ? 'UNPAID' : 'PAID',
            isCredit ? null : data.paymentMethod,
            isCredit ? null : purchasedAt,
            purchasedAt,
            data.idempotencyKey ?? null,
            requestHash,
            data.notes ?? null,
            auth.userId,
          ]
        );

        await client.query(
          `UPDATE fuel_tanks
              SET current_liters = $2::numeric,
                  inventory_value = $3::numeric,
                  updated_by = $4
            WHERE id = $1`,
          [data.tankId, tankCalc[0].new_liters, tankCalc[0].new_value, auth.userId]
        );

        await client.query(
          `INSERT INTO fuel_stock_movements
             (tank_id, movement_type, liters_delta, value_delta, balance_after, value_balance_after,
              unit_cost, purchase_id, created_by)
           VALUES ($1, 'PURCHASE_IN', $2::numeric, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7, $8)`,
          [
            data.tankId,
            data.liters,
            tankCalc[0].value_delta,
            tankCalc[0].new_liters,
            tankCalc[0].new_value,
            data.unitPrice,
            pRows[0].id,
            auth.userId,
          ]
        );

        await recordMasterDataAudit(client, {
          entityType: 'FUEL_PURCHASE',
          entityId: pRows[0].id,
          action: 'FUEL_BULK_PURCHASE_POSTED',
          actorUserId: auth.userId,
          changes: {
            after: {
              purchaseNo,
              tankId: String(data.tankId),
              liters: data.liters,
              unitPrice: data.unitPrice,
              totalCost,
              paymentMethod: data.paymentMethod,
              paymentStatus: pRows[0].payment_status,
            },
          },
        });

        const updatedTank = await fetchTankById(client, data.tankId);
        return {
          idempotentReplay: false,
          purchase: toPurchaseDto({
            ...pRows[0],
            tank_code: updatedTank.tank_code,
            tank_name: updatedTank.name,
          }),
          tank: toTankDto(updatedTank),
        };
      }, db);
    },

    async markPurchasePaid(purchaseId, data, auth) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(
          `SELECT * FROM fuel_purchases WHERE id = $1 FOR UPDATE`,
          [purchaseId]
        );
        if (curRows.length === 0) throw new NotFoundError('Fuel purchase not found.', 'PURCHASE_NOT_FOUND');
        const cur = curRows[0];
        if (cur.status !== 'POSTED') {
          throw new ConflictError('Cannot mark a reversed purchase as paid.', 'FUEL_RECORD_ALREADY_REVERSED');
        }
        if (cur.payment_status === 'PAID') {
          throw new ConflictError('This fuel purchase is already marked as paid.', 'ALREADY_PAID');
        }

        const paidAt = data.paidAt || new Date().toISOString();
        const { rows: updated } = await client.query(
          `UPDATE fuel_purchases
              SET payment_status = 'PAID',
                  settled_method = $2,
                  settled_ref = $3,
                  paid_at = $4::timestamptz,
                  notes = CASE WHEN $5::text IS NULL THEN notes ELSE COALESCE(notes || E'\n', '') || $5::text END
            WHERE id = $1
            RETURNING *`,
          [purchaseId, data.settledMethod, data.settledRef ?? null, paidAt, data.notes ?? null]
        );

        await recordMasterDataAudit(client, {
          entityType: 'FUEL_PURCHASE',
          entityId: purchaseId,
          action: 'FUEL_CREDIT_PURCHASE_PAID',
          actorUserId: auth.userId,
          changes: {
            before: { paymentStatus: 'UNPAID' },
            after: { paymentStatus: 'PAID', settledMethod: data.settledMethod, settledRef: data.settledRef ?? null, paidAt },
          },
        });
        return toPurchaseDto(updated[0]);
      }, db);
    },

    /**
     * Reverses an ERRONEOUS DEPOT_BULK purchase record (NOT a physical supplier return!).
     * Never silently clamps negative inventory valuation:
     *  - Blocks if any net active ISSUE_OUT or ADJUSTMENT/RETURN occurred after this purchase.
     *  - Blocks if current_liters < purchase.liters or inventory_value < orig_value_delta.
     *  - Blocks if draining to 0 L leaves non-zero valuation residue.
     */
    async reverseBulkPurchase(purchaseId, { reason }, auth) {
      return withTransaction(async (client) => {
        // Peek tank_id first to preserve global lock order (fuel_tanks -> fuel_purchases)
        const { rows: peek } = await client.query(
          `SELECT tank_id, purchase_type FROM fuel_purchases WHERE id = $1`,
          [purchaseId]
        );
        if (peek.length === 0) throw new NotFoundError('Fuel purchase not found.', 'PURCHASE_NOT_FOUND');
        if (peek[0].purchase_type !== 'DEPOT_BULK') {
          throw new BadRequestError(
            'Direct pump purchases must be reversed from their linked Fuel Log record.',
            undefined,
            'REVERSE_VIA_FUEL_LOG'
          );
        }

        // Lock order #1: fuel_tanks FOR UPDATE
        const { rows: tankRows } = await client.query(
          `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
          [peek[0].tank_id]
        );
        const tank = tankRows[0];

        // Lock order #2: fuel_purchases FOR UPDATE
        const { rows: pRows } = await client.query(
          `SELECT * FROM fuel_purchases WHERE id = $1 FOR UPDATE`,
          [purchaseId]
        );
        const purchase = pRows[0];
        if (purchase.status === 'REVERSED') {
          throw new ConflictError('This purchase has already been reversed.', 'FUEL_RECORD_ALREADY_REVERSED');
        }
        // Phase A financial integrity guard: never let a genuine PAID cash/UPI payment disappear
        // from historical cash-flow reports without a dedicated supplier refund workflow.
        if (purchase.payment_status === 'PAID') {
          throw new ConflictError(
            `Cannot reverse ${purchase.purchase_no} because it is already PAID (₹${purchase.total_cost}). Reversing a paid purchase would erase historical cash outflow without a supplier refund record. Record a physical Supplier Return (SUPPLIER_RETURN_OUT) for returned diesel instead.`,
            'PAID_PURCHASE_REVERSAL_BLOCKED'
          );
        }

        const { rows: inMovRows } = await client.query(
          `SELECT * FROM fuel_stock_movements
            WHERE purchase_id = $1 AND movement_type = 'PURCHASE_IN'
            LIMIT 1`,
          [purchaseId]
        );
        if (inMovRows.length === 0) {
          throw new ConflictError('Original stock receipt movement not found for this purchase.', 'MOVEMENT_MISSING');
        }
        const origIn = inMovRows[0];

        // Safe WAC guard: disallow reversal if any non-reversed ISSUE_OUT, ADJUSTMENT_*, or SUPPLIER_RETURN_OUT occurred afterward
        const { rows: blockingMovs } = await client.query(
          `SELECT m.id, m.movement_type
             FROM fuel_stock_movements m
             LEFT JOIN fuel_logs fl ON fl.id = m.fuel_log_id
            WHERE m.tank_id = $1
              AND m.id > $2
              AND (
                m.movement_type IN ('ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SUPPLIER_RETURN_OUT')
                OR (m.movement_type = 'ISSUE_OUT' AND fl.status = 'POSTED')
              )
            ORDER BY m.id ASC
            LIMIT 1`,
          [tank.id, origIn.id]
        );
        if (blockingMovs.length > 0) {
          throw new ConflictError(
            `Cannot safely reverse purchase ${purchase.purchase_no} because subsequent ${blockingMovs[0].movement_type} movements already used its weighted average cost. Record a Supplier Return (SUPPLIER_RETURN_OUT) or reverse subsequent posted fuel issues first.`,
            'PURCHASE_REVERSAL_BLOCKED_BY_SUBSEQUENT_MOVEMENTS'
          );
        }

        // Exact PostgreSQL NUMERIC check (NEVER clamp negative valuation!)
        const { rows: valCheck } = await client.query(
          `SELECT
             ($1::numeric < $2::numeric) AS insufficient_liters,
             ($3::numeric < $4::numeric) AS negative_value,
             (($1::numeric - $2::numeric) = 0 AND ($3::numeric - $4::numeric) <> 0) AS nonzero_residue,
             ($1::numeric - $2::numeric)::NUMERIC(10,3)::text AS new_liters,
             ($3::numeric - $4::numeric)::NUMERIC(14,4)::text AS new_value,
             (-$2::numeric)::NUMERIC(10,3)::text AS rev_liters_delta,
             (-$4::numeric)::NUMERIC(14,4)::text AS rev_value_delta`,
          [tank.current_liters, origIn.liters_delta, tank.inventory_value, origIn.value_delta]
        );
        if (valCheck[0].insufficient_liters) {
          throw new ConflictError(
            `Cannot reverse purchase ${purchase.purchase_no}: tank only has ${tank.current_liters} L remaining.`,
            'INSUFFICIENT_TANK_STOCK'
          );
        }
        if (valCheck[0].negative_value || valCheck[0].nonzero_residue) {
          throw new ConflictError(
            'Reversing this purchase would corrupt tank valuation (negative or residual value). Use a Supplier Return or Owner stock adjustment instead.',
            'PURCHASE_REVERSAL_VALUATION_CONFLICT'
          );
        }

        const { rows: updatedP } = await client.query(
          `UPDATE fuel_purchases
              SET status = 'REVERSED',
                  reversal_reason = $2,
                  reversed_by = $3,
                  reversed_at = now()
            WHERE id = $1
            RETURNING *`,
          [purchaseId, reason, auth.userId]
        );

        await client.query(
          `UPDATE fuel_tanks
              SET current_liters = $2::numeric,
                  inventory_value = $3::numeric,
                  updated_by = $4
            WHERE id = $1`,
          [tank.id, valCheck[0].new_liters, valCheck[0].new_value, auth.userId]
        );

        await client.query(
          `INSERT INTO fuel_stock_movements
             (tank_id, movement_type, liters_delta, value_delta, balance_after, value_balance_after,
              unit_cost, purchase_id, reverses_movement_id, reason, created_by)
           VALUES ($1, 'PURCHASE_REVERSAL_OUT', $2::numeric, $3::numeric, $4::numeric, $5::numeric,
                   $6::numeric, $7, $8, $9, $10)`,
          [
            tank.id,
            valCheck[0].rev_liters_delta,
            valCheck[0].rev_value_delta,
            valCheck[0].new_liters,
            valCheck[0].new_value,
            origIn.unit_cost,
            purchaseId,
            origIn.id,
            reason,
            auth.userId,
          ]
        );

        const wasPaid = purchase.payment_status === 'PAID';
        await recordMasterDataAudit(client, {
          entityType: 'FUEL_PURCHASE',
          entityId: purchaseId,
          action: 'FUEL_BULK_PURCHASE_REVERSED',
          actorUserId: auth.userId,
          reason,
          changes: {
            after: {
              purchaseNo: purchase.purchase_no,
              revLiters: valCheck[0].rev_liters_delta,
              revValue: valCheck[0].rev_value_delta,
              wasPaid,
              paidAmount: wasPaid ? String(purchase.total_cost) : null,
              settledMethod: wasPaid ? (purchase.settled_method || purchase.payment_method) : null,
              refundHandling: wasPaid ? 'EXTERNAL_REFUND_CHECK_REQUIRED' : 'NOT_APPLICABLE',
            },
          },
        });

        return {
          purchase: toPurchaseDto(updatedP[0]),
          tank: toTankDto(await fetchTankById(client, tank.id)),
          requiresExternalRefundCheck: wasPaid,
        };
      }, db);
    },

    // --- Fuel Logs ---
    async listEligibleEquipment(query, auth) {
      let scopedOperatorId = null;
      if (isOperatorOnly(auth.roles)) {
        const op = await resolveActiveOperator(db, auth.userId);
        scopedOperatorId = op.id;
      }
      const rows = await fetchEligibleEquipment(db, { search: query.search, scopedOperatorId });
      return rows.map((r) => ({
        id: String(r.id),
        assetCode: r.asset_code,
        name: r.name,
        brandModel: r.brand_model || null,
        categoryName: r.category_name,
        status: r.status,
        tracksHours: Boolean(r.tracks_hours),
        currentHours: String(r.current_hours),
        consumesFuel: Boolean(r.consumes_fuel),
      }));
    },

    async listFuelLogs(filters, auth) {
      const opOnly = isOperatorOnly(auth.roles);
      let scopedOperatorId = null;
      if (opOnly) {
        const op = await resolveActiveOperator(db, auth.userId);
        scopedOperatorId = op.id;
      }
      const stripFinancials = opOnly || !isManagementRole(auth.roles);
      const { rows, total } = await fetchFuelLogs(db, filters, { scopedOperatorId });
      return {
        logs: rows.map((r) => toFuelLogDto(r, { stripFinancials })),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async getFuelLogById(id, auth) {
      const opOnly = isOperatorOnly(auth.roles);
      const row = await fetchFuelLogById(db, id);
      if (!row) throw new NotFoundError('Fuel log not found.', 'FUEL_LOG_NOT_FOUND');

      if (opOnly) {
        const op = await resolveActiveOperator(db, auth.userId);
        let allowed = row.operator_id && String(row.operator_id) === String(op.id);
        if (!allowed && row.job_id) {
          const { rows: oaRows } = await db.query(
            `SELECT 1 FROM jobs j JOIN operator_assignments oa ON oa.slot_id = j.slot_id
              WHERE j.id = $1 AND oa.operator_id = $2 LIMIT 1`,
            [row.job_id, op.id]
          );
          allowed = oaRows.length > 0;
        }
        if (!allowed) {
          throw new ForbiddenError('You are not authorized to view this fuel log.', 'FUEL_LOG_ACCESS_DENIED');
        }
      }

      const stripFinancials = opOnly || !isManagementRole(auth.roles);
      return toFuelLogDto(row, { stripFinancials });
    },

    async createDepotIssue(data, auth) {
      const opOnly = isOperatorOnly(auth.roles);
      const stripFinancials = opOnly || !isManagementRole(auth.roles);
      const requestHash = data.idempotencyKey
        ? computeRequestHash({
            op: 'DEPOT_ISSUE',
            tankId: data.tankId,
            equipmentId: data.equipmentId,
            operatorId: data.operatorId ?? null,
            jobId: data.jobId ?? null,
            bookingId: data.bookingId ?? null,
            liters: data.liters,
            meterValue: data.meterValue ?? null,
            isFullTank: Boolean(data.isFullTank),
            fueledAt: data.fueledAt ?? null,
            notes: data.notes ?? null,
          })
        : null;

      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: existing } = await client.query(
            `SELECT * FROM fuel_logs WHERE idempotency_key = $1`,
            [data.idempotencyKey]
          );
          if (existing.length > 0) {
            if (existing[0].request_hash !== requestHash) {
              throw new ConflictError(
                'This idempotency key was already used with a different fuel issue payload.',
                'IDEMPOTENCY_KEY_REUSE_MISMATCH'
              );
            }
            if (opOnly) {
              const op = await resolveActiveOperator(client, auth.userId);
              if (String(existing[0].operator_id) !== String(op.id)) {
                throw new ForbiddenError('You are not authorized to access this fuel log.');
              }
            }
            const full = await fetchFuelLogById(client, existing[0].id);
            return { idempotentReplay: true, log: toFuelLogDto(full, { stripFinancials }) };
          }
        }

        // Global Lock Order (aligned with jobs.service.js):
        // fuel_tanks -> jobs FOR SHARE -> operators FOR SHARE -> equipment FOR UPDATE
        const { rows: tankRows } = await client.query(
          `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
          [data.tankId]
        );
        if (tankRows.length === 0) throw new NotFoundError('Depot tank not found.', 'TANK_NOT_FOUND');
        const tank = tankRows[0];
        if (!tank.is_active) throw new ConflictError('Cannot issue fuel from a deactivated tank.', 'TANK_INACTIVE');

        const { jobId, operatorId } = await validateFuelRelationships(client, {
          equipmentId: data.equipmentId,
          jobId: data.jobId,
          bookingId: data.bookingId,
          requestedOperatorId: data.operatorId,
          auth,
        });
        const equipment = await lockAndValidateFuelEquipment(client, data.equipmentId);

        // Pure PostgreSQL NUMERIC WAC issue calculation (sweeps exact remaining value on full drain!)
        const { rows: calcRows } = await client.query(
          `WITH basis AS (
             SELECT
               current_liters,
               inventory_value,
               CASE WHEN current_liters = 0 THEN 0::numeric ELSE inventory_value / current_liters END AS exact_avg
             FROM fuel_tanks WHERE id = $1
           ),
           issue AS (
             SELECT
               current_liters,
               inventory_value,
               ($2::numeric > current_liters) AS insufficient,
               ROUND(exact_avg, 4) AS unit_cost,
               CASE
                 WHEN current_liters = 0 THEN 0::numeric
                 WHEN $2::numeric = current_liters THEN -inventory_value
                 ELSE -LEAST(ROUND(exact_avg * $2::numeric, 4), inventory_value)
               END AS value_delta
             FROM basis
           )
           SELECT
             insufficient,
             unit_cost::NUMERIC(12,4)::text AS unit_cost,
             value_delta::NUMERIC(14,4)::text AS value_delta,
             ROUND(ABS(value_delta), 2)::NUMERIC(14,2)::text AS log_total_cost,
             (-$2::numeric)::NUMERIC(10,3)::text AS liters_delta,
             (current_liters - $2::numeric)::NUMERIC(10,3)::text AS new_liters,
             (inventory_value + value_delta)::NUMERIC(14,4)::text AS new_value
           FROM issue`,
          [data.tankId, data.liters]
        );
        if (calcRows[0].insufficient) {
          throw new ConflictError(
            `Insufficient stock in ${tank.tank_code}. Available: ${tank.current_liters} L, requested: ${data.liters} L.`,
            'INSUFFICIENT_TANK_STOCK'
          );
        }
        const calc = calcRows[0];

        const fueledAt = data.fueledAt || new Date().toISOString();
        const meterReadingId = await recordChronologicalRefuelMeter(client, {
          equipment,
          meterValue: data.meterValue ?? null,
          fueledAt,
          jobId,
          actorUserId: auth.userId,
        });

        const fuelLogNo = await generateFuelLogNo(client, fueledAt);
        const { rows: logRows } = await client.query(
          `INSERT INTO fuel_logs
             (fuel_log_no, source_type, tank_id, purchase_id, equipment_id, operator_id, job_id,
              meter_reading_id, meter_value, liters, unit_cost_snapshot, total_cost_snapshot,
              is_full_tank, fueled_at, status, idempotency_key, request_hash, notes, recorded_by)
           VALUES ($1, 'DEPOT_TANK', $2, NULL, $3, $4, $5,
                   $6, $7::numeric, $8::numeric, $9::numeric, $10::numeric,
                   $11, $12::timestamptz, 'POSTED', $13, $14, $15, $16)
           RETURNING id`,
          [
            fuelLogNo,
            data.tankId,
            data.equipmentId,
            operatorId,
            jobId,
            meterReadingId,
            data.meterValue ?? null,
            data.liters,
            calc.unit_cost,
            calc.log_total_cost,
            Boolean(data.isFullTank),
            fueledAt,
            data.idempotencyKey ?? null,
            requestHash,
            data.notes ?? null,
            auth.userId,
          ]
        );

        await client.query(
          `UPDATE fuel_tanks
              SET current_liters = $2::numeric,
                  inventory_value = $3::numeric,
                  updated_by = $4
            WHERE id = $1`,
          [data.tankId, calc.new_liters, calc.new_value, auth.userId]
        );

        await client.query(
          `INSERT INTO fuel_stock_movements
             (tank_id, movement_type, liters_delta, value_delta, balance_after, value_balance_after,
              unit_cost, fuel_log_id, created_by)
           VALUES ($1, 'ISSUE_OUT', $2::numeric, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7, $8)`,
          [
            data.tankId,
            calc.liters_delta,
            calc.value_delta,
            calc.new_liters,
            calc.new_value,
            calc.unit_cost,
            logRows[0].id,
            auth.userId,
          ]
        );

        // Audit record avoids leaking unauthorized financial data when read later; we log operational metadata only for operators
        await recordMasterDataAudit(client, {
          entityType: 'FUEL_LOG',
          entityId: logRows[0].id,
          action: 'FUEL_DEPOT_ISSUE_POSTED',
          actorUserId: auth.userId,
          changes: {
            after: {
              fuelLogNo,
              sourceType: 'DEPOT_TANK',
              tankId: String(data.tankId),
              equipmentId: String(data.equipmentId),
              operatorId,
              jobId,
              liters: data.liters,
              meterValue: data.meterValue ?? null,
              isFullTank: Boolean(data.isFullTank),
            },
          },
        });

        const full = await fetchFuelLogById(client, logRows[0].id);
        return {
          idempotentReplay: false,
          log: toFuelLogDto(full, { stripFinancials }),
        };
      }, db);
    },

    async createDirectRefuel(data, auth) {
      const opOnly = isOperatorOnly(auth.roles);
      const isMgmt = isManagementRole(auth.roles);
      const stripFinancials = opOnly || !isMgmt;

      // Decision D3: Credit purchases require desk management (OWNER / MANAGER)
      if (data.paymentMethod === 'CREDIT' && !isMgmt) {
        throw new ForbiddenError(
          'Credit fuel purchases must be recorded or authorized by Owner or Manager.',
          'CREDIT_PURCHASE_REQUIRES_MANAGER'
        );
      }
      // Decision D3: Operators MUST provide supporting receipt/reference for direct pump fills
      if (opOnly && !data.receiptRef) {
        throw new BadRequestError(
          'A supporting receipt or pump slip reference is required for direct refueling.',
          undefined,
          'RECEIPT_REF_REQUIRED'
        );
      }

      const requestHash = data.idempotencyKey
        ? computeRequestHash({
            op: 'DIRECT_REFUEL',
            supplierId: data.supplierId ?? null,
            receiptRef: data.receiptRef ?? null,
            unitPrice: data.unitPrice,
            paymentMethod: data.paymentMethod,
            equipmentId: data.equipmentId,
            operatorId: data.operatorId ?? null,
            jobId: data.jobId ?? null,
            bookingId: data.bookingId ?? null,
            liters: data.liters,
            meterValue: data.meterValue ?? null,
            isFullTank: Boolean(data.isFullTank),
            fueledAt: data.fueledAt ?? null,
            notes: data.notes ?? null,
          })
        : null;

      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: existing } = await client.query(
            `SELECT * FROM fuel_logs WHERE idempotency_key = $1`,
            [data.idempotencyKey]
          );
          if (existing.length > 0) {
            if (existing[0].request_hash !== requestHash) {
              throw new ConflictError(
                'This idempotency key was already used with a different direct refueling payload.',
                'IDEMPOTENCY_KEY_REUSE_MISMATCH'
              );
            }
            if (opOnly) {
              const op = await resolveActiveOperator(client, auth.userId);
              if (String(existing[0].operator_id) !== String(op.id)) {
                throw new ForbiddenError('You are not authorized to access this fuel log.');
              }
            }
            const full = await fetchFuelLogById(client, existing[0].id);
            return { idempotentReplay: true, log: toFuelLogDto(full, { stripFinancials }) };
          }
        }

        // Global Lock Order (aligned with jobs.service.js): jobs FOR SHARE -> operators FOR SHARE -> equipment FOR UPDATE
        await assertSupplierActive(client, data.supplierId);
        const { jobId, operatorId } = await validateFuelRelationships(client, {
          equipmentId: data.equipmentId,
          jobId: data.jobId,
          bookingId: data.bookingId,
          requestedOperatorId: data.operatorId,
          auth,
        });
        const equipment = await lockAndValidateFuelEquipment(client, data.equipmentId);

        const totalCost = await computeExactMultiply(client, data.liters, data.unitPrice, 2);
        const fueledAt = data.fueledAt || new Date().toISOString();
        const isCredit = data.paymentMethod === 'CREDIT';

        const meterReadingId = await recordChronologicalRefuelMeter(client, {
          equipment,
          meterValue: data.meterValue ?? null,
          fueledAt,
          jobId,
          actorUserId: auth.userId,
        });

        const purchaseNo = await generateFuelPurchaseNo(client, fueledAt);
        const { rows: pRows } = await client.query(
          `INSERT INTO fuel_purchases
             (purchase_no, purchase_type, tank_id, supplier_id, receipt_ref,
              liters, unit_price, total_cost, payment_method, payment_status,
              settled_method, paid_at, purchased_at, status, idempotency_key, request_hash, notes, recorded_by)
           VALUES ($1, 'DIRECT_FILL', NULL, $2, $3,
                   $4::numeric, $5::numeric, $6::numeric, $7, $8,
                   $9, $10, $11::timestamptz, 'POSTED', NULL, NULL, $12, $13)
           RETURNING id`,
          [
            purchaseNo,
            data.supplierId ?? null,
            data.receiptRef ?? null,
            data.liters,
            data.unitPrice,
            totalCost,
            data.paymentMethod,
            isCredit ? 'UNPAID' : 'PAID',
            isCredit ? null : data.paymentMethod,
            isCredit ? null : fueledAt,
            fueledAt,
            data.notes ?? null,
            auth.userId,
          ]
        );

        const fuelLogNo = await generateFuelLogNo(client, fueledAt);
        const { rows: logRows } = await client.query(
          `INSERT INTO fuel_logs
             (fuel_log_no, source_type, tank_id, purchase_id, equipment_id, operator_id, job_id,
              meter_reading_id, meter_value, liters, unit_cost_snapshot, total_cost_snapshot,
              is_full_tank, fueled_at, status, idempotency_key, request_hash, notes, recorded_by)
           VALUES ($1, 'DIRECT_PURCHASE', NULL, $2, $3, $4, $5,
                   $6, $7::numeric, $8::numeric, $9::numeric, $10::numeric,
                   $11, $12::timestamptz, 'POSTED', $13, $14, $15, $16)
           RETURNING id`,
          [
            fuelLogNo,
            pRows[0].id,
            data.equipmentId,
            operatorId,
            jobId,
            meterReadingId,
            data.meterValue ?? null,
            data.liters,
            data.unitPrice,
            totalCost,
            Boolean(data.isFullTank),
            fueledAt,
            data.idempotencyKey ?? null,
            requestHash,
            data.notes ?? null,
            auth.userId,
          ]
        );

        await recordMasterDataAudit(client, {
          entityType: 'FUEL_LOG',
          entityId: logRows[0].id,
          action: 'FUEL_DIRECT_REFUEL_POSTED',
          actorUserId: auth.userId,
          changes: {
            after: {
              fuelLogNo,
              purchaseNo,
              sourceType: 'DIRECT_PURCHASE',
              equipmentId: String(data.equipmentId),
              operatorId,
              jobId,
              liters: data.liters,
              receiptRef: data.receiptRef ?? null,
              meterValue: data.meterValue ?? null,
              isFullTank: Boolean(data.isFullTank),
            },
          },
        });

        const full = await fetchFuelLogById(client, logRows[0].id);
        return {
          idempotentReplay: false,
          log: toFuelLogDto(full, { stripFinancials }),
        };
      }, db);
    },

    async reverseFuelLog(logId, { reason }, auth) {
      return withTransaction(async (client) => {
        // Peek IDs first to respect strict lock ordering (fuel_tanks -> fuel_purchases -> fuel_logs)
        const { rows: peek } = await client.query(
          `SELECT source_type, tank_id, purchase_id FROM fuel_logs WHERE id = $1`,
          [logId]
        );
        if (peek.length === 0) throw new NotFoundError('Fuel log not found.', 'FUEL_LOG_NOT_FOUND');

        let tank = null;
        if (peek[0].tank_id) {
          const { rows: tankRows } = await client.query(
            `SELECT * FROM fuel_tanks WHERE id = $1 FOR UPDATE`,
            [peek[0].tank_id]
          );
          tank = tankRows[0];
        }
        let requiresExternalRefundCheck = false;
        let pairedPurchaseInfo = null;
        if (peek[0].purchase_id) {
          const { rows: pLockRows } = await client.query(
            `SELECT id, payment_status, payment_method, settled_method, total_cost FROM fuel_purchases WHERE id = $1 FOR UPDATE`,
            [peek[0].purchase_id]
          );
          pairedPurchaseInfo = pLockRows[0] || null;
        }

        const { rows: logRows } = await client.query(`SELECT * FROM fuel_logs WHERE id = $1 FOR UPDATE`, [logId]);
        const log = logRows[0];
        if (log.status === 'REVERSED') {
          throw new ConflictError('This fuel log has already been reversed.', 'FUEL_RECORD_ALREADY_REVERSED');
        }
        // Phase A financial integrity guard: never erase a PAID direct pump payment without a refund workflow.
        if (log.source_type === 'DIRECT_PURCHASE' && pairedPurchaseInfo?.payment_status === 'PAID') {
          throw new ConflictError(
            `Cannot reverse ${log.fuel_log_no} because its direct pump purchase is already PAID (₹${pairedPurchaseInfo.total_cost}). Reversing a paid purchase would erase historical cash outflow without a supplier refund record.`,
            'PAID_PURCHASE_REVERSAL_BLOCKED'
          );
        }

        await client.query(
          `UPDATE fuel_logs
              SET status = 'REVERSED',
                  reversal_reason = $2,
                  reversed_by = $3,
                  reversed_at = now()
            WHERE id = $1`,
          [logId, reason, auth.userId]
        );

        if (log.source_type === 'DEPOT_TANK') {
          const { rows: origOutRows } = await client.query(
            `SELECT * FROM fuel_stock_movements
              WHERE fuel_log_id = $1 AND movement_type = 'ISSUE_OUT'
              LIMIT 1`,
            [logId]
          );
          if (origOutRows.length === 0) {
            throw new ConflictError('Original depot issue movement not found.', 'MOVEMENT_MISSING');
          }
          const origOut = origOutRows[0];

          const { rows: revCalc } = await client.query(
            `SELECT
               ($1::numeric + ABS($2::numeric) > $3::numeric) AS over_capacity,
               ABS($2::numeric)::NUMERIC(10,3)::text AS rev_liters_delta,
               ABS($4::numeric)::NUMERIC(14,4)::text AS rev_value_delta,
               ($1::numeric + ABS($2::numeric))::NUMERIC(10,3)::text AS new_liters,
               ($5::numeric + ABS($4::numeric))::NUMERIC(14,4)::text AS new_value`,
            [tank.current_liters, origOut.liters_delta, tank.capacity_liters, origOut.value_delta, tank.inventory_value]
          );
          if (revCalc[0].over_capacity) {
            throw new ConflictError(
              `Restoring ${revCalc[0].rev_liters_delta} L would exceed tank ${tank.tank_code} capacity (${tank.capacity_liters} L).`,
              'TANK_CAPACITY_EXCEEDED'
            );
          }

          await client.query(
            `UPDATE fuel_tanks
                SET current_liters = $2::numeric,
                    inventory_value = $3::numeric,
                    updated_by = $4
              WHERE id = $1`,
            [tank.id, revCalc[0].new_liters, revCalc[0].new_value, auth.userId]
          );

          await client.query(
            `INSERT INTO fuel_stock_movements
               (tank_id, movement_type, liters_delta, value_delta, balance_after, value_balance_after,
                unit_cost, fuel_log_id, reverses_movement_id, reason, created_by)
             VALUES ($1, 'ISSUE_REVERSAL_IN', $2::numeric, $3::numeric, $4::numeric, $5::numeric,
                     $6::numeric, $7, $8, $9, $10)`,
            [
              tank.id,
              revCalc[0].rev_liters_delta,
              revCalc[0].rev_value_delta,
              revCalc[0].new_liters,
              revCalc[0].new_value,
              origOut.unit_cost,
              logId,
              origOut.id,
              reason,
              auth.userId,
            ]
          );
        } else {
          // DIRECT_PURCHASE: atomically reverse the 1:1 paired purchase record
          requiresExternalRefundCheck = pairedPurchaseInfo?.payment_status === 'PAID';
          await client.query(
            `UPDATE fuel_purchases
                SET status = 'REVERSED',
                    reversal_reason = $2,
                    reversed_by = $3,
                    reversed_at = now()
              WHERE id = $1`,
            [log.purchase_id, reason, auth.userId]
          );
        }

        await recordMasterDataAudit(client, {
          entityType: 'FUEL_LOG',
          entityId: logId,
          action: 'FUEL_LOG_REVERSED',
          actorUserId: auth.userId,
          reason,
          changes: {
            after: {
              fuelLogNo: log.fuel_log_no,
              sourceType: log.source_type,
              liters: String(log.liters),
              ...(log.source_type === 'DIRECT_PURCHASE'
                ? {
                    wasPaid: requiresExternalRefundCheck,
                    paidAmount: requiresExternalRefundCheck ? String(pairedPurchaseInfo.total_cost) : null,
                    settledMethod: requiresExternalRefundCheck
                      ? (pairedPurchaseInfo.settled_method || pairedPurchaseInfo.payment_method)
                      : null,
                    refundHandling: requiresExternalRefundCheck ? 'EXTERNAL_REFUND_CHECK_REQUIRED' : 'NOT_APPLICABLE',
                  }
                : {}),
            },
          },
        });

        const full = await fetchFuelLogById(client, logId);
        return {
          log: toFuelLogDto(full, { stripFinancials: false }),
          requiresExternalRefundCheck,
        };
      }, db);
    },

    // --- Consumption Report ---
    async getConsumptionReport(filters, auth) {
      if (isOperatorOnly(auth.roles)) {
        throw new ForbiddenError('Consumption and cost reports are restricted to desk roles.');
      }
      const rows = await fetchConsumptionReport(db, filters);
      const canSeeFinancial = isManagementRole(auth.roles);
      return {
        canSeeFinancial,
        period: { from: filters.from || null, to: filters.to || null },
        equipment: rows.map((r) => {
          if (canSeeFinancial) return r;
          const { fuelCost, measuredCost, avgCostPerHour, ...opsOnly } = r;
          return opsOnly;
        }),
      };
    },
  };
}
