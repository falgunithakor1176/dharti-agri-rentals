import crypto from 'node:crypto';
import { escapeLikePattern } from '../users/users.repository.js';

export function computeRequestHash(payload) {
  const canonical = JSON.stringify(sortObjectKeys(payload));
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function sortObjectKeys(value) {
  if (value === null || value === undefined || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sortObjectKeys);
  const sorted = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] !== undefined) {
      sorted[key] = sortObjectKeys(value[key]);
    }
  }
  return sorted;
}

export async function generateFuelPurchaseNo(client, whenIso = null) {
  const { rows } = await client.query(
    `SELECT 'FP-' || TO_CHAR(COALESCE($1::timestamptz, now()) AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval('fuel_purchase_no_seq')::text, 6, '0') AS doc_no`,
    [whenIso]
  );
  return rows[0].doc_no;
}

export async function generateFuelLogNo(client, whenIso = null) {
  const { rows } = await client.query(
    `SELECT 'FL-' || TO_CHAR(COALESCE($1::timestamptz, now()) AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval('fuel_log_no_seq')::text, 6, '0') AS doc_no`,
    [whenIso]
  );
  return rows[0].doc_no;
}

export async function computeExactMultiply(client, a, b, scale = 2) {
  const { rows } = await client.query(
    `SELECT ROUND($1::numeric * $2::numeric, $3::int)::text AS val`,
    [a, b, scale]
  );
  return rows[0].val;
}

export async function fetchSuppliers(db, { search = '', active = 'active', page = 1, limit = 20 }) {
  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${escapeLikePattern(search)}%`);
    const i = params.length;
    conditions.push(`(s.name ILIKE $${i} ESCAPE '\\' OR COALESCE(s.phone, '') ILIKE $${i} ESCAPE '\\')`);
  }
  if (active === 'active') conditions.push('s.is_active = true');
  else if (active === 'inactive') conditions.push('s.is_active = false');

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM fuel_suppliers s ${whereSql}`,
    params
  );
  const total = countRows[0].total;
  const offset = (page - 1) * limit;
  const { rows } = await db.query(
    `SELECT s.*,
            (SELECT COUNT(*)::int FROM fuel_purchases fp WHERE fp.supplier_id = s.id AND fp.status = 'POSTED') AS purchase_count
       FROM fuel_suppliers s
       ${whereSql}
      ORDER BY s.is_active DESC, s.name ASC, s.id ASC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { rows, total };
}

export async function fetchTankById(clientOrDb, tankId) {
  const { rows } = await clientOrDb.query(
    `SELECT * FROM v_fuel_tank_summary WHERE tank_id = $1`,
    [tankId]
  );
  return rows[0] || null;
}

export async function fetchAllTanks(db) {
  const { rows } = await db.query(
    `SELECT * FROM v_fuel_tank_summary ORDER BY is_active DESC, tank_code ASC, tank_id ASC`
  );
  return rows;
}

export async function fetchPurchases(db, filters) {
  const conditions = [];
  const params = [];

  if (filters.purchaseType && filters.purchaseType !== 'all') {
    params.push(filters.purchaseType);
    conditions.push(`p.purchase_type = $${params.length}`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`p.status = $${params.length}`);
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    params.push(filters.paymentStatus);
    conditions.push(`p.payment_status = $${params.length}`);
  }
  if (filters.supplierId) {
    params.push(filters.supplierId);
    conditions.push(`p.supplier_id = $${params.length}`);
  }
  if (filters.tankId) {
    params.push(filters.tankId);
    conditions.push(`p.tank_id = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    conditions.push(`(p.purchased_at AT TIME ZONE 'Asia/Kolkata')::date >= $${params.length}::date`);
  }
  if (filters.to) {
    params.push(filters.to);
    conditions.push(`(p.purchased_at AT TIME ZONE 'Asia/Kolkata')::date <= $${params.length}::date`);
  }
  if (filters.search) {
    params.push(`%${escapeLikePattern(filters.search)}%`);
    const i = params.length;
    conditions.push(
      `(p.purchase_no ILIKE $${i} ESCAPE '\\' OR COALESCE(p.receipt_ref, '') ILIKE $${i} ESCAPE '\\' OR COALESCE(fs.name, '') ILIKE $${i} ESCAPE '\\')`
    );
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total
       FROM fuel_purchases p
       LEFT JOIN fuel_suppliers fs ON fs.id = p.supplier_id
       ${whereSql}`,
    params
  );
  const total = countRows[0].total;
  const offset = (filters.page - 1) * filters.limit;

  const { rows } = await db.query(
    `SELECT p.*,
            t.tank_code, t.name AS tank_name,
            fs.name AS supplier_name,
            ru.full_name AS recorded_by_name,
            rvu.full_name AS reversed_by_name,
            fl.id AS linked_fuel_log_id,
            fl.fuel_log_no AS linked_fuel_log_no
       FROM fuel_purchases p
       LEFT JOIN fuel_tanks t ON t.id = p.tank_id
       LEFT JOIN fuel_suppliers fs ON fs.id = p.supplier_id
       LEFT JOIN users ru ON ru.id = p.recorded_by
       LEFT JOIN users rvu ON rvu.id = p.reversed_by
       LEFT JOIN fuel_logs fl ON fl.purchase_id = p.id
       ${whereSql}
      ORDER BY p.purchased_at DESC, p.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filters.limit, offset]
  );

  return { rows, total };
}

