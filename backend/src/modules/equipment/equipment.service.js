import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { areDecimalsEqual } from '../../utils/geo.js';
import { escapeLikePattern } from '../users/users.repository.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

const DECIMAL_AUDIT_FIELDS = new Set(['currentHours', 'serviceIntervalHours']);

function buildAuditSnapshot(row) {
  return {
    name: row.name,
    assetCode: row.asset_code,
    categoryId: String(row.category_id),
    brandModel: row.brand_model ?? null,
    status: row.status,
    isActive: Boolean(row.is_active),
    currentHours: row.current_hours,
    tracksHours: Boolean(row.tracks_hours),
    consumesFuel: Boolean(row.consumes_fuel),
    serviceIntervalHours: row.service_interval_hours ?? null,
    purchaseYear: row.purchase_year ?? null,
    notes: row.notes ?? null,
  };
}

function diffAuditSnapshots(before, after) {
  const changedBefore = {};
  const changedAfter = {};
  for (const key of Object.keys(after)) {
    const isSame = DECIMAL_AUDIT_FIELDS.has(key)
      ? areDecimalsEqual(before[key], after[key])
      : before[key] === after[key];
    if (!isSame) {
      changedBefore[key] = before[key];
      changedAfter[key] = after[key];
    }
  }
  return {
    hasChanges: Object.keys(changedAfter).length > 0,
    before: changedBefore,
    after: changedAfter,
  };
}

