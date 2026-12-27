import { z } from 'zod';
import { Router } from 'express';
import { withTransaction } from '../../db/pool.js';
import { validate } from '../../middleware/validate.js';
import { requireAnyRole, requirePasswordChanged } from '../../middleware/authorize.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

const fieldIdParamSchema = z.object({
  fieldId: z.string().regex(/^\d+$/, 'Field id must be numeric'),
});

const supportRequestSchema = z.object({
  followUpType: z.enum(['GENERAL_INQUIRY', 'BOOKING', 'PAYMENT', 'SUBSIDY']).default('GENERAL_INQUIRY'),
  subject: z.string().trim().min(4, 'Subject must be at least 4 characters.').max(160),
  notes: z.string().trim().min(8, 'Please describe your issue in a little more detail.').max(600),
});

function buildBusinessInfo(env = {}) {
  return {
    name: env.BUSINESS_NAME || 'Dharti Agri Rentals',
    phone: env.BUSINESS_PHONE ? env.BUSINESS_PHONE.trim() : null,
    address: env.BUSINESS_ADDRESS ? env.BUSINESS_ADDRESS.trim() : null,
    supportHours: env.BUSINESS_HOURS ? env.BUSINESS_HOURS.trim() : null,
  };
}

export function createFarmerPortalRouter({ db, env = {}, authenticate }) {
  const router = Router();
  const businessInfo = buildBusinessInfo(env);

  router.use(authenticate, requirePasswordChanged, requireAnyRole('FARMER'));

  // Consolidated, strictly authenticated farmer-scoped dashboard endpoint (zero cross-farmer data).
  router.get('/dashboard', async (req, res) => {
    const { rows: farmerRows } = await db.query(
      `SELECT f.id, f.full_name, f.phone, f.phone_owner_note, f.preferred_language, f.village_id,
              v.name AS village_name, v.block_name AS village_block, v.district AS village_district
         FROM farmers f
         JOIN villages v ON v.id = f.village_id
        WHERE f.user_id = $1 AND f.is_active = true
        LIMIT 1`,
      [req.auth.userId]
    );

    const [{ rows: serviceRows }, { rows: notifRows }] = await Promise.all([
      db.query(`
        SELECT s.id, s.code, s.name, s.description, s.billing_unit, s.needs_operator, s.image_path,
               r.id AS rate_id, r.rate, r.deposit_amount, r.late_fee_per_day, r.effective_from
          FROM rental_services s
          JOIN LATERAL (
            SELECT id, rate, deposit_amount, late_fee_per_day, effective_from
              FROM rental_rates rr
             WHERE rr.service_id = s.id
               AND rr.effective_from <= CURRENT_DATE
               AND (rr.effective_to IS NULL OR rr.effective_to > CURRENT_DATE)
             ORDER BY rr.effective_from DESC
             LIMIT 1
          ) r ON true
         WHERE s.is_active = true
         ORDER BY s.id ASC
      `),
      db.query(
        `SELECT COUNT(*)::int AS unread_count FROM notifications WHERE user_id = $1 AND is_read = false`,
        [req.auth.userId]
      ),
    ]);

    const availableServices = serviceRows.map((s) => ({
      id: String(s.id),
      code: s.code,
      name: s.name,
      description: s.description,
      billingUnit: s.billing_unit,
      needsOperator: Boolean(s.needs_operator),
      imagePath: s.image_path,
      rate: String(s.rate),
      depositAmount: String(s.deposit_amount),
      lateFeePerDay: String(s.late_fee_per_day),
    }));

    if (farmerRows.length === 0) {
      return res.status(200).json({
        linked: false,
        farmer: null,
        business: businessInfo,
        unreadNotifications: notifRows[0]?.unread_count ?? 0,
        summary: {
          totalFields: 0,
          totalAcres: '0.00',
          gpsMappedFields: 0,
          activeBookings: 0,
          completedJobs: 0,
          pendingConfirmations: 0,
          disputedJobs: 0,
          outstandingDue: '0.00',
          activeToolRentals: 0,
        },
        upcomingServices: [],
        actionRequired: [],
        recentActivity: [],
        availableServices,
      });
    }

    const farmer = farmerRows[0];
    const fid = farmer.id;

    const [
      { rows: fieldSummaryRows },
      { rows: bookingStatsRows },
      { rows: jobStatsRows },
      { rows: billingSummaryRows },
      { rows: upcomingRows },
      { rows: pendingConfRows },
      { rows: disputedRows },
      { rows: unpaidInvRows },
      { rows: toolDueRows },
      { rows: toolCountRows },
      { rows: recentBookings },
      { rows: recentJobs },
      { rows: recentInvoices },
      { rows: recentPayments },
      { rows: recentRefunds },
    ] = await Promise.all([
      db.query(
        `SELECT COUNT(*)::int AS total_fields,
                COALESCE(SUM(area_acres), 0)::NUMERIC(12,2)::text AS total_acres,
                COUNT(*) FILTER (WHERE latitude IS NOT NULL AND longitude IS NOT NULL)::int AS gps_mapped
           FROM fields
          WHERE farmer_id = $1 AND is_active = true`,
        [fid]
      ),
      db.query(
        `SELECT COUNT(*) FILTER (WHERE status IN ('PENDING', 'SCHEDULED', 'IN_PROGRESS'))::int AS active_bookings
           FROM bookings
          WHERE farmer_id = $1`,
        [fid]
      ),
      db.query(
        `SELECT COUNT(*) FILTER (WHERE j.status = 'COMPLETED')::int AS completed_jobs,
                COUNT(*) FILTER (WHERE j.status = 'COMPLETED' AND j.confirmation_status = 'PENDING')::int AS pending_confirmations,
                COUNT(*) FILTER (WHERE j.confirmation_status = 'DISPUTED')::int AS disputed_jobs
           FROM jobs j
           JOIN bookings b ON b.id = j.booking_id
          WHERE b.farmer_id = $1`,
        [fid]
      ),
      db.query(
        `SELECT COALESCE(SUM(balance_due) FILTER (WHERE status = 'ISSUED'), 0)::NUMERIC(12,2)::text AS outstanding_due
           FROM v_invoice_balance
          WHERE farmer_id = $1`,
        [fid]
      ),
      db.query(
        `SELECT b.id, b.booking_no, b.status, b.preferred_date,
                s.name AS service_name, s.billing_unit, s.image_path,
                rr.rate AS rate_snapshot,
                fl.field_name,
                ss.start_at, ss.end_at,
                o.full_name AS operator_name,
                (SELECT string_agg(e.name, ' + ' ORDER BY e.asset_code)
                   FROM equipment_assignments ea
                   JOIN equipment e ON e.id = ea.equipment_id
                  WHERE ea.slot_id = ss.id AND ea.status IN ('ACTIVE', 'RELEASED')) AS equipment_label
           FROM bookings b
           JOIN rental_services s ON s.id = b.service_id
           JOIN rental_rates rr ON rr.id = b.rate_id
           LEFT JOIN fields fl ON fl.id = b.field_id
           LEFT JOIN LATERAL (
             SELECT * FROM schedule_slots
              WHERE booking_id = b.id AND status = 'ACTIVE'
              ORDER BY created_at DESC LIMIT 1
           ) ss ON true
           LEFT JOIN LATERAL (
             SELECT oa.operator_id
               FROM operator_assignments oa
              WHERE oa.slot_id = ss.id AND oa.status = 'ACTIVE'
              LIMIT 1
           ) oa ON true
           LEFT JOIN operators o ON o.id = oa.operator_id
          WHERE b.farmer_id = $1 AND b.status IN ('PENDING', 'SCHEDULED', 'IN_PROGRESS')
          ORDER BY
            CASE b.status WHEN 'IN_PROGRESS' THEN 1 WHEN 'SCHEDULED' THEN 2 ELSE 3 END,
            COALESCE(ss.start_at, b.requested_at) ASC
          LIMIT 5`,
        [fid]
      ),
      db.query(
        `SELECT j.id, b.booking_no, s.name AS service_name, fl.field_name, j.ended_at
           FROM jobs j
           JOIN bookings b ON b.id = j.booking_id
           JOIN rental_services s ON s.id = b.service_id
           LEFT JOIN fields fl ON fl.id = b.field_id
          WHERE b.farmer_id = $1 AND j.status = 'COMPLETED' AND j.confirmation_status = 'PENDING'
          ORDER BY j.ended_at DESC NULLS LAST
          LIMIT 5`,
        [fid]
      ),
      db.query(
        `SELECT j.id, b.booking_no, s.name AS service_name, j.dispute_reason, j.disputed_at
           FROM jobs j
           JOIN bookings b ON b.id = j.booking_id
           JOIN rental_services s ON s.id = b.service_id
          WHERE b.farmer_id = $1 AND j.confirmation_status = 'DISPUTED'
          ORDER BY j.disputed_at DESC NULLS LAST
          LIMIT 5`,
        [fid]
      ),
      db.query(
        `SELECT i.id, i.invoice_no, vb.balance_due
           FROM invoices i
           JOIN v_invoice_balance vb ON vb.invoice_id = i.id
          WHERE i.farmer_id = $1 AND i.status = 'ISSUED' AND vb.balance_due > 0
          ORDER BY i.issued_at DESC NULLS LAST
          LIMIT 5`,
        [fid]
      ),
      db.query(
        `SELECT tr.id, tr.rental_no, e.name AS equipment_name, tr.expected_return_at
           FROM tool_rentals tr
           JOIN equipment e ON e.id = tr.equipment_id
          WHERE tr.farmer_id = $1
            AND tr.status IN ('CHECKED_OUT', 'PARTIALLY_RETURNED')
            AND tr.expected_return_at <= now() + interval '48 hours'
          ORDER BY tr.expected_return_at ASC
          LIMIT 5`,
        [fid]
      ),
      db.query(
        `SELECT COUNT(*)::int AS active_tools
           FROM tool_rentals
          WHERE farmer_id = $1 AND status IN ('REQUESTED', 'CHECKED_OUT', 'PARTIALLY_RETURNED')`,
        [fid]
      ),
      db.query(
        `SELECT b.id, b.booking_no AS ref, b.status, s.name AS label, b.created_at AS at
           FROM bookings b
           JOIN rental_services s ON s.id = b.service_id
          WHERE b.farmer_id = $1
          ORDER BY b.created_at DESC LIMIT 4`,
        [fid]
      ),
      db.query(
        `SELECT j.id, b.booking_no AS ref, j.status, s.name AS label, COALESCE(j.ended_at, j.started_at, j.created_at) AS at
           FROM jobs j
           JOIN bookings b ON b.id = j.booking_id
           JOIN rental_services s ON s.id = b.service_id
          WHERE b.farmer_id = $1
          ORDER BY COALESCE(j.ended_at, j.started_at, j.created_at) DESC LIMIT 4`,
        [fid]
      ),
      db.query(
        `SELECT id, invoice_no AS ref, status, total_amount AS amount, COALESCE(issued_at, created_at) AS at
           FROM invoices
          WHERE farmer_id = $1
          ORDER BY COALESCE(issued_at, created_at) DESC LIMIT 4`,
        [fid]
      ),
      db.query(
        `SELECT id, receipt_no AS ref, payment_kind AS status, amount, paid_at AS at
           FROM payments
          WHERE farmer_id = $1
          ORDER BY paid_at DESC LIMIT 4`,
        [fid]
      ),
      db.query(
        `SELECT id, refund_no AS ref, status, amount, requested_at AS at
           FROM refund_requests
          WHERE farmer_id = $1
          ORDER BY requested_at DESC LIMIT 4`,
        [fid]
      ),
    ]);

    const actionRequired = [
      ...pendingConfRows.map((r) => ({
        id: `confirm-${r.id}`,
        type: 'CONFIRM_WORK',
        tone: 'amber',
        titleEn: `Confirm completed work: ${r.service_name}`,
        titleHi: `कार्य की पुष्टि करें: ${r.service_name}`,
        subEn: `${r.booking_no}${r.field_name ? ` · ${r.field_name}` : ''}`,
        subHi: `${r.booking_no}${r.field_name ? ` · ${r.field_name}` : ''}`,
        linkPath: '/jobs',
      })),
      ...disputedRows.map((r) => ({
        id: `dispute-${r.id}`,
        type: 'DISPUTED_JOB',
        tone: 'red',
        titleEn: `Work dispute under review: ${r.service_name}`,
        titleHi: `कार्य विवाद समीक्षाधीन: ${r.service_name}`,
        subEn: r.booking_no,
        subHi: r.booking_no,
        linkPath: '/jobs',
      })),
      ...unpaidInvRows.map((r) => ({
        id: `inv-${r.id}`,
        type: 'PENDING_PAYMENT',
        tone: 'amber',
        titleEn: `Pending balance: ₹${Number(r.balance_due).toLocaleString('en-IN')}`,
        titleHi: `बकाया भुगतान: ₹${Number(r.balance_due).toLocaleString('en-IN')}`,
        subEn: r.invoice_no,
        subHi: r.invoice_no,
        linkPath: `/billing/invoices/${r.id}`,
      })),
      ...toolDueRows.map((r) => {
        const overdue = new Date(r.expected_return_at).getTime() < Date.now();
        return {
          id: `tool-${r.id}`,
          type: 'TOOL_RETURN',
          tone: overdue ? 'red' : 'blue',
          titleEn: `${overdue ? 'Overdue tool return' : 'Upcoming tool return'}: ${r.equipment_name}`,
          titleHi: `${overdue ? 'उपकरण वापसी विलंबित' : 'आगामी उपकरण वापसी'}: ${r.equipment_name}`,
          subEn: r.rental_no,
          subHi: r.rental_no,
          linkPath: '/tools',
        };
      }),
    ];

    const recentActivity = [
      ...recentBookings.map((r) => ({
        id: `bk-${r.id}`,
        kind: 'BOOKING',
        ref: r.ref,
        status: r.status,
        labelEn: `Booking: ${r.label}`,
        labelHi: `बुकिंग: ${r.label}`,
        amount: null,
        at: r.at,
        linkPath: '/bookings',
      })),
      ...recentJobs.map((r) => ({
        id: `jb-${r.id}`,
        kind: 'JOB',
        ref: r.ref,
        status: r.status,
        labelEn: `Field work: ${r.label}`,
        labelHi: `खेत कार्य: ${r.label}`,
        amount: null,
        at: r.at,
        linkPath: '/jobs',
      })),
      ...recentInvoices.map((r) => ({
        id: `in-${r.id}`,
        kind: 'INVOICE',
        ref: r.ref,
        status: r.status,
        labelEn: `Invoice ${r.ref}`,
        labelHi: `बिल ${r.ref}`,
        amount: String(r.amount),
        at: r.at,
        linkPath: `/billing/invoices/${r.id}`,
      })),
      ...recentPayments.map((r) => ({
        id: `py-${r.id}`,
        kind: 'PAYMENT',
        ref: r.ref,
        status: r.status,
        labelEn: `Payment ${r.ref}`,
        labelHi: `भुगतान ${r.ref}`,
        amount: String(r.amount),
        at: r.at,
        linkPath: `/billing/payments/${r.id}`,
      })),
      ...recentRefunds.map((r) => ({
        id: `rf-${r.id}`,
        kind: 'REFUND',
        ref: r.ref,
        status: r.status,
        labelEn: `Refund ${r.ref}`,
        labelHi: `रिफंड ${r.ref}`,
        amount: String(r.amount),
        at: r.at,
        linkPath: '/billing/adjustments',
      })),
    ]
      .filter((x) => x.at)
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 8);

    res.status(200).json({
      linked: true,
      farmer: {
        id: String(farmer.id),
        fullName: farmer.full_name,
        phone: farmer.phone,
        phoneOwnerNote: farmer.phone_owner_note || null,
        preferredLanguage: farmer.preferred_language,
        villageName: farmer.village_name,
        villageBlock: farmer.village_block || null,
        villageDistrict: farmer.village_district || null,
      },
      business: businessInfo,
      unreadNotifications: notifRows[0]?.unread_count ?? 0,
      summary: {
        totalFields: fieldSummaryRows[0].total_fields,
        totalAcres: fieldSummaryRows[0].total_acres,
        gpsMappedFields: fieldSummaryRows[0].gps_mapped,
        activeBookings: bookingStatsRows[0].active_bookings,
        completedJobs: jobStatsRows[0].completed_jobs,
        pendingConfirmations: jobStatsRows[0].pending_confirmations,
        disputedJobs: jobStatsRows[0].disputed_jobs,
        outstandingDue: billingSummaryRows[0].outstanding_due,
        activeToolRentals: toolCountRows[0].active_tools,
      },
      upcomingServices: upcomingRows.map((u) => ({
        id: String(u.id),
        bookingNo: u.booking_no,
        status: u.status,
        serviceName: u.service_name,
        billingUnit: u.billing_unit,
        imagePath: u.image_path,
        fieldName: u.field_name || null,
        rateSnapshot: String(u.rate_snapshot),
        preferredDate: u.preferred_date,
        startAt: u.start_at,
        endAt: u.end_at,
        equipmentLabel: u.equipment_label || null,
        operatorName: u.operator_name || null,
      })),
      actionRequired,
      recentActivity,
      availableServices,
    });
  });

  // Field-specific service history (strict ownership check derived from req.auth.userId)
  router.get('/fields/:fieldId/history', validate({ params: fieldIdParamSchema }), async (req, res) => {
    const { rows: fRows } = await db.query(
      `SELECT fl.id, fl.field_name, fm.user_id
         FROM fields fl
         JOIN farmers fm ON fm.id = fl.farmer_id
        WHERE fl.id = $1`,
      [req.validatedParams.fieldId]
    );
    if (fRows.length === 0) throw new NotFoundError('Field not found', 'FIELD_NOT_FOUND');
    if (String(fRows[0].user_id) !== String(req.auth.userId)) {
      throw new ForbiddenError('You do not have permission to view this field history.', 'FIELD_ACCESS_DENIED');
    }

    const { rows } = await db.query(
      `SELECT b.id, b.booking_no, b.status, b.preferred_date, b.requested_at,
              s.name AS service_name, s.billing_unit,
              rr.rate AS rate_snapshot,
              j.status AS job_status, j.completed_area_acres, j.billable_hours, j.ended_at,
              inv.id AS invoice_id, inv.invoice_no, inv.total_amount
         FROM bookings b
         JOIN rental_services s ON s.id = b.service_id
         JOIN rental_rates rr ON rr.id = b.rate_id
         LEFT JOIN jobs j ON j.booking_id = b.id
         LEFT JOIN invoices inv ON inv.booking_id = b.id AND inv.status <> 'CANCELLED'
        WHERE b.field_id = $1
        ORDER BY b.created_at DESC
        LIMIT 50`,
      [req.validatedParams.fieldId]
    );

    res.status(200).json({
      fieldId: String(req.validatedParams.fieldId),
      fieldName: fRows[0].field_name,
      history: rows.map((r) => ({
        bookingId: String(r.id),
        bookingNo: r.booking_no,
        status: r.status,
        serviceName: r.service_name,
        billingUnit: r.billing_unit,
        rateSnapshot: String(r.rate_snapshot),
        preferredDate: r.preferred_date,
        requestedAt: r.requested_at,
        jobStatus: r.job_status || null,
        completedAreaAcres: r.completed_area_acres,
        billableHours: r.billable_hours,
        endedAt: r.ended_at,
        invoiceId: r.invoice_id ? String(r.invoice_id) : null,
        invoiceNo: r.invoice_no || null,
        invoiceTotal: r.total_amount ? String(r.total_amount) : null,
      })),
    });
  });

  // Farmer support & help info — reuses farmer_follow_ups (NO duplicate ticketing table!)
  router.get('/support', async (req, res) => {
    const { rows: farmerRows } = await db.query(
      `SELECT id FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`,
      [req.auth.userId]
    );
    let requests = [];
    if (farmerRows.length > 0) {
      const { rows } = await db.query(
        `SELECT id, follow_up_no, follow_up_type, subject, status, outcome, notes, created_at, updated_at
           FROM farmer_follow_ups
          WHERE farmer_id = $1
          ORDER BY id DESC
          LIMIT 50`,
        [farmerRows[0].id]
      );
      requests = rows.map((r) => ({
        id: String(r.id),
        referenceNo: r.follow_up_no,
        type: r.follow_up_type,
        subject: r.subject,
        status: r.status,
        outcome: r.outcome || null,
        notes: r.notes || null,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    }
    res.status(200).json({
      business: businessInfo,
      linked: farmerRows.length > 0,
      requests,
    });
  });

  router.post('/support', validate({ body: supportRequestSchema }), async (req, res) => {
    const result = await withTransaction(async (client) => {
      const { rows: farmerRows } = await client.query(
        `SELECT id, full_name, phone FROM farmers WHERE user_id = $1 AND is_active = true LIMIT 1`,
        [req.auth.userId]
      );
      if (farmerRows.length === 0) {
        throw new ForbiddenError('Link your login to a verified farm profile before submitting a support request.');
      }
      const f = farmerRows[0];
      const { rows: seq } = await client.query(
        `SELECT 'SUP-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
                || '-' || LPAD(nextval('follow_up_no_seq')::text, 5, '0') AS no`
      );
      const refNo = seq[0].no;
      const { rows: ins } = await client.query(
        `INSERT INTO farmer_follow_ups
           (follow_up_no, farmer_id, follow_up_type, subject, contact_name, contact_phone,
            status, notes, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7, $8, $8)
         RETURNING id, follow_up_no, status, created_at`,
        [refNo, f.id, req.validatedBody.followUpType, req.validatedBody.subject, f.full_name, f.phone, req.validatedBody.notes, req.auth.userId]
      );
      await recordMasterDataAudit(client, {
        entityType: 'FOLLOW_UP',
        entityId: ins[0].id,
        action: 'FARMER_SUPPORT_REQUESTED',
        actorUserId: req.auth.userId,
        changes: { after: { referenceNo: refNo, type: req.validatedBody.followUpType } },
      });
      return {
        request: {
          id: String(ins[0].id),
          referenceNo: ins[0].follow_up_no,
          status: ins[0].status,
          createdAt: ins[0].created_at,
        },
      };
    }, db);

    res.status(201).json(result);
  });

  return router;
}
