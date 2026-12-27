import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import { isRecoverableBillingError } from '../billing/billing.service.js';
import { createNotification, resolveFarmerUserId } from '../notifications/notifications.service.js';

export const EARLY_START_GRACE_MS = 60 * 60_000;

function isSupervisorRole(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER'].includes(r));
}

function isDeskReadRole(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
}

function isFarmerOnlyRole(roles = []) {
  return roles.includes('FARMER') && !isDeskReadRole(roles) && !roles.includes('OPERATOR');
}

/**
 * Verifies inside the current DB client/transaction that an active, eligible operator
 * profile linked to `userId` holds an assignment on `slotId`.
 * Acquires `FOR SHARE` on `operators` so concurrent unlinking/deactivation serializes cleanly
 * without deadlocking against `users FOR NO KEY UPDATE -> operators FOR UPDATE`.
 */
async function assertOperatorAssignedToSlot(client, { slotId, userId, requireActiveAssignment = true, requireActiveEmployment = true }) {
  const opStatusClause = requireActiveEmployment
    ? `AND o.employment_status = 'ACTIVE'`
    : `AND o.employment_status IN ('ACTIVE', 'ON_LEAVE')`;
  const oaStatusClause = requireActiveAssignment
    ? `AND oa.status = 'ACTIVE'`
    : `AND oa.status IN ('ACTIVE', 'RELEASED')`;

  const { rows: opRows } = await client.query(
    `SELECT o.id, o.user_id, o.is_active, o.employment_status
       FROM operators o
      WHERE o.user_id = $1
      FOR SHARE`,
    [userId]
  );
  if (opRows.length === 0) {
    throw new ForbiddenError(
      'Your login account is not linked to an operator profile.',
      'OPERATOR_NOT_LINKED'
    );
  }
  const op = opRows[0];
  if (!op.is_active || (requireActiveEmployment ? op.employment_status !== 'ACTIVE' : op.employment_status === 'INACTIVE')) {
    throw new ForbiddenError(
      'Your operator profile is not eligible for this action.',
      'OPERATOR_INELIGIBLE'
    );
  }

  const { rows: assignRows } = await client.query(
    `SELECT oa.id
       FROM operator_assignments oa
       JOIN operators o ON o.id = oa.operator_id
      WHERE oa.slot_id = $1
        AND oa.operator_id = $2
        AND o.is_active = true
        ${opStatusClause}
        ${oaStatusClause}
      LIMIT 1`,
    [slotId, op.id]
  );
  if (assignRows.length === 0) {
    throw new ForbiddenError(
      'You are not assigned to this job.',
      'JOB_NOT_ASSIGNED_TO_OPERATOR'
    );
  }
  return op;
}

const JOB_SELECT = `
  SELECT j.*,
         b.booking_no, b.service_id, b.rate_id, b.farmer_id,
         ss.start_at AS scheduled_start_at, ss.end_at AS scheduled_end_at,
         f.full_name AS farmer_name, f.phone AS farmer_phone, f.user_id AS farmer_user_id, f.is_active AS farmer_is_active,
         v.name AS village_name,
         fl.field_name, fl.area_acres AS field_area_acres,
         s.name AS service_name, s.billing_unit,
         rr.rate AS rate_snapshot, rr.deposit_amount AS deposit_snapshot,
         inv.id AS invoice_id, inv.invoice_no, inv.status AS invoice_status, inv.total_amount AS invoice_total_amount,
         ao.full_name AS assigned_operator_name, ao.user_id AS assigned_operator_user_id,
         su.full_name AS started_by_name,
         cu.full_name AS completed_by_name,
         cfu.full_name AS confirmed_by_name,
         dsu.full_name AS disputed_by_name
    FROM jobs j
    JOIN schedule_slots ss ON ss.id = j.slot_id
    JOIN bookings b ON b.id = j.booking_id
    JOIN farmers f ON f.id = b.farmer_id
    JOIN villages v ON v.id = f.village_id
    LEFT JOIN fields fl ON fl.id = b.field_id
    JOIN rental_services s ON s.id = b.service_id
    JOIN rental_rates rr ON rr.id = b.rate_id
    LEFT JOIN invoices inv ON inv.booking_id = b.id AND inv.status <> 'CANCELLED'
    LEFT JOIN operators ao ON ao.id = j.assigned_operator_id
    LEFT JOIN users su ON su.id = j.started_by_user_id
    LEFT JOIN users cu ON cu.id = j.completed_by_user_id
    LEFT JOIN users cfu ON cfu.id = j.confirmed_by_user_id
    LEFT JOIN users dsu ON dsu.id = j.disputed_by_user_id
`;

