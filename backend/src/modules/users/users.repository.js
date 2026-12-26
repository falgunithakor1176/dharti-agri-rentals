import { normalizePhone } from '../../utils/phone.js';

const INTERNAL_ROLE_CODES = ['OWNER', 'MANAGER', 'STAFF', 'OPERATOR', 'MECHANIC'];

/**
 * Escapes PostgreSQL LIKE/ILIKE wildcard characters so user input like "%" or "_"
 * is matched literally rather than expanding into a match-all pattern.
 */
export function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

/**
 * Classifies a raw search query so SQL can target the optimal index:
 * - "42" or "#42" -> exact primary key B-tree lookup (`u.id = $idx`)
 * - full valid phone (10 digits / E.164) -> exact unique B-tree lookup (`u.phone = $idx`)
 * - anything else -> case-insensitive substring match (`ILIKE`) backed by pg_trgm GIN indexes
 */
export function classifyUserSearch(rawSearch) {
  const trimmed = (rawSearch || '').trim();
  if (!trimmed) {
    return { kind: 'none' };
  }

  // Explicit "#123" ID syntax or very short pure digits (1..3 digits) -> exact PK lookup
  if (/^#\d+$/.test(trimmed) || /^\d{1,3}$/.test(trimmed)) {
    const idDigits = trimmed.replace('#', '');
    return { kind: 'id', id: idDigits };
  }

  // Full phone number (10+ digits, optional +, spaces, hyphens) -> exact unique B-tree lookup
  if (/^\+?[\d\s\-()]{10,20}$/.test(trimmed)) {
    try {
      const normalizedPhone = normalizePhone(trimmed);
      return { kind: 'phone_exact', phone: normalizedPhone };
    } catch {
      // Fall through to substring search
    }
  }

  // 4..9 pure digits (e.g., "930000" or "9200000"): match partial phone OR exact numeric ID
  if (/^\d{4,9}$/.test(trimmed)) {
    return { kind: 'phone_partial', id: trimmed, pattern: `%${escapeLikePattern(trimmed)}%` };
  }

  // Partial phone digits (e.g., "+919200" or "92000-0") -> phone substring
  if (/^\+?[\d\s\-()]+$/.test(trimmed)) {
    const compact = trimmed.replace(/[\s\-()]/g, '');
    return { kind: 'phone_partial', pattern: `%${escapeLikePattern(compact)}%` };
  }

  return { kind: 'text', pattern: `%${escapeLikePattern(trimmed)}%` };
}

export async function listUsers(
  db,
  { tab = 'internal', search = '', role = '', status = 'all', page = 1, limit = 10 } = {}
) {
  const conditions = [];
  const params = [];

  if (tab === 'internal') {
    params.push(INTERNAL_ROLE_CODES);
    conditions.push(`EXISTS (
      SELECT 1 FROM user_roles ur_t
      JOIN roles r_t ON r_t.id = ur_t.role_id
      WHERE ur_t.user_id = u.id AND r_t.code = ANY($${params.length}::varchar[])
    )`);
  } else if (tab === 'farmers') {
    params.push(INTERNAL_ROLE_CODES);
    conditions.push(`EXISTS (
      SELECT 1 FROM user_roles ur_f
      JOIN roles r_f ON r_f.id = ur_f.role_id
      WHERE ur_f.user_id = u.id AND r_f.code = 'FARMER'
    ) AND NOT EXISTS (
      SELECT 1 FROM user_roles ur_i
      JOIN roles r_i ON r_i.id = ur_i.role_id
      WHERE ur_i.user_id = u.id AND r_i.code = ANY($${params.length}::varchar[])
    )`);
  }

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
    params.push(classified.pattern);
    const idx = params.length;
    conditions.push(
      `(u.full_name ILIKE $${idx} ESCAPE '\\' OR COALESCE(u.village_name, '') ILIKE $${idx} ESCAPE '\\' OR COALESCE(u.email, '') ILIKE $${idx} ESCAPE '\\')`
    );
  }

  if (role) {
    params.push(role);
    conditions.push(`EXISTS (
      SELECT 1 FROM user_roles ur_r
      JOIN roles r_r ON r_r.id = ur_r.role_id
      WHERE ur_r.user_id = u.id AND r_r.code = $${params.length}
    )`);
  }

  if (status === 'active') {
    conditions.push('u.is_active = true');
  } else if (status === 'deactivated') {
    conditions.push('u.is_active = false');
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countParams = [...params];

  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM users u ${whereSql}`,
    countParams
  );
  const total = countRows[0].total;

  const offset = (page - 1) * limit;
  params.push(limit, offset);

  const { rows } = await db.query(
    `SELECT u.id, u.full_name, u.phone, u.email, u.preferred_language,
            u.is_active, u.deactivated_at, u.last_login_at, u.created_at,
            u.must_change_password, u.verification_status, u.verified_at, u.village_name,
            COALESCE(
              ARRAY_AGG(r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL),
              ARRAY[]::VARCHAR[]
            ) AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
      ${whereSql}
      GROUP BY u.id
      ORDER BY u.id ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return { rows, total };
}