export const FUEL_LOG_SELECT = `
  SELECT fl.*,
         e.asset_code AS equipment_asset_code,
         e.name AS equipment_name,
         e.tracks_hours AS equipment_tracks_hours,
         ec.name AS equipment_category_name,
         t.tank_code, t.name AS tank_name,
         o.full_name AS operator_name,
         j.booking_id AS job_booking_id,
         b.booking_no,
         f.full_name AS farmer_name,
         p.purchase_no, p.receipt_ref, p.payment_method, p.payment_status,
         fs.name AS supplier_name,
         ru.full_name AS recorded_by_name,
         rvu.full_name AS reversed_by_name
    FROM fuel_logs fl
    JOIN equipment e ON e.id = fl.equipment_id
    JOIN equipment_categories ec ON ec.id = e.category_id
    LEFT JOIN fuel_tanks t ON t.id = fl.tank_id
    LEFT JOIN operators o ON o.id = fl.operator_id
    LEFT JOIN jobs j ON j.id = fl.job_id
    LEFT JOIN bookings b ON b.id = j.booking_id
    LEFT JOIN farmers f ON f.id = b.farmer_id
    LEFT JOIN fuel_purchases p ON p.id = fl.purchase_id
    LEFT JOIN fuel_suppliers fs ON fs.id = p.supplier_id
    LEFT JOIN users ru ON ru.id = fl.recorded_by
    LEFT JOIN users rvu ON rvu.id = fl.reversed_by
`;

export async function fetchFuelLogById(clientOrDb, id) {
  const { rows } = await clientOrDb.query(`${FUEL_LOG_SELECT} WHERE fl.id = $1`, [id]);
  return rows[0] || null;
}

