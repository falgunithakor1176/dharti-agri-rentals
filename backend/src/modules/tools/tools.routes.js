import { z } from 'zod';
import { Router } from 'express';
import { withTransaction } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { emptyToNull } from '../../utils/geo.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

const idParamSchema = z.object({ id: z.string().regex(/^\d+$/) });

const createRentalSchema = z.object({
  farmerId: z.string().regex(/^\d+$/).optional(),
  equipmentId: z.string().regex(/^\d+$/, 'Select a tool.'),
  serviceId: z.string().regex(/^\d+$/, 'Select a tool rental service.'),
  qty: z.coerce.number().int().min(1).max(50).default(1),
  expectedReturnAt: z.string().refine(v => Date.parse(v) > Date.now(), 'Choose a future return date and time.'),
  conditionOut: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  collectDeposit: z.boolean().default(false),
  depositMethod: z.enum(['CASH', 'UPI']).default('CASH'),
  depositRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  checkoutImmediately: z.boolean().default(true),
  notes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  idempotencyKey: z.string().uuid().optional(),
});

const checkoutSchema = createRentalSchema.pick({
  conditionOut: true, collectDeposit: true, depositMethod: true, depositRef: true,
}).extend({ expectedReturnAt: createRentalSchema.shape.expectedReturnAt.optional() });

const returnRentalSchema = z.object({
  returnQty: z.coerce.number().int().min(1).max(50),
  conditionIn: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  damageNotes: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  damageFeeAmount: z.preprocess(
    (v) => (v === undefined || v === null || String(v).trim() === '' ? '0' : String(v).trim()),
    z.string().regex(/^\d+(?:\.\d{1,2})?$/)
  ),
  overrideLateFee: z.preprocess(
    (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim()),
    z.string().regex(/^\d+(?:\.\d{1,2})?$/).nullable().optional()
  ),
  overrideReason: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  refundDepositAmount: z.preprocess(
    (v) => (v === undefined || v === null || String(v).trim() === '' ? '0' : String(v).trim()),
    z.string().regex(/^\d+(?:\.\d{1,2})?$/)
  ),
  refundMethod: z.enum(['CASH', 'UPI']).default('CASH'),
  refundRef: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
});

function isDesk(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
}

function formatInvoiceNo(seqVal) {
  const s = String(seqVal);
  return `INV-${s.length < 5 ? s.padStart(5, '0') : s}`;
}

async function generateRentalNo(client) {
  const { rows } = await client.query(
    `SELECT 'TR-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval('tool_rental_no_seq')::text, 5, '0') AS no`
  );
  return rows[0].no;
}

async function generateReceiptNo(client) {
  const { rows } = await client.query(
    `SELECT 'RCP-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(floor(random() * 9000 + 1000)::int::text, 4, '0') AS no`
  );
  return rows[0].no;
}

function toDto(r) {
  const isOverdue =
    ['CHECKED_OUT', 'PARTIALLY_RETURNED'].includes(r.status) &&
    new Date(r.expected_return_at).getTime() < Date.now();
  return {
    id: String(r.id),
    rentalNo: r.rental_no,
    farmerId: String(r.farmer_id),
    farmerName: r.farmer_name,
    farmerPhone: r.farmer_phone,
    equipmentId: String(r.equipment_id),
    equipmentAssetCode: r.asset_code,
    equipmentName: r.equipment_name,
    serviceId: String(r.service_id),
    serviceName: r.service_name,
    billingUnit: r.billing_unit,
    qty: Number(r.qty),
    returnedQty: Number(r.returned_qty),
    status: r.status,
    isOverdue,
    rateSnapshot: String(r.rate_snapshot),
    depositSnapshot: String(r.deposit_snapshot),
    lateFeeSnapshot: String(r.late_fee_snapshot),
    expectedReturnAt: r.expected_return_at,
    checkedOutAt: r.checked_out_at,
    returnedAt: r.returned_at,
    conditionOut: r.condition_out || null,
    conditionIn: r.condition_in || null,
    damageNotes: r.damage_notes || null,
    rentalDays: r.rental_days !== null ? String(r.rental_days) : null,
    lateDays: Number(r.late_days ?? 0),
    lateFeeAmount: String(r.late_fee_amount ?? '0.00'),
    damageFeeAmount: String(r.damage_fee_amount ?? '0.00'),
    depositCollected: String(r.deposit_collected ?? '0.00'),
    depositRefunded: String(r.deposit_refunded ?? '0.00'),
    depositDeducted: String(r.deposit_deducted ?? '0.00'),
    invoiceId: r.invoice_id ? String(r.invoice_id) : null,
    invoiceNo: r.invoice_no || null,
    notes: r.notes || null,
    createdAt: r.created_at,
  };
}