function toEquipmentDto(r) {
  return {
    id: String(r.id),
    categoryId: String(r.category_id),
    categoryCode: r.category_code,
    categoryName: r.category_name,
    categoryKind: r.category_kind,
    imagePath: r.image_path || null,
    assetCode: r.asset_code,
    name: r.name,
    brandModel: r.brand_model,
    status: r.status,
    tracksHours: Boolean(r.tracks_hours),
    consumesFuel: Boolean(r.consumes_fuel),
    currentHours: r.current_hours,
    serviceIntervalHours: r.service_interval_hours,
    purchaseYear: r.purchase_year,
    notes: r.notes,
    isActive: r.is_active,
    deactivatedAt: r.deactivated_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function createEquipmentService({ db }) {
  /**
   * Finds active assignments that would be broken if this unit is taken out of service,
   * retired, deactivated, or moved to another category.
   * Covers: future bookings, currently running windows, overdue IN_PROGRESS jobs,
   * and unclosed overdue SCHEDULED bookings.
   * Lock note: Caller must already hold `equipment FOR UPDATE`. We intentionally do NOT
   * lock `bookings` here so `bookings.service.js` (`bookings` -> `equipment`) cannot deadlock.
   */
  async function findBlockingAssignments(client, equipmentId) {
    const { rows } = await client.query(
      `SELECT ea.id AS assignment_id,
              ea.slot_id,
              ea.start_at,
              ea.end_at,
              b.id AS booking_id,
              b.booking_no,
              b.status AS booking_status,
              j.status AS job_status
         FROM equipment_assignments ea
         JOIN schedule_slots ss ON ss.id = ea.slot_id
         JOIN bookings b ON b.id = ss.booking_id
         LEFT JOIN jobs j ON j.slot_id = ea.slot_id
        WHERE ea.equipment_id = $1
          AND ea.status = 'ACTIVE'
          AND (
            ea.end_at > now()
            OR j.status = 'IN_PROGRESS'
            OR b.status IN ('SCHEDULED', 'IN_PROGRESS')
          )
        ORDER BY ea.start_at ASC`,
      [equipmentId]
    );
    return rows.map((r) => ({
      assignmentId: String(r.assignment_id),
      slotId: String(r.slot_id),
      bookingId: String(r.booking_id),
      bookingNo: r.booking_no,
      bookingStatus: r.booking_status,
      jobStatus: r.job_status || null,
      startAt: r.start_at,
      endAt: r.end_at,
    }));
  }

  return {
    async listCategories() {
      const { rows } = await db.query(`
        SELECT c.*,
               COUNT(e.id) FILTER (WHERE e.is_active)::int AS total_units,
               COUNT(e.id) FILTER (WHERE e.is_active AND e.status = 'IN_SERVICE')::int AS in_service_units
          FROM equipment_categories c
          LEFT JOIN equipment e ON e.category_id = c.id
         WHERE c.is_active = true
         GROUP BY c.id
         ORDER BY CASE c.kind WHEN 'MACHINE' THEN 1 WHEN 'IMPLEMENT' THEN 2 ELSE 3 END, c.name ASC
      `);
      return rows.map((c) => ({
        id: String(c.id),
        code: c.code,
        name: c.name,
        kind: c.kind,
        tracksHours: Boolean(c.tracks_hours),
        consumesFuel: Boolean(c.consumes_fuel),
        imagePath: c.image_path,
        totalUnits: c.total_units,
        inServiceUnits: c.in_service_units,
      }));
    },

    async listEquipment(filters) {
      const conditions = [];
      const params = [];

      if (filters.search) {
        params.push(`%${escapeLikePattern(filters.search)}%`);
        const idx = params.length;
        conditions.push(
          `(e.name ILIKE $${idx} ESCAPE '\\' OR e.asset_code ILIKE $${idx} ESCAPE '\\' OR COALESCE(e.brand_model, '') ILIKE $${idx} ESCAPE '\\')`
        );
      }
      if (filters.categoryId) {
        params.push(filters.categoryId);
        conditions.push(`e.category_id = $${params.length}`);
      }
      if (filters.kind && filters.kind !== 'all') {
        params.push(filters.kind);
        conditions.push(`c.kind = $${params.length}`);
      }
      if (filters.status && filters.status !== 'all') {
        params.push(filters.status);
        conditions.push(`e.status = $${params.length}`);
      }
      if (filters.active === 'active') conditions.push('e.is_active = true');
      else if (filters.active === 'deactivated') conditions.push('e.is_active = false');

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows: countRows } = await db.query(
        `SELECT COUNT(*)::int AS total
           FROM equipment e
           JOIN equipment_categories c ON c.id = e.category_id
           ${whereSql}`,
        params
      );
      const total = countRows[0].total;

      const offset = (filters.page - 1) * filters.limit;
      const dataParams = [...params, filters.limit, offset];
      const { rows } = await db.query(
        `SELECT e.*, c.code AS category_code, c.name AS category_name, c.kind AS category_kind, c.image_path
           FROM equipment e
           JOIN equipment_categories c ON c.id = e.category_id
           ${whereSql}
          ORDER BY CASE c.kind WHEN 'MACHINE' THEN 1 WHEN 'IMPLEMENT' THEN 2 ELSE 3 END, e.asset_code ASC, e.id ASC
          LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
        dataParams
      );

      const { rows: summaryRows } = await db.query(`
        SELECT
          COUNT(*) FILTER (WHERE is_active)::int AS total_active,
          COUNT(*) FILTER (WHERE is_active AND status = 'IN_SERVICE')::int AS in_service,
          COUNT(*) FILTER (WHERE is_active AND status = 'OUT_OF_SERVICE')::int AS out_of_service,
          COUNT(*) FILTER (WHERE is_active AND status = 'RETIRED')::int AS retired
        FROM equipment
      `);

      return {
        equipment: rows.map(toEquipmentDto),
        pagination: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
        counts: summaryRows[0],
      };
    },

    async getById(id) {
      const { rows } = await db.query(
        `SELECT e.*, c.code AS category_code, c.name AS category_name, c.kind AS category_kind, c.image_path
           FROM equipment e
           JOIN equipment_categories c ON c.id = e.category_id
          WHERE e.id = $1`,
        [id]
      );
      if (rows.length === 0) throw new NotFoundError('Equipment unit not found', 'EQUIPMENT_NOT_FOUND');
      return toEquipmentDto(rows[0]);
    },

    async create(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows: catRows } = await client.query(
            'SELECT id, tracks_hours, consumes_fuel FROM equipment_categories WHERE id = $1 AND is_active = true',
            [data.categoryId]
          );
          if (catRows.length === 0) {
            throw new NotFoundError('Equipment category not found', 'CATEGORY_NOT_FOUND');
          }
          const tracksHours = data.tracksHours ?? catRows[0].tracks_hours;
          const consumesFuel = data.consumesFuel ?? catRows[0].consumes_fuel;
          const { rows: insertedRows } = await client.query(
            `INSERT INTO equipment
               (category_id, asset_code, name, brand_model, status, tracks_hours, consumes_fuel,
                current_hours, service_interval_hours, purchase_year, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
             RETURNING *`,
            [
              data.categoryId,
              data.assetCode.toUpperCase(),
              data.name,
              data.brandModel ?? null,
              data.status ?? 'IN_SERVICE',
              tracksHours,
              consumesFuel,
              data.currentHours ?? '0.00',
              data.serviceIntervalHours ?? null,
              data.purchaseYear ?? null,
              data.notes ?? null,
              actorUserId,
            ]
          );
          await recordMasterDataAudit(client, {
            entityType: 'EQUIPMENT',
            entityId: insertedRows[0].id,
            action: 'EQUIPMENT_CREATED',
            actorUserId,
            changes: { after: buildAuditSnapshot(insertedRows[0]) },
          });
          return this.getByIdWithClient(client, insertedRows[0].id);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('An equipment unit with this asset code already exists.', 'DUPLICATE_ASSET_CODE');
        }
        throw err;
      }
    },

    async getByIdWithClient(client, id) {
      const { rows } = await client.query(
        `SELECT e.*, c.code AS category_code, c.name AS category_name, c.kind AS category_kind, c.image_path
           FROM equipment e
           JOIN equipment_categories c ON c.id = e.category_id
          WHERE e.id = $1`,
        [id]
      );
      return toEquipmentDto(rows[0]);
    },

    async update(id, patch, actorUserId, actorRoles = []) {
      try {
        return await withTransaction(async (client) => {
          const { rows: curRows } = await client.query('SELECT * FROM equipment WHERE id = $1 FOR UPDATE', [id]);
          if (curRows.length === 0) throw new NotFoundError('Equipment unit not found', 'EQUIPMENT_NOT_FOUND');
          const cur = curRows[0];

          const nextCategoryId = patch.categoryId ?? cur.category_id;
          const nextAssetCode = patch.assetCode ? patch.assetCode.toUpperCase() : cur.asset_code;
          const nextName = patch.name ?? cur.name;
          const nextBrand = patch.brandModel !== undefined ? patch.brandModel : cur.brand_model;
          const nextStatus = patch.status ?? cur.status;
          const nextTracks = patch.tracksHours ?? cur.tracks_hours;
          const nextConsumesFuel = patch.consumesFuel ?? cur.consumes_fuel;
          const nextHours = patch.currentHours ?? cur.current_hours;
          const nextInterval =
            patch.serviceIntervalHours !== undefined ? patch.serviceIntervalHours : cur.service_interval_hours;
          const nextYear = patch.purchaseYear !== undefined ? patch.purchaseYear : cur.purchase_year;
          const nextNotes = patch.notes !== undefined ? patch.notes : cur.notes;

          const categoryChanged = String(nextCategoryId) !== String(cur.category_id);
          const statusChanged = nextStatus !== cur.status;
          const trimmedReason = typeof patch.reason === 'string' ? patch.reason.trim() : '';

          // BUG-07: Enforce explicit operational status transition rules
          if (statusChanged) {
            if (cur.status === 'RETIRED') {
              throw new ConflictError(
                nextStatus === 'IN_SERVICE'
                  ? 'Retired equipment cannot be restored via ordinary edit. Use the Owner-only restore action with a reason.'
                  : 'Retired equipment cannot transition directly to OUT_OF_SERVICE.',
                'INVALID_STATUS_TRANSITION'
              );
            }
            if (nextStatus === 'RETIRED' && !actorRoles.includes('OWNER')) {
              throw new ForbiddenError(
                'Only the Owner can retire equipment.',
                'OWNER_REQUIRED'
              );
            }
            if (trimmedReason.length < 3) {
              throw new BadRequestError(
                'A reason (at least 3 characters) is required when changing equipment status.',
                undefined,
                'REASON_REQUIRED'
              );
            }
          }

          const takingUnavailable =
            cur.status === 'IN_SERVICE' &&
            (nextStatus === 'OUT_OF_SERVICE' || nextStatus === 'RETIRED');

          if (categoryChanged) {
            const { rows: catRows } = await client.query(
              'SELECT id FROM equipment_categories WHERE id = $1 AND is_active = true',
              [nextCategoryId]
            );
            if (catRows.length === 0) {
              throw new NotFoundError('Equipment category not found or inactive.', 'CATEGORY_NOT_FOUND');
            }
          }

          if (takingUnavailable || categoryChanged) {
            const blocking = await findBlockingAssignments(client, id);
            if (blocking.length > 0) {
              throw new ConflictError(
                takingUnavailable
                  ? `Cannot mark ${cur.asset_code} as ${nextStatus} while it has ${blocking.length} active assignment(s). Reschedule or reassign them first.`
                  : `Cannot change the category of ${cur.asset_code} while it has ${blocking.length} active assignment(s).`,
                'EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS',
                { assignments: blocking }
              );
            }
          }

          if (patch.currentHours !== undefined) {
            const { rows: maxRows } = await client.query(
              `SELECT MAX(reading_value) AS max_reading,
                      ($2::numeric < MAX(reading_value)) AS is_lower
                 FROM hour_meter_readings
                WHERE equipment_id = $1`,
              [id, nextHours]
            );
            if (maxRows[0]?.is_lower) {
              throw new BadRequestError(
                `Current engine hours cannot be less than the highest recorded meter reading (${maxRows[0].max_reading} hrs).`,
                { maxRecordedHours: maxRows[0].max_reading },
                'INVALID_ENGINE_HOURS'
              );
            }
          }

          const beforeSnap = buildAuditSnapshot(cur);
          const candidateSnap = {
            name: nextName,
            assetCode: nextAssetCode,
            categoryId: String(nextCategoryId),
            brandModel: nextBrand ?? null,
            status: nextStatus,
            isActive: Boolean(cur.is_active),
            currentHours: nextHours,
            tracksHours: Boolean(nextTracks),
            consumesFuel: Boolean(nextConsumesFuel),
            serviceIntervalHours: nextInterval ?? null,
            purchaseYear: nextYear ?? null,
            notes: nextNotes ?? null,
          };
          const diff = diffAuditSnapshots(beforeSnap, candidateSnap);

          // Skip DB write and misleading audit row on no-op edits
          if (!diff.hasChanges) {
            return this.getByIdWithClient(client, id);
          }

          const { rows: updatedRows } = await client.query(
            `UPDATE equipment
                SET category_id = $2, asset_code = $3, name = $4, brand_model = $5,
                    status = $6, tracks_hours = $7, consumes_fuel = $8, current_hours = $9,
                    service_interval_hours = $10, purchase_year = $11, notes = $12, updated_by = $13
              WHERE id = $1
              RETURNING *`,
            [id, nextCategoryId, nextAssetCode, nextName, nextBrand, nextStatus, nextTracks, nextConsumesFuel, nextHours, nextInterval, nextYear, nextNotes, actorUserId]
          );
          const finalDiff = diffAuditSnapshots(beforeSnap, buildAuditSnapshot(updatedRows[0]));

          await recordMasterDataAudit(client, {
            entityType: 'EQUIPMENT',
            entityId: id,
            action: statusChanged ? 'EQUIPMENT_STATUS_CHANGED' : 'EQUIPMENT_UPDATED',
            actorUserId,
            reason: trimmedReason || null,
            changes: {
              before: finalDiff.before,
              after: finalDiff.after,
            },
          });

          return this.getByIdWithClient(client, id);
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('An equipment unit with this asset code already exists.', 'DUPLICATE_ASSET_CODE');
        }
        throw err;
      }
    },

    async restoreFromRetired(id, reason, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query('SELECT * FROM equipment WHERE id = $1 FOR UPDATE', [id]);
        if (curRows.length === 0) throw new NotFoundError('Equipment unit not found', 'EQUIPMENT_NOT_FOUND');
        const cur = curRows[0];

        if (cur.status !== 'RETIRED') {
          throw new ConflictError(
            `Only RETIRED equipment can be restored (current status: ${cur.status}).`,
            'INVALID_STATUS_TRANSITION'
          );
        }

        const beforeSnap = buildAuditSnapshot(cur);
        // Preserve is_active separately; restore changes operational status only.
        const { rows: updatedRows } = await client.query(
          `UPDATE equipment
              SET status = 'IN_SERVICE',
                  updated_by = $2
            WHERE id = $1
            RETURNING *`,
          [id, actorUserId]
        );
        const diff = diffAuditSnapshots(beforeSnap, buildAuditSnapshot(updatedRows[0]));

        await recordMasterDataAudit(client, {
          entityType: 'EQUIPMENT',
          entityId: id,
          action: 'EQUIPMENT_RESTORED',
          actorUserId,
          reason,
          changes: { before: diff.before, after: diff.after },
        });

        return this.getByIdWithClient(client, id);
      }, db);
    },

    async setActive(id, isActive, reason, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query('SELECT * FROM equipment WHERE id = $1 FOR UPDATE', [id]);
        if (curRows.length === 0) throw new NotFoundError('Equipment unit not found', 'EQUIPMENT_NOT_FOUND');
        const cur = curRows[0];

        // No-op guard: skip redundant update and misleading audit entry
        if (Boolean(cur.is_active) === Boolean(isActive)) {
          return this.getByIdWithClient(client, id);
        }

        if (!isActive) {
          const blocking = await findBlockingAssignments(client, id);
          if (blocking.length > 0) {
            throw new ConflictError(
              `Cannot deactivate ${cur.asset_code} while it has ${blocking.length} active assignment(s). Reschedule or reassign them first.`,
              'EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS',
              { assignments: blocking }
            );
          }
        }

        const beforeSnap = buildAuditSnapshot(cur);
        // Explicitly do NOT change operational status (e.g., RETIRED remains RETIRED).
        const { rows: updatedRows } = await client.query(
          `UPDATE equipment
              SET is_active = $2,
                  deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
                  updated_by = $3
            WHERE id = $1
            RETURNING *`,
          [id, isActive, actorUserId]
        );
        const diff = diffAuditSnapshots(beforeSnap, buildAuditSnapshot(updatedRows[0]));

        await recordMasterDataAudit(client, {
          entityType: 'EQUIPMENT',
          entityId: id,
          action: isActive ? 'EQUIPMENT_REACTIVATED' : 'EQUIPMENT_DEACTIVATED',
          actorUserId,
          reason: reason ?? null,
          changes: { before: diff.before, after: diff.after },
        });
        return this.getByIdWithClient(client, id);
      }, db);
    },
  };
}
