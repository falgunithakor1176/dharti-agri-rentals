import { z } from 'zod';
import { Router } from 'express';
import { withTransaction } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { emptyToNull } from '../../utils/geo.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import { createNotification, resolveFarmerUserId } from '../notifications/notifications.service.js';

const idParamSchema = z.object({ id: z.string().regex(/^\d+$/) });

const creditNoteSchema = z.object({
  amount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/, 'Enter a valid decimal amount.'),
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters.').max(400),
});

const cancelInvoiceSchema = z.object({
  reason: z.string().trim().min(5, 'Cancellation reason is required.').max(400),
});

const createRefundSchema = z.object({
  farmerId: z.string().regex(/^\d+$/).optional(),
  invoiceId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  bookingId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  paymentId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  amount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/),
  reason: z.string().trim().min(5).max(400),
  idempotencyKey: z.string().uuid().optional(),
});

const reviewRefundSchema = z.object({
  note: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
});

const executeRefundSchema = z.object({
  method: z.enum(['CASH', 'UPI']),
  referenceNo: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
});

async function nextNo(client, seq, prefix) {
  const { rows } = await client.query(
    `SELECT $1 || '-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval($2)::text, 5, '0') AS no`,
    [prefix, seq]
  );
  return rows[0].no;
}

export function createBillingExtensionsRouter({ db, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  // Honest online payment gateway capability status (no fake gateway claims!)
  router.get('/payment-capabilities', async (_req, res) => {
    res.status(200).json({
      offlineMethods: ['CASH', 'UPI_MANUAL_ENTRY'],
      onlineGatewayEnabled: false,
      provider: null,
      status: 'BLOCKED_NO_PROVIDER_CONFIGURED',
      note: 'Online payment gateway credentials are not configured in this environment. Manually entered UPI references are tagged MANUAL_ENTRY and are not gateway-verified.',
    });
  });

  // Cancel invoice (OWNER/MANAGER via invoices:cancel; blocked if payments exist)
  router.post(
    '/invoices/:id/cancel',
    requirePermission('invoices:cancel'),
    validate({ params: idParamSchema, body: cancelInvoiceSchema }),
    async (req, res) => {
      const result = await withTransaction(async (client) => {
        const { rows: invRows } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [req.validatedParams.id]);
        if (invRows.length === 0) throw new NotFoundError('Invoice not found.');
        const inv = invRows[0];
        if (inv.status === 'CANCELLED') throw new ConflictError('Invoice is already cancelled.', 'ALREADY_CANCELLED');

        const { rows: payRows } = await client.query(
          `SELECT COALESCE(SUM(amount), 0)::NUMERIC(12,2)::text AS paid FROM payments WHERE invoice_id = $1 AND payment_kind = 'INVOICE_PAYMENT'`,
          [inv.id]
        );
        if (Number(payRows[0].paid) > 0) {
          throw new ConflictError(
            `Cannot cancel invoice ${inv.invoice_no} because ₹${payRows[0].paid} has already been paid. Issue a Credit Note or Refund Request instead.`,
            'INVOICE_HAS_PAYMENTS'
          );
        }

        await client.query(
          `UPDATE invoices SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1`,
          [inv.id, req.auth.userId, req.validatedBody.reason]
        );
        await recordMasterDataAudit(client, {
          entityType: 'INVOICE',
          entityId: inv.id,
          action: 'INVOICE_CANCELLED',
          actorUserId: req.auth.userId,
          reason: req.validatedBody.reason,
        });
        return { cancelled: true, invoiceId: String(inv.id) };
      }, db);
      res.status(200).json(result);
    }
  );

  // Issue immutable Credit Note (OWNER only)
  router.post(
    '/invoices/:id/credit-note',
    requireAnyRole('OWNER'),
    validate({ params: idParamSchema, body: creditNoteSchema }),
    async (req, res) => {
      const result = await withTransaction(async (client) => {
        const { rows: invRows } = await client.query(`SELECT * FROM invoices WHERE id = $1 FOR UPDATE`, [req.validatedParams.id]);
        if (invRows.length === 0) throw new NotFoundError('Invoice not found.');
        const inv = invRows[0];
        if (inv.status !== 'ISSUED') throw new ConflictError('Credit notes apply only to ISSUED invoices.');

        const { rows: balRows } = await client.query(`SELECT total_amount, credited_amount, paid_amount FROM v_invoice_balance WHERE invoice_id = $1`, [inv.id]);
        const { rows: check } = await client.query(
          `SELECT ($1::numeric > ($2::numeric - $3::numeric)) AS exceeds, ($1::numeric <= 0) AS non_pos`,
          [req.validatedBody.amount, balRows[0].total_amount, balRows[0].credited_amount]
        );
        if (check[0].non_pos || check[0].exceeds) {
          throw new BadRequestError('Credit note amount exceeds remaining creditable invoice total.');
        }

        const cnNo = await nextNo(client, 'credit_note_no_seq', 'CN');
        const { rows: ins } = await client.query(
          `INSERT INTO invoice_credit_notes (credit_note_no, invoice_id, farmer_id, amount, reason, issued_by)
           VALUES ($1, $2, $3, $4::numeric, $5, $6) RETURNING *`,
          [cnNo, inv.id, inv.farmer_id, req.validatedBody.amount, req.validatedBody.reason, req.auth.userId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'CREDIT_NOTE',
          entityId: ins[0].id,
          action: 'CREDIT_NOTE_ISSUED',
          actorUserId: req.auth.userId,
          reason: req.validatedBody.reason,
          changes: { after: { creditNoteNo: cnNo, invoiceId: String(inv.id), amount: req.validatedBody.amount } },
        });
        return { creditNote: { id: String(ins[0].id), creditNoteNo: cnNo, amount: String(ins[0].amount) } };
      }, db);
      res.status(201).json(result);
    }
  );

  router.get('/credit-notes', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), async (req, res) => {
    const isDesk = req.auth.roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
    const params = [];
    let whereSql = '';
    if (!isDesk) {
      const { rows: fRows } = await db.query(
        `SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`,
        [req.auth.userId]
      );
      if (fRows.length === 0) return res.status(200).json({ creditNotes: [] });
      params.push(fRows[0].id);
      whereSql = 'WHERE cn.farmer_id = $1';
    }
    const { rows } = await db.query(
      `SELECT cn.*, i.invoice_no, f.full_name AS farmer_name, u.full_name AS issued_by_name
         FROM invoice_credit_notes cn
         JOIN invoices i ON i.id = cn.invoice_id
         JOIN farmers f ON f.id = cn.farmer_id
         JOIN users u ON u.id = cn.issued_by
         ${whereSql}
        ORDER BY cn.id DESC LIMIT 100`,
      params
    );
    res.status(200).json({
      creditNotes: rows.map((r) => ({
        id: String(r.id),
        creditNoteNo: r.credit_note_no,
        invoiceId: String(r.invoice_id),
        invoiceNo: r.invoice_no,
        farmerName: r.farmer_name,
        amount: String(r.amount),
        reason: r.reason,
        issuedByName: r.issued_by_name,
        issuedAt: r.issued_at,
      })),
    });
  });

  // Refund Requests (Desk/Farmer request -> OWNER approve -> Execute)
  router.get('/refunds', requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'), async (req, res) => {
    const isDesk = req.auth.roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
    const params = [];
    let whereSql = '';
    if (!isDesk) {
      const { rows: fRows } = await db.query(`SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`, [req.auth.userId]);
      if (fRows.length === 0) return res.status(200).json({ refunds: [] });
      params.push(fRows[0].id);
      whereSql = 'WHERE rr.farmer_id = $1';
    }
    const { rows } = await db.query(
      `SELECT rr.*, f.full_name AS farmer_name, i.invoice_no,
              rq.full_name AS requested_by_name, rv.full_name AS reviewed_by_name
         FROM refund_requests rr
         JOIN farmers f ON f.id = rr.farmer_id
         LEFT JOIN invoices i ON i.id = rr.invoice_id
         JOIN users rq ON rq.id = rr.requested_by
         LEFT JOIN users rv ON rv.id = rr.reviewed_by
         ${whereSql}
        ORDER BY rr.id DESC LIMIT 100`,
      params
    );
    res.status(200).json({
      refunds: rows.map((r) => ({
        id: String(r.id),
        refundNo: r.refund_no,
        farmerId: String(r.farmer_id),
        farmerName: r.farmer_name,
        invoiceNo: r.invoice_no || null,
        amount: String(r.amount),
        reason: r.reason,
        status: r.status,
        requestedByName: r.requested_by_name,
        reviewedByName: r.reviewed_by_name || null,
        reviewNote: r.review_note || null,
        executedMethod: r.executed_method || null,
        executedRef: r.executed_ref || null,
        executedAt: r.executed_at || null,
        requestedAt: r.requested_at,
      })),
    });
  });

  router.post(
    '/refunds',
    requireAnyRole('OWNER', 'MANAGER', 'STAFF', 'FARMER'),
    validate({ body: createRefundSchema }),
    async (req, res) => {
      const result = await withTransaction(async (client) => {
        if (req.validatedBody.idempotencyKey) {
          const { rows: ex } = await client.query(`SELECT * FROM refund_requests WHERE idempotency_key = $1`, [req.validatedBody.idempotencyKey]);
          if (ex.length > 0) return { idempotentReplay: true, refund: { id: String(ex[0].id), refundNo: ex[0].refund_no } };
        }
        const isDesk = req.auth.roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
        let farmerId = req.validatedBody.farmerId;
        if (!isDesk) {
          const { rows: fRows } = await client.query(`SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`, [req.auth.userId]);
          if (fRows.length === 0) throw new ForbiddenError('No active farmer profile.');
          farmerId = String(fRows[0].id);
        } else if (!farmerId) {
          throw new BadRequestError('Select a farmer.');
        }

        // Ownership + eligible refundable amount validation (prevents IDOR & over-refund requests)
        if (req.validatedBody.invoiceId) {
          const { rows: invRows } = await client.query(
            `SELECT id, farmer_id, total_amount FROM invoices WHERE id = $1 FOR UPDATE`,
            [req.validatedBody.invoiceId]
          );
          if (invRows.length === 0) throw new NotFoundError('Invoice not found.');
          if (String(invRows[0].farmer_id) !== String(farmerId)) {
            throw new ForbiddenError('Invoice does not belong to the specified farmer.', 'REFUND_ACCESS_DENIED');
          }
          const { rows: eligRows } = await client.query(
            `SELECT
               (COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = $1 AND p.payment_kind = 'INVOICE_PAYMENT'), 0)
                + COALESCE((SELECT SUM(cn.amount) FROM invoice_credit_notes cn WHERE cn.invoice_id = $1), 0)
                - COALESCE((SELECT SUM(rr.amount) FROM refund_requests rr WHERE rr.invoice_id = $1 AND rr.status IN ('PENDING', 'APPROVED', 'EXECUTED')), 0)
               )::NUMERIC(12,2)::text AS refundable,
               ($2::numeric > (
                COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = $1 AND p.payment_kind = 'INVOICE_PAYMENT'), 0)
                + COALESCE((SELECT SUM(cn.amount) FROM invoice_credit_notes cn WHERE cn.invoice_id = $1), 0)
                - COALESCE((SELECT SUM(rr.amount) FROM refund_requests rr WHERE rr.invoice_id = $1 AND rr.status IN ('PENDING', 'APPROVED', 'EXECUTED')), 0)
               )) AS exceeds`,
            [req.validatedBody.invoiceId, req.validatedBody.amount]
          );
          if (eligRows[0].exceeds) {
            throw new BadRequestError(
              `Requested refund ₹${req.validatedBody.amount} exceeds eligible refundable balance ₹${eligRows[0].refundable}.`,
              undefined,
              'REFUND_EXCEEDS_ELIGIBLE'
            );
          }
        }
        if (req.validatedBody.paymentId) {
          const { rows: pRows } = await client.query(`SELECT id, farmer_id FROM payments WHERE id = $1`, [req.validatedBody.paymentId]);
          if (pRows.length === 0) throw new NotFoundError('Payment not found.');
          if (String(pRows[0].farmer_id) !== String(farmerId)) {
            throw new ForbiddenError('Payment does not belong to the specified farmer.', 'REFUND_ACCESS_DENIED');
          }
        }

        const refundNo = await nextNo(client, 'refund_request_no_seq', 'RFD');
        const { rows: ins } = await client.query(
          `INSERT INTO refund_requests
             (refund_no, farmer_id, invoice_id, booking_id, payment_id, amount, reason, status, requested_by, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6::numeric, $7, 'PENDING', $8, $9)
           RETURNING *`,
          [
            refundNo,
            farmerId,
            req.validatedBody.invoiceId ?? null,
            req.validatedBody.bookingId ?? null,
            req.validatedBody.paymentId ?? null,
            req.validatedBody.amount,
            req.validatedBody.reason,
            req.auth.userId,
            req.validatedBody.idempotencyKey ?? null,
          ]
        );
        await recordMasterDataAudit(client, {
          entityType: 'REFUND_REQUEST',
          entityId: ins[0].id,
          action: 'REFUND_REQUESTED',
          actorUserId: req.auth.userId,
          reason: req.validatedBody.reason,
          changes: { after: { refundNo, amount: req.validatedBody.amount } },
        });
        return { idempotentReplay: false, refund: { id: String(ins[0].id), refundNo } };
      }, db);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    }
  );

  router.post(
    '/refunds/:id/approve',
    requirePermission('refunds:approve'),
    validate({ params: idParamSchema, body: reviewRefundSchema }),
    async (req, res) => {
      const result = await withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM refund_requests WHERE id = $1 FOR UPDATE`, [req.validatedParams.id]);
        if (rows.length === 0) throw new NotFoundError('Refund request not found.');
        if (rows[0].status !== 'PENDING') throw new ConflictError('Only PENDING refunds can be approved.');
        await client.query(
          `UPDATE refund_requests SET status = 'APPROVED', reviewed_by = $2, reviewed_at = now(), review_note = $3 WHERE id = $1`,
          [req.validatedParams.id, req.auth.userId, req.validatedBody.note ?? null]
        );
        await recordMasterDataAudit(client, { entityType: 'REFUND_REQUEST', entityId: req.validatedParams.id, action: 'REFUND_APPROVED', actorUserId: req.auth.userId, reason: req.validatedBody.note ?? null });
        const fUserId = await resolveFarmerUserId(client, rows[0].farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'REFUND_UPDATED',
          titleEn: `Refund approved: ${rows[0].refund_no}`,
          titleHi: `रिफंड स्वीकृत: ${rows[0].refund_no}`,
          messageEn: `Your refund request for ₹${rows[0].amount} has been approved.`,
          messageHi: `₹${rows[0].amount} का आपका रिफंड अनुरोध स्वीकृत हो गया है।`,
          entityType: 'REFUND_REQUEST',
          entityId: rows[0].id,
          linkPath: '/billing/adjustments',
          dedupKey: `refund:${rows[0].id}:APPROVED`,
        });
        return { approved: true };
      }, db);
      res.status(200).json(result);
    }
  );

  router.post(
    '/refunds/:id/reject',
    requirePermission('refunds:approve'),
    validate({ params: idParamSchema, body: reviewRefundSchema }),
    async (req, res) => {
      const result = await withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM refund_requests WHERE id = $1 FOR UPDATE`, [req.validatedParams.id]);
        if (rows.length === 0) throw new NotFoundError('Refund request not found.');
        if (rows[0].status !== 'PENDING') throw new ConflictError('Only PENDING refunds can be rejected.');
        await client.query(
          `UPDATE refund_requests SET status = 'REJECTED', reviewed_by = $2, reviewed_at = now(), review_note = $3 WHERE id = $1`,
          [req.validatedParams.id, req.auth.userId, req.validatedBody.note ?? null]
        );
        await recordMasterDataAudit(client, { entityType: 'REFUND_REQUEST', entityId: req.validatedParams.id, action: 'REFUND_REJECTED', actorUserId: req.auth.userId, reason: req.validatedBody.note ?? null });
        const fUserId = await resolveFarmerUserId(client, rows[0].farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'REFUND_UPDATED',
          titleEn: `Refund declined: ${rows[0].refund_no}`,
          titleHi: `रिफंड अस्वीकृत: ${rows[0].refund_no}`,
          messageEn: `Your refund request for ₹${rows[0].amount} was declined${req.validatedBody.note ? `: ${req.validatedBody.note}` : '.'}`,
          messageHi: `₹${rows[0].amount} का आपका रिफंड अनुरोध अस्वीकृत हुआ${req.validatedBody.note ? `: ${req.validatedBody.note}` : '।' }`,
          entityType: 'REFUND_REQUEST',
          entityId: rows[0].id,
          linkPath: '/billing/adjustments',
          dedupKey: `refund:${rows[0].id}:REJECTED`,
        });
        return { rejected: true };
      }, db);
      res.status(200).json(result);
    }
  );

  router.post(
    '/refunds/:id/execute',
    requirePermission('refunds:approve'),
    validate({ params: idParamSchema, body: executeRefundSchema }),
    async (req, res) => {
      const result = await withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM refund_requests WHERE id = $1 FOR UPDATE`, [req.validatedParams.id]);
        if (rows.length === 0) throw new NotFoundError('Refund request not found.');
        if (rows[0].status !== 'APPROVED') throw new ConflictError('Only APPROVED refunds can be executed.');
        await client.query(
          `UPDATE refund_requests SET status = 'EXECUTED', executed_method = $2, executed_ref = $3, executed_by = $4, executed_at = now() WHERE id = $1`,
          [req.validatedParams.id, req.validatedBody.method, req.validatedBody.referenceNo ?? null, req.auth.userId]
        );
        await recordMasterDataAudit(client, { entityType: 'REFUND_REQUEST', entityId: req.validatedParams.id, action: 'REFUND_EXECUTED', actorUserId: req.auth.userId, changes: { after: req.validatedBody } });
        const fUserId = await resolveFarmerUserId(client, rows[0].farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'REFUND_UPDATED',
          titleEn: `Refund completed: ${rows[0].refund_no}`,
          titleHi: `रिफंड पूर्ण: ${rows[0].refund_no}`,
          messageEn: `₹${rows[0].amount} refund has been processed via ${req.validatedBody.method}.`,
          messageHi: `₹${rows[0].amount} का रिफंड ${req.validatedBody.method} द्वारा पूरा कर दिया गया है।`,
          entityType: 'REFUND_REQUEST',
          entityId: rows[0].id,
          linkPath: '/billing/adjustments',
          dedupKey: `refund:${rows[0].id}:EXECUTED`,
        });
        return { executed: true };
      }, db);
      res.status(200).json(result);
    }
  );

  return router;
}