function toJobDto(r) {
  return {
    id: String(r.id),
    slotId: String(r.slot_id),
    bookingId: String(r.booking_id),
    bookingNo: r.booking_no,
    farmerId: String(r.farmer_id),
    farmerName: r.farmer_name,
    farmerPhone: r.farmer_phone,
    farmerHasLogin: Boolean(r.farmer_user_id),
    villageName: r.village_name,
    fieldName: r.field_name,
    fieldAreaAcres: r.field_area_acres,
    serviceName: r.service_name,
    billingUnit: r.billing_unit,
    rateSnapshot: r.rate_snapshot,
    depositSnapshot: r.deposit_snapshot,
    status: r.status,
    confirmationStatus: r.confirmation_status || 'PENDING',
    confirmationMethod: r.confirmation_method || null,
    confirmedByName: r.confirmed_by_name || null,
    disputeReason: r.dispute_reason || null,
    disputedByName: r.disputed_by_name || null,
    disputedAt: r.disputed_at || null,
    billingStatus: r.billing_status || 'NOT_READY',
    billingReviewReason: r.billing_review_reason || null,
    billingReviewNote: r.billing_review_note || null,
    billingLastError: r.billing_last_error || null,
    billingAttempts: Number(r.billing_attempts ?? 0),
    scheduledStartAt: r.scheduled_start_at,
    scheduledEndAt: r.scheduled_end_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    isHistoricalEntry: Boolean(r.is_historical_entry),
    assignedOperatorId: r.assigned_operator_id ? String(r.assigned_operator_id) : null,
    assignedOperatorName: r.assigned_operator_name || null,
    assignedOperatorHasLogin: Boolean(r.assigned_operator_user_id),
    startedExecutionMode: r.started_execution_mode || 'OPERATOR',
    completedExecutionMode: r.completed_execution_mode || null,
    startedByName: r.started_by_name || null,
    completedByName: r.completed_by_name || null,
    startOverrideReason: r.start_override_reason || null,
    completeOverrideReason: r.complete_override_reason || null,
    startMeter: r.start_meter,
    endMeter: r.end_meter,
    actualHours: r.actual_hours,
    downtimeHours: r.downtime_hours,
    billableHours: r.billable_hours,
    payableHours: r.payable_hours,
    completedAreaAcres: r.completed_area_acres,
    rentalDays: r.rental_days,
    dieselLiters: r.diesel_liters,
    farmerConfirmed: Boolean(r.farmer_confirmed),
    confirmedAt: r.confirmed_at,
    confirmedByNote: r.confirmed_by_note,
    notes: r.notes,
    invoice: r.invoice_id
      ? {
          id: String(r.invoice_id),
          invoiceNo: r.invoice_no,
          status: r.invoice_status,
          totalAmount: r.invoice_total_amount,
        }
      : null,
  };
}

