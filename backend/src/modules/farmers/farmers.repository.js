import { classifyUserSearch, escapeLikePattern } from '../users/users.repository.js';

const SORT_MAP = {
  name_asc: 'lower(f.full_name) ASC, f.id ASC',
  id_asc: 'f.id ASC',
  created_desc: 'f.created_at DESC, f.id DESC',
};

const FIELD_COUNTS_CTE = `
  WITH field_counts AS (
    SELECT farmer_id,
           COUNT(*) FILTER (WHERE is_active)::int AS field_count,
           COUNT(*) FILTER (WHERE is_active AND latitude IS NOT NULL)::int AS mapped_field_count
      FROM fields
     GROUP BY farmer_id
  )
`;

export async function listFarmers(
  db,
  { search = '', villageId = null, status = 'all', linkStatus = 'all', sort = 'name_asc', page = 1, limit = 10 } = {}
) {
  const conditions = [];
  const params = [];

  const classified = classifyUserSearch(search);
  if (classified.kind === 'id') {
    params.push(classified.id);
    conditions.push(`f.id = $${params.length}::bigint`);
  } else if (classified.kind === 'phone_exact') {
    params.push(classified.phone);
    conditions.push(`f.phone = $${params.length}`);
  } else if (classified.kind === 'phone_partial') {
    if (classified.id) {
      params.push(classified.id, classified.pattern);
      conditions.push(`(f.id = $${params.length - 1}::bigint OR f.phone ILIKE $${params.length} ESCAPE '\\')`);
    } else {
      params.push(classified.pattern);
      conditions.push(`f.phone ILIKE $${params.length} ESCAPE '\\'`);
    }
  } else if (classified.kind === 'text') {
    params.push(classified.pattern);
    const idx = params.length;
    conditions.push(`(f.full_name ILIKE $${idx} ESCAPE '\\' OR v.name ILIKE $${idx} ESCAPE '\\')`);
  }

  if (villageId) {
    params.push(villageId);
    conditions.push(`f.village_id = $${params.length}`);
  }
  if (status === 'active') conditions.push('f.is_active = true');
  else if (status === 'deactivated') conditions.push('f.is_active = false');

  if (linkStatus === 'linked') conditions.push('f.user_id IS NOT NULL');
  else if (linkStatus === 'offline') conditions.push('f.user_id IS NULL');

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total
       FROM farmers f
       JOIN villages v ON v.id = f.village_id
       ${whereSql}`,
    params
  );
  const total = countRows[0].total;

  const orderBySql = SORT_MAP[sort] || SORT_MAP.name_asc;
  const offset = (page - 1) * limit;
  const dataParams = [...params, limit, offset];

  const { rows } = await db.query(
    `${FIELD_COUNTS_CTE}
     SELECT f.*,
            v.name AS village_name,
            v.block_name AS village_block_name,
            u.is_active AS linked_user_is_active,
            u.verified_at AS linked_user_verified_at,
            u.phone AS linked_user_phone,
            COALESCE(flc.field_count, 0) AS field_count,
            COALESCE(flc.mapped_field_count, 0) AS mapped_field_count
       FROM farmers f
       JOIN villages v ON v.id = f.village_id
       LEFT JOIN users u ON u.id = f.user_id
       LEFT JOIN field_counts flc ON flc.farmer_id = f.id
       ${whereSql}
      ORDER BY ${orderBySql}
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams
  );

  return { rows, total };
}

export async function getFarmerCounts(db) {
  const { rows } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_active)::int AS active,
      COUNT(*) FILTER (WHERE NOT is_active)::int AS deactivated,
      COUNT(*) FILTER (WHERE user_id IS NOT NULL)::int AS linked,
      COUNT(*) FILTER (WHERE user_id IS NULL)::int AS offline
    FROM farmers
  `);
  return rows[0];
}

export async function findFarmerById(db, id) {
  const { rows } = await db.query(
    `${FIELD_COUNTS_CTE}
     SELECT f.*,
            v.name AS village_name,
            v.block_name AS village_block_name,
            u.full_name AS linked_user_full_name,
            u.phone AS linked_user_phone,
            u.is_active AS linked_user_is_active,
            u.verified_at AS linked_user_verified_at,
            COALESCE(flc.field_count, 0) AS field_count,
            COALESCE(flc.mapped_field_count, 0) AS mapped_field_count
       FROM farmers f
       JOIN villages v ON v.id = f.village_id
       LEFT JOIN users u ON u.id = f.user_id
       LEFT JOIN field_counts flc ON flc.farmer_id = f.id
      WHERE f.id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function findFarmerByUserId(db, userId) {
  const { rows } = await db.query(
    `${FIELD_COUNTS_CTE}
     SELECT f.*,
            v.name AS village_name,
            v.block_name AS village_block_name,
            u.full_name AS linked_user_full_name,
            u.phone AS linked_user_phone,
            u.is_active AS linked_user_is_active,
            u.verified_at AS linked_user_verified_at,
            COALESCE(flc.field_count, 0) AS field_count,
            COALESCE(flc.mapped_field_count, 0) AS mapped_field_count
       FROM farmers f
       JOIN villages v ON v.id = f.village_id
       LEFT JOIN users u ON u.id = f.user_id
       LEFT JOIN field_counts flc ON flc.farmer_id = f.id
      WHERE f.user_id = $1`,
    [userId]
  );
  return rows[0] || null;
}

export async function findFarmerByIdForUpdate(db, id) {
  const { rows } = await db.query('SELECT * FROM farmers WHERE id = $1 FOR UPDATE', [id]);
  return rows[0] || null;
}

