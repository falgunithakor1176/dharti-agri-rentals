import { z } from 'zod';
import { Router } from 'express';
import { withTransaction } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged, requirePermission } from '../../middleware/authorize.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';
import { emptyToNull } from '../../utils/geo.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

const idParamSchema = z.object({ id: z.string().regex(/^\d+$/) });

const createClaimSchema = z.object({
  schemeName: z.string().trim().min(2).max(160),
  referenceNo: z.preprocess(emptyToNull, z.string().trim().max(80).nullable().optional()),
  equipmentId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  farmerId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  applicationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  claimedAmount: z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/),
  nextFollowUpDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
});

const updateClaimSchema = z.object({
  status: z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'REJECTED', 'CANCELLED']).optional(),
  approvedAmount: z.preprocess(emptyToNull, z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).nullable().optional()),
  receivedAmount: z.preprocess(emptyToNull, z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).nullable().optional()),
  receivedDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  rejectionReason: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  nextFollowUpDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  followUpNote: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  verificationNote: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
});

const createFollowUpSchema = z.object({
  farmerId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  jobId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  followUpType: z.enum(['STRAW_REAPER', 'GENERAL_INQUIRY', 'SUBSIDY', 'PAYMENT', 'BOOKING']).default('STRAW_REAPER'),
  subject: z.string().trim().min(2).max(160),
  contactName: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  contactPhone: z.preprocess(emptyToNull, z.string().trim().max(20).nullable().optional()),
  assignedToUserId: z.preprocess(emptyToNull, z.string().regex(/^\d+$/).nullable().optional()),
  nextFollowUpDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
});