export async function getUserCounts(db) {
  const { rows: summaryRows } = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE has_internal)::int AS internal_total,
       COUNT(*) FILTER (WHERE has_internal AND is_active)::int AS internal_active,
       COUNT(*) FILTER (WHERE has_internal AND NOT is_active)::int AS internal_deactivated,
       COUNT(*) FILTER (WHERE has_farmer AND NOT has_internal)::int AS farmers_total,
       COUNT(*) FILTER (WHERE has_farmer AND NOT has_internal AND is_active)::int AS farmers_active,
       COUNT(*) FILTER (WHERE has_farmer AND NOT has_internal AND NOT is_active)::int AS farmers_deactivated
     FROM (
       SELECT u.id, u.is_active,
         BOOL_OR(r.code = ANY($1::varchar[])) AS has_internal,
         BOOL_OR(r.code = 'FARMER') AS has_farmer
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       GROUP BY u.id
     ) t`,
    [INTERNAL_ROLE_CODES]
  );

  const { rows: roleCountRows } = await db.query(
    `SELECT r.code, COUNT(DISTINCT ur.user_id)::int AS count
       FROM roles r
       LEFT JOIN user_roles ur ON ur.role_id = r.id
      GROUP BY r.code`
  );

  const byRole = {};
  for (const row of roleCountRows) {
    byRole[row.code] = row.count;
  }

  const s = summaryRows[0];
  return {
    internal: {
      total: s.internal_total,
      active: s.internal_active,
      deactivated: s.internal_deactivated,
      byRole: {
        OWNER: byRole.OWNER || 0,
        MANAGER: byRole.MANAGER || 0,
        STAFF: byRole.STAFF || 0,
        OPERATOR: byRole.OPERATOR || 0,
        MECHANIC: byRole.MECHANIC || 0,
      },
    },
    farmers: {
      total: s.farmers_total,
      active: s.farmers_active,
      deactivated: s.farmers_deactivated,
    },
  };
}

export async function listRoles(db) {
  const { rows } = await db.query(
    `SELECT id, code, name, description, is_system
       FROM roles
      ORDER BY id ASC`
  );
  return rows;
}

export async function findRolesByCodes(db, roleCodes) {
  const { rows } = await db.query(
    `SELECT id, code FROM roles WHERE code = ANY($1::varchar[])`,
    [roleCodes]
  );
  return rows;
}

export async function findUserByIdForUpdate(db, userId) {
  // Lock the user row first (PostgreSQL forbids FOR UPDATE combined with GROUP BY/aggregates).
  const { rows: userRows } = await db.query(
    `SELECT u.id, u.full_name, u.phone, u.email, u.preferred_language,
            u.is_active, u.deactivated_at, u.token_version,
            u.must_change_password, u.verification_status, u.verified_at, u.village_name
       FROM users u
      WHERE u.id = $1
      FOR UPDATE`,
    [userId]
  );
  if (userRows.length === 0) {
    return null;
  }

  const { rows: roleRows } = await db.query(
    `SELECT r.code
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = $1
      ORDER BY r.code`,
    [userId]
  );

  return {
    ...userRows[0],
    roles: roleRows.map((r) => r.code),
  };
}

export async function countOtherActiveOwners(db, excludeUserId) {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS count
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
      WHERE r.code = 'OWNER'
        AND u.is_active = true
        AND u.verification_status = 'ACTIVE'
        AND u.id <> $1`,
    [excludeUserId]
  );
  return rows[0].count;
}

