import { z } from 'zod';
import { Router } from 'express';
import { withTransaction } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { emptyToNull } from '../../utils/geo.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

const idParamSchema = z.object({ id: z.string().regex(/^\d+$/) });

const generateWageSchema = z.object({
  jobId: z.string().regex(/^\d+$/),
});

const adjustWageSchema = z.object({
  adjustmentAmount: z.preprocess(
    (v) => String(v ?? '0').trim(),
    z.string().regex(/^-?\d+(?:\.\d{1,2})?$/, 'Invalid adjustment amount.')
  ),
  reason: z.string().trim().min(3, 'Reason is required for wage adjustments.').max(300),
});

const payWageSchema = z.object({
  paymentMethod: z.enum(['CASH', 'UPI']),
  paymentRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
});

async function generateWageNo(client) {
  const { rows } = await client.query(
    `SELECT 'WG-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval('wage_entry_no_seq')::text, 5, '0') AS no`
  );
  return rows[0].no;
}

function toDto(r) {
  return {
    id: String(r.id),
    wageEntryNo: r.wage_entry_no,
    operatorId: String(r.operator_id),
    operatorName: r.operator_name,
    jobId: String(r.job_id),
    bookingNo: r.booking_no,
    serviceName: r.service_name,
    basis: r.basis,
    quantity: String(r.quantity),
    unitRateSnapshot: String(r.unit_rate_snapshot),
    grossAmount: String(r.gross_amount),
    adjustmentAmount: String(r.adjustment_amount),
    adjustmentReason: r.adjustment_reason || null,
    netAmount: String(r.net_amount),
    status: r.status,
    workDate: r.work_date,
    paidAmount: String(r.paid_amount),
    paymentMethod: r.payment_method || null,
    paymentRef: r.payment_ref || null,
    paidAt: r.paid_at || null,
    reviewedByName: r.reviewed_by_name || null,
    approvedByName: r.approved_by_name || null,
    notes: r.notes || null,
    createdAt: r.created_at,
  };
}

const SELECT_WAGE = `
  SELECT w.*,
         o.full_name AS operator_name,
         b.booking_no,
         s.name AS service_name,
         ru.full_name AS reviewed_by_name,
         au.full_name AS approved_by_name
    FROM operator_wage_entries w
    JOIN operators o ON o.id = w.operator_id
    JOIN jobs j ON j.id = w.job_id
    JOIN bookings b ON b.id = j.booking_id
    JOIN rental_services s ON s.id = b.service_id
    LEFT JOIN users ru ON ru.id = w.reviewed_by
    LEFT JOIN users au ON au.id = w.approved_by
`;