const SELECT_RENTAL = `
  SELECT tr.*,
         f.full_name AS farmer_name, f.phone AS farmer_phone, f.user_id AS farmer_user_id,
         e.asset_code, e.name AS equipment_name,
         s.name AS service_name, s.billing_unit,
         i.invoice_no
    FROM tool_rentals tr
    JOIN farmers f ON f.id = tr.farmer_id
    JOIN equipment e ON e.id = tr.equipment_id
    JOIN rental_services s ON s.id = tr.service_id
    LEFT JOIN invoices i ON i.id = tr.invoice_id
`;

export function createToolsService({ db }) {
  return {
    async listAvailableTools() {
      const { rows } = await db.query(`
        SELECT e.id, e.asset_code, e.name, e.brand_model, e.status,
               ec.id AS category_id, ec.code AS category_code, ec.name AS category_name,
               EXISTS (
                 SELECT 1 FROM tool_rentals tr
                  WHERE tr.equipment_id = e.id
                    AND tr.status IN ('CHECKED_OUT', 'PARTIALLY_RETURNED')
               ) AS is_checked_out
          FROM equipment e
          JOIN equipment_categories ec ON ec.id = e.category_id
         WHERE ec.kind = 'TOOL' AND e.is_active = true AND e.status <> 'RETIRED'
         ORDER BY e.asset_code ASC
      `);
      return rows.map((r) => ({
        id: String(r.id),
        assetCode: r.asset_code,
        name: r.name,
        brandModel: r.brand_model || null,
        status: r.status,
        categoryId: String(r.category_id),
        categoryCode: r.category_code,
        categoryName: r.category_name,
        isAvailable: r.status === 'IN_SERVICE' && !r.is_checked_out,
        isCheckedOut: Boolean(r.is_checked_out),
      }));
    },

    async listRentals({ status = 'all' } = {}, auth) {
      const conds = [];
      const params = [];
      if (!isDesk(auth.roles)) {
        const { rows: fRows } = await db.query(`SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`, [auth.userId]);
        if (fRows.length === 0) return [];
        params.push(fRows[0].id);
        conds.push(`tr.farmer_id = $${params.length}`);
      }
      if (status && status !== 'all') {
        params.push(status);
        conds.push(`tr.status = $${params.length}`);
      }
      const whereSql = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
      const { rows } = await db.query(`${SELECT_RENTAL} ${whereSql} ORDER BY tr.id DESC LIMIT 100`, params);
      return rows.map(toDto);
    },

    async checkoutOrRequest(data, auth) {
      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: ex } = await client.query(`${SELECT_RENTAL} WHERE tr.idempotency_key = $1`, [data.idempotencyKey]);
          if (ex.length > 0) return { idempotentReplay: true, rental: toDto(ex[0]) };
        }

        const desk = isDesk(auth.roles);
        let farmerId = data.farmerId;
        if (!desk) {
          const { rows: fRows } = await client.query(`SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`, [auth.userId]);
          if (fRows.length === 0) throw new ForbiddenError('No active farmer profile linked.');
          farmerId = String(fRows[0].id);
        } else if (!farmerId) {
          throw new BadRequestError('Select a farmer.');
        }

        const checkoutNow = desk && data.checkoutImmediately;

        // Lock equipment unit FOR UPDATE to prevent double checkout races
        const { rows: eqRows } = await client.query(
          `SELECT e.*, ec.kind FROM equipment e JOIN equipment_categories ec ON ec.id = e.category_id WHERE e.id = $1 FOR UPDATE OF e`,
          [data.equipmentId]
        );
        if (eqRows.length === 0) throw new NotFoundError('Tool not found.', 'EQUIPMENT_NOT_FOUND');
        if (eqRows[0].kind !== 'TOOL') throw new BadRequestError('Only TOOL-kind equipment can be checked out via Tool Rentals.');
        if (!eqRows[0].is_active || eqRows[0].status !== 'IN_SERVICE') {
          throw new ConflictError(`Tool ${eqRows[0].asset_code} is not IN_SERVICE.`, 'TOOL_UNAVAILABLE');
        }

        if (checkoutNow) {
          const { rows: active } = await client.query(
            `SELECT id FROM tool_rentals WHERE equipment_id = $1 AND status IN ('CHECKED_OUT', 'PARTIALLY_RETURNED') LIMIT 1`,
            [data.equipmentId]
          );
          if (active.length > 0) {
            throw new ConflictError(`Tool ${eqRows[0].asset_code} is already checked out.`, 'TOOL_ALREADY_CHECKED_OUT');
          }
        }

        // Pull versioned rate snapshot (ZERO invented deposits or penalties!)
        const { rows: rateRows } = await client.query(
          `SELECT rr.* FROM rental_rates rr
            WHERE rr.service_id = $1
              AND rr.effective_from <= CURRENT_DATE
              AND (rr.effective_to IS NULL OR rr.effective_to > CURRENT_DATE)
            ORDER BY rr.effective_from DESC LIMIT 1`,
          [data.serviceId]
        );
        if (rateRows.length === 0) {
          throw new ConflictError('No active rate configured for this tool rental service.', 'RATE_NOT_CONFIGURED');
        }
        const rate = rateRows[0];
        const depositTarget = data.collectDeposit && checkoutNow ? rate.deposit_amount : '0.00';

        const rentalNo = await generateRentalNo(client);
        const { rows: ins } = await client.query(
          `INSERT INTO tool_rentals
             (rental_no, farmer_id, equipment_id, service_id, rate_id, qty, status,
              rate_snapshot, deposit_snapshot, late_fee_snapshot, expected_return_at,
              checked_out_at, condition_out, deposit_collected, notes, idempotency_key,
              checked_out_by, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7,
                   $8::numeric, $9::numeric, $10::numeric, $11::timestamptz,
                   CASE WHEN $12::boolean THEN now() ELSE NULL END, $13, $14::numeric, $15, $16,
                   CASE WHEN $12::boolean THEN $17::bigint ELSE NULL END, $17::bigint)
           RETURNING id`,
          [
            rentalNo,
            farmerId,
            data.equipmentId,
            data.serviceId,
            rate.id,
            data.qty,
            checkoutNow ? 'CHECKED_OUT' : 'REQUESTED',
            rate.rate,
            rate.deposit_amount,
            rate.late_fee_per_day,
            data.expectedReturnAt,
            checkoutNow,
            data.conditionOut ?? null,
            depositTarget,
            data.notes ?? null,
            data.idempotencyKey ?? null,
            auth.userId,
          ]
        );

        // Refundable deposit recorded separately in payments (NEVER rental revenue!)
        if (checkoutNow && data.collectDeposit && Number(rate.deposit_amount) > 0) {
          const rcpNo = await generateReceiptNo(client);
          await client.query(
            `INSERT INTO payments
               (receipt_no, farmer_id, booking_id, tool_rental_id, invoice_id, payment_kind, method, amount, reference_no, notes, received_by)
             VALUES ($1, $2, NULL, $3, NULL, 'DEPOSIT_RECEIVED', $4, $5::numeric, $6, $7, $8)`,
            [
              rcpNo,
              farmerId,
              ins[0].id,
              data.depositMethod,
              rate.deposit_amount,
              data.depositRef ?? null,
              `Refundable deposit for tool rental ${rentalNo}`,
              auth.userId,
            ]
          );
        }

        await recordMasterDataAudit(client, {
          entityType: 'TOOL_RENTAL',
          entityId: ins[0].id,
          action: checkoutNow ? 'TOOL_CHECKED_OUT' : 'TOOL_REQUESTED',
          actorUserId: auth.userId,
          changes: { after: { rentalNo, equipmentId: String(data.equipmentId), qty: data.qty, depositCollected: String(depositTarget) } },
        });

        const { rows: full } = await client.query(`${SELECT_RENTAL} WHERE tr.id = $1`, [ins[0].id]);
        return { idempotentReplay: false, rental: toDto(full[0]) };
      }, db);
    },

    async declinePending(rentalId, reason, auth) {
      return withTransaction(async client => {
        const result = await client.query(
          `UPDATE tool_rentals SET status = 'CANCELLED', notes = concat_ws(E'\\n', notes, $2::text)
           WHERE id = $1 AND status = 'REQUESTED'`, [rentalId, reason]
        );
        if (!result.rowCount) throw new ConflictError('Request is no longer pending.', 'INVALID_STATUS');
        await recordMasterDataAudit(client, { entityType: 'TOOL_RENTAL', entityId: rentalId, action: 'TOOL_CANCELLED', actorUserId: auth.userId, reason });
        return { status: 'CANCELLED' };
      }, db);
    },

    async checkoutPending(rentalId, { conditionOut, collectDeposit = false, expectedReturnAt, depositMethod = 'CASH', depositRef }, auth) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(`SELECT * FROM tool_rentals WHERE id = $1 FOR UPDATE`, [rentalId]);
        if (curRows.length === 0) throw new NotFoundError('Tool rental not found.', 'RENTAL_NOT_FOUND');
        const cur = curRows[0];
        if (cur.status !== 'REQUESTED') throw new ConflictError('Only REQUESTED rentals can be checked out.', 'INVALID_STATUS');
        const due = expectedReturnAt ?? cur.expected_return_at;
        if (!(new Date(due).getTime() > Date.now())) throw new BadRequestError('Choose a future return date and time.');
        const equipment = await client.query(
          `SELECT id FROM equipment WHERE id = $1 AND is_active AND status = 'IN_SERVICE' FOR UPDATE`, [cur.equipment_id]
        );
        if (!equipment.rowCount) throw new ConflictError('Tool unavailable.', 'TOOL_UNAVAILABLE');

        const { rows: active } = await client.query(
          `SELECT id FROM tool_rentals WHERE equipment_id = $1 AND id <> $2 AND status IN ('CHECKED_OUT', 'PARTIALLY_RETURNED') LIMIT 1`,
          [cur.equipment_id, rentalId]
        );
        if (active.length > 0) throw new ConflictError('Tool is already checked out.', 'TOOL_ALREADY_CHECKED_OUT');

        await client.query(
          `UPDATE tool_rentals
              SET status = 'CHECKED_OUT',
                  checked_out_at = now(),
                  condition_out = COALESCE($2, condition_out),
                  deposit_collected = CASE WHEN $3 THEN deposit_snapshot ELSE deposit_collected END,
                  expected_return_at = $5,
                  checked_out_by = $4
            WHERE id = $1`,
          [rentalId, conditionOut ?? null, collectDeposit, auth.userId, due]
        );
        if (collectDeposit && Number(cur.deposit_snapshot) > 0) {
          await client.query(
            `INSERT INTO payments (receipt_no, farmer_id, tool_rental_id, payment_kind, method, amount, reference_no, notes, received_by)
             VALUES ($1, $2, $3, 'DEPOSIT_RECEIVED', $4, $5, $6, $7, $8)`,
            [await generateReceiptNo(client), cur.farmer_id, rentalId, depositMethod, cur.deposit_snapshot,
              depositRef ?? null, `Refundable deposit for tool rental ${cur.rental_no}`, auth.userId]
          );
        }
        await recordMasterDataAudit(client, { entityType: 'TOOL_RENTAL', entityId: rentalId, action: 'TOOL_CHECKED_OUT', actorUserId: auth.userId });
        const { rows: full } = await client.query(`${SELECT_RENTAL} WHERE tr.id = $1`, [rentalId]);
        return { rental: toDto(full[0]) };
      }, db);
    },

    async returnTool(rentalId, data, auth) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(`SELECT * FROM tool_rentals WHERE id = $1 FOR UPDATE`, [rentalId]);
        if (curRows.length === 0) throw new NotFoundError('Tool rental not found.', 'RENTAL_NOT_FOUND');
        const cur = curRows[0];
        if (!['CHECKED_OUT', 'PARTIALLY_RETURNED'].includes(cur.status)) {
          throw new ConflictError(`Cannot return tool in status ${cur.status}.`, 'INVALID_STATUS');
        }
        const remaining = Number(cur.qty) - Number(cur.returned_qty);
        if (data.returnQty > remaining) {
          throw new BadRequestError(`Return quantity (${data.returnQty}) exceeds remaining checked-out qty (${remaining}).`);
        }

        const nextReturnedQty = Number(cur.returned_qty) + data.returnQty;
        const isFullReturn = nextReturnedQty === Number(cur.qty);

        let lateDays = Number(cur.late_days);
        let lateFee = String(cur.late_fee_amount);
        let rentalDays = cur.rental_days ? String(cur.rental_days) : null;

        if (isFullReturn) {
          const { rows: dCalc } = await client.query(
            `SELECT
               GREATEST(CEIL(EXTRACT(EPOCH FROM (now() - $1::timestamptz)) / 86400.0), 1)::int AS r_days,
               GREATEST(CEIL(EXTRACT(EPOCH FROM (now() - $2::timestamptz)) / 86400.0), 0)::int AS l_days`,
            [cur.checked_out_at, cur.expected_return_at]
          );
          rentalDays = String(dCalc[0].r_days);
          lateDays = dCalc[0].l_days;

          if (data.overrideLateFee !== null && data.overrideLateFee !== undefined) {
            if (!auth.roles.includes('OWNER')) {
              throw new ForbiddenError('Only Owner can override calculated late fees.', 'OWNER_REQUIRED');
            }
            if (!data.overrideReason || data.overrideReason.trim().length < 3) {
              throw new BadRequestError('A reason is required to override late fees.');
            }
            lateFee = data.overrideLateFee;
          } else {
            const { rows: lf } = await client.query(
              `SELECT ROUND($1::numeric * $2::numeric * $3::numeric, 2)::text AS fee`,
              [lateDays, cur.late_fee_snapshot, cur.qty]
            );
            lateFee = lf[0].fee;
          }
        }

        const nextDamageFee = await client.query(
          `SELECT ($1::numeric + $2::numeric)::NUMERIC(12,2)::text AS val`,
          [cur.damage_fee_amount, data.damageFeeAmount || '0']
        );
        const totalDamageFee = nextDamageFee.rows[0].val;

        const { rows: depCheck } = await client.query(
          `SELECT
             ($1::numeric + $2::numeric + $3::numeric > $4::numeric) AS exceeds_deposit,
             ($1::numeric + $2::numeric)::NUMERIC(12,2)::text AS new_refunded`,
          [cur.deposit_refunded, data.refundDepositAmount || '0', cur.deposit_deducted, cur.deposit_collected]
        );
        if (depCheck[0].exceeds_deposit) {
          throw new BadRequestError('Refunded deposit exceeds collected deposit held.');
        }

        let invoiceId = cur.invoice_id;
        if (isFullReturn && !invoiceId) {
          // Reuse existing 0% GST invoices / invoice_lines engine (NO duplicate billing engine!)
          const { rows: mathRows } = await client.query(
            `SELECT
               ROUND($1::numeric * $2::numeric * $3::numeric, 2)::NUMERIC(12,2)::text AS rental_amt,
               (ROUND($1::numeric * $2::numeric * $3::numeric, 2) + $4::numeric + $5::numeric)::NUMERIC(12,2)::text AS total_amt,
               nextval('invoice_no_seq') AS seq_val`,
            [rentalDays, cur.rate_snapshot, cur.qty, lateFee, totalDamageFee]
          );
          const m = mathRows[0];
          const invoiceNo = formatInvoiceNo(m.seq_val);
          const { rows: inv } = await client.query(
            `INSERT INTO invoices
               (invoice_no, booking_id, tool_rental_id, farmer_id, status, issued_at,
                subtotal, tax_rate, tax_amount, total_amount, notes, created_by)
             VALUES ($1, NULL, $2, $3, 'ISSUED', now(), $4::numeric, 0, 0, $4::numeric, $5, $6)
             RETURNING id`,
            [invoiceNo, rentalId, cur.farmer_id, m.total_amt, `Tool rental ${cur.rental_no}`, auth.userId]
          );
          invoiceId = inv[0].id;

          await client.query(
            `INSERT INTO invoice_lines (invoice_id, line_type, description, quantity, unit, unit_rate, amount)
             VALUES ($1, 'RENTAL', $2, $3::numeric, 'DAY', $4::numeric, $5::numeric)`,
            [invoiceId, `Tool rental ${cur.rental_no} (qty ${cur.qty})`, Number(rentalDays) * Number(cur.qty), cur.rate_snapshot, m.rental_amt]
          );
          if (Number(lateFee) > 0) {
            await client.query(
              `INSERT INTO invoice_lines (invoice_id, line_type, description, quantity, unit, unit_rate, amount)
               VALUES ($1, 'LATE_FEE', $2, $3::numeric, 'DAY', $4::numeric, $5::numeric)`,
              [invoiceId, `Late return fee (${lateDays} days)`, lateDays, cur.late_fee_snapshot, lateFee]
            );
          }
          if (Number(totalDamageFee) > 0) {
            await client.query(
              `INSERT INTO invoice_lines (invoice_id, line_type, description, quantity, unit, unit_rate, amount)
               VALUES ($1, 'DAMAGE', $2, 1, 'ITEM', $3::numeric, $3::numeric)`,
              [invoiceId, data.damageNotes || 'Damage/inspection fee', totalDamageFee]
            );
          }
        }

        await client.query(
          `UPDATE tool_rentals
              SET returned_qty = $2,
                  status = $3,
                  returned_at = CASE WHEN $4 THEN now() ELSE returned_at END,
                  condition_in = COALESCE($5, condition_in),
                  damage_notes = COALESCE($6, damage_notes),
                  rental_days = COALESCE($7::numeric, rental_days),
                  late_days = $8,
                  late_fee_amount = $9::numeric,
                  damage_fee_amount = $10::numeric,
                  deposit_refunded = $11::numeric,
                  invoice_id = $12,
                  checked_in_by = $13
            WHERE id = $1`,
          [
            rentalId,
            nextReturnedQty,
            isFullReturn ? 'RETURNED' : 'PARTIALLY_RETURNED',
            isFullReturn,
            data.conditionIn ?? null,
            data.damageNotes ?? null,
            rentalDays,
            lateDays,
            lateFee,
            totalDamageFee,
            depCheck[0].new_refunded,
            invoiceId,
            auth.userId,
          ]
        );

        await recordMasterDataAudit(client, {
          entityType: 'TOOL_RENTAL',
          entityId: rentalId,
          action: isFullReturn ? 'TOOL_RETURNED' : 'TOOL_PARTIALLY_RETURNED',
          actorUserId: auth.userId,
          changes: { after: { returnQty: data.returnQty, lateDays, lateFee, damageFee: totalDamageFee, invoiceId: invoiceId ? String(invoiceId) : null } },
        });

        const { rows: full } = await client.query(`${SELECT_RENTAL} WHERE tr.id = $1`, [rentalId]);
        return { rental: toDto(full[0]) };
      }, db);
    },
  };
}