export function createJobsService({ db, billingService = null }) {
  async function tryAutoGenerateInvoice(client, jobId, { actorUserId, source }) {
    if (!billingService) {
      await client.query(
        `UPDATE jobs
            SET billing_status = 'PENDING_REVIEW',
                billing_review_reason = 'AUTO_INVOICE_FAILED',
                billing_last_error = 'Billing service not configured'
          WHERE id = $1`,
        [jobId]
      );
      return;
    }

    await client.query('SAVEPOINT auto_invoice_sp');
    try {
      const invResult = await billingService.createInvoiceFromJobOnClient(client, jobId, {
        autoIssue: true,
        actorUserId,
        source,
      });
      await client.query('RELEASE SAVEPOINT auto_invoice_sp');
      if (invResult?.invoiceId) {
        const { rows: jf } = await client.query(
          `SELECT b.farmer_id, b.booking_no FROM jobs j JOIN bookings b ON b.id = j.booking_id WHERE j.id = $1`,
          [jobId]
        );
        const fUserId = await resolveFarmerUserId(client, jf[0]?.farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'INVOICE_GENERATED',
          titleEn: `Invoice ready: ${invResult.invoiceNo}`,
          titleHi: `बिल तैयार है: ${invResult.invoiceNo}`,
          messageEn: `Your invoice for ${jf[0]?.booking_no || 'completed work'} is now available.`,
          messageHi: `${jf[0]?.booking_no || 'पूर्ण कार्य'} का बिल अब उपलब्ध है।`,
          entityType: 'INVOICE',
          entityId: invResult.invoiceId,
          linkPath: `/billing/invoices/${invResult.invoiceId}`,
          dedupKey: `invoice:${invResult.invoiceId}:ISSUED`,
        });
      }
    } catch (err) {
      // Only recover explicitly classified business/validation failures via SAVEPOINT.
      // Unexpected infrastructure, connection, deadlock, or serialization errors MUST bubble up!
      if (!isRecoverableBillingError(err)) {
        await client.query('ROLLBACK TO SAVEPOINT auto_invoice_sp');
        throw err;
      }

      await client.query('ROLLBACK TO SAVEPOINT auto_invoice_sp');
      const reasonCode =
        err.code === 'JOB_DISPUTED'
          ? 'MEASUREMENT_DISPUTED'
          : err.code === 'CONFIRMATION_REQUIRED'
            ? 'AWAITING_FARMER_CONFIRMATION'
            : err.code === 'INVALID_BILLABLE_QUANTITY'
              ? 'INVALID_BILLABLE_QUANTITY'
              : 'AUTO_INVOICE_FAILED';

      await client.query(
        `UPDATE jobs
            SET billing_status = 'PENDING_REVIEW',
                billing_review_reason = $2,
                billing_last_error = $3,
                billing_attempts = billing_attempts + 1,
                last_billing_attempt_at = now()
          WHERE id = $1`,
        [jobId, reasonCode, String(err.message || err.code).slice(0, 400)]
      );
      await recordMasterDataAudit(client, {
        entityType: 'JOB',
        entityId: jobId,
        action: 'AUTO_INVOICE_FAILED',
        actorUserId,
        reason: reasonCode,
        changes: { after: { errorCode: err.code, message: err.message } },
      });
    }
  }

  async function executeStart(client, { bookingId, startMeter, notes, actorUserId, executionMode, reason = null, allowEarlyStart = false }) {
    const { rows: bRows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
    if (bRows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    if (bRows[0].status !== 'SCHEDULED') {
      throw new ConflictError('Only SCHEDULED bookings can start a field job.', 'INVALID_STATUS');
    }
    if (bRows[0].cancel_request_status === 'PENDING') {
      throw new ConflictError(
        'Cannot start a job while a cancellation request is pending review. Approve or reject the cancellation request first.',
        'CANCELLATION_PENDING'
      );
    }

    const { rows: slotRows } = await client.query(
      `SELECT id, start_at, end_at, is_historical_entry
         FROM schedule_slots
        WHERE booking_id = $1 AND status = 'ACTIVE'
        ORDER BY created_at DESC
        LIMIT 1
        FOR SHARE`,
      [bookingId]
    );
    if (slotRows.length === 0) {
      throw new ConflictError('No active schedule slot found for this booking.', 'NO_ACTIVE_SLOT');
    }
    const slot = slotRows[0];

    const slotStartMs = new Date(slot.start_at).getTime();
    const isTooEarly = Date.now() < slotStartMs - EARLY_START_GRACE_MS;
    if (isTooEarly && !allowEarlyStart) {
      throw new ConflictError(
        'This job is scheduled more than 60 minutes in the future. Wait until closer to the scheduled slot or use authorized early-start override.',
        'TOO_EARLY_TO_START'
      );
    }

    let assignedOperatorId = null;
    if (executionMode === 'OPERATOR') {
      const op = await assertOperatorAssignedToSlot(client, {
        slotId: slot.id,
        userId: actorUserId,
        requireActiveAssignment: true,
        requireActiveEmployment: true,
      });
      assignedOperatorId = op.id;
    } else {
      const { rows: oaRows } = await client.query(
        `SELECT o.id, o.is_active
           FROM operator_assignments oa
           JOIN operators o ON o.id = oa.operator_id
          WHERE oa.slot_id = $1 AND oa.status = 'ACTIVE'
          LIMIT 1
          FOR SHARE OF o`,
        [slot.id]
      );
      if (oaRows.length > 0) {
        assignedOperatorId = oaRows[0].id;
      } else {
        const { rows: svcRows } = await client.query(
          'SELECT needs_operator FROM rental_services WHERE id = $1',
          [bRows[0].service_id]
        );
        if (svcRows[0]?.needs_operator) {
          throw new ConflictError(
            'Cannot start assisted execution without an assigned operator on this slot.',
            'OPERATOR_REQUIRED'
          );
        }
      }
    }

    const { rows: jobRows } = await client.query(
      `INSERT INTO jobs (
         slot_id, booking_id, status, confirmation_status, billing_status, start_meter, notes,
         assigned_operator_id, started_execution_mode, started_by_user_id,
         start_override_reason, is_historical_entry, created_by, updated_by
       )
       VALUES ($1, $2, 'IN_PROGRESS', 'PENDING', 'NOT_READY', $3, $4, $5, $6, $7, $8, $9, $7, $7)
       RETURNING id`,
      [
        slot.id,
        bookingId,
        startMeter ?? null,
        notes ?? null,
        assignedOperatorId,
        executionMode,
        actorUserId,
        reason ?? null,
        Boolean(slot.is_historical_entry),
      ]
    );

    if (startMeter != null) {
      const { rows: meteredEq } = await client.query(
        `SELECT e.id FROM equipment_assignments ea
         JOIN equipment e ON e.id = ea.equipment_id
         WHERE ea.slot_id = $1 AND e.tracks_hours = true LIMIT 1`,
        [slot.id]
      );
      if (meteredEq.length > 0) {
        await client.query(
          `INSERT INTO hour_meter_readings (equipment_id, job_id, reading_value, reading_type, recorded_by)
           VALUES ($1, $2, $3, 'JOB_START', $4)`,
          [meteredEq[0].id, jobRows[0].id, startMeter, actorUserId]
        );
      }
    }

    await client.query(`UPDATE bookings SET status = 'IN_PROGRESS', updated_by = $2 WHERE id = $1`, [bookingId, actorUserId]);
    await client.query(
      `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
       VALUES ($1, 'SCHEDULED', 'IN_PROGRESS', $2, $3, $4)`,
      [bookingId, executionMode === 'ASSISTED_BY_DESK' ? 'JOB_STARTED_ASSISTED' : 'JOB_STARTED', reason ?? null, actorUserId]
    );

    await recordMasterDataAudit(client, {
      entityType: 'JOB',
      entityId: jobRows[0].id,
      action: executionMode === 'ASSISTED_BY_DESK' ? 'JOB_STARTED_ASSISTED' : 'JOB_STARTED',
      actorUserId,
      reason: reason ?? null,
      changes: {
        after: {
          bookingId: String(bookingId),
          executionMode,
          assignedOperatorId: assignedOperatorId ? String(assignedOperatorId) : null,
          allowEarlyStart: Boolean(isTooEarly && allowEarlyStart),
          startMeter: startMeter ?? null,
        },
      },
    });

    const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobRows[0].id]);
    return toJobDto(full[0]);
  }

  async function executeComplete(client, jobId, data, { actorUserId, executionMode, reason = null }) {
    const { rows: peekRows } = await client.query('SELECT booking_id FROM jobs WHERE id = $1', [jobId]);
    if (peekRows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
    await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [peekRows[0].booking_id]);

    const { rows: jRows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
    if (jRows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
    const job = jRows[0];
    if (job.status !== 'IN_PROGRESS') {
      throw new ConflictError('Only IN_PROGRESS jobs can be completed.', 'INVALID_STATUS');
    }

    if (executionMode === 'OPERATOR') {
      await assertOperatorAssignedToSlot(client, {
        slotId: job.slot_id,
        userId: actorUserId,
        requireActiveAssignment: true,
        requireActiveEmployment: false,
      });
    } else if (job.assigned_operator_id) {
      await client.query('SELECT id FROM operators WHERE id = $1 FOR SHARE', [job.assigned_operator_id]);
    }

    const startMeter = job.start_meter != null ? Number(job.start_meter) : null;
    const endMeter = data.endMeter != null ? Number(data.endMeter) : null;
    if (startMeter !== null && endMeter !== null && endMeter < startMeter) {
      throw new BadRequestError('End meter reading cannot be less than start meter reading.', undefined, 'INVALID_METER');
    }

    const actualHours =
      startMeter !== null && endMeter !== null ? Number((endMeter - startMeter).toFixed(2)) : null;
    const downtimeHours = Number(data.downtimeHours ?? 0);
    const computedBillable =
      data.billableHours != null
        ? Number(data.billableHours)
        : actualHours !== null
          ? Math.max(0, Number((actualHours - downtimeHours).toFixed(2)))
          : null;
    const payableHours = actualHours !== null ? actualHours : computedBillable;

    let completedArea = data.completedAreaAcres ?? null;
    if (completedArea === null) {
      const { rows: fl } = await client.query(
        `SELECT fl.area_acres FROM bookings b LEFT JOIN fields fl ON fl.id = b.field_id WHERE b.id = $1`,
        [job.booking_id]
      );
      completedArea = fl[0]?.area_acres ?? null;
    }

    // Completion NEVER records independent farmer approval; confirmation is a separate step.
    await client.query(
      `UPDATE jobs
          SET status = 'COMPLETED',
              confirmation_status = 'PENDING',
              billing_status = 'PENDING_REVIEW',
              billing_review_reason = 'AWAITING_FARMER_CONFIRMATION',
              farmer_confirmed = false,
              ended_at = now(),
              end_meter = $2,
              actual_hours = $3,
              downtime_hours = $4,
              billable_hours = $5,
              payable_hours = $6,
              completed_area_acres = $7,
              rental_days = $8,
              diesel_liters = $9,
              notes = COALESCE($10, notes),
              completed_execution_mode = $11,
              completed_by_user_id = $12,
              complete_override_reason = $13,
              updated_by = $12
        WHERE id = $1`,
      [
        jobId,
        data.endMeter ?? null,
        actualHours,
        downtimeHours,
        computedBillable,
        payableHours,
        completedArea,
        data.rentalDays ?? '1.00',
        data.dieselLiters ?? '0.00',
        data.notes ?? null,
        executionMode,
        actorUserId,
        reason ?? null,
      ]
    );

    if (endMeter !== null) {
      const { rows: meteredEq } = await client.query(
        `SELECT e.id, e.current_hours FROM equipment_assignments ea
         JOIN equipment e ON e.id = ea.equipment_id
         WHERE ea.slot_id = $1 AND e.tracks_hours = true
         ORDER BY e.id ASC
         LIMIT 1
         FOR UPDATE OF e`,
        [job.slot_id]
      );
      if (meteredEq.length > 0) {
        await client.query(
          `INSERT INTO hour_meter_readings (equipment_id, job_id, reading_value, reading_type, recorded_by)
           VALUES ($1, $2, $3, 'JOB_END', $4)`,
          [meteredEq[0].id, jobId, endMeter, actorUserId]
        );
        await client.query(
          `UPDATE equipment SET current_hours = GREATEST(current_hours, $2::numeric) WHERE id = $1`,
          [meteredEq[0].id, endMeter]
        );
      }
    }

    await client.query(`UPDATE schedule_slots SET status = 'COMPLETED' WHERE id = $1`, [job.slot_id]);
    await client.query(`UPDATE equipment_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [job.slot_id]);
    await client.query(`UPDATE operator_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [job.slot_id]);
    await client.query(`UPDATE bookings SET status = 'COMPLETED', updated_by = $2 WHERE id = $1`, [job.booking_id, actorUserId]);
    await client.query(
      `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
       VALUES ($1, 'IN_PROGRESS', 'COMPLETED', $2, $3, $4)`,
      [job.booking_id, executionMode === 'ASSISTED_BY_DESK' ? 'JOB_COMPLETED_ASSISTED' : 'JOB_COMPLETED', reason ?? null, actorUserId]
    );
    await recordMasterDataAudit(client, {
      entityType: 'JOB',
      entityId: jobId,
      action: executionMode === 'ASSISTED_BY_DESK' ? 'JOB_COMPLETED_ASSISTED' : 'JOB_COMPLETED',
      actorUserId,
      reason: reason ?? null,
      changes: {
        after: {
          executionMode,
          assignedOperatorId: job.assigned_operator_id ? String(job.assigned_operator_id) : null,
          actualHours,
          billableHours: computedBillable,
          completedArea,
          confirmationStatus: 'PENDING',
          billingStatus: 'PENDING_REVIEW',
        },
      },
    });

    const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
    const dto = toJobDto(full[0]);
    const fUserId = await resolveFarmerUserId(client, full[0].farmer_id);
    await createNotification(client, {
      userId: fUserId,
      category: 'CONFIRMATION_REQUIRED',
      titleEn: `Confirm completed work: ${dto.serviceName}`,
      titleHi: `कार्य की पुष्टि करें: ${dto.serviceName}`,
      messageEn: `Field work for ${dto.bookingNo} is complete. Please review and confirm or raise a dispute.`,
      messageHi: `${dto.bookingNo} का खेत कार्य पूरा हो गया है। कृपया जांचकर पुष्टि करें या आपत्ति दर्ज करें।`,
      entityType: 'JOB',
      entityId: jobId,
      linkPath: '/jobs',
      dedupKey: `job:${jobId}:CONFIRM_REQUIRED`,
    });
    return dto;
  }

  return {
    async listJobs({ status = 'all', operatorUserId = null, farmerUserId = null } = {}) {
      const conditions = [];
      const params = [];
      if (status && status !== 'all') {
        params.push(status);
        conditions.push(`j.status = $${params.length}`);
      }
      if (operatorUserId) {
        params.push(operatorUserId);
        conditions.push(`EXISTS (
          SELECT 1 FROM operator_assignments oa
          JOIN operators o ON o.id = oa.operator_id
          JOIN schedule_slots ss ON ss.id = oa.slot_id
          WHERE oa.slot_id = j.slot_id
            AND o.user_id = $${params.length}
            AND o.is_active = true
            AND o.employment_status <> 'INACTIVE'
            AND (
              (ss.status = 'ACTIVE' AND oa.status = 'ACTIVE')
              OR (ss.status = 'COMPLETED' AND oa.status IN ('ACTIVE', 'RELEASED'))
            )
        )`);
      }
      if (farmerUserId) {
        params.push(farmerUserId);
        conditions.push(`f.user_id = $${params.length} AND f.is_active = true`);
      }
      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await db.query(`${JOB_SELECT} ${whereSql} ORDER BY j.id DESC LIMIT 100`, params);
      return rows.map(toJobDto);
    },

    async getById(id, auth = null) {
      const { rows } = await db.query(`${JOB_SELECT} WHERE j.id = $1`, [id]);
      if (rows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');

      if (auth && !isDeskReadRole(auth.roles)) {
        if (isFarmerOnlyRole(auth.roles)) {
          if (!rows[0].farmer_is_active || String(rows[0].farmer_user_id) !== String(auth.userId)) {
            throw new ForbiddenError('You do not have permission to view this job.', 'JOB_ACCESS_DENIED');
          }
        } else {
          await assertOperatorAssignedToSlot(db, {
            slotId: rows[0].slot_id,
            userId: auth.userId,
            requireActiveAssignment: rows[0].status === 'IN_PROGRESS',
            requireActiveEmployment: false,
          });
        }
      }
      return toJobDto(rows[0]);
    },

    async startJob({ bookingId, startMeter, notes }, auth) {
      const actorRoles = typeof auth === 'object' ? auth.roles || [] : [];
      if (isSupervisorRole(actorRoles)) {
        throw new ForbiddenError(
          'Supervisors must use the Assisted Start workflow with a mandatory reason.',
          'USE_ASSISTED_EXECUTION'
        );
      }
      const actorUserId = typeof auth === 'object' ? auth.userId : auth;
      return withTransaction(
        (client) =>
          executeStart(client, {
            bookingId,
            startMeter,
            notes,
            actorUserId,
            executionMode: 'OPERATOR',
          }),
        db
      );
    },

    async assistedStartJob({ bookingId, startMeter, notes, reason, allowEarlyStart = false }, auth) {
      const actorRoles = typeof auth === 'object' ? auth.roles || [] : [];
      if (!isSupervisorRole(actorRoles)) {
        throw new ForbiddenError(
          'Only Owner or Manager can perform assisted job execution.',
          'SUPERVISOR_REQUIRED'
        );
      }
      return withTransaction(
        (client) =>
          executeStart(client, {
            bookingId,
            startMeter,
            notes,
            actorUserId: auth.userId,
            executionMode: 'ASSISTED_BY_DESK',
            reason,
            allowEarlyStart,
          }),
        db
      );
    },

    async completeJob(jobId, data, auth) {
      const actorRoles = typeof auth === 'object' ? auth.roles || [] : [];
      if (isSupervisorRole(actorRoles)) {
        throw new ForbiddenError(
          'Supervisors must use the Assisted Complete workflow with a mandatory reason.',
          'USE_ASSISTED_EXECUTION'
        );
      }
      const actorUserId = typeof auth === 'object' ? auth.userId : auth;
      return withTransaction(
        (client) =>
          executeComplete(client, jobId, data, {
            actorUserId,
            executionMode: 'OPERATOR',
          }),
        db
      );
    },

    async assistedCompleteJob(jobId, data, auth) {
      const actorRoles = typeof auth === 'object' ? auth.roles || [] : [];
      if (!isSupervisorRole(actorRoles)) {
        throw new ForbiddenError(
          'Only Owner or Manager can perform assisted job completion.',
          'SUPERVISOR_REQUIRED'
        );
      }
      return withTransaction(
        (client) =>
          executeComplete(client, jobId, data, {
            actorUserId: auth.userId,
            executionMode: 'ASSISTED_BY_DESK',
            reason: data.reason,
          }),
        db
      );
    },

    /**
     * Independent farmer portal confirmation -> atomically auto-generates invoice via SAVEPOINT.
     * Replay is strictly idempotent and never duplicates confirmation events or invoices.
     */
    async farmerConfirmJob(jobId, { note = null } = {}, auth) {
      return withTransaction(async (client) => {
        const { rows: peek } = await client.query('SELECT booking_id FROM jobs WHERE id = $1', [jobId]);
        if (peek.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [peek[0].booking_id]);

        const { rows } = await client.query(
          `SELECT j.*, f.user_id AS farmer_user_id, f.is_active AS farmer_is_active
             FROM jobs j
             JOIN bookings b ON b.id = j.booking_id
             JOIN farmers f ON f.id = b.farmer_id
            WHERE j.id = $1
            FOR UPDATE OF j`,
          [jobId]
        );
        if (rows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        const job = rows[0];

        if (!job.farmer_is_active || String(job.farmer_user_id) !== String(auth.userId)) {
          throw new ForbiddenError(
            'You can only confirm work for your own linked farmer profile.',
            'JOB_ACCESS_DENIED'
          );
        }
        if (job.status !== 'COMPLETED') {
          throw new ConflictError('Only completed jobs can be confirmed.', 'JOB_NOT_COMPLETED');
        }

        // Idempotent replay: already confirmed by farmer -> return current state safely
        if (job.confirmation_status === 'CONFIRMED_BY_FARMER') {
          if (job.billing_status !== 'INVOICED') {
            await tryAutoGenerateInvoice(client, jobId, { actorUserId: auth.userId, source: 'AUTO_ON_FARMER_CONFIRM' });
          }
          const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
          return { job: toJobDto(full[0]), alreadyConfirmed: true };
        }
        if (job.confirmation_status === 'CONFIRMED_ASSISTED') {
          throw new ConflictError('This job was already confirmed via assisted desk verification.', 'ALREADY_CONFIRMED');
        }

        await client.query(
          `UPDATE jobs
              SET confirmation_status = 'CONFIRMED_BY_FARMER',
                  confirmation_method = 'FARMER_PORTAL',
                  farmer_confirmed = true,
                  confirmed_at = now(),
                  confirmed_by_user_id = $2,
                  confirmed_by_note = COALESCE($3, confirmed_by_note),
                  dispute_reason = NULL,
                  updated_by = $2
            WHERE id = $1`,
          [jobId, auth.userId, note]
        );

        await recordMasterDataAudit(client, {
          entityType: 'JOB',
          entityId: jobId,
          action: 'JOB_CONFIRMED_BY_FARMER',
          actorUserId: auth.userId,
          reason: note ?? null,
          changes: {
            before: { confirmationStatus: job.confirmation_status },
            after: { confirmationStatus: 'CONFIRMED_BY_FARMER', confirmationMethod: 'FARMER_PORTAL' },
          },
        });

        await tryAutoGenerateInvoice(client, jobId, {
          actorUserId: auth.userId,
          source: 'AUTO_ON_FARMER_CONFIRM',
        });

        const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
        return { job: toJobDto(full[0]), alreadyConfirmed: false };
      }, db);
    },

    /**
     * Independent farmer dispute on own completed job (holds invoice in PENDING_REVIEW).
     */
    async farmerDisputeJob(jobId, { reason }, auth) {
      return withTransaction(async (client) => {
        const { rows: peek } = await client.query('SELECT booking_id FROM jobs WHERE id = $1', [jobId]);
        if (peek.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [peek[0].booking_id]);

        const { rows } = await client.query(
          `SELECT j.*, f.user_id AS farmer_user_id, f.is_active AS farmer_is_active
             FROM jobs j
             JOIN bookings b ON b.id = j.booking_id
             JOIN farmers f ON f.id = b.farmer_id
            WHERE j.id = $1
            FOR UPDATE OF j`,
          [jobId]
        );
        if (rows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        const job = rows[0];

        if (!job.farmer_is_active || String(job.farmer_user_id) !== String(auth.userId)) {
          throw new ForbiddenError(
            'You can only dispute work for your own linked farmer profile.',
            'JOB_ACCESS_DENIED'
          );
        }
        if (job.status !== 'COMPLETED') {
          throw new ConflictError('Only completed jobs can be disputed.', 'JOB_NOT_COMPLETED');
        }
        if (job.billing_status === 'INVOICED') {
          throw new ConflictError(
            'An invoice has already been issued for this job. Contact the office for a financial adjustment.',
            'INVOICE_ALREADY_ISSUED'
          );
        }

        await client.query(
          `UPDATE jobs
              SET confirmation_status = 'DISPUTED',
                  farmer_confirmed = false,
                  dispute_reason = $2,
                  disputed_by_user_id = $3,
                  disputed_at = now(),
                  billing_status = 'PENDING_REVIEW',
                  billing_review_reason = 'MEASUREMENT_DISPUTED',
                  updated_by = $3
            WHERE id = $1`,
          [jobId, reason, auth.userId]
        );

        await recordMasterDataAudit(client, {
          entityType: 'JOB',
          entityId: jobId,
          action: 'JOB_DISPUTED_BY_FARMER',
          actorUserId: auth.userId,
          reason,
          changes: {
            before: { confirmationStatus: job.confirmation_status },
            after: { confirmationStatus: 'DISPUTED', billingStatus: 'PENDING_REVIEW' },
          },
        });

        const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
        return toJobDto(full[0]);
      }, db);
    },

    /**
     * Authorized assisted confirmation for offline farmers (method + explicit ack + note + actor audit).
     */
    async assistedConfirmJob(jobId, { confirmationMethod, note }, auth) {
      return withTransaction(async (client) => {
        const { rows: peek } = await client.query('SELECT booking_id FROM jobs WHERE id = $1', [jobId]);
        if (peek.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [peek[0].booking_id]);

        const { rows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
        if (rows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        const job = rows[0];

        if (job.status !== 'COMPLETED') {
          throw new ConflictError('Only completed jobs can be confirmed.', 'JOB_NOT_COMPLETED');
        }
        if (job.confirmation_status === 'DISPUTED') {
          throw new ConflictError(
            'Resolve the measurement dispute via Review & Adjust before recording confirmation.',
            'JOB_DISPUTED'
          );
        }
        if (
          job.confirmation_status === 'CONFIRMED_BY_FARMER' ||
          job.confirmation_status === 'CONFIRMED_ASSISTED'
        ) {
          if (job.billing_status !== 'INVOICED') {
            await tryAutoGenerateInvoice(client, jobId, {
              actorUserId: auth.userId,
              source: 'AUTO_ON_ASSISTED_CONFIRM',
            });
          }
          const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
          return { job: toJobDto(full[0]), alreadyConfirmed: true };
        }

        await client.query(
          `UPDATE jobs
              SET confirmation_status = 'CONFIRMED_ASSISTED',
                  confirmation_method = $2,
                  farmer_confirmed = true,
                  confirmed_at = now(),
                  confirmed_by_user_id = $3,
                  confirmed_by_note = $4,
                  updated_by = $3
            WHERE id = $1`,
          [jobId, confirmationMethod, auth.userId, note]
        );

        await recordMasterDataAudit(client, {
          entityType: 'JOB',
          entityId: jobId,
          action: 'JOB_CONFIRMED_ASSISTED',
          actorUserId: auth.userId,
          reason: note,
          changes: {
            before: { confirmationStatus: job.confirmation_status },
            after: {
              confirmationStatus: 'CONFIRMED_ASSISTED',
              confirmationMethod,
              note,
            },
          },
        });

        await tryAutoGenerateInvoice(client, jobId, {
          actorUserId: auth.userId,
          source: 'AUTO_ON_ASSISTED_CONFIRM',
        });

        const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
        return { job: toJobDto(full[0]), alreadyConfirmed: false };
      }, db);
    },

    /**
     * Supervisor (OWNER/MANAGER) dispute resolution & measurement adjustment.
     * - Blocked once an invoice is ISSUED (post-invoice changes require financial adjustment workflow).
     * - NEVER silently marks a disputed job confirmed; resets to PENDING so renewed farmer acceptance
     *   (portal or assisted confirmation) is required before invoice auto-generation!
     */
    async reviewAdjustJob(jobId, data, auth) {
      return withTransaction(async (client) => {
        const { rows: peek } = await client.query('SELECT booking_id FROM jobs WHERE id = $1', [jobId]);
        if (peek.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        await client.query('SELECT id FROM bookings WHERE id = $1 FOR UPDATE', [peek[0].booking_id]);

        const { rows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
        if (rows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        const job = rows[0];

        if (job.status !== 'COMPLETED') {
          throw new ConflictError('Only completed jobs can be reviewed/adjusted.', 'JOB_NOT_COMPLETED');
        }
        if (job.billing_status === 'INVOICED') {
          throw new ConflictError(
            'Cannot edit measurements after an invoice has been issued. Use a financial adjustment workflow instead.',
            'INVOICE_ALREADY_ISSUED'
          );
        }
        const { rows: invCheck } = await client.query(
          `SELECT id FROM invoices WHERE booking_id = $1 AND status <> 'CANCELLED' LIMIT 1`,
          [job.booking_id]
        );
        if (invCheck.length > 0) {
          throw new ConflictError(
            'Cannot edit measurements after an invoice has been issued.',
            'INVOICE_ALREADY_ISSUED'
          );
        }

        const before = {
          endMeter: job.end_meter,
          downtimeHours: job.downtime_hours,
          billableHours: job.billable_hours,
          completedAreaAcres: job.completed_area_acres,
          rentalDays: job.rental_days,
          dieselLiters: job.diesel_liters,
          confirmationStatus: job.confirmation_status,
        };

        const endMeter = data.endMeter !== undefined ? data.endMeter : job.end_meter;
        const startMeterNum = job.start_meter != null ? Number(job.start_meter) : null;
        const endMeterNum = endMeter != null ? Number(endMeter) : null;
        if (startMeterNum !== null && endMeterNum !== null && endMeterNum < startMeterNum) {
          throw new BadRequestError('End meter cannot be less than start meter.', undefined, 'INVALID_METER');
        }

        const actualHours =
          startMeterNum !== null && endMeterNum !== null
            ? Number((endMeterNum - startMeterNum).toFixed(2))
            : job.actual_hours;
        const downtimeHours = data.downtimeHours !== undefined ? Number(data.downtimeHours) : Number(job.downtime_hours ?? 0);
        const billableHours =
          data.billableHours !== undefined
            ? data.billableHours
            : actualHours !== null
              ? Math.max(0, Number((Number(actualHours) - downtimeHours).toFixed(2))).toFixed(2)
              : job.billable_hours;
        const completedAreaAcres =
          data.completedAreaAcres !== undefined ? data.completedAreaAcres : job.completed_area_acres;
        const rentalDays = data.rentalDays !== undefined ? data.rentalDays : job.rental_days;
        const dieselLiters = data.dieselLiters !== undefined ? data.dieselLiters : job.diesel_liters;

        await client.query(
          `UPDATE jobs
              SET end_meter = $2,
                  actual_hours = $3,
                  downtime_hours = $4,
                  billable_hours = $5,
                  completed_area_acres = $6,
                  rental_days = $7,
                  diesel_liters = $8,
                  confirmation_status = 'PENDING',
                  farmer_confirmed = false,
                  billing_status = 'PENDING_REVIEW',
                  billing_review_reason = 'AWAITING_FARMER_CONFIRMATION',
                  billing_review_note = $9,
                  updated_by = $10
            WHERE id = $1`,
          [
            jobId,
            endMeter,
            actualHours,
            downtimeHours,
            billableHours,
            completedAreaAcres,
            rentalDays,
            dieselLiters,
            data.reason,
            auth.userId,
          ]
        );

        await recordMasterDataAudit(client, {
          entityType: 'JOB',
          entityId: jobId,
          action: 'JOB_MEASUREMENTS_ADJUSTED',
          actorUserId: auth.userId,
          reason: data.reason,
          changes: {
            before,
            after: {
              endMeter,
              downtimeHours,
              billableHours,
              completedAreaAcres,
              rentalDays,
              dieselLiters,
              confirmationStatus: 'PENDING',
            },
          },
        });

        const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
        return toJobDto(full[0]);
      }, db);
    },
  };
}
