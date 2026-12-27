import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { escapeLikePattern } from '../users/users.repository.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';
import { createNotification, resolveFarmerUserId } from '../notifications/notifications.service.js';

function makeCode(prefix) {
  const stamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${stamp}-${rand}`;
}

const PAST_SLOT_GRACE_MS = 15 * 60_000;

export function createBookingsService({ db }) {
  async function attachBookingDetails(client, bookingRows) {
    if (bookingRows.length === 0) return [];
    const bookingIds = bookingRows.map((b) => b.id);

    const { rows: slots } = await client.query(
      `SELECT * FROM schedule_slots
        WHERE booking_id = ANY($1::bigint[])
          AND status IN ('ACTIVE', 'COMPLETED')
        ORDER BY created_at DESC`,
      [bookingIds]
    );
    const slotByBooking = new Map();
    const slotIds = [];
    for (const s of slots) {
      const k = String(s.booking_id);
      if (!slotByBooking.has(k)) {
        slotByBooking.set(k, s);
        slotIds.push(s.id);
      }
    }

    const equipBySlot = new Map();
    const opBySlot = new Map();
    const jobBySlot = new Map();
    if (slotIds.length > 0) {
      const { rows: eqRows } = await client.query(
          `SELECT ea.slot_id, e.id, e.asset_code, e.name, e.category_id, c.name AS category_name, e.current_hours, e.tracks_hours
             FROM equipment_assignments ea
             JOIN equipment e ON e.id = ea.equipment_id
             JOIN equipment_categories c ON c.id = e.category_id
            WHERE ea.slot_id = ANY($1::bigint[]) AND ea.status IN ('ACTIVE', 'RELEASED')
            ORDER BY e.asset_code`,
          [slotIds]
        );
      const { rows: opRows } = await client.query(
          `SELECT oa.slot_id, o.id, o.full_name, o.phone, o.user_id
             FROM operator_assignments oa
             JOIN operators o ON o.id = oa.operator_id
            WHERE oa.slot_id = ANY($1::bigint[]) AND oa.status IN ('ACTIVE', 'RELEASED')`,
          [slotIds]
        );
      const { rows: jobRows } = await client.query(
          `SELECT j.id, j.slot_id, j.status, j.start_meter, j.end_meter, j.actual_hours, j.billable_hours,
                  j.completed_area_acres, j.farmer_confirmed, j.confirmation_status, j.billing_status,
                  inv.id AS invoice_id, inv.invoice_no
             FROM jobs j
             LEFT JOIN invoices inv ON inv.booking_id = j.booking_id AND inv.status <> 'CANCELLED'
            WHERE j.slot_id = ANY($1::bigint[])`,
          [slotIds]
        );
      for (const r of eqRows) {
        const k = String(r.slot_id);
        if (!equipBySlot.has(k)) equipBySlot.set(k, []);
        equipBySlot.get(k).push({
          id: String(r.id),
          assetCode: r.asset_code,
          name: r.name,
          categoryId: String(r.category_id),
          categoryName: r.category_name,
          currentHours: r.current_hours,
          tracksHours: Boolean(r.tracks_hours),
        });
      }
      for (const r of opRows) {
        opBySlot.set(String(r.slot_id), {
          id: String(r.id),
          fullName: r.full_name,
          phone: r.phone,
          hasLogin: Boolean(r.user_id),
        });
      }
      for (const r of jobRows) {
        jobBySlot.set(String(r.slot_id), {
          id: String(r.id),
          status: r.status,
          startMeter: r.start_meter,
          endMeter: r.end_meter,
          actualHours: r.actual_hours,
          billableHours: r.billable_hours,
          completedAreaAcres: r.completed_area_acres,
          farmerConfirmed: Boolean(r.farmer_confirmed),
          confirmationStatus: r.confirmation_status || 'PENDING',
          billingStatus: r.billing_status || 'NOT_READY',
          invoice: r.invoice_id ? { id: String(r.invoice_id), invoiceNo: r.invoice_no } : null,
        });
      }
    }

    return bookingRows.map((b) => {
      const slot = slotByBooking.get(String(b.id));
      return {
        id: String(b.id),
        bookingNo: b.booking_no,
        farmerId: String(b.farmer_id),
        farmerName: b.farmer_name,
        farmerPhone: b.farmer_phone,
        villageName: b.village_name || null,
        fieldId: b.field_id ? String(b.field_id) : null,
        fieldName: b.field_name || null,
        fieldAreaAcres: b.field_area_acres || null,
        serviceId: String(b.service_id),
        serviceCode: b.service_code,
        serviceName: b.service_name,
        serviceImagePath: b.service_image_path || null,
        billingUnit: b.billing_unit,
        needsOperator: Boolean(b.needs_operator),
        rateId: String(b.rate_id),
        rateSnapshot: b.rate_snapshot,
        depositSnapshot: b.deposit_snapshot,
        requestedAt: b.requested_at,
        preferredDate: b.preferred_date,
        estimatedUnits: b.estimated_units,
        priorityOverrideRank: b.priority_override_rank,
        priorityOverrideReason: b.priority_override_reason,
        status: b.status,
        source: b.source,
        cancellationReason: b.cancellation_reason,
        cancelRequestStatus: b.cancel_request_status || 'NONE',
        cancelRequestReason: b.cancel_request_reason || null,
        cancelRequestedAt: b.cancel_requested_at || null,
        cancelRequestedByName: b.cancel_requested_by_name || null,
        cancelReviewNote: b.cancel_review_note || null,
        cancelReviewedAt: b.cancel_reviewed_at || null,
        cancelReviewedByName: b.cancel_reviewed_by_name || null,
        notes: b.notes,
        activeSlot: slot
          ? {
              id: String(slot.id),
              startAt: slot.start_at,
              endAt: slot.end_at,
              travelBufferMins: slot.travel_buffer_mins,
              status: slot.status,
              isHistoricalEntry: Boolean(slot.is_historical_entry),
              equipment: equipBySlot.get(String(slot.id)) || [],
              operator: opBySlot.get(String(slot.id)) || null,
              job: jobBySlot.get(String(slot.id)) || null,
            }
          : null,
        createdAt: b.created_at,
      };
    });
  }

  const BASE_SELECT = `
    SELECT b.*,
           f.full_name AS farmer_name, f.phone AS farmer_phone,
           v.name AS village_name,
           fl.field_name, fl.area_acres AS field_area_acres,
           s.code AS service_code, s.name AS service_name, s.image_path AS service_image_path, s.billing_unit, s.needs_operator,
           rr.rate AS rate_snapshot, rr.deposit_amount AS deposit_snapshot,
           cru.full_name AS cancel_requested_by_name,
           cvu.full_name AS cancel_reviewed_by_name
      FROM bookings b
      JOIN farmers f ON f.id = b.farmer_id
      JOIN villages v ON v.id = f.village_id
      LEFT JOIN fields fl ON fl.id = b.field_id
      JOIN rental_services s ON s.id = b.service_id
      JOIN rental_rates rr ON rr.id = b.rate_id
      LEFT JOIN users cru ON cru.id = b.cancel_requested_by
      LEFT JOIN users cvu ON cvu.id = b.cancel_reviewed_by
  `;

  async function allocateOnClient(client, booking, { startAt, endAt, travelBufferMins, equipmentIds, operatorId, reason, allowPast = false, actorUserId, replacesSlotId = null }) {
    const startMs = new Date(startAt).getTime();
    const endMs = new Date(endAt).getTime();
    const bufferedEnd = new Date(endMs + travelBufferMins * 60_000).toISOString();

    const isPastSlot = startMs < Date.now() - PAST_SLOT_GRACE_MS;
    if (isPastSlot && !allowPast) {
      throw new BadRequestError(
        'Cannot schedule a booking in the past. Enable historical entry with a reason if backfilling a completed paper record.',
        undefined,
        'SLOT_IN_PAST'
      );
    }
    if (isPastSlot && (!reason || reason.trim().length < 3)) {
      throw new BadRequestError(
        'A reason (min 3 characters) is required for historical/past scheduling.',
        undefined,
        'REASON_REQUIRED'
      );
    }
    const isHistoricalEntry = Boolean(isPastSlot && allowPast);

    // Load required categories for this service
    const { rows: reqs } = await client.query(
      `SELECT sr.category_id, sr.quantity, c.name AS category_name
         FROM service_requirements sr
         JOIN equipment_categories c ON c.id = sr.category_id
        WHERE sr.service_id = $1`,
      [booking.service_id]
    );

    const uniqueEqIds = [...new Set(equipmentIds.map(String))];
    const { rows: eqRows } = await client.query(
      `SELECT id, category_id, asset_code, status, is_active
         FROM equipment
        WHERE id = ANY($1::bigint[])
        ORDER BY id ASC
        FOR UPDATE`,
      [uniqueEqIds]
    );
    if (eqRows.length !== uniqueEqIds.length) {
      throw new BadRequestError('One or more selected equipment units were not found.', undefined, 'EQUIPMENT_NOT_FOUND');
    }

    const countsByCat = new Map();
    for (const eq of eqRows) {
      if (!eq.is_active || eq.status !== 'IN_SERVICE') {
        throw new ConflictError(`Equipment ${eq.asset_code} is not currently IN_SERVICE.`, 'EQUIPMENT_UNAVAILABLE');
      }
      const k = String(eq.category_id);
      countsByCat.set(k, (countsByCat.get(k) || 0) + 1);
    }

    for (const req of reqs) {
      const got = countsByCat.get(String(req.category_id)) || 0;
      if (got < req.quantity) {
        throw new BadRequestError(
          `Service requires ${req.quantity} × ${req.category_name}, but only ${got} selected.`,
          undefined,
          'INCOMPLETE_EQUIPMENT_ALLOCATION'
        );
      }
    }

    // Validate operator if required (or provided)
    const { rows: svcRows } = await client.query('SELECT needs_operator FROM rental_services WHERE id = $1', [booking.service_id]);
    const needsOp = Boolean(svcRows[0]?.needs_operator);
    if (needsOp && !operatorId) {
      throw new BadRequestError('This service requires assigning a compatible operator.', undefined, 'OPERATOR_REQUIRED');
    }

    if (operatorId) {
      const { rows: opRows } = await client.query(
        'SELECT id, full_name, employment_status, is_active FROM operators WHERE id = $1 FOR UPDATE',
        [operatorId]
      );
      if (opRows.length === 0 || !opRows[0].is_active || opRows[0].employment_status !== 'ACTIVE') {
        throw new ConflictError('Selected operator is not active/available.', 'OPERATOR_UNAVAILABLE');
      }

      // Check operator skills cover required categories
      const { rows: opSkills } = await client.query(
        'SELECT category_id FROM operator_skills WHERE operator_id = $1',
        [operatorId]
      );
      const skillSet = new Set(opSkills.map((s) => String(s.category_id)));
      const missingSkill = reqs.find((req) => !skillSet.has(String(req.category_id)));
      if (missingSkill) {
        throw new BadRequestError(
          `Operator lacks required certification for ${missingSkill.category_name}.`,
          undefined,
          'OPERATOR_SKILL_MISMATCH'
        );
      }

      // Check leave/unavailability overlap
      const { rows: leaveHits } = await client.query(
        `SELECT id FROM operator_unavailability
          WHERE operator_id = $1 AND status = 'ACTIVE'
            AND tstzrange(start_at, end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
          LIMIT 1`,
        [operatorId, new Date(startMs).toISOString(), bufferedEnd]
      );
      if (leaveHits.length > 0) {
        throw new ConflictError('Selected operator has an active leave block during this time.', 'OPERATOR_ON_LEAVE');
      }
    }

    const { rows: slotRows } = await client.query(
      `INSERT INTO schedule_slots
         (booking_id, start_at, end_at, travel_buffer_mins, status, is_historical_entry, replaces_slot_id, reschedule_reason, created_by)
       VALUES ($1, $2::timestamptz, $3::timestamptz, $4, 'ACTIVE', $5, $6, $7, $8)
       RETURNING id`,
      [booking.id, new Date(startMs).toISOString(), new Date(endMs).toISOString(), travelBufferMins, isHistoricalEntry, replacesSlotId, reason ?? null, actorUserId]
    );
    const slotId = slotRows[0].id;

    // Insert equipment assignments (PostgreSQL GiST EXCLUDE prevents double-booking!)
    try {
      for (const eq of eqRows) {
        await client.query(
          `INSERT INTO equipment_assignments (slot_id, equipment_id, start_at, end_at, status)
           VALUES ($1, $2, $3::timestamptz, $4::timestamptz, 'ACTIVE')`,
          [slotId, eq.id, new Date(startMs).toISOString(), bufferedEnd]
        );
      }
    } catch (err) {
      if (err?.code === '23P01') {
        throw new ConflictError(
          'One or more selected machines are already reserved during this time window (including travel buffer).',
          'EQUIPMENT_CONFLICT'
        );
      }
      throw err;
    }

    if (operatorId) {
      try {
        await client.query(
          `INSERT INTO operator_assignments (slot_id, operator_id, start_at, end_at, status)
           VALUES ($1, $2, $3::timestamptz, $4::timestamptz, 'ACTIVE')`,
          [slotId, operatorId, new Date(startMs).toISOString(), bufferedEnd]
        );
      } catch (err) {
        if (err?.code === '23P01') {
          throw new ConflictError(
            'Selected operator is already assigned to another job during this time window.',
            'OPERATOR_CONFLICT'
          );
        }
        throw err;
      }
    }

    return slotId;
  }

  return {
    async listBookings({ search = '', status = 'all', serviceId = null, page = 1, limit = 25 } = {}) {
      const conditions = [];
      const params = [];

      if (search) {
        params.push(`%${escapeLikePattern(search)}%`);
        const idx = params.length;
        conditions.push(
          `(b.booking_no ILIKE $${idx} ESCAPE '\\' OR f.full_name ILIKE $${idx} ESCAPE '\\' OR f.phone ILIKE $${idx} ESCAPE '\\' OR v.name ILIKE $${idx} ESCAPE '\\')`
        );
      }
      if (status && status !== 'all') {
        params.push(status);
        conditions.push(`b.status = $${params.length}`);
      }
      if (serviceId) {
        params.push(serviceId);
        conditions.push(`b.service_id = $${params.length}`);
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows: countRows } = await db.query(
        `SELECT COUNT(*)::int AS total
           FROM bookings b
           JOIN farmers f ON f.id = b.farmer_id
           JOIN villages v ON v.id = f.village_id
           ${whereSql}`,
        params
      );

      const offset = (page - 1) * limit;
      const dataParams = [...params, limit, offset];
      const { rows } = await db.query(
        `${BASE_SELECT}
         ${whereSql}
         ORDER BY
           CASE b.status WHEN 'PENDING' THEN 1 WHEN 'SCHEDULED' THEN 2 WHEN 'IN_PROGRESS' THEN 3 WHEN 'COMPLETED' THEN 4 ELSE 5 END,
           b.priority_override_rank DESC,
           b.requested_at ASC,
           b.id ASC
         LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
        dataParams
      );

      const { rows: summaryRows } = await db.query(`
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'SCHEDULED')::int AS scheduled,
          COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress,
          COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
          COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled
        FROM bookings
      `);

      return {
        bookings: await attachBookingDetails(db, rows),
        pagination: { page, limit, total: countRows[0].total, totalPages: Math.max(1, Math.ceil(countRows[0].total / limit)) },
        counts: summaryRows[0],
      };
    },

    async getMyBookings(userId) {
      const { rows: farmerRows } = await db.query('SELECT id FROM farmers WHERE user_id = $1 AND is_active = true', [userId]);
      if (farmerRows.length === 0) return { linked: false, bookings: [] };
      const { rows } = await db.query(
        `${BASE_SELECT} WHERE b.farmer_id = $1 ORDER BY b.created_at DESC, b.id DESC LIMIT 100`,
        [farmerRows[0].id]
      );
      const dtos = await attachBookingDetails(db, rows);
      if (dtos.length > 0) {
        const bIds = rows.map((r) => r.id);
        const { rows: histRows } = await db.query(
          `SELECT booking_id, from_status, to_status, event_type, reason, created_at
             FROM booking_status_history
            WHERE booking_id = ANY($1::bigint[])
            ORDER BY created_at ASC, id ASC`,
          [bIds]
        );
        const histMap = new Map();
        for (const h of histRows) {
          const k = String(h.booking_id);
          if (!histMap.has(k)) histMap.set(k, []);
          histMap.get(k).push({
            fromStatus: h.from_status,
            toStatus: h.to_status,
            eventType: h.event_type,
            reason: h.reason || null,
            createdAt: h.created_at,
          });
        }
        return {
          linked: true,
          bookings: dtos.map((d) => ({ ...d, history: histMap.get(d.id) || [] })),
        };
      }
      return { linked: true, bookings: [] };
    },

    async getOperatorAssignments(userId) {
      const { rows: opRows } = await db.query(
        `SELECT id FROM operators
          WHERE user_id = $1
            AND is_active = true
            AND employment_status <> 'INACTIVE'`,
        [userId]
      );
      if (opRows.length === 0) return { bookings: [] };
      const { rows } = await db.query(
        `${BASE_SELECT}
         WHERE EXISTS (
           SELECT 1 FROM schedule_slots ss
           JOIN operator_assignments oa ON oa.slot_id = ss.id
           WHERE ss.booking_id = b.id
             AND oa.operator_id = $1
             AND (
               (ss.status = 'ACTIVE' AND oa.status = 'ACTIVE')
               OR (ss.status = 'COMPLETED' AND oa.status IN ('ACTIVE', 'RELEASED'))
             )
         )
         ORDER BY b.created_at DESC LIMIT 100`,
        [opRows[0].id]
      );
      return { bookings: await attachBookingDetails(db, rows) };
    },

    async getById(id) {
      const { rows } = await db.query(`${BASE_SELECT} WHERE b.id = $1`, [id]);
      if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      const [dto] = await attachBookingDetails(db, rows);
      const { rows: hist } = await db.query(
        `SELECT h.*, u.full_name AS changed_by_name
           FROM booking_status_history h
           LEFT JOIN users u ON u.id = h.changed_by
          WHERE h.booking_id = $1 ORDER BY h.created_at DESC`,
        [id]
      );
      return { ...dto, history: hist };
    },

    async getAvailableResources({ serviceId, startAt, endAt, travelBufferMins = 30, excludeSlotId = null }) {
      const bufferedEnd = new Date(new Date(endAt).getTime() + travelBufferMins * 60_000).toISOString();
      const startIso = new Date(startAt).toISOString();

      const { rows: reqs } = await db.query(
        `SELECT sr.category_id, sr.quantity, c.name AS category_name
           FROM service_requirements sr
           JOIN equipment_categories c ON c.id = sr.category_id
          WHERE sr.service_id = $1 ORDER BY c.id`,
        [serviceId]
      );
      const catIds = reqs.map((r) => r.category_id);

      const { rows: equipment } = await db.query(
        `SELECT e.id, e.category_id, e.asset_code, e.name, e.brand_model, e.status,
                EXISTS (
                  SELECT 1 FROM equipment_assignments ea
                   WHERE ea.equipment_id = e.id AND ea.status = 'ACTIVE'
                     AND ($4::bigint IS NULL OR ea.slot_id <> $4::bigint)
                     AND tstzrange(ea.start_at, ea.end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
                ) AS has_conflict
           FROM equipment e
          WHERE e.category_id = ANY($1::bigint[]) AND e.is_active = true
          ORDER BY e.category_id, e.asset_code`,
        [catIds, startIso, bufferedEnd, excludeSlotId]
      );

      const { rows: operators } = await db.query(
        `SELECT o.id, o.full_name, o.phone, o.employment_status,
                EXISTS (
                  SELECT 1 FROM operator_assignments oa
                   WHERE oa.operator_id = o.id AND oa.status = 'ACTIVE'
                     AND ($4::bigint IS NULL OR oa.slot_id <> $4::bigint)
                     AND tstzrange(oa.start_at, oa.end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
                ) AS has_assignment_conflict,
                EXISTS (
                  SELECT 1 FROM operator_unavailability ou
                   WHERE ou.operator_id = o.id AND ou.status = 'ACTIVE'
                     AND tstzrange(ou.start_at, ou.end_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
                ) AS on_leave
           FROM operators o
          WHERE o.is_active = true
            AND NOT EXISTS (
              SELECT 1 FROM unnest($1::bigint[]) req_cat
               WHERE NOT EXISTS (
                 SELECT 1 FROM operator_skills os WHERE os.operator_id = o.id AND os.category_id = req_cat
               )
            )
          ORDER BY lower(o.full_name)`,
        [catIds, startIso, bufferedEnd, excludeSlotId]
      );

      return {
        requirements: reqs.map((r) => ({ categoryId: String(r.category_id), categoryName: r.category_name, quantity: r.quantity })),
        equipment: equipment.map((e) => ({
          id: String(e.id),
          categoryId: String(e.category_id),
          assetCode: e.asset_code,
          name: e.name,
          brandModel: e.brand_model,
          available: e.status === 'IN_SERVICE' && !e.has_conflict,
          reason: e.status !== 'IN_SERVICE' ? e.status : e.has_conflict ? 'BOOKED' : null,
        })),
        operators: operators.map((o) => ({
          id: String(o.id),
          fullName: o.full_name,
          phone: o.phone,
          available: o.employment_status === 'ACTIVE' && !o.has_assignment_conflict && !o.on_leave,
          reason: o.employment_status !== 'ACTIVE' ? o.employment_status : o.on_leave ? 'ON_LEAVE' : o.has_assignment_conflict ? 'BOOKED' : null,
        })),
      };
    },

    async createBooking(data, auth) {
      const isFarmerOnly = auth.roles.includes('FARMER') && !auth.roles.some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));

      return withTransaction(async (client) => {
        if (data.idempotencyKey) {
          const { rows: existing } = await client.query(`${BASE_SELECT} WHERE b.idempotency_key = $1`, [data.idempotencyKey]);
          if (existing.length > 0) {
            const [dto] = await attachBookingDetails(client, existing);
            return dto;
          }
        }

        let farmerId = data.farmerId;
        if (isFarmerOnly) {
          const { rows: selfFarmer } = await client.query('SELECT id FROM farmers WHERE user_id = $1 AND is_active = true', [auth.userId]);
          if (selfFarmer.length === 0) {
            throw new ForbiddenError('Link your login to a verified farm profile before creating bookings.');
          }
          farmerId = selfFarmer[0].id;
        } else if (!farmerId) {
          throw new BadRequestError('farmerId is required.', undefined, 'FARMER_REQUIRED');
        }

        const { rows: farmerRows } = await client.query('SELECT id, is_active FROM farmers WHERE id = $1', [farmerId]);
        if (farmerRows.length === 0 || !farmerRows[0].is_active) {
          throw new NotFoundError('Active farmer profile not found', 'FARMER_NOT_FOUND');
        }

        let fieldArea = null;
        if (data.fieldId) {
          const { rows: flRows } = await client.query(
            'SELECT id, farmer_id, area_acres, is_active FROM fields WHERE id = $1',
            [data.fieldId]
          );
          if (flRows.length === 0 || !flRows[0].is_active || String(flRows[0].farmer_id) !== String(farmerId)) {
            throw new BadRequestError('Selected field does not belong to this farmer.', undefined, 'INVALID_FIELD');
          }
          fieldArea = flRows[0].area_acres;
        }

        // Resolve active versioned rate snapshot
        const { rows: rateRows } = await client.query(
          `SELECT id FROM rental_rates
            WHERE service_id = $1
              AND effective_from <= CURRENT_DATE
              AND (effective_to IS NULL OR effective_to > CURRENT_DATE)
            ORDER BY effective_from DESC LIMIT 1`,
          [data.serviceId]
        );
        if (rateRows.length === 0) {
          throw new BadRequestError(
            'No active rate is configured for this rental service. Configure a rate in Services & Rates first.',
            undefined,
            'SERVICE_RATE_NOT_CONFIGURED'
          );
        }

        const estimatedUnits = data.estimatedUnits ?? fieldArea ?? null;
        const { rows: inserted } = await client.query(
          `INSERT INTO bookings
             (booking_no, farmer_id, field_id, service_id, rate_id, preferred_date,
              estimated_units, status, source, notes, idempotency_key, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6::date, $7, 'PENDING', $8, $9, $10, $11, $11)
           RETURNING id`,
          [
            makeCode('BK'),
            farmerId,
            data.fieldId ?? null,
            data.serviceId,
            rateRows[0].id,
            data.preferredDate ?? null,
            estimatedUnits,
            isFarmerOnly ? 'FARMER_PORTAL' : data.source,
            data.notes ?? null,
            data.idempotencyKey ?? null,
            auth.userId,
          ]
        );

        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, changed_by)
           VALUES ($1, NULL, 'PENDING', 'BOOKING_CREATED', $2)`,
          [inserted[0].id, auth.userId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'BOOKING',
          entityId: inserted[0].id,
          action: 'BOOKING_CREATED',
          actorUserId: auth.userId,
        });

        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [inserted[0].id]);
        const [dto] = await attachBookingDetails(client, full);
        return dto;
      }, db);
    },

    async scheduleBooking(bookingId, payload, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
        if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        const booking = rows[0];
        if (booking.status !== 'PENDING') {
          throw new ConflictError(`Only PENDING bookings can be scheduled (current: ${booking.status}).`, 'INVALID_STATUS');
        }

        await allocateOnClient(client, booking, { ...payload, actorUserId });
        await client.query(
          `UPDATE bookings SET status = 'SCHEDULED', updated_by = $2 WHERE id = $1`,
          [bookingId, actorUserId]
        );
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
           VALUES ($1, 'PENDING', 'SCHEDULED', 'BOOKING_SCHEDULED', $2, $3)`,
          [bookingId, payload.reason ?? null, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'SCHEDULE',
          entityId: bookingId,
          action: 'BOOKING_SCHEDULED',
          actorUserId,
          reason: payload.reason ?? null,
          changes: {
            after: {
              startAt: payload.startAt,
              endAt: payload.endAt,
              isHistoricalEntry: Boolean(payload.allowPast && new Date(payload.startAt).getTime() < Date.now() - PAST_SLOT_GRACE_MS),
            },
          },
        });

        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [bookingId]);
        const [dto] = await attachBookingDetails(client, full);
        const fUserId = await resolveFarmerUserId(client, booking.farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'BOOKING_SCHEDULED',
          titleEn: `Booking scheduled: ${dto.bookingNo}`,
          titleHi: `बुकिंग शेड्यूल हुई: ${dto.bookingNo}`,
          messageEn: `${dto.serviceName} has been scheduled with equipment and operator assignment.`,
          messageHi: `${dto.serviceName} के लिए समय, उपकरण और ऑपरेटर तय कर दिया गया है।`,
          entityType: 'BOOKING',
          entityId: bookingId,
          linkPath: '/bookings',
          dedupKey: `booking:${bookingId}:SCHEDULED:${dto.activeSlot?.id || '0'}`,
        });
        return dto;
      }, db);
    },

    async rescheduleBooking(bookingId, payload, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
        if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        const booking = rows[0];
        if (booking.status !== 'SCHEDULED') {
          throw new ConflictError('Only SCHEDULED bookings can be rescheduled.', 'INVALID_STATUS');
        }
        if (booking.cancel_request_status === 'PENDING') {
          throw new ConflictError(
            'Resolve the pending cancellation request before rescheduling this booking.',
            'CANCELLATION_PENDING'
          );
        }

        const { rows: activeSlots } = await client.query(
          `SELECT id FROM schedule_slots WHERE booking_id = $1 AND status = 'ACTIVE' FOR UPDATE`,
          [bookingId]
        );
        const oldSlotId = activeSlots[0]?.id || null;
        if (oldSlotId) {
          await client.query(`UPDATE schedule_slots SET status = 'RESCHEDULED', reschedule_reason = $2 WHERE id = $1`, [oldSlotId, payload.reason ?? 'Rescheduled']);
          await client.query(`UPDATE equipment_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [oldSlotId]);
          await client.query(`UPDATE operator_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [oldSlotId]);
        }

        await allocateOnClient(client, booking, { ...payload, actorUserId, replacesSlotId: oldSlotId });
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
           VALUES ($1, 'SCHEDULED', 'SCHEDULED', 'BOOKING_RESCHEDULED', $2, $3)`,
          [bookingId, payload.reason ?? 'Rescheduled', actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'SCHEDULE',
          entityId: bookingId,
          action: 'BOOKING_RESCHEDULED',
          actorUserId,
          reason: payload.reason ?? 'Rescheduled',
          changes: {
            after: {
              startAt: payload.startAt,
              endAt: payload.endAt,
              isHistoricalEntry: Boolean(payload.allowPast && new Date(payload.startAt).getTime() < Date.now() - PAST_SLOT_GRACE_MS),
            },
          },
        });

        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [bookingId]);
        const [dto] = await attachBookingDetails(client, full);
        const fUserId = await resolveFarmerUserId(client, booking.farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'BOOKING_RESCHEDULED',
          titleEn: `Booking rescheduled: ${dto.bookingNo}`,
          titleHi: `बुकिंग का समय बदला: ${dto.bookingNo}`,
          messageEn: `Schedule updated for ${dto.serviceName}. Check My Bookings for the new slot.`,
          messageHi: `${dto.serviceName} का नया समय तय हुआ है। मेरी बुकिंग देखें।`,
          entityType: 'BOOKING',
          entityId: bookingId,
          linkPath: '/bookings',
          dedupKey: `booking:${bookingId}:RESCHEDULED:${dto.activeSlot?.id || '0'}`,
        });
        return dto;
      }, db);
    },

    async overridePriority(bookingId, { priorityOverrideRank, reason }, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
        if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        if (rows[0].status !== 'PENDING') {
          throw new ConflictError('Priority override applies only to PENDING queue bookings.', 'INVALID_STATUS');
        }
        await client.query(
          `UPDATE bookings
              SET priority_override_rank = $2, priority_override_reason = $3, priority_override_by = $4, updated_by = $4
            WHERE id = $1`,
          [bookingId, priorityOverrideRank, reason, actorUserId]
        );
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
           VALUES ($1, 'PENDING', 'PENDING', 'PRIORITY_OVERRIDDEN', $2, $3)`,
          [bookingId, `Rank ${priorityOverrideRank}: ${reason}`, actorUserId]
        );
        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [bookingId]);
        const [dto] = await attachBookingDetails(client, full);
        return dto;
      }, db);
    },

    async requestCancellation(bookingId, reason, auth) {
      return withTransaction(async (client) => {
        const { rows } = await client.query(
          `SELECT b.*, f.user_id AS farmer_user_id, f.is_active AS farmer_is_active
             FROM bookings b
             JOIN farmers f ON f.id = b.farmer_id
            WHERE b.id = $1
            FOR UPDATE OF b`,
          [bookingId]
        );
        if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        const b = rows[0];

        const isStaffOrHigher = (auth.roles || []).some((r) => ['OWNER', 'MANAGER', 'STAFF'].includes(r));
        if (!isStaffOrHigher) {
          if (!b.farmer_is_active || String(b.farmer_user_id) !== String(auth.userId)) {
            throw new ForbiddenError(
              'You can only request cancellation for your own bookings.',
              'BOOKING_ACCESS_DENIED'
            );
          }
        }

        if (['COMPLETED', 'CANCELLED', 'IN_PROGRESS'].includes(b.status)) {
          throw new ConflictError(
            `Cannot request cancellation when booking is ${b.status}.`,
            'INVALID_STATUS'
          );
        }
        if (b.cancel_request_status === 'PENDING') {
          throw new ConflictError(
            'A cancellation request is already pending review for this booking.',
            'CANCELLATION_ALREADY_PENDING'
          );
        }

        // Preserves booking.status until OWNER/MANAGER approves!
        await client.query(
          `UPDATE bookings
              SET cancel_request_status = 'PENDING',
                  cancel_requested_by = $2,
                  cancel_requested_at = now(),
                  cancel_request_reason = $3,
                  cancel_reviewed_by = NULL,
                  cancel_reviewed_at = NULL,
                  cancel_review_note = NULL,
                  updated_by = $2
            WHERE id = $1`,
          [bookingId, auth.userId, reason]
        );
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
           VALUES ($1, $2, $2, 'CANCELLATION_REQUESTED', $3, $4)`,
          [bookingId, b.status, reason, auth.userId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'BOOKING',
          entityId: bookingId,
          action: 'CANCELLATION_REQUESTED',
          actorUserId: auth.userId,
          reason,
        });

        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [bookingId]);
        const [dto] = await attachBookingDetails(client, full);
        return dto;
      }, db);
    },

    async rejectCancellationRequest(bookingId, note, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
        if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        const b = rows[0];
        if (b.cancel_request_status !== 'PENDING') {
          throw new ConflictError('No pending cancellation request exists for this booking.', 'NO_PENDING_CANCELLATION');
        }

        await client.query(
          `UPDATE bookings
              SET cancel_request_status = 'REJECTED',
                  cancel_reviewed_by = $2,
                  cancel_reviewed_at = now(),
                  cancel_review_note = $3,
                  updated_by = $2
            WHERE id = $1`,
          [bookingId, actorUserId, note]
        );
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
           VALUES ($1, $2, $2, 'CANCELLATION_REJECTED', $3, $4)`,
          [bookingId, b.status, note, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'BOOKING',
          entityId: bookingId,
          action: 'CANCELLATION_REJECTED',
          actorUserId,
          reason: note,
        });

        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [bookingId]);
        const [dto] = await attachBookingDetails(client, full);
        return dto;
      }, db);
    },

    async cancelBooking(bookingId, reason, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query('SELECT * FROM bookings WHERE id = $1 FOR UPDATE', [bookingId]);
        if (rows.length === 0) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
        const b = rows[0];
        if (['COMPLETED', 'CANCELLED', 'IN_PROGRESS'].includes(b.status)) {
          throw new ConflictError(`Cannot cancel booking in ${b.status} status.`, 'INVALID_STATUS');
        }
        const { rows: activeSlots } = await client.query(
          `SELECT id FROM schedule_slots WHERE booking_id = $1 AND status = 'ACTIVE'`,
          [bookingId]
        );
        for (const s of activeSlots) {
          await client.query(`UPDATE schedule_slots SET status = 'CANCELLED' WHERE id = $1`, [s.id]);
          await client.query(`UPDATE equipment_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [s.id]);
          await client.query(`UPDATE operator_assignments SET status = 'RELEASED' WHERE slot_id = $1`, [s.id]);
        }
        const wasRequested = b.cancel_request_status === 'PENDING';
        await client.query(
          `UPDATE bookings
              SET status = 'CANCELLED',
                  cancellation_reason = $2,
                  cancel_request_status = CASE WHEN $4 THEN 'APPROVED' ELSE cancel_request_status END,
                  cancel_reviewed_by = CASE WHEN $4 THEN $3 ELSE cancel_reviewed_by END,
                  cancel_reviewed_at = CASE WHEN $4 THEN now() ELSE cancel_reviewed_at END,
                  cancel_review_note = CASE WHEN $4 THEN $2 ELSE cancel_review_note END,
                  updated_by = $3
            WHERE id = $1`,
          [bookingId, reason, actorUserId, wasRequested]
        );
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, reason, changed_by)
           VALUES ($1, $2, 'CANCELLED', $3, $4, $5)`,
          [bookingId, b.status, wasRequested ? 'CANCELLATION_APPROVED' : 'BOOKING_CANCELLED', reason, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'BOOKING',
          entityId: bookingId,
          action: wasRequested ? 'CANCELLATION_APPROVED' : 'BOOKING_CANCELLED',
          actorUserId,
          reason,
        });
        const { rows: full } = await client.query(`${BASE_SELECT} WHERE b.id = $1`, [bookingId]);
        const [dto] = await attachBookingDetails(client, full);
        const fUserId = await resolveFarmerUserId(client, b.farmer_id);
        await createNotification(client, {
          userId: fUserId,
          category: 'BOOKING_CANCELLED',
          titleEn: `Booking cancelled: ${dto.bookingNo}`,
          titleHi: `बुकिंग रद्द हुई: ${dto.bookingNo}`,
          messageEn: `${dto.serviceName} booking was cancelled${reason ? `: ${reason}` : '.'}`,
          messageHi: `${dto.serviceName} की बुकिंग रद्द कर दी गई${reason ? `: ${reason}` : '।' }`,
          entityType: 'BOOKING',
          entityId: bookingId,
          linkPath: '/bookings',
          dedupKey: `booking:${bookingId}:CANCELLED`,
        });
        return dto;
      }, db);
    },
  };
}