export function createToolsRouter({ toolsService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/available', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), async (_req, res) => {
    res.status(200).json({ tools: await toolsService.listAvailableTools() });
  });
  router.get('/', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    res.status(200).json({ rentals: await toolsService.listRentals({ status }, req.auth) });
  });
  router.post('/', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), validate({ body: createRentalSchema }), async (req, res) => {
    const result = await toolsService.checkoutOrRequest(req.validatedBody, req.auth);
    res.status(result.idempotentReplay ? 200 : 201).json(result);
  });
  router.post('/:id/decline', requirePermission('tools:checkout'), validate({ params: idParamSchema, body: z.object({ reason: z.string().trim().min(1).max(300) }) }), async (req, res) => {
    res.json(await toolsService.declinePending(req.validatedParams.id, req.validatedBody.reason, req.auth));
  });
  router.post('/:id/checkout', requirePermission('tools:checkout'), validate({ params: idParamSchema, body: checkoutSchema }), async (req, res) => {
    res.status(200).json(await toolsService.checkoutPending(req.validatedParams.id, req.validatedBody, req.auth));
  });
  router.post('/:id/return', requirePermission('tools:checkin'), validate({ params: idParamSchema, body: returnRentalSchema }), async (req, res) => {
    res.status(200).json(await toolsService.returnTool(req.validatedParams.id, req.validatedBody, req.auth));
  });

  return router;
}