const updateFollowUpSchema = z.object({
  status: z.enum(['PENDING', 'COMPLETED', 'CANCELLED']).optional(),
  outcome: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  contactNote: z.preprocess(emptyToNull, z.string().trim().max(400).nullable().optional()),
  nextFollowUpDate: z.preprocess(emptyToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
});

async function nextNo(client, seq, prefix) {
  const { rows } = await client.query(
    `SELECT $1 || '-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval($2)::text, 5, '0') AS no`,
    [prefix, seq]
  );
  return rows[0].no;
}

export function createSubsidyService({ db }) {
  return {
    async listClaims() {
      const { rows } = await db.query(`
        SELECT sc.*,
               e.asset_code, e.name AS equipment_name,
               f.full_name AS farmer_name,
               GREATEST(COALESCE(sc.approved_amount, sc.claimed_amount) - sc.received_amount, 0)::NUMERIC(14,2)::text AS outstanding_amount
          FROM subsidy_claims sc
          LEFT JOIN equipment e ON e.id = sc.equipment_id
          LEFT JOIN farmers f ON f.id = sc.farmer_id
         ORDER BY sc.id DESC LIMIT 100
      `);
      return rows.map((r) => ({
        id: String(r.id),
        claimNo: r.claim_no,
        referenceNo: r.reference_no || null,
        schemeName: r.scheme_name,
        equipmentId: r.equipment_id ? String(r.equipment_id) : null,
        equipmentLabel: r.asset_code ? `${r.asset_code} — ${r.equipment_name}` : null,
        farmerId: r.farmer_id ? String(r.farmer_id) : null,
        farmerName: r.farmer_name || null,
        applicationDate: r.application_date,
        claimedAmount: String(r.claimed_amount),
        approvedAmount: r.approved_amount !== null ? String(r.approved_amount) : null,
        receivedAmount: String(r.received_amount),
        outstandingAmount: String(r.outstanding_amount),
        receivedDate: r.received_date || null,
        status: r.status,
        rejectionReason: r.rejection_reason || null,
        nextFollowUpDate: r.next_follow_up_date || null,
        followUpHistory: Array.isArray(r.follow_up_history) ? r.follow_up_history : [],
        notes: r.notes || null,
        createdAt: r.created_at,
      }));
    },

    async createClaim(data, auth) {
      return withTransaction(async (client) => {
        const claimNo = await nextNo(client, 'subsidy_claim_no_seq', 'SUB');
        const { rows } = await client.query(
          `INSERT INTO subsidy_claims
             (claim_no, reference_no, scheme_name, equipment_id, farmer_id,
              application_date, claimed_amount, next_follow_up_date, notes, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6::date, $7::numeric, $8::date, $9, $10, $10)
           RETURNING *`,
          [
            claimNo,
            data.referenceNo ?? null,
            data.schemeName,
            data.equipmentId ?? null,
            data.farmerId ?? null,
            data.applicationDate,
            data.claimedAmount,
            data.nextFollowUpDate ?? null,
            data.notes ?? null,
            auth.userId,
          ]
        );
        await recordMasterDataAudit(client, {
          entityType: 'SUBSIDY_CLAIM',
          entityId: rows[0].id,
          action: 'SUBSIDY_CLAIM_CREATED',
          actorUserId: auth.userId,
          changes: { after: { claimNo, schemeName: data.schemeName, claimedAmount: data.claimedAmount } },
        });
        return { claim: { id: String(rows[0].id), claimNo } };
      }, db);
    },

    async updateClaim(id, patch, auth) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(`SELECT * FROM subsidy_claims WHERE id = $1 FOR UPDATE`, [id]);
        if (curRows.length === 0) throw new NotFoundError('Subsidy claim not found.');
        const cur = curRows[0];
        if (patch.status === 'REJECTED' && !patch.rejectionReason) {
          throw new BadRequestError('Rejection reason is required.');
        }

        const nextHistory = Array.isArray(cur.follow_up_history) ? [...cur.follow_up_history] : [];
        if (patch.followUpNote) {
          nextHistory.push({ at: new Date().toISOString(), by: String(auth.userId), note: patch.followUpNote });
        }

        await client.query(
          `UPDATE subsidy_claims
              SET status = COALESCE($2, status),
                  approved_amount = COALESCE($3::numeric, approved_amount),
                  received_amount = COALESCE($4::numeric, received_amount),
                  received_date = COALESCE($5::date, received_date),
                  rejection_reason = COALESCE($6, rejection_reason),
                  next_follow_up_date = COALESCE($7::date, next_follow_up_date),
                  verification_note = COALESCE($8, verification_note),
                  follow_up_history = $9::jsonb,
                  updated_by = $10
            WHERE id = $1`,
          [
            id,
            patch.status ?? null,
            patch.approvedAmount ?? null,
            patch.receivedAmount ?? null,
            patch.receivedDate ?? null,
            patch.rejectionReason ?? null,
            patch.nextFollowUpDate ?? null,
            patch.verificationNote ?? null,
            JSON.stringify(nextHistory),
            auth.userId,
          ]
        );
        await recordMasterDataAudit(client, {
          entityType: 'SUBSIDY_CLAIM',
          entityId: id,
          action: 'SUBSIDY_CLAIM_UPDATED',
          actorUserId: auth.userId,
          changes: { after: patch },
        });
        return { updated: true };
      }, db);
    },

    async listFollowUps({ status = 'all' } = {}) {
      const params = [];
      const whereSql = status && status !== 'all' ? (params.push(status), `WHERE fu.status = $1`) : '';
      const { rows } = await db.query(
        `SELECT fu.*, f.full_name AS farmer_name, f.phone AS farmer_phone, u.full_name AS assigned_to_name
           FROM farmer_follow_ups fu
           LEFT JOIN farmers f ON f.id = fu.farmer_id
           LEFT JOIN users u ON u.id = fu.assigned_to_user_id
           ${whereSql}
          ORDER BY
            CASE fu.status WHEN 'PENDING' THEN 1 ELSE 2 END,
            fu.next_follow_up_date ASC NULLS LAST,
            fu.id DESC
          LIMIT 200`,
        params
      );
      return rows.map((r) => ({
        id: String(r.id),
        followUpNo: r.follow_up_no,
        farmerId: r.farmer_id ? String(r.farmer_id) : null,
        farmerName: r.farmer_name || r.contact_name || null,
        contactPhone: r.contact_phone || r.farmer_phone || null,
        followUpType: r.follow_up_type,
        subject: r.subject,
        assignedToName: r.assigned_to_name || null,
        nextFollowUpDate: r.next_follow_up_date || null,
        status: r.status,
        outcome: r.outcome || null,
        contactHistory: Array.isArray(r.contact_history) ? r.contact_history : [],
        notes: r.notes || null,
        createdAt: r.created_at,
      }));
    },

    async createFollowUp(data, auth) {
      return withTransaction(async (client) => {
        const no = await nextNo(client, 'follow_up_no_seq', 'FUP');
        const { rows } = await client.query(
          `INSERT INTO farmer_follow_ups
             (follow_up_no, farmer_id, job_id, follow_up_type, subject, contact_name, contact_phone,
              assigned_to_user_id, next_follow_up_date, status, notes, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::date, 'PENDING', $10, $11, $11)
           RETURNING id, follow_up_no`,
          [
            no,
            data.farmerId ?? null,
            data.jobId ?? null,
            data.followUpType,
            data.subject,
            data.contactName ?? null,
            data.contactPhone ?? null,
            data.assignedToUserId ?? auth.userId,
            data.nextFollowUpDate ?? null,
            data.notes ?? null,
            auth.userId,
          ]
        );
        await recordMasterDataAudit(client, {
          entityType: 'FOLLOW_UP',
          entityId: rows[0].id,
          action: 'FOLLOW_UP_CREATED',
          actorUserId: auth.userId,
          changes: { after: { followUpNo: no, type: data.followUpType, subject: data.subject } },
        });
        return { followUp: { id: String(rows[0].id), followUpNo: no } };
      }, db);
    },

    async updateFollowUp(id, patch, auth) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query(`SELECT * FROM farmer_follow_ups WHERE id = $1 FOR UPDATE`, [id]);
        if (curRows.length === 0) throw new NotFoundError('Follow-up not found.');
        const history = Array.isArray(curRows[0].contact_history) ? [...curRows[0].contact_history] : [];
        if (patch.contactNote) {
          history.push({ at: new Date().toISOString(), by: String(auth.userId), note: patch.contactNote });
        }
        await client.query(
          `UPDATE farmer_follow_ups
              SET status = COALESCE($2, status),
                  outcome = COALESCE($3, outcome),
                  next_follow_up_date = COALESCE($4::date, next_follow_up_date),
                  contact_history = $5::jsonb,
                  updated_by = $6
            WHERE id = $1`,
          [id, patch.status ?? null, patch.outcome ?? null, patch.nextFollowUpDate ?? null, JSON.stringify(history), auth.userId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'FOLLOW_UP',
          entityId: id,
          action: 'FOLLOW_UP_UPDATED',
          actorUserId: auth.userId,
          changes: { after: patch },
        });
        return { updated: true };
      }, db);
    },
  };
}

