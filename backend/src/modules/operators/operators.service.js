import { withTransaction } from '../../db/pool.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { escapeLikePattern } from '../users/users.repository.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

export function createOperatorsService({ db }) {
  async function attachDetails(client, opRows) {
    if (opRows.length === 0) return [];
    const ids = opRows.map((o) => o.id);

    const [{ rows: skills }, { rows: wages }, { rows: unavail }] = await Promise.all([
      client.query(
        `SELECT os.operator_id, c.id AS category_id, c.code, c.name
           FROM operator_skills os
           JOIN equipment_categories c ON c.id = os.category_id
          WHERE os.operator_id = ANY($1::bigint[])
          ORDER BY c.id`,
        [ids]
      ),
      client.query(
        `SELECT DISTINCT ON (operator_id, basis)
                id, operator_id, basis, rate, effective_from, is_demo
           FROM operator_wage_rates
          WHERE operator_id = ANY($1::bigint[])
            AND effective_from <= CURRENT_DATE
            AND (effective_to IS NULL OR effective_to > CURRENT_DATE)
          ORDER BY operator_id, basis, effective_from DESC`,
        [ids]
      ),
      client.query(
        `SELECT id, operator_id, start_at, end_at, kind, reason, status
           FROM operator_unavailability
          WHERE operator_id = ANY($1::bigint[])
            AND status = 'ACTIVE'
            AND end_at >= now()
          ORDER BY start_at ASC`,
        [ids]
      ),
    ]);

    const skillMap = new Map();
    for (const s of skills) {
      const k = String(s.operator_id);
      if (!skillMap.has(k)) skillMap.set(k, []);
      skillMap.get(k).push({ categoryId: String(s.category_id), code: s.code, name: s.name });
    }
    const wageMap = new Map();
    for (const w of wages) {
      const k = String(w.operator_id);
      if (!wageMap.has(k)) wageMap.set(k, []);
      wageMap.get(k).push({ id: String(w.id), basis: w.basis, rate: w.rate, effectiveFrom: w.effective_from, isDemo: Boolean(w.is_demo) });
    }
    const unavailMap = new Map();
    for (const u of unavail) {
      const k = String(u.operator_id);
      if (!unavailMap.has(k)) unavailMap.set(k, []);
      unavailMap.get(k).push({ id: String(u.id), startAt: u.start_at, endAt: u.end_at, kind: u.kind, reason: u.reason, status: u.status });
    }

    return opRows.map((o) => ({
      id: String(o.id),
      userId: o.user_id ? String(o.user_id) : null,
      fullName: o.full_name,
      phone: o.phone,
      licenseNo: o.license_no,
      employmentStatus: o.employment_status,
      notes: o.notes,
      isActive: o.is_active,
      skills: skillMap.get(String(o.id)) || [],
      currentWages: wageMap.get(String(o.id)) || [],
      upcomingUnavailability: unavailMap.get(String(o.id)) || [],
    }));
  }

  return {
    async listOperators({ search = '', status = 'all', categoryId = null } = {}) {
      const conditions = [];
      const params = [];

      if (search) {
        params.push(`%${escapeLikePattern(search)}%`);
        const idx = params.length;
        conditions.push(`(o.full_name ILIKE $${idx} ESCAPE '\\' OR o.phone ILIKE $${idx} ESCAPE '\\')`);
      }
      if (status && status !== 'all') {
        params.push(status);
        conditions.push(`o.employment_status = $${params.length}`);
      }
      if (categoryId) {
        params.push(categoryId);
        conditions.push(
          `EXISTS (SELECT 1 FROM operator_skills os WHERE os.operator_id = o.id AND os.category_id = $${params.length})`
        );
      }

      const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await db.query(
        `SELECT o.* FROM operators o ${whereSql} ORDER BY lower(o.full_name) ASC, o.id ASC`,
        params
      );
      return attachDetails(db, rows);
    },

    async getMyOperatorProfile(userId) {
      const { rows } = await db.query('SELECT * FROM operators WHERE user_id = $1', [userId]);
      if (rows.length === 0) return null;
      const [dto] = await attachDetails(db, rows);
      return dto;
    },

    async getById(id) {
      const { rows } = await db.query('SELECT * FROM operators WHERE id = $1', [id]);
      if (rows.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');
      const [dto] = await attachDetails(db, rows);
      return dto;
    },

    async createOperator(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows } = await client.query(
            `INSERT INTO operators (full_name, phone, license_no, employment_status, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $6)
             RETURNING *`,
            [data.fullName, data.phone, data.licenseNo ?? null, data.employmentStatus, data.notes ?? null, actorUserId]
          );
          const opId = rows[0].id;
          for (const catId of data.skillCategoryIds || []) {
            await client.query(
              `INSERT INTO operator_skills (operator_id, category_id, certified_at)
               VALUES ($1, $2, CURRENT_DATE) ON CONFLICT DO NOTHING`,
              [opId, catId]
            );
          }
          await recordMasterDataAudit(client, {
            entityType: 'OPERATOR',
            entityId: opId,
            action: 'OPERATOR_CREATED',
            actorUserId,
            changes: { after: { fullName: data.fullName, phone: data.phone } },
          });
          const [dto] = await attachDetails(client, rows);
          return dto;
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('An operator with this phone number already exists.', 'DUPLICATE_OPERATOR');
        }
        throw err;
      }
    },

    async updateOperator(id, patch, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows: curRows } = await client.query('SELECT * FROM operators WHERE id = $1 FOR UPDATE', [id]);
          if (curRows.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');
          const cur = curRows[0];

          const { rows } = await client.query(
            `UPDATE operators
                SET full_name = $2, phone = $3, license_no = $4, employment_status = $5, notes = $6, updated_by = $7
              WHERE id = $1
              RETURNING *`,
            [
              id,
              patch.fullName ?? cur.full_name,
              patch.phone ?? cur.phone,
              patch.licenseNo !== undefined ? patch.licenseNo : cur.license_no,
              patch.employmentStatus ?? cur.employment_status,
              patch.notes !== undefined ? patch.notes : cur.notes,
              actorUserId,
            ]
          );

          if (Array.isArray(patch.skillCategoryIds)) {
            await client.query('DELETE FROM operator_skills WHERE operator_id = $1', [id]);
            for (const catId of patch.skillCategoryIds) {
              await client.query(
                `INSERT INTO operator_skills (operator_id, category_id, certified_at)
                 VALUES ($1, $2, CURRENT_DATE) ON CONFLICT DO NOTHING`,
                [id, catId]
              );
            }
          }

          await recordMasterDataAudit(client, {
            entityType: 'OPERATOR',
            entityId: id,
            action: 'OPERATOR_UPDATED',
            actorUserId,
            changes: { after: { employmentStatus: rows[0].employment_status } },
          });

          const [dto] = await attachDetails(client, rows);
          return dto;
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          throw new ConflictError('An operator with this phone number already exists.', 'DUPLICATE_OPERATOR');
        }
        throw err;
      }
    },

    async addWageRate(operatorId, data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows: op } = await client.query('SELECT id FROM operators WHERE id = $1 FOR UPDATE', [operatorId]);
          if (op.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');

          await client.query(
            `UPDATE operator_wage_rates
                SET effective_to = $3::date
              WHERE operator_id = $1 AND basis = $2 AND effective_to IS NULL AND effective_from < $3::date`,
            [operatorId, data.basis, data.effectiveFrom]
          );

          const { rows } = await client.query(
            `INSERT INTO operator_wage_rates (operator_id, basis, rate, effective_from, notes, is_demo, created_by)
             VALUES ($1, $2, $3, $4::date, $5, false, $6)
             RETURNING *`,
            [operatorId, data.basis, data.rate, data.effectiveFrom, data.notes ?? null, actorUserId]
          );
          await recordMasterDataAudit(client, {
            entityType: 'WAGE_RATE',
            entityId: rows[0].id,
            action: 'OPERATOR_WAGE_ADDED',
            actorUserId,
            changes: { after: { operatorId: String(operatorId), basis: data.basis, rate: data.rate } },
          });
          return { id: String(rows[0].id), basis: rows[0].basis, rate: rows[0].rate, effectiveFrom: rows[0].effective_from };
        }, db);
      } catch (err) {
        if (err?.code === '23P01') {
          throw new ConflictError('Wage rate period overlaps an existing rate.', 'WAGE_PERIOD_OVERLAP');
        }
        throw err;
      }
    },

    async addUnavailability(operatorId, data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          const { rows: op } = await client.query('SELECT id FROM operators WHERE id = $1 FOR UPDATE', [operatorId]);
          if (op.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');

          const { rows } = await client.query(
            `INSERT INTO operator_unavailability (operator_id, start_at, end_at, kind, reason, status, created_by)
             VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5, 'ACTIVE', $6)
             RETURNING *`,
            [operatorId, data.startAt, data.endAt, data.kind, data.reason ?? null, actorUserId]
          );
          await recordMasterDataAudit(client, {
            entityType: 'UNAVAILABILITY',
            entityId: rows[0].id,
            action: 'OPERATOR_LEAVE_ADDED',
            actorUserId,
            reason: data.reason ?? null,
          });
          return {
            id: String(rows[0].id),
            startAt: rows[0].start_at,
            endAt: rows[0].end_at,
            kind: rows[0].kind,
            reason: rows[0].reason,
            status: rows[0].status,
          };
        }, db);
      } catch (err) {
        if (err?.code === '23P01') {
          throw new ConflictError('This leave window overlaps an existing active unavailability block.', 'UNAVAILABILITY_OVERLAP');
        }
        throw err;
      }
    },

    async cancelUnavailability(operatorId, unavailId, actorUserId) {
      return withTransaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE operator_unavailability SET status = 'CANCELLED'
            WHERE id = $1 AND operator_id = $2 AND status = 'ACTIVE'
            RETURNING id`,
          [unavailId, operatorId]
        );
        if (rows.length === 0) throw new NotFoundError('Active leave block not found', 'UNAVAILABILITY_NOT_FOUND');
        await recordMasterDataAudit(client, {
          entityType: 'UNAVAILABILITY',
          entityId: unavailId,
          action: 'OPERATOR_LEAVE_CANCELLED',
          actorUserId,
        });
        return { id: String(unavailId), status: 'CANCELLED' };
      }, db);
    },
  };
}
