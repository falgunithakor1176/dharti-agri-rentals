import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { classifyUserSearch, escapeLikePattern } from '../users/users.repository.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

async function lockOperatorRoleUserForUpdate(client, userId) {
  // FOR NO KEY UPDATE serializes user lifecycle/linking mutations (incl. deactivation)
  // while staying compatible with FK FOR KEY SHARE locks from jobs/audit inserts.
  const { rows: userRows } = await client.query(
    `SELECT id, full_name, phone, is_active, verification_status
       FROM users
      WHERE id = $1
      FOR NO KEY UPDATE`,
    [userId]
  );
  if (userRows.length === 0) return null;

  const { rows: roleRows } = await client.query(
    `SELECT r.code
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = $1`,
    [userId]
  );
  return { ...userRows[0], roles: roleRows.map((r) => r.code) };
}

export function createOperatorsService({ db }) {
  async function attachDetails(client, opRows) {
    if (opRows.length === 0) return [];
    const ids = opRows.map((o) => o.id);

    // Sequential queries avoid pg@9 deprecation when client is a single transaction connection
    const { rows: skills } = await client.query(
      `SELECT os.operator_id, c.id AS category_id, c.code, c.name
         FROM operator_skills os
         JOIN equipment_categories c ON c.id = os.category_id
        WHERE os.operator_id = ANY($1::bigint[])
        ORDER BY c.id`,
      [ids]
    );
    const { rows: wages } = await client.query(
      `SELECT DISTINCT ON (operator_id, basis)
              id, operator_id, basis, rate, effective_from, is_demo
         FROM operator_wage_rates
        WHERE operator_id = ANY($1::bigint[])
          AND effective_from <= CURRENT_DATE
          AND (effective_to IS NULL OR effective_to > CURRENT_DATE)
        ORDER BY operator_id, basis, effective_from DESC`,
      [ids]
    );
    const { rows: unavail } = await client.query(
      `SELECT id, operator_id, start_at, end_at, kind, reason, status
         FROM operator_unavailability
        WHERE operator_id = ANY($1::bigint[])
          AND status = 'ACTIVE'
          AND end_at >= now()
        ORDER BY start_at ASC`,
      [ids]
    );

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

    const userIds = opRows.map((o) => o.user_id).filter(Boolean);
    const linkedUsersMap = new Map();
    if (userIds.length > 0) {
      const { rows: linkedUsers } = await client.query(
        `SELECT id, full_name, phone, is_active, verification_status
           FROM users
          WHERE id = ANY($1::bigint[])`,
        [userIds]
      );
      for (const u of linkedUsers) {
        linkedUsersMap.set(String(u.id), {
          id: String(u.id),
          fullName: u.full_name,
          phone: u.phone,
          isActive: Boolean(u.is_active),
          verificationStatus: u.verification_status,
        });
      }
    }

    return opRows.map((o) => ({
      id: String(o.id),
      userId: o.user_id ? String(o.user_id) : null,
      hasLogin: Boolean(o.user_id),
      linkedUser: o.user_id ? linkedUsersMap.get(String(o.user_id)) || null : null,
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

    async listUnlinkedOperatorUsers({ search = '', page = 1, limit = 10 } = {}) {
      const conditions = [
        `u.is_active = true`,
        `u.verification_status = 'ACTIVE'`,
        `o.id IS NULL`,
        `EXISTS (
          SELECT 1 FROM user_roles ur
          JOIN roles r ON r.id = ur.role_id
          WHERE ur.user_id = u.id AND r.code = 'OPERATOR'
        )`,
      ];
      const params = [];

      const classified = classifyUserSearch(search);
      if (classified.kind === 'id') {
        params.push(classified.id);
        conditions.push(`u.id = $${params.length}::bigint`);
      } else if (classified.kind === 'phone_exact') {
        params.push(classified.phone);
        conditions.push(`u.phone = $${params.length}`);
      } else if (classified.kind === 'phone_partial') {
        if (classified.id) {
          params.push(classified.id, classified.pattern);
          conditions.push(`(u.id = $${params.length - 1}::bigint OR u.phone ILIKE $${params.length} ESCAPE '\\')`);
        } else {
          params.push(classified.pattern);
          conditions.push(`u.phone ILIKE $${params.length} ESCAPE '\\'`);
        }
      } else if (classified.kind === 'text') {
        params.push(`%${escapeLikePattern(search)}%`);
        conditions.push(`u.full_name ILIKE $${params.length} ESCAPE '\\'`);
      }

      const whereSql = `WHERE ${conditions.join(' AND ')}`;
      const { rows: countRows } = await db.query(
        `SELECT COUNT(*)::int AS total
           FROM users u
           LEFT JOIN operators o ON o.user_id = u.id
           ${whereSql}`,
        params
      );
      const offset = (page - 1) * limit;
      const dataParams = [...params, limit, offset];
      const { rows } = await db.query(
        `SELECT u.id, u.full_name, u.phone, u.created_at
           FROM users u
           LEFT JOIN operators o ON o.user_id = u.id
           ${whereSql}
          ORDER BY u.created_at DESC, u.id DESC
          LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
        dataParams
      );

      return {
        users: rows.map((u) => ({
          id: String(u.id),
          fullName: u.full_name,
          phone: u.phone,
          createdAt: u.created_at,
        })),
        pagination: {
          page,
          limit,
          total: countRows[0].total,
          totalPages: Math.max(1, Math.ceil(countRows[0].total / limit)),
        },
      };
    },

    async createOperatorFromUser(data, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          // Strict lock order: users -> operators
          const user = await lockOperatorRoleUserForUpdate(client, data.userId);
          if (!user) throw new NotFoundError('User account not found', 'USER_NOT_FOUND');
          if (!user.is_active || user.verification_status !== 'ACTIVE') {
            throw new ConflictError('User account is not active.', 'ENTITY_DEACTIVATED');
          }
          if (!user.roles.includes('OPERATOR')) {
            throw new BadRequestError(
              'Only OPERATOR login accounts can be linked to an operator profile.',
              undefined,
              'NOT_AN_OPERATOR_USER'
            );
          }

          const { rows: alreadyLinked } = await client.query(
            'SELECT id FROM operators WHERE user_id = $1',
            [user.id]
          );
          if (alreadyLinked.length > 0) {
            throw new ConflictError(
              'This login account is already linked to another operator profile.',
              'USER_ALREADY_LINKED'
            );
          }

          const fullName = data.fullName || user.full_name;
          const { rows } = await client.query(
            `INSERT INTO operators (user_id, full_name, phone, license_no, employment_status, notes, created_by, updated_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
             RETURNING *`,
            [
              user.id,
              fullName,
              user.phone,
              data.licenseNo ?? null,
              data.employmentStatus ?? 'ACTIVE',
              data.notes ?? null,
              actorUserId,
            ]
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
            action: 'OPERATOR_CREATED_FROM_USER',
            actorUserId,
            changes: { after: { userId: String(user.id), fullName, phone: user.phone } },
          });

          const [dto] = await attachDetails(client, rows);
          return dto;
        }, db);
      } catch (err) {
        if (err?.code === '23505') {
          if (err?.constraint === 'uq_operators_user_id') {
            throw new ConflictError(
              'This login account is already linked to another operator profile.',
              'USER_ALREADY_LINKED'
            );
          }
          if (err?.constraint === 'uq_operators_phone') {
            throw new ConflictError(
              'An operator profile with this phone number already exists. Connect the existing profile instead.',
              'DUPLICATE_OPERATOR'
            );
          }
        }
        throw err;
      }
    },

    async linkUser(operatorId, { userId, reason }, actorUserId) {
      try {
        return await withTransaction(async (client) => {
          // Strict lock order: users FIRST -> operators SECOND (matches jobs & auth conventions)
          const user = await lockOperatorRoleUserForUpdate(client, userId);
          if (!user) throw new NotFoundError('User account not found', 'USER_NOT_FOUND');
          if (!user.is_active || user.verification_status !== 'ACTIVE') {
            throw new ConflictError('User account is not active.', 'ENTITY_DEACTIVATED');
          }
          if (!user.roles.includes('OPERATOR')) {
            throw new BadRequestError(
              'Only OPERATOR login accounts can be linked to an operator profile.',
              undefined,
              'NOT_AN_OPERATOR_USER'
            );
          }

          const { rows: opRows } = await client.query(
            'SELECT * FROM operators WHERE id = $1 FOR UPDATE',
            [operatorId]
          );
          if (opRows.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');
          const op = opRows[0];
          if (!op.is_active) {
            throw new ConflictError(
              'Cannot link a login account to a deactivated operator profile.',
              'ENTITY_DEACTIVATED'
            );
          }
          if (op.user_id !== null) {
            throw new ConflictError(
              'This operator profile is already linked to a login account.',
              'OPERATOR_ALREADY_LINKED'
            );
          }

          const { rows: updated } = await client.query(
            `UPDATE operators SET user_id = $2, updated_by = $3 WHERE id = $1 RETURNING *`,
            [operatorId, user.id, actorUserId]
          );

          // Never overwrite phone or name on either record; log whether phones matched.
          await recordMasterDataAudit(client, {
            entityType: 'OPERATOR',
            entityId: operatorId,
            action: 'OPERATOR_LINKED_USER',
            actorUserId,
            reason: reason ?? null,
            changes: {
              before: { userId: null },
              after: {
                userId: String(user.id),
                phoneMatched: op.phone === user.phone,
              },
            },
          });

          const [dto] = await attachDetails(client, updated);
          return dto;
        }, db);
      } catch (err) {
        if (err?.code === '23505' && err?.constraint === 'uq_operators_user_id') {
          throw new ConflictError(
            'This login account is already linked to another operator profile.',
            'USER_ALREADY_LINKED'
          );
        }
        throw err;
      }
    },

    async unlinkUser(operatorId, reason, actorUserId) {
      return withTransaction(async (client) => {
        // Peek linked user_id first so lock order stays strictly users -> operators
        const { rows: peek } = await client.query(
          'SELECT id, user_id FROM operators WHERE id = $1',
          [operatorId]
        );
        if (peek.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');
        if (peek[0].user_id) {
          // FOR NO KEY UPDATE avoids deadlocking with FK FOR KEY SHARE from concurrent startJob inserts
          await client.query('SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE', [peek[0].user_id]);
        }

        const { rows: opRows } = await client.query(
          'SELECT * FROM operators WHERE id = $1 FOR UPDATE',
          [operatorId]
        );
        if (opRows.length === 0) throw new NotFoundError('Operator not found', 'OPERATOR_NOT_FOUND');
        const op = opRows[0];
        if (op.user_id === null) {
          const [dto] = await attachDetails(client, opRows);
          return dto;
        }

        // Block unlinking while an IN_PROGRESS job is actively assigned to this operator
        const { rows: activeJobs } = await client.query(
          `SELECT j.id AS job_id, b.booking_no
             FROM jobs j
             JOIN bookings b ON b.id = j.booking_id
             JOIN operator_assignments oa ON oa.slot_id = j.slot_id
            WHERE oa.operator_id = $1
              AND oa.status = 'ACTIVE'
              AND j.status = 'IN_PROGRESS'
            ORDER BY j.id ASC`,
          [operatorId]
        );
        if (activeJobs.length > 0) {
          throw new ConflictError(
            `Cannot unlink login while ${op.full_name} has ${activeJobs.length} active IN_PROGRESS job(s). Complete or reassign them first.`,
            'OPERATOR_HAS_ACTIVE_JOB',
            {
              jobs: activeJobs.map((j) => ({
                jobId: String(j.job_id),
                bookingNo: j.booking_no,
              })),
            }
          );
        }

        const previousUserId = op.user_id;
        // Preserves skills, wage rates, leave records, assignments, and historical jobs.
        const { rows: updated } = await client.query(
          `UPDATE operators SET user_id = NULL, updated_by = $2 WHERE id = $1 RETURNING *`,
          [operatorId, actorUserId]
        );

        await recordMasterDataAudit(client, {
          entityType: 'OPERATOR',
          entityId: operatorId,
          action: 'OPERATOR_UNLINKED_USER',
          actorUserId,
          reason,
          changes: {
            before: { userId: String(previousUserId) },
            after: { userId: null },
          },
        });

        const [dto] = await attachDetails(client, updated);
        return dto;
      }, db);
    },

    async getMyOperatorProfile(userId) {
      const { rows } = await db.query(
        `SELECT * FROM operators WHERE user_id = $1 AND is_active = true`,
        [userId]
      );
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