export function createSubsidyRouter({ subsidyService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/claims', requirePermission('subsidy:read'), async (_req, res) => {
    res.status(200).json({ claims: await subsidyService.listClaims() });
  });
  router.post('/claims', requirePermission('subsidy:manage'), validate({ body: createClaimSchema }), async (req, res) => {
    res.status(201).json(await subsidyService.createClaim(req.validatedBody, req.auth));
  });
  router.patch('/claims/:id', requirePermission('subsidy:manage'), validate({ params: idParamSchema, body: updateClaimSchema }), async (req, res) => {
    res.status(200).json(await subsidyService.updateClaim(req.validatedParams.id, req.validatedBody, req.auth));
  });

  router.get('/follow-ups', requireAnyRole('OWNER', 'MANAGER', 'STAFF'), async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    res.status(200).json({ followUps: await subsidyService.listFollowUps({ status }) });
  });
  router.post('/follow-ups', requirePermission('follow_ups:manage'), validate({ body: createFollowUpSchema }), async (req, res) => {
    res.status(201).json(await subsidyService.createFollowUp(req.validatedBody, req.auth));
  });
  router.patch('/follow-ups/:id', requirePermission('follow_ups:manage'), validate({ params: idParamSchema, body: updateFollowUpSchema }), async (req, res) => {
    res.status(200).json(await subsidyService.updateFollowUp(req.validatedParams.id, req.validatedBody, req.auth));
  });

  return router;
}