export async function fetchFuelLogs(db, filters, { scopedOperatorId = null } = {}) {
  const conditions = [];
  const params = [];

  if (scopedOperatorId !== null) {
    params.push(scopedOperatorId);
    const opIdx = params.length;
    conditions.push(`(
      fl.operator_id = $${opIdx}
      OR EXISTS (
        SELECT 1
          FROM jobs jj
          JOIN operator_assignments oa ON oa.slot_id = jj.slot_id
         WHERE jj.id = fl.job_id
           AND oa.operator_id = $${opIdx}
      )
    )`);
  }

  if (filters.equipmentId) {
    params.push(filters.equipmentId);
    conditions.push(`fl.equipment_id = $${params.length}`);
  }
  if (filters.jobId) {
    params.push(filters.jobId);
    conditions.push(`fl.job_id = $${params.length}`);
  }
  if (filters.operatorId) {
    params.push(filters.operatorId);
    conditions.push(`fl.operator_id = $${params.length}`);
  }
  if (filters.tankId) {
    params.push(filters.tankId);
    conditions.push(`fl.tank_id = $${params.length}`);
  }
  if (filters.sourceType && filters.sourceType !== 'all') {
    params.push(filters.sourceType);
    conditions.push(`fl.source_type = $${params.length}`);
  }
  if (filters.status && filters.status !== 'all') {
    params.push(filters.status);
    conditions.push(`fl.status = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    conditions.push(`(fl.fueled_at AT TIME ZONE 'Asia/Kolkata')::date >= $${params.length}::date`);
  }
  if (filters.to) {
    params.push(filters.to);
    conditions.push(`(fl.fueled_at AT TIME ZONE 'Asia/Kolkata')::date <= $${params.length}::date`);
  }
  if (filters.search) {
    params.push(`%${escapeLikePattern(filters.search)}%`);
    const i = params.length;
    conditions.push(`(
      fl.fuel_log_no ILIKE $${i} ESCAPE '\\'
      OR e.asset_code ILIKE $${i} ESCAPE '\\'
      OR e.name ILIKE $${i} ESCAPE '\\'
      OR COALESCE(b.booking_no, '') ILIKE $${i} ESCAPE '\\'
      OR COALESCE(o.full_name, '') ILIKE $${i} ESCAPE '\\'
      OR COALESCE(p.receipt_ref, '') ILIKE $${i} ESCAPE '\\'
    )`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total
       FROM fuel_logs fl
       JOIN equipment e ON e.id = fl.equipment_id
       LEFT JOIN operators o ON o.id = fl.operator_id
       LEFT JOIN jobs j ON j.id = fl.job_id
       LEFT JOIN bookings b ON b.id = j.booking_id
       LEFT JOIN fuel_purchases p ON p.id = fl.purchase_id
       ${whereSql}`,
    params
  );
  const total = countRows[0].total;
  const offset = (filters.page - 1) * filters.limit;

  const { rows } = await db.query(
    `${FUEL_LOG_SELECT}
     ${whereSql}
     ORDER BY fl.fueled_at DESC, fl.id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filters.limit, offset]
  );
  return { rows, total };
}

export async function fetchStockMovements(db, tankId, { movementType = 'all', page = 1, limit = 25 }) {
  const conditions = ['m.tank_id = $1'];
  const params = [tankId];

  if (movementType && movementType !== 'all') {
    params.push(movementType);
    conditions.push(`m.movement_type = $${params.length}`);
  }
  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM fuel_stock_movements m ${whereSql}`,
    params
  );
  const total = countRows[0].total;
  const offset = (page - 1) * limit;
  const { rows } = await db.query(
    `SELECT m.*,
            p.purchase_no,
            fl.fuel_log_no,
            u.full_name AS created_by_name
       FROM fuel_stock_movements m
       LEFT JOIN fuel_purchases p ON p.id = m.purchase_id
       LEFT JOIN fuel_logs fl ON fl.id = m.fuel_log_id
       LEFT JOIN users u ON u.id = m.created_by
       ${whereSql}
      ORDER BY m.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  return { rows, total };
}

/**
 * Pure PostgreSQL NUMERIC financial & inventory reconciliation summary.
 * Strictly separates:
 *  - purchased value vs actual cash paid vs unpaid supplier liabilities
 *  - depot inventory value (opening + bulk + gains - net issues - shortages - returns)
 *  - machine operating fuel expense (direct fills + net depot issues; NEVER double-counts bulk!)
 *  - legacy jobs.diesel_liters (reported separately as deprecated historical estimates)
 */
export async function fetchFuelReconciliationSummary(db, { from = null, to = null } = {}) {
  const pConds = ["status = 'POSTED'"];
  const pParams = [];
  if (from) {
    pParams.push(from);
    pConds.push(`(purchased_at AT TIME ZONE 'Asia/Kolkata')::date >= $${pParams.length}::date`);
  }
  if (to) {
    pParams.push(to);
    pConds.push(`(purchased_at AT TIME ZONE 'Asia/Kolkata')::date <= $${pParams.length}::date`);
  }

  const lConds = ["status = 'POSTED'"];
  const lParams = [];
  if (from) {
    lParams.push(from);
    lConds.push(`(fueled_at AT TIME ZONE 'Asia/Kolkata')::date >= $${lParams.length}::date`);
  }
  if (to) {
    lParams.push(to);
    lConds.push(`(fueled_at AT TIME ZONE 'Asia/Kolkata')::date <= $${lParams.length}::date`);
  }

  const cConds = ["status = 'POSTED'", "payment_status = 'PAID'", "paid_at IS NOT NULL"];
  const cParams = [];
  if (from) {
    cParams.push(from);
    cConds.push(`(paid_at AT TIME ZONE 'Asia/Kolkata')::date >= $${cParams.length}::date`);
  }
  if (to) {
    cParams.push(to);
    cConds.push(`(paid_at AT TIME ZONE 'Asia/Kolkata')::date <= $${cParams.length}::date`);
  }

  const { rows: purchaseAgg } = await db.query(
    `SELECT
       COALESCE(SUM(liters) FILTER (WHERE purchase_type = 'DEPOT_BULK'), 0)::NUMERIC(12,3)::text AS bulk_purchased_liters,
       COALESCE(SUM(total_cost) FILTER (WHERE purchase_type = 'DEPOT_BULK'), 0)::NUMERIC(14,2)::text AS bulk_purchased_value,
       COALESCE(SUM(liters) FILTER (WHERE purchase_type = 'DIRECT_FILL'), 0)::NUMERIC(12,3)::text AS direct_purchased_liters,
       COALESCE(SUM(total_cost) FILTER (WHERE purchase_type = 'DIRECT_FILL'), 0)::NUMERIC(14,2)::text AS direct_purchased_value,
       COALESCE(SUM(liters), 0)::NUMERIC(12,3)::text AS total_purchased_liters,
       COALESCE(SUM(total_cost), 0)::NUMERIC(14,2)::text AS total_purchased_value,
       COALESCE(SUM(total_cost) FILTER (WHERE payment_status = 'PAID'), 0)::NUMERIC(14,2)::text AS paid_purchase_value,
       COALESCE(SUM(total_cost) FILTER (WHERE payment_status = 'UNPAID'), 0)::NUMERIC(14,2)::text AS unpaid_supplier_liabilities,
       COUNT(*) FILTER (WHERE payment_status = 'UNPAID')::int AS unpaid_purchase_count
     FROM fuel_purchases
    WHERE ${pConds.join(' AND ')}`,
    pParams
  );

  // Actual cash/UPI outflow strictly by payment settlement timestamp (`paid_at`), NOT `purchased_at`
  const { rows: cashOutflowAgg } = await db.query(
    `SELECT
       COALESCE(SUM(total_cost), 0)::NUMERIC(14,2)::text AS actual_cash_paid,
       COALESCE(SUM(total_cost) FILTER (WHERE COALESCE(settled_method, payment_method) = 'CASH'), 0)::NUMERIC(14,2)::text AS cash_paid,
       COALESCE(SUM(total_cost) FILTER (WHERE COALESCE(settled_method, payment_method) = 'UPI'), 0)::NUMERIC(14,2)::text AS upi_paid,
       COUNT(*)::int AS paid_purchase_count
     FROM fuel_purchases
    WHERE ${cConds.join(' AND ')}`,
    cParams
  );

  const { rows: logAgg } = await db.query(
    `SELECT
       COALESCE(SUM(liters) FILTER (WHERE source_type = 'DEPOT_TANK'), 0)::NUMERIC(12,3)::text AS depot_issued_liters,
       COALESCE(SUM(total_cost_snapshot) FILTER (WHERE source_type = 'DEPOT_TANK'), 0)::NUMERIC(14,2)::text AS depot_issued_value,
       COALESCE(SUM(liters) FILTER (WHERE source_type = 'DIRECT_PURCHASE'), 0)::NUMERIC(12,3)::text AS direct_issued_liters,
       COALESCE(SUM(total_cost_snapshot) FILTER (WHERE source_type = 'DIRECT_PURCHASE'), 0)::NUMERIC(14,2)::text AS direct_issued_value,
       COALESCE(SUM(liters), 0)::NUMERIC(12,3)::text AS total_issued_liters,
       COALESCE(SUM(total_cost_snapshot), 0)::NUMERIC(14,2)::text AS total_machine_fuel_expense,
       COUNT(*)::int AS log_count
     FROM fuel_logs
    WHERE ${lConds.join(' AND ')}`,
    lParams
  );

  // All-time depot inventory reconciliation (exact in PostgreSQL NUMERIC(14,4))
  const { rows: tankAgg } = await db.query(`
    SELECT
      COUNT(*) FILTER (WHERE is_active)::int AS active_tank_count,
      COUNT(*)::int AS total_tank_count,
      COUNT(*) FILTER (WHERE is_low_stock)::int AS low_stock_tank_count,
      COALESCE(SUM(capacity_liters) FILTER (WHERE is_active), 0)::NUMERIC(12,3)::text AS total_capacity_liters,
      COALESCE(SUM(current_liters), 0)::NUMERIC(12,3)::text AS current_liters,
      COALESCE(SUM(inventory_value), 0)::NUMERIC(14,4)::text AS inventory_value
    FROM v_fuel_tank_summary
  `);

  const { rows: ledgerAgg } = await db.query(`
    SELECT
      COALESCE(SUM(liters_delta) FILTER (WHERE movement_type = 'OPENING_STOCK_IN'), 0)::NUMERIC(12,3)::text AS opening_liters,
      COALESCE(SUM(value_delta) FILTER (WHERE movement_type = 'OPENING_STOCK_IN'), 0)::NUMERIC(14,4)::text AS opening_value,
      COALESCE(SUM(liters_delta) FILTER (WHERE movement_type IN ('PURCHASE_IN', 'PURCHASE_REVERSAL_OUT')), 0)::NUMERIC(12,3)::text AS net_bulk_liters,
      COALESCE(SUM(value_delta) FILTER (WHERE movement_type IN ('PURCHASE_IN', 'PURCHASE_REVERSAL_OUT')), 0)::NUMERIC(14,4)::text AS net_bulk_value,
      COALESCE(SUM(liters_delta) FILTER (WHERE movement_type = 'ADJUSTMENT_IN'), 0)::NUMERIC(12,3)::text AS gain_liters,
      COALESCE(SUM(value_delta) FILTER (WHERE movement_type = 'ADJUSTMENT_IN'), 0)::NUMERIC(14,4)::text AS gain_value,
      COALESCE(ABS(SUM(liters_delta) FILTER (WHERE movement_type IN ('ISSUE_OUT', 'ISSUE_REVERSAL_IN'))), 0)::NUMERIC(12,3)::text AS net_issued_liters,
      COALESCE(ABS(SUM(value_delta) FILTER (WHERE movement_type IN ('ISSUE_OUT', 'ISSUE_REVERSAL_IN'))), 0)::NUMERIC(14,4)::text AS net_issued_value,
      COALESCE(ABS(SUM(liters_delta) FILTER (WHERE movement_type = 'ADJUSTMENT_OUT')), 0)::NUMERIC(12,3)::text AS shortage_liters,
      COALESCE(ABS(SUM(value_delta) FILTER (WHERE movement_type = 'ADJUSTMENT_OUT')), 0)::NUMERIC(14,4)::text AS shortage_value,
      COALESCE(ABS(SUM(liters_delta) FILTER (WHERE movement_type = 'SUPPLIER_RETURN_OUT')), 0)::NUMERIC(12,3)::text AS return_liters,
      COALESCE(ABS(SUM(value_delta) FILTER (WHERE movement_type = 'SUPPLIER_RETURN_OUT')), 0)::NUMERIC(14,4)::text AS return_value,
      COALESCE(SUM(liters_delta), 0)::NUMERIC(12,3)::text AS ledger_liters_balance,
      COALESCE(SUM(value_delta), 0)::NUMERIC(14,4)::text AS ledger_value_balance
    FROM fuel_stock_movements
  `);

  const { rows: diffCheck } = await db.query(
    `SELECT
       ($1::numeric - $2::numeric)::NUMERIC(12,3)::text AS liters_variance,
       ($3::numeric - $4::numeric)::NUMERIC(14,4)::text AS value_variance,
       ($1::numeric = $2::numeric AND $3::numeric = $4::numeric) AS is_tank_ledger_balanced,
       (($5::numeric + $6::numeric) = $7::numeric) AS is_purchase_cash_balanced`,
    [
      tankAgg[0].current_liters,
      ledgerAgg[0].ledger_liters_balance,
      tankAgg[0].inventory_value,
      ledgerAgg[0].ledger_value_balance,
      purchaseAgg[0].paid_purchase_value,
      purchaseAgg[0].unpaid_supplier_liabilities,
      purchaseAgg[0].total_purchased_value,
    ]
  );

  const { rows: legacyRows } = await db.query(
    `SELECT COALESCE(SUM(diesel_liters), 0)::NUMERIC(12,2)::text AS legacy_job_estimate_liters,
            COUNT(*) FILTER (WHERE diesel_liters > 0)::int AS legacy_job_count
       FROM jobs`
  );

  return {
    purchase: purchaseAgg[0],
    cashOutflow: cashOutflowAgg[0],
    logs: logAgg[0],
    tanks: tankAgg[0],
    ledger: ledgerAgg[0],
    checks: diffCheck[0],
    legacy: legacyRows[0],
  };
}

/**
 * Computes reliable fill-to-fill consumption strictly in PostgreSQL NUMERIC.
 * A segment counts ONLY between two consecutive POSTED fills where BOTH have:
 *   is_full_tank = true AND meter_value IS NOT NULL AND end_meter > start_meter.
 * All intervening partial fills (POSTED) inside (start_fill, end_fill] are summed accurately.
 * Leading/trailing partial fills without bounding full-tank readings are reported separately
 * as unmeasured issued fuel — never fabricated into L/hr!
 */
export async function fetchConsumptionReport(db, { from = null, to = null, equipmentId = null } = {}) {
  const eqConditions = ['e.consumes_fuel = true'];
  const eqParams = [];
  if (equipmentId) {
    eqParams.push(equipmentId);
    eqConditions.push(`e.id = $${eqParams.length}`);
  }

  const { rows: equipmentRows } = await db.query(
    `SELECT e.id, e.asset_code, e.name, e.tracks_hours, e.current_hours, e.is_active, e.status,
            ec.name AS category_name
       FROM equipment e
       JOIN equipment_categories ec ON ec.id = e.category_id
      WHERE ${eqConditions.join(' AND ')}
      ORDER BY e.asset_code ASC, e.id ASC`,
    eqParams
  );

  const results = [];
  for (const eq of equipmentRows) {
    const logParams = [eq.id];
    const rangeConds = [];
    if (from) {
      logParams.push(from);
      rangeConds.push(`(fl.fueled_at AT TIME ZONE 'Asia/Kolkata')::date >= $${logParams.length}::date`);
    }
    if (to) {
      logParams.push(to);
      rangeConds.push(`(fl.fueled_at AT TIME ZONE 'Asia/Kolkata')::date <= $${logParams.length}::date`);
    }

    // Period totals (direct issued + depot issued; never sums bulk purchases or legacy jobs.diesel_liters)
    const { rows: issuedRows } = await db.query(
      `SELECT
         COALESCE(SUM(fl.liters), 0)::NUMERIC(12,3)::text AS issued_liters,
         COALESCE(SUM(fl.total_cost_snapshot), 0)::NUMERIC(14,2)::text AS fuel_cost,
         COUNT(*)::int AS fill_count,
         COUNT(*) FILTER (WHERE fl.is_full_tank AND fl.meter_value IS NOT NULL)::int AS metered_full_fill_count
       FROM fuel_logs fl
      WHERE fl.equipment_id = $1
        AND fl.status = 'POSTED'
        ${rangeConds.length ? 'AND ' + rangeConds.join(' AND ') : ''}`,
      logParams
    );

    // Fill-to-fill segments across chronological posted logs (bounded inside optional date window for end fill)
    const segParams = [eq.id];
    const endDateFilter = [];
    if (from) {
      segParams.push(from);
      endDateFilter.push(`(end_fill_at AT TIME ZONE 'Asia/Kolkata')::date >= $${segParams.length}::date`);
    }
    if (to) {
      segParams.push(to);
      endDateFilter.push(`(end_fill_at AT TIME ZONE 'Asia/Kolkata')::date <= $${segParams.length}::date`);
    }

    const { rows: segRows } = await db.query(
      `WITH ordered AS (
         SELECT
           fl.id,
           fl.fueled_at,
           fl.liters,
           fl.total_cost_snapshot,
           fl.meter_value,
           fl.is_full_tank,
           ROW_NUMBER() OVER (ORDER BY fl.fueled_at ASC, fl.id ASC) AS rn,
           SUM(fl.liters) OVER (ORDER BY fl.fueled_at ASC, fl.id ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cum_liters,
           SUM(fl.total_cost_snapshot) OVER (ORDER BY fl.fueled_at ASC, fl.id ASC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cum_cost
         FROM fuel_logs fl
         WHERE fl.equipment_id = $1
           AND fl.status = 'POSTED'
       ),
       anchors AS (
         SELECT
           id,
           rn,
           fueled_at,
           meter_value,
           cum_liters,
           cum_cost,
           LAG(rn) OVER (ORDER BY fueled_at ASC, id ASC) AS prev_rn,
           LAG(fueled_at) OVER (ORDER BY fueled_at ASC, id ASC) AS prev_at,
           LAG(meter_value) OVER (ORDER BY fueled_at ASC, id ASC) AS prev_meter,
           LAG(cum_liters) OVER (ORDER BY fueled_at ASC, id ASC) AS prev_cum_liters,
           LAG(cum_cost) OVER (ORDER BY fueled_at ASC, id ASC) AS prev_cum_cost
         FROM ordered
         WHERE is_full_tank = true
           AND meter_value IS NOT NULL
       ),
       valid_segments AS (
         SELECT
           prev_at AS start_fill_at,
           fueled_at AS end_fill_at,
           prev_meter AS start_meter,
           meter_value AS end_meter,
           (meter_value - prev_meter)::NUMERIC(12,2) AS hours_run,
           (cum_liters - prev_cum_liters)::NUMERIC(12,3) AS liters_consumed,
           (cum_cost - prev_cum_cost)::NUMERIC(14,2) AS segment_cost,
           (rn - prev_rn - 1)::int AS intervening_partial_fills
         FROM anchors
         WHERE prev_rn IS NOT NULL
           AND meter_value > prev_meter
       )
       SELECT
         COUNT(*)::int AS segment_count,
         COALESCE(SUM(hours_run), 0)::NUMERIC(12,2)::text AS measured_hours,
         COALESCE(SUM(liters_consumed), 0)::NUMERIC(12,3)::text AS measured_liters,
         COALESCE(SUM(segment_cost), 0)::NUMERIC(14,2)::text AS measured_cost,
         CASE
           WHEN COALESCE(SUM(hours_run), 0) > 0
             THEN ROUND(SUM(liters_consumed) / SUM(hours_run), 3)::NUMERIC(12,3)::text
           ELSE NULL
         END AS avg_liters_per_hour,
         CASE
           WHEN COALESCE(SUM(hours_run), 0) > 0
             THEN ROUND(SUM(segment_cost) / SUM(hours_run), 2)::NUMERIC(14,2)::text
           ELSE NULL
         END AS avg_cost_per_hour
       FROM valid_segments
       ${endDateFilter.length ? 'WHERE ' + endDateFilter.join(' AND ') : ''}`,
      segParams
    );

    const { rows: unmeasuredRow } = await db.query(
      `SELECT GREATEST($1::numeric - $2::numeric, 0)::NUMERIC(12,3)::text AS unmeasured_liters`,
      [issuedRows[0].issued_liters, segRows[0].measured_liters]
    );

    results.push({
      equipmentId: String(eq.id),
      assetCode: eq.asset_code,
      name: eq.name,
      categoryName: eq.category_name,
      tracksHours: Boolean(eq.tracks_hours),
      currentHours: eq.current_hours,
      status: eq.status,
      isActive: Boolean(eq.is_active),
      issuedLiters: issuedRows[0].issued_liters,
      fuelCost: issuedRows[0].fuel_cost,
      fillCount: issuedRows[0].fill_count,
      meteredFullFillCount: issuedRows[0].metered_full_fill_count,
      measuredSegments: segRows[0].segment_count,
      measuredHours: segRows[0].measured_hours,
      measuredLiters: segRows[0].measured_liters,
      measuredCost: segRows[0].measured_cost,
      unmeasuredLiters: unmeasuredRow[0].unmeasured_liters,
      avgLitersPerHour: segRows[0].avg_liters_per_hour,
      avgCostPerHour: segRows[0].avg_cost_per_hour,
    });
  }

  return results;
}

export async function fetchEligibleEquipment(db, { search = '', scopedOperatorId = null } = {}) {
  const conditions = ['e.is_active = true', "e.status <> 'RETIRED'", 'e.consumes_fuel = true'];
  const params = [];

  if (scopedOperatorId !== null) {
    params.push(scopedOperatorId);
    const opIdx = params.length;
    conditions.push(`EXISTS (
      SELECT 1
        FROM equipment_assignments ea
        JOIN operator_assignments oa ON oa.slot_id = ea.slot_id
        JOIN schedule_slots ss ON ss.id = ea.slot_id
        LEFT JOIN jobs j ON j.slot_id = ss.id
       WHERE ea.equipment_id = e.id
         AND oa.operator_id = $${opIdx}
         AND (
           (oa.status = 'ACTIVE' AND ea.status = 'ACTIVE' AND ss.status = 'ACTIVE')
           OR (j.status = 'IN_PROGRESS' AND ea.status = 'ACTIVE')
         )
    )`);
  }

  if (search) {
    params.push(`%${escapeLikePattern(search)}%`);
    const i = params.length;
    conditions.push(`(e.asset_code ILIKE $${i} ESCAPE '\\' OR e.name ILIKE $${i} ESCAPE '\\')`);
  }

  const { rows } = await db.query(
    `SELECT e.id, e.asset_code, e.name, e.brand_model, e.status, e.tracks_hours, e.current_hours, e.consumes_fuel,
            ec.name AS category_name
       FROM equipment e
       JOIN equipment_categories ec ON ec.id = e.category_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY e.asset_code ASC, e.id ASC
      LIMIT 100`,
    params
  );
  return rows;
}