export async function findFarmerByIdForShare(db, id) {
  const { rows } = await db.query('SELECT * FROM farmers WHERE id = $1 FOR SHARE', [id]);
  return rows[0] || null;
}

export async function findPotentialDuplicates(db, { phone, fullName, villageId, excludeFarmerId = null }) {
  const params = [phone, villageId, fullName];
  let excludeSql = '';
  if (excludeFarmerId) {
    params.push(excludeFarmerId);
    excludeSql = `AND f.id <> $${params.length}`;
  }

  const { rows } = await db.query(
    `SELECT f.id, f.full_name, f.phone, f.village_id, v.name AS village_name,
            f.is_active, f.phone_owner_note,
            (f.phone = $1) AS phone_match,
            (f.village_id = $2 AND similarity(lower(f.full_name), lower($3)) >= 0.55) AS name_village_match,
            similarity(lower(f.full_name), lower($3)) AS name_sim
       FROM farmers f
       JOIN villages v ON v.id = f.village_id
      WHERE (
              f.phone = $1
              OR (f.village_id = $2 AND similarity(lower(f.full_name), lower($3)) >= 0.55)
            )
            ${excludeSql}
      ORDER BY phone_match DESC, name_sim DESC, f.id ASC
      LIMIT 10`,
    params
  );

  return rows.map((r) => ({
    id: String(r.id),
    fullName: r.full_name,
    phone: r.phone,
    villageId: String(r.village_id),
    villageName: r.village_name,
    isActive: r.is_active,
    phoneOwnerNote: r.phone_owner_note,
    matchReasons: [
      ...(r.phone_match ? ['PHONE'] : []),
      ...(r.name_village_match ? ['NAME_VILLAGE'] : []),
    ],
  }));
}

export async function listUnlinkedFarmerUsers(db, { search = '', page = 1, limit = 10 } = {}) {
  const params = [];
  const conditions = [
    `u.is_active = true`,
    `u.verification_status = 'ACTIVE'`,
    `f.id IS NULL`,
    `EXISTS (
      SELECT 1 FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = u.id AND r.code = 'FARMER'
    )`,
  ];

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
    const idx = params.length;
    conditions.push(`(u.full_name ILIKE $${idx} ESCAPE '\\' OR COALESCE(u.village_name, '') ILIKE $${idx} ESCAPE '\\')`);
  }

  const whereSql = `WHERE ${conditions.join(' AND ')}`;
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total
       FROM users u
       LEFT JOIN farmers f ON f.user_id = u.id
       ${whereSql}`,
    params
  );

  const offset = (page - 1) * limit;
  const dataParams = [...params, limit, offset];
  const { rows } = await db.query(
    `SELECT u.id, u.full_name, u.phone, u.village_name, u.preferred_language, u.created_at
       FROM users u
       LEFT JOIN farmers f ON f.user_id = u.id
       ${whereSql}
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams
  );

  return { rows, total: countRows[0].total };
}

export async function lockFarmerRoleUserForUpdate(db, userId) {
  const { rows: userRows } = await db.query(
    `SELECT id, full_name, phone, preferred_language, is_active, verification_status, verified_at
       FROM users
      WHERE id = $1
      FOR UPDATE`,
    [userId]
  );
  if (userRows.length === 0) return null;

  const { rows: roleRows } = await db.query(
    `SELECT r.code
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = $1`,
    [userId]
  );
  return { ...userRows[0], roles: roleRows.map((r) => r.code) };
}

export async function insertFarmer(db, data, actorUserId) {
  const { rows } = await db.query(
    `INSERT INTO farmers
       (user_id, village_id, full_name, phone, phone_owner_note,
        preferred_language, notes, duplicate_acknowledged, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
     RETURNING *`,
    [
      data.userId ?? null,
      data.villageId,
      data.fullName,
      data.phone,
      data.phoneOwnerNote ?? null,
      data.preferredLanguage ?? 'hi',
      data.notes ?? null,
      Boolean(data.duplicateAcknowledged),
      actorUserId,
    ]
  );
  return rows[0];
}

export async function updateFarmerRow(db, id, data, actorUserId) {
  const { rows } = await db.query(
    `UPDATE farmers
        SET village_id = $2,
            full_name = $3,
            phone = $4,
            phone_owner_note = $5,
            preferred_language = $6,
            notes = $7,
            duplicate_acknowledged = $8,
            updated_by = $9
      WHERE id = $1
      RETURNING *`,
    [
      id,
      data.villageId,
      data.fullName,
      data.phone,
      data.phoneOwnerNote,
      data.preferredLanguage,
      data.notes,
      Boolean(data.duplicateAcknowledged),
      actorUserId,
    ]
  );
  return rows[0];
}

export async function setFarmerUserLink(db, farmerId, userId, actorUserId) {
  const { rows } = await db.query(
    `UPDATE farmers SET user_id = $2, updated_by = $3 WHERE id = $1 RETURNING *`,
    [farmerId, userId, actorUserId]
  );
  return rows[0];
}

export async function markUserIdentityVerified(db, userId, actorUserId) {
  await db.query(
    `UPDATE users
        SET verified_by = COALESCE(verified_by, $2),
            verified_at = COALESCE(verified_at, now())
      WHERE id = $1`,
    [userId, actorUserId]
  );
}

export async function setFarmerActive(db, id, isActive, actorUserId) {
  const { rows } = await db.query(
    `UPDATE farmers
        SET is_active = $2,
            deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
            updated_by = $3
      WHERE id = $1
      RETURNING *`,
    [id, isActive, actorUserId]
  );
  return rows[0];
}
