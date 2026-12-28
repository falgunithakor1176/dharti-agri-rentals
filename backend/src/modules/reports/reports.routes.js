import { Router } from 'express';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  // Neutralize CSV formula injection (=, +, -, @)
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function createReportsRouter({ db, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Role-scoped live PostgreSQL operational & financial overview
  router.get('/overview', requireAnyRole('OWNER', 'MANAGER', 'STAFF'), async (req, res) => {
    const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : null;
    const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : null;
    const canSeeFinancial = req.auth.roles.includes('OWNER');
    const isMgmt = canSeeFinancial || req.auth.roles.includes('MANAGER');

    const dateFilter = (col, params) => {
      const conds = [];
      if (from) { params.push(from); conds.push(`(${col} AT TIME ZONE 'Asia/Kolkata')::date >= $${params.length}::date`); }
      if (to) { params.push(to); conds.push(`(${col} AT TIME ZONE 'Asia/Kolkata')::date <= $${params.length}::date`); }
      return conds.length ? `AND ${conds.join(' AND ')}` : '';
    };

    const invParams = [];
    const invDate = dateFilter('i.issued_at', invParams);
    const payParams = [];
    const payDate = dateFilter('p.paid_at', payParams);
    const fuelParams = [];
    const fuelDate = dateFilter('fl.fueled_at', fuelParams);
    const mtParams = [];
    const mtDate = dateFilter('t.verified_at', mtParams);
    const wgParams = [];
    const wgDate = dateFilter('w.work_date', wgParams);

    const [opsRes, revRes, payRes, fuelRes, maintRes, wageRes, subRes, toolRes, utilRes] = await Promise.all([
      db.query(`
        SELECT
          (SELECT COUNT(*)::int FROM bookings WHERE status = 'PENDING') AS pending_bookings,
          (SELECT COUNT(*)::int FROM bookings WHERE status = 'SCHEDULED') AS scheduled_bookings,
          (SELECT COUNT(*)::int FROM jobs WHERE status = 'IN_PROGRESS') AS active_jobs,
          (SELECT COUNT(*)::int FROM jobs WHERE status = 'COMPLETED' AND confirmation_status = 'PENDING') AS pending_confirmations,
          (SELECT COUNT(*)::int FROM jobs WHERE confirmation_status = 'DISPUTED') AS disputed_jobs,
          (SELECT COUNT(*)::int FROM maintenance_tickets WHERE status IN ('REPORTED','ASSIGNED','IN_PROGRESS','READY_FOR_VERIFICATION')) AS open_maintenance,
          (SELECT COUNT(*)::int FROM tool_rentals WHERE status IN ('CHECKED_OUT','PARTIALLY_RETURNED')) AS active_tool_rentals,
          (SELECT COUNT(*)::int FROM farmer_follow_ups WHERE status = 'PENDING') AS pending_follow_ups,
          (SELECT COUNT(*)::int FROM equipment WHERE is_active = true AND status = 'IN_SERVICE') AS equipment_in_service,
          (SELECT COUNT(*)::int FROM equipment WHERE is_active = true AND status = 'OUT_OF_SERVICE') AS equipment_out_of_service,
          (SELECT COUNT(*)::int FROM operators WHERE is_active = true AND employment_status = 'ACTIVE') AS active_operators
      `),
      db.query(
        `SELECT
           COALESCE(SUM(i.total_amount) FILTER (WHERE i.booking_id IS NOT NULL), 0)::NUMERIC(14,2)::text AS machine_rental_billed,
           COALESCE(SUM(i.total_amount) FILTER (WHERE i.tool_rental_id IS NOT NULL), 0)::NUMERIC(14,2)::text AS tool_rental_billed,
           COALESCE(SUM(i.total_amount), 0)::NUMERIC(14,2)::text AS total_billed,
           COALESCE(SUM(vb.balance_due), 0)::NUMERIC(14,2)::text AS outstanding_dues,
           COALESCE(SUM(vb.credited_amount), 0)::NUMERIC(14,2)::text AS total_credit_notes
         FROM invoices i
         JOIN v_invoice_balance vb ON vb.invoice_id = i.id
        WHERE i.status = 'ISSUED' ${invDate}`,
        invParams
      ),
      db.query(
        `SELECT
           COALESCE(SUM(p.amount) FILTER (WHERE p.payment_kind = 'INVOICE_PAYMENT'), 0)::NUMERIC(14,2)::text AS invoice_collections,
           COALESCE(SUM(p.amount) FILTER (WHERE p.payment_kind = 'DEPOSIT_RECEIVED'), 0)::NUMERIC(14,2)::text AS deposits_received,
           COALESCE(SUM(p.amount) FILTER (WHERE p.payment_kind = 'DEPOSIT_REFUND'), 0)::NUMERIC(14,2)::text AS deposits_refunded
         FROM payments p
        WHERE 1=1 ${payDate}`,
        payParams
      ),
      db.query(
        `SELECT COALESCE(SUM(fl.total_cost_snapshot), 0)::NUMERIC(14,2)::text AS diesel_expense,
                COALESCE(SUM(fl.liters), 0)::NUMERIC(12,3)::text AS diesel_liters
           FROM fuel_logs fl
          WHERE fl.status = 'POSTED' ${fuelDate}`,
        fuelParams
      ),
      db.query(
        `SELECT
           COALESCE(SUM(t.labor_cost + t.external_service_cost + COALESCE(pc.cost, 0)), 0)::NUMERIC(14,2)::text AS maintenance_expense
           FROM maintenance_tickets t
           LEFT JOIN (
             SELECT ticket_id, SUM(total_cost_snapshot)::NUMERIC(14,2) AS cost
               FROM maintenance_parts_used WHERE status = 'POSTED' GROUP BY ticket_id
           ) pc ON pc.ticket_id = t.id
          WHERE t.status = 'CLOSED' ${mtDate}`,
        mtParams
      ),
      db.query(
        `SELECT
           COALESCE(SUM(w.net_amount) FILTER (WHERE w.status <> 'PAID'), 0)::NUMERIC(14,2)::text AS wages_payable,
           COALESCE(SUM(w.paid_amount) FILTER (WHERE w.status = 'PAID'), 0)::NUMERIC(14,2)::text AS wages_paid,
           COALESCE(SUM(w.net_amount), 0)::NUMERIC(14,2)::text AS total_wages
         FROM operator_wage_entries w
        WHERE 1=1 ${wgDate}`,
        wgParams
      ),
      db.query(`
        SELECT COALESCE(SUM(GREATEST(COALESCE(approved_amount, claimed_amount) - received_amount, 0)), 0)::NUMERIC(14,2)::text AS subsidy_receivable,
               COALESCE(SUM(received_amount), 0)::NUMERIC(14,2)::text AS subsidy_received
          FROM subsidy_claims
         WHERE status NOT IN ('REJECTED', 'CANCELLED')
      `),
      db.query(`
        SELECT COALESCE(SUM(deposit_collected - deposit_refunded - deposit_deducted), 0)::NUMERIC(14,2)::text AS tool_deposits_held
          FROM tool_rentals
      `),
      db.query(`
        SELECT e.id, e.asset_code, e.name, ec.name AS category_name, e.status,
               COALESCE(fl.fuel_cost, 0)::NUMERIC(14,2)::text AS fuel_cost,
               COALESCE(fl.liters, 0)::NUMERIC(12,3)::text AS fuel_liters,
               COALESCE(mt.maint_cost, 0)::NUMERIC(14,2)::text AS maintenance_cost,
               COALESCE(jb.job_count, 0)::int AS jobs_completed,
               COALESCE(jb.revenue, 0)::NUMERIC(14,2)::text AS revenue
          FROM equipment e
          JOIN equipment_categories ec ON ec.id = e.category_id
          LEFT JOIN (
            SELECT equipment_id, SUM(total_cost_snapshot)::NUMERIC(14,2) AS fuel_cost, SUM(liters)::NUMERIC(12,3) AS liters
              FROM fuel_logs WHERE status = 'POSTED' GROUP BY equipment_id
          ) fl ON fl.equipment_id = e.id
          LEFT JOIN (
            SELECT t.equipment_id, SUM(t.labor_cost + t.external_service_cost + COALESCE(pc.cost, 0))::NUMERIC(14,2) AS maint_cost
              FROM maintenance_tickets t
              LEFT JOIN (SELECT ticket_id, SUM(total_cost_snapshot)::NUMERIC(14,2) AS cost FROM maintenance_parts_used WHERE status = 'POSTED' GROUP BY ticket_id) pc ON pc.ticket_id = t.id
             WHERE t.status = 'CLOSED' GROUP BY t.equipment_id
          ) mt ON mt.equipment_id = e.id
          LEFT JOIN (
            SELECT ea.equipment_id, COUNT(DISTINCT j.id)::int AS job_count, COALESCE(SUM(inv.total_amount), 0)::NUMERIC(14,2) AS revenue
              FROM equipment_assignments ea
              JOIN jobs j ON j.slot_id = ea.slot_id AND j.status = 'COMPLETED'
              LEFT JOIN invoices inv ON inv.booking_id = j.booking_id AND inv.status = 'ISSUED'
             GROUP BY ea.equipment_id
          ) jb ON jb.equipment_id = e.id
         WHERE e.is_active = true
         ORDER BY ec.kind, e.asset_code ASC
      `),
    ]);

    let operatingMargin = null;
    if (canSeeFinancial) {
      const { rows: mRows } = await db.query(
        `SELECT ($1::numeric - $2::numeric - $3::numeric - $4::numeric)::NUMERIC(14,2)::text AS margin`,
        [revRes.rows[0].total_billed, fuelRes.rows[0].diesel_expense, maintRes.rows[0].maintenance_expense, wageRes.rows[0].total_wages]
      );
      operatingMargin = mRows[0].margin;
    }

    const o = opsRes.rows[0];
    res.status(200).json({
      period: { from, to },
      canSeeFinancial,
      operations: {
        pendingBookings: o.pending_bookings,
        scheduledBookings: o.scheduled_bookings,
        activeJobs: o.active_jobs,
        pendingConfirmations: o.pending_confirmations,
        disputedJobs: o.disputed_jobs,
        openMaintenance: o.open_maintenance,
        activeToolRentals: o.active_tool_rentals,
        pendingFollowUps: o.pending_follow_ups,
        equipmentInService: o.equipment_in_service,
        equipmentOutOfService: o.equipment_out_of_service,
        activeOperators: o.active_operators,
      },
      ...(isMgmt
        ? {
            collections: {
              invoiceCollections: payRes.rows[0].invoice_collections,
              depositsReceived: payRes.rows[0].deposits_received,
              depositsRefunded: payRes.rows[0].deposits_refunded,
              toolDepositsHeld: toolRes.rows[0].tool_deposits_held,
              outstandingDues: revRes.rows[0].outstanding_dues,
            },
          }
        : {}),
      ...(canSeeFinancial
        ? {
            financials: {
              machineRentalBilled: revRes.rows[0].machine_rental_billed,
              toolRentalBilled: revRes.rows[0].tool_rental_billed,
              totalBilled: revRes.rows[0].total_billed,
              outstandingDues: revRes.rows[0].outstanding_dues,
              totalCreditNotes: revRes.rows[0].total_credit_notes,
              dieselExpense: fuelRes.rows[0].diesel_expense,
              dieselLiters: fuelRes.rows[0].diesel_liters,
              maintenanceExpense: maintRes.rows[0].maintenance_expense,
              wagesPayable: wageRes.rows[0].wages_payable,
              wagesPaid: wageRes.rows[0].wages_paid,
              totalWages: wageRes.rows[0].total_wages,
              subsidyReceivable: subRes.rows[0].subsidy_receivable,
              subsidyReceived: subRes.rows[0].subsidy_received,
              operatingMargin,
              operatingMarginDisclaimer:
                'Operating margin = Billed Rental Revenue − Fuel Expense − Closed Maintenance Expense − Operator Wages. Excludes loan EMIs, depreciation, and taxes. Not net profit.',
            },
            machinePerformance: utilRes.rows.map((r) => ({
              id: String(r.id),
              assetCode: r.asset_code,
              name: r.name,
              categoryName: r.category_name,
              status: r.status,
              fuelCost: r.fuel_cost,
              fuelLiters: r.fuel_liters,
              maintenanceCost: r.maintenance_cost,
              jobsCompleted: r.jobs_completed,
              revenue: r.revenue,
            })),
          }
        : {}),
    });
  });

  // Safe CSV Export (OWNER/MANAGER with reports:export)
  router.get('/export/invoices.csv', requirePermission('reports:export'), async (_req, res) => {
    const { rows } = await db.query(`
      SELECT i.invoice_no, i.status, i.issued_at, f.full_name AS farmer_name,
             i.total_amount, vb.credited_amount, vb.paid_amount, vb.balance_due
        FROM invoices i
        JOIN v_invoice_balance vb ON vb.invoice_id = i.id
        JOIN farmers f ON f.id = i.farmer_id
       ORDER BY i.id DESC
    `);
    const header = ['Invoice No', 'Status', 'Issued At', 'Farmer', 'Total Amount', 'Credit Notes', 'Paid Amount', 'Balance Due'].map(csvCell).join(',');
    const lines = rows.map((r) => [r.invoice_no, r.status, r.issued_at?.toISOString?.() || '', r.farmer_name, r.total_amount, r.credited_amount, r.paid_amount, r.balance_due].map(csvCell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="dharti-invoices.csv"');
    res.status(200).send([header, ...lines].join('\n'));
  });

  return router;
}