export function createWagesService({ db }) {
  return {
    async listWages({ operatorId = null, status = 'all' } = {}) {
      const conds = [];
      const params = [];
      if (operatorId) {
        params.push(operatorId);
        conds.push(`w.operator_id = $${params.length}`);
      }
      if (status && status !== 'all') {
        params.push(status);
        conds.push(`w.status = $${params.length}`);
      }
      const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const { rows } = await db.query(`${SELECT_WAGE} ${whereSql} ORDER BY w.work_date DESC, w.id DESC LIMIT 200`, params);
      const { rows: sumRows } = await db.query(
        `SELECT
           COALESCE(SUM(net_amount) FILTER (WHERE status <> 'PAID'), 0)::NUMERIC(12,2)::text AS pending_total,
           COALESCE(SUM(paid_amount) FILTER (WHERE status = 'PAID'), 0)::NUMERIC(12,2)::text AS paid_total
         FROM operator_wage_entries w ${whereSql}`,
        params
      );
      return { entries: rows.map(toDto), summary: sumRows[0] };
    },

    async listMyWages(userId) {
      const { rows: opRows } = await db.query(`SELECT id FROM operators WHERE user_id = $1 AND is_active = true LIMIT 1`, [userId]);
      if (opRows.length === 0) {
        throw new ForbiddenError('Your login account is not linked to an active operator profile.', 'OPERATOR_NOT_LINKED');
      }
      return this.listWages({ operatorId: String(opRows[0].id) });
    },

    async generateFromJob(jobId, auth) {
      return withTransaction(async (client) => {
        const { rows: jRows } = await client.query(
          `SELECT j.*, (COALESCE(j.ended_at, j.started_at) AT TIME ZONE 'Asia/Kolkata')::date AS work_date
             FROM jobs j
            WHERE j.id = $1
            FOR SHARE`,
          [jobId]
        );
        if (jRows.length === 0) throw new NotFoundError('Field job not found.', 'JOB_NOT_FOUND');
        const job = jRows[0];
        if (job.status !== 'COMPLETED') {
          throw new ConflictError('Wages can only be calculated for COMPLETED jobs.', 'JOB_NOT_COMPLETED');
        }
        if (!job.assigned_operator_id) {
          throw new ConflictError('This job has no assigned operator profile.', 'NO_OPERATOR_ASSIGNED');
        }

        // Duplicate prevention guard (backed by UNIQUE (operator_id, job_id))
        const { rows: dup } = await client.query(
          `SELECT id FROM operator_wage_entries WHERE operator_id = $1 AND job_id = $2`,
          [job.assigned_operator_id, jobId]
        );
        if (dup.length > 0) {
          throw new ConflictError('A wage entry already exists for this operator and job.', 'DUPLICATE_WAGE_ENTRY');
        }

        // Resolve historical active wage rate effective on work_date (no invented salaries/rates!)
        const { rows: rateRows } = await client.query(
          `SELECT * FROM operator_wage_rates
            WHERE operator_id = $1
              AND effective_from <= $2::date
              AND (effective_to IS NULL OR effective_to > $2::date)
            ORDER BY effective_from DESC
            LIMIT 1`,
          [job.assigned_operator_id, job.work_date]
        );
        if (rateRows.length === 0) {
          throw new ConflictError('No active operator wage rate configured for this work date.', 'WAGE_RATE_NOT_CONFIGURED');
        }
        const wr = rateRows[0];

        let qty;
        if (wr.basis === 'HOUR') qty = job.payable_hours ?? job.billable_hours ?? job.actual_hours;
        else if (wr.basis === 'DAY') qty = job.rental_days ?? '1';
        else if (wr.basis === 'ACRE') qty = job.completed_area_acres;
        else qty = '1';

        if (!qty || Number(qty) <= 0) {
          throw new BadRequestError(`Job #${jobId} is missing positive ${wr.basis} quantity for wage calculation.`);
        }

        const { rows: math } = await client.query(
          `SELECT ROUND($1::numeric * $2::numeric, 2)::NUMERIC(12,2)::text AS gross`,
          [qty, wr.rate]
        );
        const wageNo = await generateWageNo(client);

        const { rows: ins } = await client.query(
          `INSERT INTO operator_wage_entries
             (wage_entry_no, operator_id, job_id, wage_rate_id, basis, quantity,
              unit_rate_snapshot, gross_amount, adjustment_amount, net_amount, status, work_date, created_by)
           VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::numeric, 0, $8::numeric, 'CALCULATED', $9::date, $10)
           RETURNING id`,
          [wageNo, job.assigned_operator_id, jobId, wr.id, wr.basis, qty, wr.rate, math[0].gross, job.work_date, auth.userId]
        );

        await recordMasterDataAudit(client, {
          entityType: 'OPERATOR_WAGE',
          entityId: ins[0].id,
          action: 'WAGE_CALCULATED',
          actorUserId: auth.userId,
          changes: { after: { wageNo, operatorId: String(job.assigned_operator_id), jobId: String(jobId), gross: math[0].gross, basis: wr.basis } },
        });

        const { rows: full } = await client.query(`${SELECT_WAGE} WHERE w.id = $1`, [ins[0].id]);
        return { entry: toDto(full[0]) };
      }, db);
    },

    async reviewWage(id, auth) {
      return withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM operator_wage_entries WHERE id = $1 FOR UPDATE`, [id]);
        if (rows.length === 0) throw new NotFoundError('Wage entry not found.');
        if (rows[0].status !== 'CALCULATED') throw new ConflictError('Only CALCULATED entries can be reviewed.', 'INVALID_STATUS');
        await client.query(`UPDATE operator_wage_entries SET status = 'REVIEWED', reviewed_by = $2, reviewed_at = now() WHERE id = $1`, [id, auth.userId]);
        await recordMasterDataAudit(client, { entityType: 'OPERATOR_WAGE', entityId: id, action: 'WAGE_REVIEWED', actorUserId: auth.userId });
        const { rows: full } = await client.query(`${SELECT_WAGE} WHERE w.id = $1`, [id]);
        return { entry: toDto(full[0]) };
      }, db);
    },

    async adjustAndApprove(id, { adjustmentAmount, reason }, auth) {
      return withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM operator_wage_entries WHERE id = $1 FOR UPDATE`, [id]);
        if (rows.length === 0) throw new NotFoundError('Wage entry not found.');
        if (rows[0].status === 'PAID') throw new ConflictError('Paid wage entries cannot be modified.', 'INVALID_STATUS');

        const { rows: calc } = await client.query(
          `SELECT GREATEST($1::numeric + $2::numeric, 0)::NUMERIC(12,2)::text AS net`,
          [rows[0].gross_amount, adjustmentAmount]
        );
        await client.query(
          `UPDATE operator_wage_entries
              SET adjustment_amount = $2::numeric, adjustment_reason = $3, net_amount = $4::numeric,
                  status = 'APPROVED', approved_by = $5, approved_at = now()
            WHERE id = $1`,
          [id, adjustmentAmount, reason, calc[0].net, auth.userId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'OPERATOR_WAGE',
          entityId: id,
          action: 'WAGE_APPROVED_ADJUSTED',
          actorUserId: auth.userId,
          reason,
          changes: { before: { net: String(rows[0].net_amount) }, after: { adjustmentAmount, net: calc[0].net } },
        });
        const { rows: full } = await client.query(`${SELECT_WAGE} WHERE w.id = $1`, [id]);
        return { entry: toDto(full[0]) };
      }, db);
    },

    async payWage(id, data, auth) {
      return withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM operator_wage_entries WHERE id = $1 FOR UPDATE`, [id]);
        if (rows.length === 0) throw new NotFoundError('Wage entry not found.');
        if (rows[0].status !== 'APPROVED') {
          throw new ConflictError('Only APPROVED wage entries can be paid.', 'INVALID_STATUS');
        }
        await client.query(
          `UPDATE operator_wage_entries
              SET status = 'PAID', paid_amount = net_amount, payment_method = $2, payment_ref = $3,
                  paid_at = now(), paid_by = $4, notes = COALESCE($5, notes)
            WHERE id = $1`,
          [id, data.paymentMethod, data.paymentRef ?? null, auth.userId, data.notes ?? null]
        );
        await recordMasterDataAudit(client, {
          entityType: 'OPERATOR_WAGE',
          entityId: id,
          action: 'WAGE_PAID',
          actorUserId: auth.userId,
          changes: { after: { paidAmount: String(rows[0].net_amount), method: data.paymentMethod, ref: data.paymentRef ?? null } },
        });
        const { rows: full } = await client.query(`${SELECT_WAGE} WHERE w.id = $1`, [id]);
        return { entry: toDto(full[0]) };
      }, db);
    },
  };
}

export function createWagesRouter({ wagesService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/my', requireAnyRole('OPERATOR'), async (req, res) => {
    res.status(200).json(await wagesService.listMyWages(req.auth.userId));
  });
  router.get('/', requireAnyRole('OWNER', 'MANAGER'), async (req, res) => {
    const operatorId = typeof req.query.operatorId === 'string' && /^\d+$/.test(req.query.operatorId) ? req.query.operatorId : null;
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    res.status(200).json(await wagesService.listWages({ operatorId, status }));
  });
  router.post('/generate', requireAnyRole('OWNER', 'MANAGER'), validate({ body: generateWageSchema }), async (req, res) => {
    res.status(201).json(await wagesService.generateFromJob(req.validatedBody.jobId, req.auth));
  });
  router.post('/:id/review', requireAnyRole('OWNER', 'MANAGER'), validate({ params: idParamSchema }), async (req, res) => {
    res.status(200).json(await wagesService.reviewWage(req.validatedParams.id, req.auth));
  });
  router.post('/:id/approve', requirePermission('wages:manage'), validate({ params: idParamSchema, body: adjustWageSchema }), async (req, res) => {
    res.status(200).json(await wagesService.adjustAndApprove(req.validatedParams.id, req.validatedBody, req.auth));
  });
  router.post('/:id/pay', requirePermission('wages:manage'), validate({ params: idParamSchema, body: payWageSchema }), async (req, res) => {
    res.status(200).json(await wagesService.payWage(req.validatedParams.id, req.validatedBody, req.auth));
  });

  return router;
}
