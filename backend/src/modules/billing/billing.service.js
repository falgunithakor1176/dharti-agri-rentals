import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import { createNotification, resolveFarmerUserId } from '../notifications/notifications.service.js';

function makeCode(prefix) {
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${stamp}-${rand}`;
}

function isDeskUser(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
}

const RECOVERABLE_BILLING_ERROR_CODES = new Set([
  'INVALID_BILLABLE_QUANTITY',
  'JOB_NOT_COMPLETED',
  'CONFIRMATION_REQUIRED',
  'JOB_DISPUTED',
]);

function formatInvoiceNo(seqVal) {
  const numStr = String(seqVal);
  const padded = numStr.length < 5 ? numStr.padStart(5, '0') : numStr;
  return `INV-${padded}`;
}

export function isRecoverableBillingError(err) {
  return Boolean(err && RECOVERABLE_BILLING_ERROR_CODES.has(err.code));
}

function buildBusinessInfo(env = {}) {
  return {
    name: env.BUSINESS_NAME || 'Dharti Agri Rentals',
    phone: env.BUSINESS_PHONE ? env.BUSINESS_PHONE.trim() : null,
    address: env.BUSINESS_ADDRESS ? env.BUSINESS_ADDRESS.trim() : null,
  };
}

async function resolveActiveFarmerIdForUser(db, userId) {
  const { rows } = await db.query(
    'SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1',
    [userId]
  );
  return rows[0]?.id || null;
}

export function createBillingService({ db, env = {} }) {
  const businessInfo = buildBusinessInfo(env);

  return {
    async listInvoices(auth = null) {
      const scopedToFarmer = Boolean(auth && !isDeskUser(auth.roles));
      let farmerId = null;
      if (scopedToFarmer) {
        farmerId = await resolveActiveFarmerIdForUser(db, auth.userId);
        if (!farmerId) {
          return {
            invoices: [],
            summary: {
              totalBilled: '0.00',
              totalCollected: '0.00',
              totalDue: '0.00',
              depositsHeld: '0.00',
            },
          };
        }
      }

      const params = scopedToFarmer ? [farmerId] : [];
      const invWhere = scopedToFarmer ? 'WHERE i.farmer_id = $1' : '';
      const balWhere = scopedToFarmer ? 'WHERE farmer_id = $1' : '';
      const depJoin = scopedToFarmer ? 'JOIN bookings b ON b.id = v.booking_id WHERE b.farmer_id = $1' : '';

      const { rows } = await db.query(
        `SELECT i.*,
                COALESCE(b.booking_no, tr.rental_no) AS booking_no,
                f.full_name AS farmer_name, f.phone AS farmer_phone,
                v.name AS village_name,
                COALESCE(s.name, ts.name) AS service_name,
                vb.paid_amount, vb.balance_due, vb.credited_amount
           FROM invoices i
           JOIN v_invoice_balance vb ON vb.invoice_id = i.id
           LEFT JOIN bookings b ON b.id = i.booking_id
           LEFT JOIN tool_rentals tr ON tr.id = i.tool_rental_id
           JOIN farmers f ON f.id = i.farmer_id
           JOIN villages v ON v.id = f.village_id
           LEFT JOIN rental_services s ON s.id = b.service_id
           LEFT JOIN rental_services ts ON ts.id = tr.service_id
           ${invWhere}
          ORDER BY i.id DESC LIMIT 100`,
        params
      );

      const { rows: summaryRows } = await db.query(
        `SELECT
           COALESCE(SUM(total_amount) FILTER (WHERE status = 'ISSUED'), 0)::NUMERIC(12,2) AS total_billed,
           COALESCE(SUM(paid_amount) FILTER (WHERE status = 'ISSUED'), 0)::NUMERIC(12,2) AS total_collected,
           COALESCE(SUM(balance_due) FILTER (WHERE status = 'ISSUED'), 0)::NUMERIC(12,2) AS total_due
         FROM v_invoice_balance
         ${balWhere}`,
        params
      );
      const { rows: depRows } = await db.query(
        `SELECT COALESCE(SUM(v.deposit_held), 0)::NUMERIC(12,2) AS deposits_held
           FROM v_booking_deposit_held v
           ${depJoin}`,
        params
      );

      return {
        invoices: rows.map((r) => ({
          id: String(r.id),
          invoiceNo: r.invoice_no,
          bookingId: String(r.booking_id),
          bookingNo: r.booking_no,
          farmerId: String(r.farmer_id),
          farmerName: r.farmer_name,
          farmerPhone: r.farmer_phone,
          villageName: r.village_name,
          serviceName: r.service_name,
          status: r.status,
          issuedAt: r.issued_at,
          subtotal: r.subtotal,
          taxRate: r.tax_rate,
          taxAmount: r.tax_amount,
          totalAmount: r.total_amount,
          creditedAmount: r.credited_amount ?? '0.00',
          paidAmount: r.paid_amount,
          balanceDue: r.balance_due,
          dueDate: r.due_date,
          createdAt: r.created_at,
        })),
        summary: {
          totalBilled: summaryRows[0].total_billed,
          totalCollected: summaryRows[0].total_collected,
          totalDue: summaryRows[0].total_due,
          depositsHeld: depRows[0].deposits_held,
        },
      };
    },

    async getInvoiceById(id, auth = null) {
      const { rows } = await db.query(
        `SELECT i.*,
                COALESCE(b.booking_no, tr.rental_no) AS booking_no,
                b.requested_at AS booking_requested_at, b.preferred_date,
                f.user_id AS farmer_user_id, f.is_active AS farmer_is_active,
                f.full_name AS farmer_name, f.phone AS farmer_phone,
                v.name AS village_name, v.block_name AS village_block_name, v.district AS village_district,
                fl.field_name, fl.area_acres AS field_area_acres,
                COALESCE(s.name, ts.name) AS service_name,
                COALESCE(s.billing_unit, ts.billing_unit) AS billing_unit,
                vb.paid_amount, vb.balance_due, vb.credited_amount,
                COALESCE(vdh.deposit_held, tr.deposit_collected - tr.deposit_refunded - tr.deposit_deducted, 0)::NUMERIC(12,2) AS deposit_held
           FROM invoices i
           JOIN v_invoice_balance vb ON vb.invoice_id = i.id
           LEFT JOIN bookings b ON b.id = i.booking_id
           LEFT JOIN tool_rentals tr ON tr.id = i.tool_rental_id
           LEFT JOIN v_booking_deposit_held vdh ON vdh.booking_id = i.booking_id
           JOIN farmers f ON f.id = i.farmer_id
           JOIN villages v ON v.id = f.village_id
           LEFT JOIN fields fl ON fl.id = b.field_id
           LEFT JOIN rental_services s ON s.id = b.service_id
           LEFT JOIN rental_services ts ON ts.id = tr.service_id
          WHERE i.id = $1`,
        [id]
      );
      if (rows.length === 0) throw new NotFoundError('Invoice not found', 'INVOICE_NOT_FOUND');
      const r = rows[0];

      if (auth && !isDeskUser(auth.roles)) {
        if (!r.farmer_is_active || String(r.farmer_user_id) !== String(auth.userId)) {
          throw new ForbiddenError('You do not have permission to view this invoice.', 'INVOICE_ACCESS_DENIED');
        }
      }

      const { rows: lines } = await db.query(
        `SELECT id, job_id, line_type, description, quantity, unit, unit_rate, amount
           FROM invoice_lines
          WHERE invoice_id = $1 AND is_void = false
          ORDER BY id ASC`,
        [id]
      );
      const { rows: payments } = await db.query(
        `SELECT p.id, p.receipt_no, p.payment_kind, p.method, p.amount, p.reference_no, p.paid_at,
                u.full_name AS recorded_by_name
           FROM payments p
           LEFT JOIN users u ON u.id = p.received_by
          WHERE p.invoice_id = $1 AND p.payment_kind = 'INVOICE_PAYMENT'
          ORDER BY p.paid_at ASC, p.id ASC`,
        [id]
      );

      return {
        business: businessInfo,
        id: String(r.id),
        invoiceNo: r.invoice_no,
        bookingId: r.booking_id ? String(r.booking_id) : null,
        toolRentalId: r.tool_rental_id ? String(r.tool_rental_id) : null,
        bookingNo: r.booking_no,
        bookingRequestedAt: r.booking_requested_at,
        preferredDate: r.preferred_date,
        farmerId: String(r.farmer_id),
        farmerName: r.farmer_name,
        farmerPhone: r.farmer_phone,
        villageName: r.village_name,
        villageBlockName: r.village_block_name || null,
        villageDistrict: r.village_district || null,
        fieldName: r.field_name || null,
        fieldAreaAcres: r.field_area_acres || null,
        serviceName: r.service_name,
        billingUnit: r.billing_unit,
        status: r.status,
        issuedAt: r.issued_at,
        createdAt: r.created_at,
        subtotal: r.subtotal,
        taxRate: r.tax_rate,
        taxAmount: r.tax_amount,
        totalAmount: r.total_amount,
        creditedAmount: r.credited_amount ?? '0.00',
        paidAmount: r.paid_amount,
        balanceDue: r.balance_due,
        depositHeld: r.deposit_held,
        dueDate: r.due_date,
        notes: r.notes || null,
        lines: lines.map((l) => ({
          id: String(l.id),
          jobId: l.job_id ? String(l.job_id) : null,
          lineType: l.line_type,
          description: l.description,
          quantity: l.quantity,
          unit: l.unit,
          unitRate: l.unit_rate,
          amount: l.amount,
        })),
        payments: payments.map((p) => ({
          id: String(p.id),
          receiptNo: p.receipt_no,
          paymentKind: p.payment_kind,
          method: p.method,
          amount: p.amount,
          referenceNo: p.reference_no || null,
          verificationStatus: p.method === 'UPI' ? 'MANUAL_ENTRY' : 'CASH_RECORDED',
          paidAt: p.paid_at,
          recordedByName: p.recorded_by_name || null,
        })),
      };
    },

    /**
     * Reusable transactional helper for creating/issuing an invoice from a completed & confirmed job.
     * Uses exact PostgreSQL NUMERIC arithmetic, non-truncating invoice_no_seq numbering,
     * and the partial unique index uq_invoices_booking_active for idempotency.
     * Never silently swallows unexpected infrastructure/serialization errors.
     */
    async createInvoiceFromJobOnClient(
      client,
      jobId,
      { autoIssue = true, dueDate = null, notes = null, actorUserId = null, source = 'MANUAL' } = {}
    ) {
      const { rows: jRows } = await client.query(
        `SELECT j.id, j.booking_id, j.status, j.confirmation_status,
                j.billable_hours, j.actual_hours, j.completed_area_acres, j.rental_days,
                b.farmer_id, b.service_id, b.rate_id,
                s.name AS service_name, s.billing_unit,
                rr.rate::NUMERIC(10,2) AS unit_rate,
                CASE s.billing_unit
                  WHEN 'HOUR' THEN COALESCE(j.billable_hours, j.actual_hours, 0)::NUMERIC(10,3)
                  WHEN 'ACRE' THEN COALESCE(j.completed_area_acres, 0)::NUMERIC(10,3)
                  ELSE COALESCE(j.rental_days, 1)::NUMERIC(10,3)
                END AS qty,
                ROUND(
                  (CASE s.billing_unit
                    WHEN 'HOUR' THEN COALESCE(j.billable_hours, j.actual_hours, 0)
                    WHEN 'ACRE' THEN COALESCE(j.completed_area_acres, 0)
                    ELSE COALESCE(j.rental_days, 1)
                  END)::NUMERIC * rr.rate::NUMERIC,
                  2
                )::NUMERIC(12,2) AS exact_amount
           FROM jobs j
           JOIN bookings b ON b.id = j.booking_id
           JOIN rental_services s ON s.id = b.service_id
           JOIN rental_rates rr ON rr.id = b.rate_id
          WHERE j.id = $1
          FOR UPDATE OF j`,
        [jobId]
      );
      if (jRows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
      const job = jRows[0];

      if (job.status !== 'COMPLETED') {
        throw new ConflictError(
          'Complete the field job before generating an invoice.',
          'JOB_NOT_COMPLETED'
        );
      }

      // Idempotency: return existing active invoice cleanly (NOT treated as failure!)
      const { rows: existing } = await client.query(
        `SELECT id, invoice_no FROM invoices WHERE booking_id = $1 AND status <> 'CANCELLED' LIMIT 1`,
        [job.booking_id]
      );
      if (existing.length > 0) {
        return {
          invoiceId: String(existing[0].id),
          invoiceNo: existing[0].invoice_no,
          alreadyExisted: true,
        };
      }

      if (job.confirmation_status === 'DISPUTED') {
        throw new ConflictError(
          'Cannot issue an invoice while the job has an unresolved dispute.',
          'JOB_DISPUTED'
        );
      }
      if (
        job.confirmation_status !== 'CONFIRMED_BY_FARMER' &&
        job.confirmation_status !== 'CONFIRMED_ASSISTED'
      ) {
        throw new ConflictError(
          'Farmer confirmation is required before generating an invoice.',
          'CONFIRMATION_REQUIRED'
        );
      }

      if (Number(job.qty) <= 0) {
        throw new BadRequestError(
          `Cannot compute billable quantity for ${job.billing_unit} service. Update job execution figures first.`,
          undefined,
          'INVALID_BILLABLE_QUANTITY'
        );
      }

      const { rows: seqRows } = await client.query(
        `SELECT nextval('invoice_no_seq')::text AS seq,
                to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD') AS yymmdd`
      );
      const seqNum = seqRows[0].seq;
      const invoiceNo = `INV-${seqRows[0].yymmdd}-${seqNum.length < 5 ? seqNum.padStart(5, '0') : seqNum}`;
      const status = autoIssue ? 'ISSUED' : 'DRAFT';

      let invoiceId;
      try {
        const { rows: invRows } = await client.query(
          `INSERT INTO invoices
             (invoice_no, booking_id, farmer_id, status, issued_at, subtotal, tax_rate, tax_amount, total_amount, due_date, notes, created_by)
           VALUES ($1, $2, $3, $4::varchar, CASE WHEN $4::varchar = 'ISSUED' THEN now() ELSE NULL END, $5::numeric(12,2), 0, 0, $5::numeric(12,2), $6::date, $7, $8)
           RETURNING id, invoice_no`,
          [
            invoiceNo,
            job.booking_id,
            job.farmer_id,
            status,
            job.exact_amount,
            dueDate,
            notes,
            actorUserId,
          ]
        );
        invoiceId = invRows[0].id;

        await client.query(
          `INSERT INTO invoice_lines (invoice_id, job_id, line_type, description, quantity, unit, unit_rate, amount)
           VALUES ($1, $2, 'RENTAL', $3, $4::numeric(10,3), $5, $6::numeric(10,2), $7::numeric(12,2))`,
          [
            invoiceId,
            jobId,
            `${job.service_name} (${job.qty} ${job.billing_unit})`,
            job.qty,
            job.billing_unit,
            job.unit_rate,
            job.exact_amount,
          ]
        );

        await client.query(
          `UPDATE jobs
              SET billing_status = 'INVOICED',
                  billing_review_reason = NULL,
                  billing_last_error = NULL,
                  billing_attempts = billing_attempts + 1,
                  last_billing_attempt_at = now()
            WHERE id = $1`,
          [jobId]
        );

        await recordMasterDataAudit(client, {
          entityType: 'INVOICE',
          entityId: invoiceId,
          action: source === 'MANUAL' ? 'INVOICE_CREATED' : 'INVOICE_AUTO_ISSUED',
          actorUserId,
          changes: {
            after: {
              bookingId: String(job.booking_id),
              jobId: String(jobId),
              invoiceNo: invRows[0].invoice_no,
              totalAmount: job.exact_amount,
              unitRate: job.unit_rate,
              quantity: job.qty,
              status,
              source,
            },
          },
        });

        return {
          invoiceId: String(invoiceId),
          invoiceNo: invRows[0].invoice_no,
          alreadyExisted: false,
        };
      } catch (err) {
        if (err?.code === '23505' && err?.constraint === 'uq_invoices_booking_active') {
          const { rows: winner } = await client.query(
            `SELECT id, invoice_no FROM invoices WHERE booking_id = $1 AND status <> 'CANCELLED' LIMIT 1`,
            [job.booking_id]
          );
          if (winner.length > 0) {
            return {
              invoiceId: String(winner[0].id),
              invoiceNo: winner[0].invoice_no,
              alreadyExisted: true,
            };
          }
        }
        throw err;
      }
    },

    async createInvoiceFromJob(jobId, { autoIssue = true, dueDate = null, notes = null } = {}, actorUserId) {
      const result = await withTransaction(
        (client) =>
          this.createInvoiceFromJobOnClient(client, jobId, {
            autoIssue,
            dueDate,
            notes,
            actorUserId,
            source: 'MANUAL',
          }),
        db
      );
      const invoice = await this.getInvoiceById(result.invoiceId);
      return { invoice, alreadyExisted: result.alreadyExisted };
    },

    async issueInvoice(id, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query('SELECT status FROM invoices WHERE id = $1 FOR UPDATE', [id]);
        if (rows.length === 0) throw new NotFoundError('Invoice not found', 'INVOICE_NOT_FOUND');
        if (rows[0].status === 'ISSUED') return id;
        if (rows[0].status !== 'DRAFT') throw new ConflictError('Only DRAFT invoices can be issued.', 'INVALID_STATUS');
        await client.query(`UPDATE invoices SET status = 'ISSUED', issued_at = now() WHERE id = $1`, [id]);
        await recordMasterDataAudit(client, {
          entityType: 'INVOICE',
          entityId: id,
          action: 'INVOICE_ISSUED',
          actorUserId,
        });
        return id;
      }, db).then((invId) => this.getInvoiceById(invId));
    },

    async listPayments(auth = null) {
      const scopedToFarmer = Boolean(auth && !isDeskUser(auth.roles));
      let farmerId = null;
      if (scopedToFarmer) {
        farmerId = await resolveActiveFarmerIdForUser(db, auth.userId);
        if (!farmerId) return [];
      }

      const params = scopedToFarmer ? [farmerId] : [];
      const whereSql = scopedToFarmer ? 'WHERE p.farmer_id = $1' : '';

      const { rows } = await db.query(
        `SELECT p.*, f.full_name AS farmer_name, i.invoice_no, b.booking_no,
                u.full_name AS recorded_by_name
           FROM payments p
           JOIN farmers f ON f.id = p.farmer_id
           LEFT JOIN invoices i ON i.id = p.invoice_id
           LEFT JOIN bookings b ON b.id = p.booking_id
           LEFT JOIN users u ON u.id = p.received_by
           ${whereSql}
          ORDER BY p.paid_at DESC, p.id DESC
          LIMIT 100`,
        params
      );
      return rows.map((p) => ({
        id: String(p.id),
        receiptNo: p.receipt_no,
        farmerId: String(p.farmer_id),
        farmerName: p.farmer_name,
        invoiceId: p.invoice_id ? String(p.invoice_id) : null,
        invoiceNo: p.invoice_no || null,
        bookingId: p.booking_id ? String(p.booking_id) : null,
        bookingNo: p.booking_no || null,
        paymentKind: p.payment_kind,
        method: p.method,
        verificationStatus: p.method === 'UPI' ? 'MANUAL_ENTRY' : 'CASH_RECORDED',
        amount: p.amount,
        referenceNo: p.reference_no || null,
        paidAt: p.paid_at,
        notes: p.notes || null,
        recordedByName: p.recorded_by_name || null,
      }));
    },

    async getPaymentById(id, auth = null) {
      const { rows } = await db.query(
        `SELECT p.*,
                f.user_id AS farmer_user_id, f.is_active AS farmer_is_active,
                f.full_name AS farmer_name, f.phone AS farmer_phone,
                v.name AS village_name, v.block_name AS village_block_name, v.district AS village_district,
                i.invoice_no, i.status AS invoice_status, i.total_amount AS invoice_total,
                vb.paid_amount AS current_paid_amount, vb.balance_due AS current_balance_due,
                b.booking_no, s.name AS service_name,
                COALESCE(vdh.deposit_held, 0)::NUMERIC(12,2) AS current_deposit_held,
                u.full_name AS recorded_by_name
           FROM payments p
           JOIN farmers f ON f.id = p.farmer_id
           JOIN villages v ON v.id = f.village_id
           LEFT JOIN invoices i ON i.id = p.invoice_id
           LEFT JOIN v_invoice_balance vb ON vb.invoice_id = p.invoice_id
           LEFT JOIN bookings b ON b.id = COALESCE(p.booking_id, i.booking_id)
           LEFT JOIN rental_services s ON s.id = b.service_id
           LEFT JOIN v_booking_deposit_held vdh ON vdh.booking_id = COALESCE(p.booking_id, i.booking_id)
           LEFT JOIN users u ON u.id = p.received_by
          WHERE p.id = $1`,
        [id]
      );
      if (rows.length === 0) throw new NotFoundError('Payment receipt not found', 'RECEIPT_NOT_FOUND');
      const p = rows[0];

      if (auth && !isDeskUser(auth.roles)) {
        if (!p.farmer_is_active || String(p.farmer_user_id) !== String(auth.userId)) {
          throw new ForbiddenError('You do not have permission to view this payment receipt.', 'RECEIPT_ACCESS_DENIED');
        }
      }

      return {
        business: businessInfo,
        id: String(p.id),
        receiptNo: p.receipt_no,
        paymentKind: p.payment_kind,
        method: p.method,
        verificationStatus: p.method === 'UPI' ? 'MANUAL_ENTRY' : 'CASH_RECORDED',
        amount: p.amount,
        referenceNo: p.reference_no || null,
        paidAt: p.paid_at,
        notes: p.notes || null,
        recordedByName: p.recorded_by_name || null,
        farmerId: String(p.farmer_id),
        farmerName: p.farmer_name,
        farmerPhone: p.farmer_phone,
        villageName: p.village_name,
        villageBlockName: p.village_block_name || null,
        villageDistrict: p.village_district || null,
        invoiceId: p.invoice_id ? String(p.invoice_id) : null,
        invoiceNo: p.invoice_no || null,
        invoiceStatus: p.invoice_status || null,
        invoiceTotal: p.invoice_total || null,
        // Current live balances only — historical balance at payment time is NOT stored/invented.
        currentPaidAmount: p.invoice_id ? p.current_paid_amount : null,
        currentBalanceDue: p.invoice_id ? p.current_balance_due : null,
        historicalBalanceSnapshot: null,
        bookingId: p.booking_id ? String(p.booking_id) : null,
        bookingNo: p.booking_no || null,
        serviceName: p.service_name || null,
        currentDepositHeld:
          p.payment_kind === 'DEPOSIT_RECEIVED' || p.payment_kind === 'DEPOSIT_REFUND'
            ? p.current_deposit_held
            : null,
      };
    },

    async recordPayment(data, actorUserId) {
      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: existing } = await client.query(
            'SELECT * FROM payments WHERE idempotency_key = $1',
            [data.idempotencyKey]
          );
          if (existing.length > 0) {
            return {
              id: String(existing[0].id),
              receiptNo: existing[0].receipt_no,
              amount: existing[0].amount,
              method: existing[0].method,
              paymentKind: existing[0].payment_kind,
              idempotentReplay: true,
            };
          }
        }

        const amountNum = Number(data.amount);
        let farmerId;
        let bookingId = data.bookingId ?? null;
        let invoiceId = data.invoiceId ?? null;

        if (data.paymentKind === 'INVOICE_PAYMENT') {
          if (!invoiceId) {
            throw new BadRequestError('invoiceId is required for invoice payments.', undefined, 'INVOICE_REQUIRED');
          }
          // Lock invoice row to serialize concurrent partial payments!
          const { rows: invRows } = await client.query(
            'SELECT id, farmer_id, booking_id, status, total_amount FROM invoices WHERE id = $1 FOR UPDATE',
            [invoiceId]
          );
          if (invRows.length === 0) throw new NotFoundError('Invoice not found', 'INVOICE_NOT_FOUND');
          const inv = invRows[0];
          if (inv.status !== 'ISSUED') {
            throw new ConflictError('Payments can only be recorded against ISSUED invoices.', 'INVOICE_NOT_ISSUED');
          }

          // Exact PostgreSQL NUMERIC balance subtracting BOTH payments AND issued credit notes!
          const { rows: balCheck } = await client.query(
            `SELECT
               GREATEST(
                 $2::numeric
                 - COALESCE((SELECT SUM(cn.amount) FROM invoice_credit_notes cn WHERE cn.invoice_id = $1), 0)
                 - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = $1 AND p.payment_kind = 'INVOICE_PAYMENT'), 0),
                 0
               )::NUMERIC(12,2)::text AS remaining,
               ($3::numeric > GREATEST(
                 $2::numeric
                 - COALESCE((SELECT SUM(cn.amount) FROM invoice_credit_notes cn WHERE cn.invoice_id = $1), 0)
                 - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = $1 AND p.payment_kind = 'INVOICE_PAYMENT'), 0),
                 0
               )) AS exceeds`,
            [invoiceId, inv.total_amount, amountNum.toFixed(2)]
          );
          if (balCheck[0].exceeds) {
            throw new BadRequestError(
              `Payment amount ₹${amountNum.toFixed(2)} exceeds remaining balance ₹${balCheck[0].remaining}.`,
              undefined,
              'OVERPAYMENT_NOT_ALLOWED'
            );
          }
          farmerId = inv.farmer_id;
          bookingId = inv.booking_id;
        } else {
          if (!bookingId) {
            throw new BadRequestError('bookingId is required for deposit transactions.', undefined, 'BOOKING_REQUIRED');
          }
          const { rows: bRows } = await client.query('SELECT farmer_id FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
          if (bRows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
          if (data.paymentKind === 'DEPOSIT_REFUND') {
            const { rows: depRows } = await client.query(
              `SELECT
                 (COALESCE(SUM(amount) FILTER (WHERE payment_kind = 'DEPOSIT_RECEIVED'), 0)
                  - COALESCE(SUM(amount) FILTER (WHERE payment_kind = 'DEPOSIT_REFUND'), 0))::NUMERIC(12,2)::text AS held,
                 ($2::numeric > (COALESCE(SUM(amount) FILTER (WHERE payment_kind = 'DEPOSIT_RECEIVED'), 0)
                  - COALESCE(SUM(amount) FILTER (WHERE payment_kind = 'DEPOSIT_REFUND'), 0))) AS exceeds
               FROM payments
               WHERE booking_id = $1`,
              [bookingId, amountNum.toFixed(2)]
            );
            if (depRows[0].exceeds) {
              throw new BadRequestError(
                `Refund amount ₹${amountNum.toFixed(2)} exceeds deposit held ₹${depRows[0].held}.`,
                undefined,
                'DEPOSIT_OVER_REFUND'
              );
            }
          }
          farmerId = bRows[0].farmer_id;
          invoiceId = null;
        }

        const { rows: inserted } = await client.query(
          `INSERT INTO payments
             (receipt_no, farmer_id, booking_id, invoice_id, payment_kind, method, amount, reference_no, idempotency_key, notes, received_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING *`,
          [
            makeCode('RCP'),
            farmerId,
            bookingId,
            invoiceId,
            data.paymentKind,
            data.method,
            amountNum.toFixed(2),
            data.referenceNo ?? null,
            data.idempotencyKey ?? null,
            data.notes ?? null,
            actorUserId,
          ]
        );

        await recordMasterDataAudit(client, {
          entityType: 'PAYMENT',
          entityId: inserted[0].id,
          action: 'PAYMENT_RECORDED',
          actorUserId,
          changes: { after: { paymentKind: data.paymentKind, method: data.method, amount: amountNum.toFixed(2), invoiceId, bookingId } },
        });

        const fUserId = await resolveFarmerUserId(client, farmerId);
        await createNotification(client, {
          userId: fUserId,
          category: 'PAYMENT_RECORDED',
          titleEn: `Payment recorded: ${inserted[0].receipt_no}`,
          titleHi: `भुगतान दर्ज: ${inserted[0].receipt_no}`,
          messageEn: `₹${amountNum.toFixed(2)} received via ${data.method}.`,
          messageHi: `${data.method} द्वारा ₹${amountNum.toFixed(2)} प्राप्त हुए।`,
          entityType: 'PAYMENT',
          entityId: inserted[0].id,
          linkPath: `/billing/payments/${inserted[0].id}`,
          dedupKey: `payment:${inserted[0].id}:RECORDED`,
        });

        return {
          id: String(inserted[0].id),
          receiptNo: inserted[0].receipt_no,
          amount: inserted[0].amount,
          method: inserted[0].method,
          paymentKind: inserted[0].payment_kind,
          referenceNo: inserted[0].reference_no,
          paidAt: inserted[0].paid_at,
          idempotentReplay: false,
        };
      }, db);
    },
  };
}