export async function insertUser(
  db,
  { fullName, phone, email, passwordHash, preferredLanguage, mustChangePassword = true }
) {
  const { rows } = await db.query(
    `INSERT INTO users
       (full_name, phone, email, password_hash, preferred_language,
        must_change_password, verification_status, password_changed_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', now())
     RETURNING id, full_name, phone, email, preferred_language, is_active,
               must_change_password, verification_status, verified_at, village_name, created_at`,
    [fullName, phone, email, passwordHash, preferredLanguage, mustChangePassword]
  );
  return rows[0];
}

export async function replaceUserRoles(db, { userId, roleIds, assignedBy }) {
  await db.query(`DELETE FROM user_roles WHERE user_id = $1`, [userId]);
  for (const roleId of roleIds) {
    await db.query(
      `INSERT INTO user_roles (user_id, role_id, assigned_by)
       VALUES ($1, $2, $3)`,
      [userId, roleId, assignedBy]
    );
  }
}

export async function deactivateUserRow(db, userId) {
  const { rows } = await db.query(
    `UPDATE users
        SET is_active = false,
            verification_status = 'DEACTIVATED',
            deactivated_at = now(),
            token_version = token_version + 1
      WHERE id = $1
      RETURNING id, full_name, phone, email, preferred_language, is_active,
                deactivated_at, must_change_password, verification_status, verified_at, village_name`,
    [userId]
  );
  return rows[0];
}

export async function reactivateUserRow(db, userId) {
  const { rows } = await db.query(
    `UPDATE users
        SET is_active = true,
            verification_status = 'ACTIVE',
            deactivated_at = NULL,
            failed_login_attempts = 0,
            locked_until = NULL
      WHERE id = $1
      RETURNING id, full_name, phone, email, preferred_language, is_active,
                deactivated_at, must_change_password, verification_status, verified_at, village_name`,
    [userId]
  );
  return rows[0];
}

export async function verifyPendingFarmerRow(db, { userId, verifiedBy }) {
  const { rows } = await db.query(
    `UPDATE users
        SET verification_status = 'ACTIVE',
            verified_by = $2,
            verified_at = now()
      WHERE id = $1
      RETURNING id, full_name, phone, email, preferred_language, is_active,
                must_change_password, verification_status, verified_at, village_name`,
    [userId, verifiedBy]
  );
  return rows[0];
}

export async function resetUserPasswordRow(db, { userId, passwordHash }) {
  const { rows } = await db.query(
    `UPDATE users
        SET password_hash = $2,
            must_change_password = true,
            password_changed_at = now(),
            token_version = token_version + 1,
            failed_login_attempts = 0,
            locked_until = NULL
      WHERE id = $1
      RETURNING id, full_name, phone, email, preferred_language, is_active,
                must_change_password, verification_status, verified_at, village_name`,
    [userId, passwordHash]
  );
  return rows[0];
}

export async function bumpUserTokenVersion(db, userId) {
  const { rows } = await db.query(
    `UPDATE users
        SET token_version = token_version + 1
      WHERE id = $1
      RETURNING token_version`,
    [userId]
  );
  return rows[0].token_version;
}
