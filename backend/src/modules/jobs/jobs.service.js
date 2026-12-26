import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

const JOB_SELECT = `
  SELECT j.*,
         b.booking_no, b.service_id, b.rate_id, b.farmer_id,
         f.full_name AS farmer_name, f.phone AS farmer_phone,
         v.name AS village_name,
         fl.field_name, fl.area_acres AS field_area_acres,
         s.name AS service_name, s.billing_unit,
         rr.rate AS rate_snapshot, rr.deposit_amount AS deposit_snapshot,
         inv.id AS invoice_id, inv.invoice_no, inv.status AS invoice_status
    FROM jobs j
    JOIN bookings b ON b.id = j.booking_id
    JOIN farmers f ON f.id = b.farmer_id
    JOIN villages v ON v.id = f.village_id
    LEFT JOIN fields fl ON fl.id = b.field_id
    JOIN rental_services s ON s.id = b.service_id
    JOIN rental_rates rr ON rr.id = b.rate_id
    LEFT JOIN invoices inv ON inv.booking_id = b.id AND inv.status <> 'CANCELLED'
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
    villageName: r.village_name,
    fieldName: r.field_name,
    fieldAreaAcres: r.field_area_acres,
    serviceName: r.service_name,
    billingUnit: r.billing_unit,
    rateSnapshot: r.rate_snapshot,
    depositSnapshot: r.deposit_snapshot,
    status: r.status,
    startedAt: r.started_at,
    endedAt: r.ended_at,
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
      ? { id: String(r.invoice_id), invoiceNo: r.invoice_no, status: r.invoice_status }
      : null,
  };
}

export function createJobsService({ db }) {
  return {
    async listJobs({ status = 'all', operatorUserId = null } = {}) {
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
          WHERE oa.slot_id = j.slot_id AND o.user_id = $${params.length}
        )`);
      }
      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await db.query(`${JOB_SELECT} ${whereSql} ORDER BY j.id DESC LIMIT 100`, params);
      return rows.map(toJobDto);
    },

    async getById(id) {
      const { rows } = await db.query(`${JOB_SELECT} WHERE j.id = $1`, [id]);
      if (rows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
      return toJobDto(rows[0]);
    },

    async startJob({ bookingId, startMeter, notes }, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: bRows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
        if (bRows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        if (bRows[0].status !== 'SCHEDULED') {
          throw new ConflictError('Only SCHEDULED bookings can start a field job.', 'INVALID_STATUS');
        }

        const { rows: slotRows } = await client.query(
          `SELECT id FROM schedule_slots WHERE booking_id = $1 AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1`,
          [bookingId]
        );
        if (slotRows.length === 0) {
          throw new ConflictError('No active schedule slot found for this booking.', 'NO_ACTIVE_SLOT');
        }
        const slotId = slotRows[0].id;

        const { rows: jobRows } = await client.query(
          `INSERT INTO jobs (slot_id, booking_id, status, start_meter, notes, created_by, updated_by)
           VALUES ($1, $2, 'IN_PROGRESS', $3, $4, $5, $5)
           RETURNING id`,
          [slotId, bookingId, startMeter ?? null, notes ?? null, actorUserId]
        );

        // Record JOB_START meter on metered equipment
        if (startMeter != null) {
          const { rows: meteredEq } = await client.query(
            `SELECT e.id FROM equipment_assignments ea
             JOIN equipment e ON e.id = ea.equipment_id
             WHERE ea.slot_id = $1 AND e.tracks_hours = true LIMIT 1`,
            [slotId]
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
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, changed_by)
           VALUES ($1, 'SCHEDULED', 'IN_PROGRESS', 'JOB_STARTED', $2)`,
          [bookingId, actorUserId]
        );

        const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobRows[0].id]);
        return toJobDto(full[0]);
      }, db);
    },

    async completeJob(jobId, data, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: jRows } = await client.query('SELECT * FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
        if (jRows.length === 0) throw new NotFoundError('Job not found', 'JOB_NOT_FOUND');
        const job = jRows[0];
        if (job.status !== 'IN_PROGRESS') {
          throw new ConflictError('Only IN_PROGRESS jobs can be completed.', 'INVALID_STATUS');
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

        // Default completedAreaAcres to field area when omitted for acre-based jobs
        let completedArea = data.completedAreaAcres ?? null;
        if (completedArea === null) {
          const { rows: fl } = await client.query(
            `SELECT fl.area_acres FROM bookings b LEFT JOIN fields fl ON fl.id = b.field_id WHERE b.id = $1`,
            [job.booking_id]
          );
          completedArea = fl[0]?.area_acres ?? null;
        }

        await client.query(
          `UPDATE jobs
              SET status = 'COMPLETED',
                  ended_at = now(),
                  end_meter = $2,
                  actual_hours = $3,
                  downtime_hours = $4,
                  billable_hours = $5,
                  payable_hours = $6,
                  completed_area_acres = $7,
                  rental_days = $8,
                  diesel_liters = $9,
                  farmer_confirmed = $10,
                  confirmed_at = CASE WHEN $10 THEN now() ELSE NULL END,
                  confirmed_by_note = $11,
                  notes = COALESCE($12, notes),
                  updated_by = $13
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
            Boolean(data.farmerConfirmed),
            data.confirmedByNote ?? null,
            data.notes ?? null,
            actorUserId,
          ]
        );

        // Record JOB_END reading & advance equipment current_hours
        if (endMeter !== null) {
          const { rows: meteredEq } = await client.query(
            `SELECT e.id, e.current_hours FROM equipment_assignments ea
             JOIN equipment e ON e.id = ea.equipment_id
             WHERE ea.slot_id = $1 AND e.tracks_hours = true LIMIT 1`,
            [job.slot_id]
          );
          if (meteredEq.length > 0) {
            await client.query(
              `INSERT INTO hour_meter_readings (equipment_id, job_id, reading_value, reading_type, recorded_by)
               VALUES ($1, $2, $3, 'JOB_END', $4)`,
              [meteredEq[0].id, jobId, endMeter, actorUserId]
            );
            if (endMeter > Number(meteredEq[0].current_hours)) {
              await client.query(`UPDATE equipment SET current_hours = $2 WHERE id = $1`, [meteredEq[0].id, endMeter]);
            }
          }
        }

        await client.query(`UPDATE schedule_slots SET status = 'COMPLETED' WHERE id = $1`, [job.slot_id]);
        await client.query(`UPDATE equipment_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [job.slot_id]);
        await client.query(`UPDATE operator_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [job.slot_id]);
        await client.query(`UPDATE bookings SET status = 'COMPLETED', updated_by = $2 WHERE id = $1`, [job.booking_id, actorUserId]);
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, changed_by)
           VALUES ($1, 'IN_PROGRESS', 'COMPLETED', 'JOB_COMPLETED', $2)`,
          [job.booking_id, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'JOB',
          entityId: jobId,
          action: 'JOB_COMPLETED',
          actorUserId,
          changes: { after: { actualHours, billableHours: computedBillable, completedArea, farmerConfirmed: Boolean(data.farmerConfirmed) } },
        });

        const { rows: full } = await client.query(`${JOB_SELECT} WHERE j.id = $1`, [jobId]);
        return toJobDto(full[0]);
      }, db);
    },
  };
}
