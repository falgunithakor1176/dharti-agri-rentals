import { withTransaction } from '../../db/pool.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { escapeLikePattern } from '../users/users.repository.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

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
            'SELECT id, tracks_hours FROM equipment_categories WHERE id = $1 AND is_active = true',
            [data.categoryId]
          );
          if (catRows.length === 0) {
            throw new NotFoundError('Equipment category not found', 'CATEGORY_NOT_FOUND');
          }
          const tracksHours = data.tracksHours ?? catRows[0].tracks_hours;
          const { rows } = await client.query(
            `INSERT INTO equipment
               (category_id, asset_code, name, brand_model, status, tracks_hours,
                current_hours, service_interval_hours, purchase_year, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
             RETURNING id`,
            [
              data.categoryId,
              data.assetCode.toUpperCase(),
              data.name,
              data.brandModel ?? null,
              data.status ?? 'IN_SERVICE',
              tracksHours,
              data.currentHours ?? '0.00',
              data.serviceIntervalHours ?? null,
              data.purchaseYear ?? null,
              data.notes ?? null,
              actorUserId,
            ]
          );
          await recordMasterDataAudit(client, {
            entityType: 'EQUIPMENT',
            entityId: rows[0].id,
            action: 'EQUIPMENT_CREATED',
            actorUserId,
            changes: { after: { assetCode: data.assetCode.toUpperCase(), name: data.name, status: data.status } },
          });
          return this.getByIdWithClient(client, rows[0].id);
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

    async update(id, patch, actorUserId) {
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
          const nextHours = patch.currentHours ?? cur.current_hours;
          const nextInterval =
            patch.serviceIntervalHours !== undefined ? patch.serviceIntervalHours : cur.service_interval_hours;
          const nextYear = patch.purchaseYear !== undefined ? patch.purchaseYear : cur.purchase_year;
          const nextNotes = patch.notes !== undefined ? patch.notes : cur.notes;

          await client.query(
            `UPDATE equipment
                SET category_id = $2, asset_code = $3, name = $4, brand_model = $5,
                    status = $6, tracks_hours = $7, current_hours = $8,
                    service_interval_hours = $9, purchase_year = $10, notes = $11, updated_by = $12
              WHERE id = $1`,
            [id, nextCategoryId, nextAssetCode, nextName, nextBrand, nextStatus, nextTracks, nextHours, nextInterval, nextYear, nextNotes, actorUserId]
          );

          await recordMasterDataAudit(client, {
            entityType: 'EQUIPMENT',
            entityId: id,
            action: 'EQUIPMENT_UPDATED',
            actorUserId,
            reason: patch.reason ?? null,
            changes: {
              before: { status: cur.status, currentHours: cur.current_hours, assetCode: cur.asset_code },
              after: { status: nextStatus, currentHours: nextHours, assetCode: nextAssetCode },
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

    async setActive(id, isActive, reason, actorUserId) {
      return withTransaction(async (client) => {
        const { rows: curRows } = await client.query('SELECT * FROM equipment WHERE id = $1 FOR UPDATE', [id]);
        if (curRows.length === 0) throw new NotFoundError('Equipment unit not found', 'EQUIPMENT_NOT_FOUND');
        await client.query(
          `UPDATE equipment
              SET is_active = $2,
                  deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
                  updated_by = $3
            WHERE id = $1`,
          [id, isActive, actorUserId]
        );
        await recordMasterDataAudit(client, {
          entityType: 'EQUIPMENT',
          entityId: id,
          action: isActive ? 'EQUIPMENT_REACTIVATED' : 'EQUIPMENT_DEACTIVATED',
          actorUserId,
          reason: reason ?? null,
        });
        return this.getByIdWithClient(client, id);
      }, db);
    },
  };
}
