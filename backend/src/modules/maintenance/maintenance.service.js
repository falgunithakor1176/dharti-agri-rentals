import crypto from 'node:crypto';
import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { escapeLikePattern } from '../users/users.repository.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

function isSupervisor(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER'].includes(r));
}
function isDesk(roles = []) {
  return roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
}
function isMechanicOnly(roles = []) {
  return roles.includes('MECHANIC') && !isDesk(roles);
}
function isOperatorOnly(roles = []) {
  return roles.includes('OPERATOR') && !isDesk(roles) && !roles.includes('MECHANIC');
}

function hashPayload(obj) {
  const sorted = JSON.stringify(obj, Object.keys(obj).sort());
  return crypto.createHash('sha256').update(sorted, 'utf8').digest('hex');
}

async function generateTicketNo(client) {
  const { rows } = await client.query(
    `SELECT 'MT-' || TO_CHAR(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD')
            || '-' || LPAD(nextval('maintenance_ticket_no_seq')::text, 5, '0') AS no`
  );
  return rows[0].no;
}

function toTicketDto(r, { stripFinancials = false } = {}) {
  const dto = {
    id: String(r.id),
    ticketNo: r.ticket_no,
    equipmentId: String(r.equipment_id),
    equipmentAssetCode: r.asset_code,
    equipmentName: r.equipment_name,
    equipmentStatus: r.equipment_status,
    jobId: r.job_id ? String(r.job_id) : null,
    ticketType: r.ticket_type,
    severity: r.severity,
    status: r.status,
    title: r.title,
    description: r.description || null,
    reportedByName: r.reported_by_name || null,
    assignedMechanicUserId: r.assigned_mechanic_user_id ? String(r.assigned_mechanic_user_id) : null,
    assignedMechanicName: r.assigned_mechanic_name || null,
    meterReading: r.meter_reading !== null ? String(r.meter_reading) : null,
    diagnosis: r.diagnosis || null,
    repairNotes: r.repair_notes || null,
    startedAt: r.started_at || null,
    completedByName: r.completed_by_name || null,
    completedAt: r.completed_at || null,
    verifiedByName: r.verified_by_name || null,
    verifiedAt: r.verified_at || null,
    verificationNote: r.verification_note || null,
    nextServiceDueHours: r.next_service_due_hours !== null ? String(r.next_service_due_hours) : null,
    nextServiceDueDate: r.next_service_due_date || null,
    partsCount: Number(r.parts_count ?? 0),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
  if (!stripFinancials) {
    dto.laborCost = String(r.labor_cost ?? '0.00');
    dto.externalServiceCost = String(r.external_service_cost ?? '0.00');
    dto.partsCost = String(r.parts_cost ?? '0.00');
    dto.totalCost = String(r.total_cost ?? '0.00');
  }
  return dto;
}

function toPartDto(r, { stripFinancials = false } = {}) {
  const dto = {
    id: String(r.id),
    partCode: r.part_code,
    name: r.name,
    category: r.category || null,
    unit: r.unit,
    currentQty: String(r.current_qty),
    lowStockThreshold: r.low_stock_threshold !== null ? String(r.low_stock_threshold) : null,
    isLowStock: Boolean(r.is_low_stock),
    notes: r.notes || null,
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
  if (!stripFinancials) {
    dto.inventoryValue = String(r.inventory_value);
    dto.avgUnitCost = String(r.avg_unit_cost);
  }
  return dto;
}

const TICKET_SELECT = `
  SELECT t.*,
         e.asset_code, e.name AS equipment_name, e.status AS equipment_status,
         ru.full_name AS reported_by_name,
         mu.full_name AS assigned_mechanic_name,
         cu.full_name AS completed_by_name,
         vu.full_name AS verified_by_name,
         COALESCE(pc.cnt, 0)::int AS parts_count,
         COALESCE(pc.cost, 0)::NUMERIC(14,2) AS parts_cost,
         (t.labor_cost + t.external_service_cost + COALESCE(pc.cost, 0))::NUMERIC(14,2) AS total_cost
    FROM maintenance_tickets t
    JOIN equipment e ON e.id = t.equipment_id
    JOIN users ru ON ru.id = t.reported_by_user_id
    LEFT JOIN users mu ON mu.id = t.assigned_mechanic_user_id
    LEFT JOIN users cu ON cu.id = t.completed_by_user_id
    LEFT JOIN users vu ON vu.id = t.verified_by_user_id
    LEFT JOIN (
      SELECT ticket_id,
             COUNT(*)::int AS cnt,
             COALESCE(SUM(total_cost_snapshot), 0)::NUMERIC(14,2) AS cost
        FROM maintenance_parts_used
       WHERE status = 'POSTED'
       GROUP BY ticket_id
    ) pc ON pc.ticket_id = t.id
`;

export function createMaintenanceService({ db }) {
  async function findAffectedFutureBookings(clientOrDb, equipmentId) {
    const { rows } = await clientOrDb.query(
      `SELECT ea.slot_id, ea.start_at, ea.end_at, b.id AS booking_id, b.booking_no, b.status AS booking_status
         FROM equipment_assignments ea
         JOIN schedule_slots ss ON ss.id = ea.slot_id
         JOIN bookings b ON b.id = ss.booking_id
        WHERE ea.equipment_id = $1
          AND ea.status = 'ACTIVE'
          AND (ea.end_at > now() OR b.status IN ('SCHEDULED', 'IN_PROGRESS'))
        ORDER BY ea.start_at ASC`,
      [equipmentId]
    );
    return rows.map((r) => ({
      bookingId: String(r.booking_id),
      bookingNo: r.booking_no,
      bookingStatus: r.booking_status,
      slotId: String(r.slot_id),
      startAt: r.start_at,
      endAt: r.end_at,
    }));
  }

  return {
    async listMechanics() {
      const { rows } = await db.query(
        `SELECT u.id, u.full_name, u.phone
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id
          WHERE r.code = 'MECHANIC' AND u.is_active = true
          ORDER BY u.full_name ASC`
      );
      return rows.map((r) => ({ id: String(r.id), fullName: r.full_name, phone: r.phone }));
    },

    async listPreventiveAlerts() {
      const { rows } = await db.query(
        `SELECT e.id, e.asset_code, e.name, e.status, e.tracks_hours, e.current_hours,
                e.service_interval_hours, e.last_service_hours, e.last_service_date,
                e.next_service_due_hours, e.next_service_due_date,
                ec.name AS category_name,
                CASE
                  WHEN e.next_service_due_hours IS NOT NULL AND e.current_hours >= e.next_service_due_hours THEN 'OVERDUE'
                  WHEN e.next_service_due_date IS NOT NULL AND e.next_service_due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 'OVERDUE'
                  WHEN e.next_service_due_hours IS NOT NULL AND (e.next_service_due_hours - e.current_hours) <= 25 THEN 'DUE_SOON'
                  WHEN e.next_service_due_date IS NOT NULL AND e.next_service_due_date <= ((now() AT TIME ZONE 'Asia/Kolkata')::date + 7) THEN 'DUE_SOON'
                  WHEN e.service_interval_hours IS NOT NULL AND e.tracks_hours
                       AND (e.current_hours - COALESCE(e.last_service_hours, 0)) >= e.service_interval_hours THEN 'OVERDUE'
                  WHEN e.service_interval_hours IS NOT NULL AND e.tracks_hours
                       AND (e.service_interval_hours - (e.current_hours - COALESCE(e.last_service_hours, 0))) <= 25 THEN 'DUE_SOON'
                  ELSE 'OK'
                END AS alert_status
           FROM equipment e
           JOIN equipment_categories ec ON ec.id = e.category_id
          WHERE e.is_active = true AND e.status <> 'RETIRED'
          ORDER BY
            CASE
              WHEN e.next_service_due_hours IS NOT NULL AND e.current_hours >= e.next_service_due_hours THEN 1
              WHEN e.next_service_due_date IS NOT NULL AND e.next_service_due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date THEN 1
              WHEN e.service_interval_hours IS NOT NULL AND e.tracks_hours AND (e.current_hours - COALESCE(e.last_service_hours, 0)) >= e.service_interval_hours THEN 1
              ELSE 2
            END,
            e.asset_code ASC`
      );
      return rows.map((r) => ({
        equipmentId: String(r.id),
        assetCode: r.asset_code,
        name: r.name,
        categoryName: r.category_name,
        status: r.status,
        tracksHours: Boolean(r.tracks_hours),
        currentHours: String(r.current_hours),
        serviceIntervalHours: r.service_interval_hours !== null ? String(r.service_interval_hours) : null,
        lastServiceHours: r.last_service_hours !== null ? String(r.last_service_hours) : null,
        lastServiceDate: r.last_service_date || null,
        nextServiceDueHours: r.next_service_due_hours !== null ? String(r.next_service_due_hours) : null,
        nextServiceDueDate: r.next_service_due_date || null,
        alertStatus: r.alert_status,
      }));
    },

    async listTickets(filters, auth) {
      const conditions = [];
      const params = [];
      const mechOnly = isMechanicOnly(auth.roles);
      const opOnly = isOperatorOnly(auth.roles);
      const stripFinancials = mechOnly || opOnly || !isSupervisor(auth.roles);

      if (mechOnly) {
        params.push(auth.userId);
        conditions.push(`t.assigned_mechanic_user_id = $${params.length}`);
      } else if (opOnly) {
        params.push(auth.userId);
        conditions.push(`t.reported_by_user_id = $${params.length}`);
      }

      if (filters.status && filters.status !== 'all') {
        params.push(filters.status);
        conditions.push(`t.status = $${params.length}`);
      }
      if (filters.ticketType && filters.ticketType !== 'all') {
        params.push(filters.ticketType);
        conditions.push(`t.ticket_type = $${params.length}`);
      }
      if (filters.equipmentId) {
        params.push(filters.equipmentId);
        conditions.push(`t.equipment_id = $${params.length}`);
      }
      if (filters.search) {
        params.push(`%${escapeLikePattern(filters.search)}%`);
        const i = params.length;
        conditions.push(`(t.ticket_no ILIKE $${i} ESCAPE '\\' OR t.title ILIKE $${i} ESCAPE '\\' OR e.asset_code ILIKE $${i} ESCAPE '\\')`);
      }

      const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows: countRows } = await db.query(
        `SELECT COUNT(*)::int AS total FROM maintenance_tickets t JOIN equipment e ON e.id = t.equipment_id ${whereSql}`,
        params
      );
      const total = countRows[0].total;
      const offset = (filters.page - 1) * filters.limit;
      const { rows } = await db.query(
        `${TICKET_SELECT} ${whereSql} ORDER BY t.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, filters.limit, offset]
      );
      return {
        tickets: rows.map((r) => toTicketDto(r, { stripFinancials })),
        pagination: { page: filters.page, limit: filters.limit, total, totalPages: Math.max(1, Math.ceil(total / filters.limit)) },
      };
    },

    async getTicketById(id, auth) {
      const { rows } = await db.query(`${TICKET_SELECT} WHERE t.id = $1`, [id]);
      if (rows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
      const ticket = rows[0];

      const mechOnly = isMechanicOnly(auth.roles);
      const opOnly = isOperatorOnly(auth.roles);
      if (mechOnly && String(ticket.assigned_mechanic_user_id) !== String(auth.userId)) {
        throw new ForbiddenError('You can only access maintenance tickets assigned to you.', 'TICKET_ACCESS_DENIED');
      }
      if (opOnly && String(ticket.reported_by_user_id) !== String(auth.userId)) {
        throw new ForbiddenError('You can only access breakdown reports you submitted.', 'TICKET_ACCESS_DENIED');
      }

      const stripFinancials = mechOnly || opOnly || !isSupervisor(auth.roles);
      const { rows: partRows } = await db.query(
        `SELECT mpu.*, sp.part_code, sp.name AS part_name, sp.unit, u.full_name AS recorded_by_name
           FROM maintenance_parts_used mpu
           JOIN spare_parts sp ON sp.id = mpu.part_id
           JOIN users u ON u.id = mpu.recorded_by
          WHERE mpu.ticket_id = $1
          ORDER BY mpu.id DESC`,
        [id]
      );
      const affectedBookings = await findAffectedFutureBookings(db, ticket.equipment_id);

      return {
        ticket: toTicketDto(ticket, { stripFinancials }),
        partsUsed: partRows.map((p) => ({
          id: String(p.id),
          partId: String(p.part_id),
          partCode: p.part_code,
          partName: p.part_name,
          unit: p.unit,
          qty: String(p.qty),
          status: p.status,
          reversalReason: p.reversal_reason || null,
          notes: p.notes || null,
          recordedByName: p.recorded_by_name,
          createdAt: p.created_at,
          ...(stripFinancials ? {} : { unitCostSnapshot: String(p.unit_cost_snapshot), totalCostSnapshot: String(p.total_cost_snapshot) }),
        })),
        affectedBookings,
      };
    },

    async createTicket(data, auth) {
      return withTransaction(async (client) => {
        const opOnly = isOperatorOnly(auth.roles);
        if (opOnly && data.jobId) {
          const { rows: opCheck } = await client.query(
            `SELECT 1 FROM jobs j
               JOIN operator_assignments oa ON oa.slot_id = j.slot_id
               JOIN operators o ON o.id = oa.operator_id
              WHERE j.id = $1 AND o.user_id = $2 AND o.is_active = true LIMIT 1`,
            [data.jobId, auth.userId]
          );
          if (opCheck.length === 0) {
            throw new ForbiddenError('You can only report breakdowns for your assigned jobs.', 'JOB_NOT_ASSIGNED_TO_OPERATOR');
          }
        }

        const { rows: eqRows } = await client.query(`SELECT * FROM equipment WHERE id = $1 FOR UPDATE`, [data.equipmentId]);
        if (eqRows.length === 0) throw new NotFoundError('Equipment not found.', 'EQUIPMENT_NOT_FOUND');
        const eq = eqRows[0];

        const affectedBookings = await findAffectedFutureBookings(client, data.equipmentId);

        let markedOutOfService = false;
        if (data.markOutOfService) {
          if (!isSupervisor(auth.roles)) {
            throw new ForbiddenError('Only Owner or Manager can mark equipment OUT_OF_SERVICE.');
          }
          // Never silently cancel/overwrite bookings — block or warn if active assignments exist
          if (affectedBookings.length > 0) {
            throw new ConflictError(
              `Cannot mark ${eq.asset_code} OUT_OF_SERVICE while it has ${affectedBookings.length} active/future booking(s). Resolve or reassign them first.`,
              'EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS',
              { affectedBookings }
            );
          }
          if (eq.status === 'IN_SERVICE') {
            await client.query(`UPDATE equipment SET status = 'OUT_OF_SERVICE', updated_by = $2 WHERE id = $1`, [eq.id, auth.userId]);
            markedOutOfService = true;
            await recordMasterDataAudit(client, {
              entityType: 'EQUIPMENT',
              entityId: eq.id,
              action: 'EQUIPMENT_STATUS_CHANGED',
              actorUserId: auth.userId,
              reason: `Maintenance ticket: ${data.title}`,
              changes: { before: { status: 'IN_SERVICE' }, after: { status: 'OUT_OF_SERVICE' } },
            });
          }
        }

        const ticketNo = await generateTicketNo(client);
        const { rows } = await client.query(
          `INSERT INTO maintenance_tickets
             (ticket_no, equipment_id, job_id, ticket_type, severity, status, title, description,
              reported_by_user_id, meter_reading)
           VALUES ($1, $2, $3, $4, $5, 'REPORTED', $6, $7, $8, $9::numeric)
           RETURNING id`,
          [ticketNo, data.equipmentId, data.jobId ?? null, data.ticketType, data.severity, data.title, data.description ?? null, auth.userId, data.meterReading ?? null]
        );

        await recordMasterDataAudit(client, {
          entityType: 'MAINTENANCE_TICKET',
          entityId: rows[0].id,
          action: 'MAINTENANCE_TICKET_REPORTED',
          actorUserId: auth.userId,
          changes: { after: { ticketNo, equipmentId: String(data.equipmentId), ticketType: data.ticketType, severity: data.severity, markedOutOfService } },
        });

        const { rows: full } = await client.query(`${TICKET_SELECT} WHERE t.id = $1`, [rows[0].id]);
        return {
          ticket: toTicketDto(full[0], { stripFinancials: !isSupervisor(auth.roles) }),
          affectedBookings,
          markedOutOfService,
        };
      }, db);
    },

    async assignMechanic(ticketId, { mechanicUserId, note }, auth) {
      return withTransaction(async (client) => {
        const { rows: tRows } = await client.query(`SELECT * FROM maintenance_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
        if (tRows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
        if (['CLOSED', 'CANCELLED'].includes(tRows[0].status)) {
          throw new ConflictError('Cannot assign a closed or cancelled ticket.', 'INVALID_STATUS');
        }

        const { rows: mRows } = await client.query(
          `SELECT u.id, u.full_name FROM users u
             JOIN user_roles ur ON ur.user_id = u.id
             JOIN roles r ON r.id = ur.role_id
            WHERE u.id = $1 AND r.code = 'MECHANIC' AND u.is_active = true`,
          [mechanicUserId]
        );
        if (mRows.length === 0) {
          throw new BadRequestError('Selected user is not an active mechanic.', undefined, 'INVALID_MECHANIC');
        }

        const nextStatus = tRows[0].status === 'REPORTED' ? 'ASSIGNED' : tRows[0].status;
        await client.query(
          `UPDATE maintenance_tickets SET assigned_mechanic_user_id = $2, status = $3 WHERE id = $1`,
          [ticketId, mechanicUserId, nextStatus]
        );
        await recordMasterDataAudit(client, {
          entityType: 'MAINTENANCE_TICKET',
          entityId: ticketId,
          action: 'MAINTENANCE_MECHANIC_ASSIGNED',
          actorUserId: auth.userId,
          reason: note ?? null,
          changes: { after: { assignedMechanicUserId: String(mechanicUserId), status: nextStatus } },
        });
        const { rows: full } = await client.query(`${TICKET_SELECT} WHERE t.id = $1`, [ticketId]);
        return { ticket: toTicketDto(full[0]) };
      }, db);
    },

    async startWork(ticketId, auth) {
      return withTransaction(async (client) => {
        const { rows: tRows } = await client.query(`SELECT * FROM maintenance_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
        if (tRows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
        const t = tRows[0];
        if (isMechanicOnly(auth.roles) && String(t.assigned_mechanic_user_id) !== String(auth.userId)) {
          throw new ForbiddenError('Ticket is not assigned to you.', 'TICKET_ACCESS_DENIED');
        }
        if (!t.assigned_mechanic_user_id) throw new ConflictError('Assign a mechanic first.', 'MECHANIC_REQUIRED');
        if (t.status !== 'ASSIGNED') {
          throw new ConflictError(`Cannot start ticket in status ${t.status}.`, 'INVALID_STATUS');
        }
        await client.query(`UPDATE maintenance_tickets SET status = 'IN_PROGRESS', started_at = COALESCE(started_at, now()) WHERE id = $1`, [ticketId]);
        await recordMasterDataAudit(client, { entityType: 'MAINTENANCE_TICKET', entityId: ticketId, action: 'MAINTENANCE_STARTED', actorUserId: auth.userId });
        const { rows: full } = await client.query(`${TICKET_SELECT} WHERE t.id = $1`, [ticketId]);
        return { ticket: toTicketDto(full[0], { stripFinancials: isMechanicOnly(auth.roles) }) };
      }, db);
    },

    async markReadyForVerification(ticketId, data, auth) {
      return withTransaction(async (client) => {
        const { rows: tRows } = await client.query(`SELECT * FROM maintenance_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
        if (tRows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
        const t = tRows[0];
        const mechOnly = isMechanicOnly(auth.roles);
        if (mechOnly && String(t.assigned_mechanic_user_id) !== String(auth.userId)) {
          throw new ForbiddenError('Ticket is not assigned to you.', 'TICKET_ACCESS_DENIED');
        }
        if (!t.assigned_mechanic_user_id) throw new ConflictError('Assign a mechanic first.', 'MECHANIC_REQUIRED');
        if (t.status !== 'IN_PROGRESS') {
          throw new ConflictError(`Cannot mark ticket ready from status ${t.status}.`, 'INVALID_STATUS');
        }

        await client.query(
          `UPDATE maintenance_tickets
              SET status = 'READY_FOR_VERIFICATION',
                  diagnosis = COALESCE($2, diagnosis),
                  repair_notes = COALESCE($3, repair_notes),
                  meter_reading = COALESCE($4::numeric, meter_reading),
                  labor_cost = CASE WHEN $5::numeric IS NULL OR $9::boolean THEN labor_cost ELSE $5::numeric END,
                  external_service_cost = CASE WHEN $6::numeric IS NULL OR $9::boolean THEN external_service_cost ELSE $6::numeric END,
                  next_service_due_hours = COALESCE($7::numeric, next_service_due_hours),
                  next_service_due_date = COALESCE($8::date, next_service_due_date),
                  completed_by_user_id = $10,
                  completed_at = now()
            WHERE id = $1`,
          [
            ticketId,
            data.diagnosis ?? null,
            data.repairNotes ?? null,
            data.meterReading ?? null,
            data.laborCost ?? null,
            data.externalServiceCost ?? null,
            data.nextServiceDueHours ?? null,
            data.nextServiceDueDate ?? null,
            mechOnly,
            auth.userId,
          ]
        );
        await recordMasterDataAudit(client, {
          entityType: 'MAINTENANCE_TICKET',
          entityId: ticketId,
          action: 'MAINTENANCE_READY_FOR_VERIFICATION',
          actorUserId: auth.userId,
        });
        const { rows: full } = await client.query(`${TICKET_SELECT} WHERE t.id = $1`, [ticketId]);
        return { ticket: toTicketDto(full[0], { stripFinancials: mechOnly }) };
      }, db);
    },

    /**
     * Separate supervisory verification & closure (OWNER / MANAGER only).
     * Updates preventive service dates/hours and optionally restores OUT_OF_SERVICE equipment to IN_SERVICE.
     */
    async verifyAndClose(ticketId, data, auth) {
      return withTransaction(async (client) => {
        const { rows: tRows } = await client.query(`SELECT * FROM maintenance_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
        if (tRows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
        const t = tRows[0];
        if (t.status !== 'READY_FOR_VERIFICATION') {
          throw new ConflictError('Only READY_FOR_VERIFICATION tickets can be verified and closed.', 'INVALID_STATUS');
        }

        const { rows: eqRows } = await client.query(`SELECT * FROM equipment WHERE id = $1 FOR UPDATE`, [t.equipment_id]);
        const eq = eqRows[0];

        const nextHours = data.nextServiceDueHours ?? t.next_service_due_hours ?? null;
        const nextDate = data.nextServiceDueDate ?? t.next_service_due_date ?? null;

        await client.query(
          `UPDATE maintenance_tickets
              SET status = 'CLOSED',
                  verified_by_user_id = $2,
                  verified_at = now(),
                  verification_note = $3,
                  next_service_due_hours = $4::numeric,
                  next_service_due_date = $5::date
            WHERE id = $1`,
          [ticketId, auth.userId, data.verificationNote, nextHours, nextDate]
        );

        const nextStatus = data.returnToService && eq.status === 'OUT_OF_SERVICE' ? 'IN_SERVICE' : eq.status;
        if (t.ticket_type === 'PREVENTIVE' || nextHours !== null || nextDate !== null || nextStatus !== eq.status) {
          await client.query(
            `UPDATE equipment
                SET status = $2,
                    last_service_hours = CASE WHEN $3 THEN COALESCE($4::numeric, current_hours) ELSE last_service_hours END,
                    last_service_date = CASE WHEN $3 THEN (now() AT TIME ZONE 'Asia/Kolkata')::date ELSE last_service_date END,
                    next_service_due_hours = COALESCE($5::numeric, next_service_due_hours),
                    next_service_due_date = COALESCE($6::date, next_service_due_date),
                    updated_by = $7
              WHERE id = $1`,
            [eq.id, nextStatus, t.ticket_type === 'PREVENTIVE', t.meter_reading, nextHours, nextDate, auth.userId]
          );
        }

        await recordMasterDataAudit(client, {
          entityType: 'MAINTENANCE_TICKET',
          entityId: ticketId,
          action: 'MAINTENANCE_VERIFIED_CLOSED',
          actorUserId: auth.userId,
          reason: data.verificationNote,
          changes: { after: { status: 'CLOSED', equipmentStatus: nextStatus } },
        });
        const { rows: full } = await client.query(`${TICKET_SELECT} WHERE t.id = $1`, [ticketId]);
        return { ticket: toTicketDto(full[0]) };
      }, db);
    },

    async cancelTicket(ticketId, { reason }, auth) {
      return withTransaction(async (client) => {
        const { rows: tRows } = await client.query(`SELECT * FROM maintenance_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
        if (tRows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
        if (['CLOSED', 'CANCELLED'].includes(tRows[0].status)) {
          throw new ConflictError('Ticket is already closed or cancelled.', 'INVALID_STATUS');
        }
        const { rows: usedParts } = await client.query(
          `SELECT COUNT(*)::int AS c FROM maintenance_parts_used WHERE ticket_id = $1 AND status = 'POSTED'`,
          [ticketId]
        );
        if (usedParts[0].c > 0) {
          throw new ConflictError('Reverse consumed spare parts before cancelling this ticket.', 'PARTS_CONSUMED');
        }
        await client.query(`UPDATE maintenance_tickets SET status = 'CANCELLED', verification_note = $2 WHERE id = $1`, [ticketId, reason]);
        await recordMasterDataAudit(client, { entityType: 'MAINTENANCE_TICKET', entityId: ticketId, action: 'MAINTENANCE_CANCELLED', actorUserId: auth.userId, reason });
        const { rows: full } = await client.query(`${TICKET_SELECT} WHERE t.id = $1`, [ticketId]);
        return { ticket: toTicketDto(full[0]) };
      }, db);
    },

    // --- Spare Parts & Inventory ---
    async listSpareParts(auth) {
      const stripFinancials = !isSupervisor(auth.roles);
      const { rows } = await db.query(`SELECT * FROM v_spare_part_summary ORDER BY is_active DESC, part_code ASC`);
      return rows.map((r) => toPartDto(r, { stripFinancials }));
    },

    async createSparePart(data, auth) {
      try {
        return await withTransaction(async (client) => {
          const { rows } = await client.query(
            `INSERT INTO spare_parts (part_code, name, category, unit, low_stock_threshold, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5::numeric, $6, $7, $7)
             RETURNING id`,
            [data.partCode.toUpperCase(), data.name, data.category ?? null, data.unit.toUpperCase(), data.lowStockThreshold ?? null, data.notes ?? null, auth.userId]
          );
          await recordMasterDataAudit(client, {
            entityType: 'SPARE_PART',
            entityId: rows[0].id,
            action: 'SPARE_PART_CREATED',
            actorUserId: auth.userId,
            changes: { after: { partCode: data.partCode.toUpperCase(), name: data.name } },
          });
          const { rows: s } = await client.query(`SELECT * FROM v_spare_part_summary WHERE id = $1`, [rows[0].id]);
          return toPartDto(s[0]);
        }, db);
      } catch (err) {
        if (err?.code === '23505') throw new ConflictError('A spare part with this code or name already exists.', 'DUPLICATE_SPARE_PART');
        throw err;
      }
    },

    async listPartMovements(partId, auth) {
      const stripFinancials = !isSupervisor(auth.roles);
      const { rows } = await db.query(
        `SELECT m.*, t.ticket_no, u.full_name AS created_by_name
           FROM spare_part_movements m
           LEFT JOIN maintenance_tickets t ON t.id = m.ticket_id
           JOIN users u ON u.id = m.created_by
          WHERE m.part_id = $1
          ORDER BY m.id DESC LIMIT 100`,
        [partId]
      );
      return rows.map((m) => ({
        id: String(m.id),
        partId: String(m.part_id),
        movementType: m.movement_type,
        qtyDelta: String(m.qty_delta),
        balanceAfter: String(m.balance_after),
        ticketNo: m.ticket_no || null,
        supplierName: m.supplier_name || null,
        receiptRef: m.receipt_ref || null,
        reason: m.reason || null,
        createdByName: m.created_by_name,
        createdAt: m.created_at,
        ...(stripFinancials ? {} : { valueDelta: String(m.value_delta), valueBalanceAfter: String(m.value_balance_after), unitCost: String(m.unit_cost) }),
      }));
    },

    async recordPartMovement(partId, data, auth) {
      const reqHash = data.idempotencyKey ? hashPayload({ op: 'PART_MOV', partId, ...data }) : null;
      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: ex } = await client.query(`SELECT * FROM spare_part_movements WHERE idempotency_key = $1`, [data.idempotencyKey]);
          if (ex.length > 0) {
            if (ex[0].request_hash !== reqHash) throw new ConflictError('Idempotency key reused with different payload.', 'IDEMPOTENCY_KEY_REUSE_MISMATCH');
            const { rows: s } = await client.query(`SELECT * FROM v_spare_part_summary WHERE id = $1`, [partId]);
            return { idempotentReplay: true, part: toPartDto(s[0]) };
          }
        }

        const { rows: pRows } = await client.query(`SELECT * FROM spare_parts WHERE id = $1 FOR UPDATE`, [partId]);
        if (pRows.length === 0) throw new NotFoundError('Spare part not found.', 'SPARE_PART_NOT_FOUND');
        const part = pRows[0];

        if (['OPENING_STOCK_IN', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'].includes(data.movementType) && (!data.reason || data.reason.trim().length < 3)) {
          throw new BadRequestError('A reason (at least 3 characters) is required for stock adjustments.');
        }

        let calc;
        if (data.movementType === 'OPENING_STOCK_IN' || data.movementType === 'PURCHASE_IN' || data.movementType === 'ADJUSTMENT_IN') {
          if (data.movementType !== 'ADJUSTMENT_IN' && !data.unitCost) {
            throw new BadRequestError('Unit cost is required for opening stock or purchase.', undefined, 'UNIT_COST_REQUIRED');
          }
          if (data.movementType === 'ADJUSTMENT_IN' && Number(part.current_qty) === 0 && !data.unitCost) {
            throw new BadRequestError('Provide explicit unit cost when adding stock to an empty part.', undefined, 'UNIT_COST_REQUIRED');
          }
          const { rows } = await client.query(
            `WITH b AS (
               SELECT current_qty, inventory_value,
                 CASE WHEN $3::numeric IS NOT NULL THEN ROUND($3::numeric, 4) ELSE ROUND(inventory_value / current_qty, 4) END AS uc
               FROM spare_parts WHERE id = $1
             )
             SELECT ($2::numeric)::NUMERIC(10,3)::text AS qty_delta,
                    ROUND($2::numeric * uc, 4)::NUMERIC(14,4)::text AS value_delta,
                    uc::NUMERIC(12,4)::text AS unit_cost,
                    (current_qty + $2::numeric)::NUMERIC(10,3)::text AS balance_after,
                    (inventory_value + ROUND($2::numeric * uc, 4))::NUMERIC(14,4)::text AS value_balance_after
               FROM b`,
            [partId, data.qty, data.unitCost ?? null]
          );
          calc = rows[0];
        } else {
          const { rows } = await client.query(
            `WITH b AS (
               SELECT current_qty, inventory_value,
                 CASE WHEN current_qty = 0 THEN 0::numeric ELSE inventory_value / current_qty END AS avg_uc
               FROM spare_parts WHERE id = $1
             )
             SELECT ($2::numeric > current_qty) AS insufficient,
                    (-$2::numeric)::NUMERIC(10,3)::text AS qty_delta,
                    CASE WHEN $2::numeric = current_qty THEN -inventory_value ELSE -LEAST(ROUND(avg_uc * $2::numeric, 4), inventory_value) END::NUMERIC(14,4)::text AS value_delta,
                    ROUND(avg_uc, 4)::NUMERIC(12,4)::text AS unit_cost,
                    (current_qty - $2::numeric)::NUMERIC(10,3)::text AS balance_after,
                    (inventory_value + CASE WHEN $2::numeric = current_qty THEN -inventory_value ELSE -LEAST(ROUND(avg_uc * $2::numeric, 4), inventory_value) END)::NUMERIC(14,4)::text AS value_balance_after
               FROM b`,
            [partId, data.qty]
          );
          if (rows[0].insufficient) throw new ConflictError('Insufficient spare part stock.', 'INSUFFICIENT_PART_STOCK');
          calc = rows[0];
        }

        await client.query(`UPDATE spare_parts SET current_qty = $2::numeric, inventory_value = $3::numeric, updated_by = $4 WHERE id = $1`, [
          partId,
          calc.balance_after,
          calc.value_balance_after,
          auth.userId,
        ]);
        await client.query(
          `INSERT INTO spare_part_movements
             (part_id, movement_type, qty_delta, value_delta, balance_after, value_balance_after, unit_cost,
              supplier_name, receipt_ref, reason, idempotency_key, request_hash, created_by)
           VALUES ($1, $2, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7::numeric, $8, $9, $10, $11, $12, $13)`,
          [
            partId,
            data.movementType,
            calc.qty_delta,
            calc.value_delta,
            calc.balance_after,
            calc.value_balance_after,
            calc.unit_cost,
            data.supplierName ?? null,
            data.receiptRef ?? null,
            data.reason ?? null,
            data.idempotencyKey ?? null,
            reqHash,
            auth.userId,
          ]
        );
        await recordMasterDataAudit(client, {
          entityType: 'SPARE_PART_MOVEMENT',
          entityId: partId,
          action: data.movementType,
          actorUserId: auth.userId,
          reason: data.reason ?? null,
          changes: { after: { qtyDelta: calc.qty_delta, balanceAfter: calc.balance_after } },
        });
        const { rows: s } = await client.query(`SELECT * FROM v_spare_part_summary WHERE id = $1`, [partId]);
        return { idempotentReplay: false, part: toPartDto(s[0]) };
      }, db);
    },

    async consumePartOnTicket(ticketId, data, auth) {
      const reqHash = data.idempotencyKey ? hashPayload({ op: 'CONSUME', ticketId, ...data }) : null;
      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: ex } = await client.query(`SELECT * FROM maintenance_parts_used WHERE idempotency_key = $1`, [data.idempotencyKey]);
          if (ex.length > 0) {
            if (ex[0].request_hash !== reqHash) throw new ConflictError('Idempotency key reused with different payload.', 'IDEMPOTENCY_KEY_REUSE_MISMATCH');
            return { idempotentReplay: true, partUsedId: String(ex[0].id) };
          }
        }

        const { rows: tRows } = await client.query(`SELECT * FROM maintenance_tickets WHERE id = $1 FOR UPDATE`, [ticketId]);
        if (tRows.length === 0) throw new NotFoundError('Maintenance ticket not found.', 'TICKET_NOT_FOUND');
        if (isMechanicOnly(auth.roles) && String(tRows[0].assigned_mechanic_user_id) !== String(auth.userId)) {
          throw new ForbiddenError('Ticket is not assigned to you.', 'TICKET_ACCESS_DENIED');
        }
        if (!tRows[0].assigned_mechanic_user_id || tRows[0].status !== 'IN_PROGRESS') {
          throw new ConflictError('Assign a mechanic and start repairs before adding parts.', 'INVALID_STATUS');
        }

        const { rows: pRows } = await client.query(`SELECT * FROM spare_parts WHERE id = $1 FOR UPDATE`, [data.partId]);
        if (pRows.length === 0) throw new NotFoundError('Spare part not found.', 'SPARE_PART_NOT_FOUND');

        const { rows: calcRows } = await client.query(
          `WITH b AS (
             SELECT current_qty, inventory_value,
               CASE WHEN current_qty = 0 THEN 0::numeric ELSE inventory_value / current_qty END AS avg_uc
             FROM spare_parts WHERE id = $1
           )
           SELECT ($2::numeric > current_qty) AS insufficient,
                  ROUND(avg_uc, 4)::NUMERIC(12,4)::text AS unit_cost,
                  (-$2::numeric)::NUMERIC(10,3)::text AS qty_delta,
                  CASE WHEN $2::numeric = current_qty THEN -inventory_value ELSE -LEAST(ROUND(avg_uc * $2::numeric, 4), inventory_value) END::NUMERIC(14,4)::text AS value_delta,
                  ROUND(ABS(CASE WHEN $2::numeric = current_qty THEN -inventory_value ELSE -LEAST(ROUND(avg_uc * $2::numeric, 4), inventory_value) END), 2)::NUMERIC(14,2)::text AS total_cost,
                  (current_qty - $2::numeric)::NUMERIC(10,3)::text AS balance_after,
                  (inventory_value + CASE WHEN $2::numeric = current_qty THEN -inventory_value ELSE -LEAST(ROUND(avg_uc * $2::numeric, 4), inventory_value) END)::NUMERIC(14,4)::text AS value_balance_after
             FROM b`,
          [data.partId, data.qty]
        );
        if (calcRows[0].insufficient) throw new ConflictError('Insufficient spare part stock.', 'INSUFFICIENT_PART_STOCK');
        const c = calcRows[0];

        await client.query(`UPDATE spare_parts SET current_qty = $2::numeric, inventory_value = $3::numeric, updated_by = $4 WHERE id = $1`, [
          data.partId,
          c.balance_after,
          c.value_balance_after,
          auth.userId,
        ]);

        const { rows: mpu } = await client.query(
          `INSERT INTO maintenance_parts_used
             (ticket_id, part_id, qty, unit_cost_snapshot, total_cost_snapshot, status, idempotency_key, request_hash, notes, recorded_by)
           VALUES ($1, $2, $3::numeric, $4::numeric, $5::numeric, 'POSTED', $6, $7, $8, $9)
           RETURNING id`,
          [ticketId, data.partId, data.qty, c.unit_cost, c.total_cost, data.idempotencyKey ?? null, reqHash, data.notes ?? null, auth.userId]
        );

        await client.query(
          `INSERT INTO spare_part_movements
             (part_id, movement_type, qty_delta, value_delta, balance_after, value_balance_after, unit_cost, ticket_id, created_by)
           VALUES ($1, 'CONSUME_OUT', $2::numeric, $3::numeric, $4::numeric, $5::numeric, $6::numeric, $7, $8)`,
          [data.partId, c.qty_delta, c.value_delta, c.balance_after, c.value_balance_after, c.unit_cost, ticketId, auth.userId]
        );

        await recordMasterDataAudit(client, {
          entityType: 'MAINTENANCE_TICKET',
          entityId: ticketId,
          action: 'SPARE_PART_CONSUMED',
          actorUserId: auth.userId,
          changes: { after: { partId: String(data.partId), qty: data.qty } },
        });

        return { idempotentReplay: false, partUsedId: String(mpu[0].id) };
      }, db);
    },
  };
}
