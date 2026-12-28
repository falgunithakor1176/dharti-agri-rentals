import { escapeLikePattern } from '../users/users.repository.js';

const SORT_MAP = {
  name_asc: 'lower(v.name) ASC, v.id ASC',
  id_asc: 'v.id ASC',
  farmers_desc: 'farmer_count DESC, lower(v.name) ASC, v.id ASC',
};

// Pre-aggregated independent CTEs prevent cartesian fan-out duplicate counts when joining
// villages -> farmers AND villages -> fields simultaneously.
const COUNTS_CTE = `
  WITH farmer_counts AS (
    SELECT village_id, COUNT(*)::int AS farmer_count
      FROM farmers
     WHERE is_active = true
     GROUP BY village_id
  ),
  field_counts AS (
    SELECT village_id,
           COUNT(*)::int AS active_field_count,
           COUNT(*) FILTER (WHERE latitude IS NOT NULL)::int AS mapped_field_count
      FROM fields
     WHERE is_active = true
     GROUP BY village_id
  )
`;

export async function listVillages(
  db,
  {
    search = '',
    status = 'all',
    factorStatus = 'all',
    gpsStatus = 'all',
    sort = 'name_asc',
    page = 1,
    limit = 10,
  } = {}
) {
  const conditions = [];
  const params = [];

  if (search) {
    params.push(`%${escapeLikePattern(search)}%`);
    const idx = params.length;
    conditions.push(`(v.name ILIKE $${idx} ESCAPE '\\' OR v.block_name ILIKE $${idx} ESCAPE '\\')`);
  }

  if (status === 'active') conditions.push('v.is_active = true');
  else if (status === 'deactivated') conditions.push('v.is_active = false');

  if (factorStatus === 'configured') conditions.push('v.acre_per_bigha IS NOT NULL');
  else if (factorStatus === 'unconfigured') conditions.push('v.acre_per_bigha IS NULL');

  if (gpsStatus === 'mapped') conditions.push('v.latitude IS NOT NULL');
  else if (gpsStatus === 'unmapped') conditions.push('v.latitude IS NULL');

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM villages v ${whereSql}`,
    params
  );
  const total = countRows[0].total;

  const orderBySql = SORT_MAP[sort] || SORT_MAP.name_asc;
  const offset = (page - 1) * limit;
  const dataParams = [...params, limit, offset];

  const { rows } = await db.query(
    `${COUNTS_CTE}
     SELECT v.*,
            COALESCE(fc.farmer_count, 0) AS farmer_count,
            COALESCE(flc.active_field_count, 0) AS active_field_count,
            COALESCE(flc.mapped_field_count, 0) AS mapped_field_count
       FROM villages v
       LEFT JOIN farmer_counts fc ON fc.village_id = v.id
       LEFT JOIN field_counts flc ON flc.village_id = v.id
       ${whereSql}
      ORDER BY ${orderBySql}
      LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams
  );

  return { rows, total };
}

export async function getVillageCounts(db) {
  const { rows } = await db.query(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_active)::int AS active,
      COUNT(*) FILTER (WHERE NOT is_active)::int AS deactivated,
      COUNT(*) FILTER (WHERE acre_per_bigha IS NOT NULL)::int AS configured,
      COUNT(*) FILTER (WHERE acre_per_bigha IS NULL)::int AS unconfigured,
      COUNT(*) FILTER (WHERE latitude IS NOT NULL)::int AS mapped,
      COUNT(*) FILTER (WHERE latitude IS NULL)::int AS unmapped
    FROM villages
  `);
  return rows[0];
}

export async function getVillageMapSummary(db, { status = 'active', configuredOnly = false } = {}) {
  const conditions = [];
  if (status === 'active') conditions.push('v.is_active = true');
  if (configuredOnly) conditions.push('v.acre_per_bigha IS NOT NULL');
  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const { rows } = await db.query(
    `${COUNTS_CTE}
     SELECT v.id, v.name, v.block_name, v.district, v.acre_per_bigha, v.bigha_label,
            v.latitude, v.longitude, v.location_note, v.is_active,
            COALESCE(fc.farmer_count, 0) AS farmer_count,
            COALESCE(flc.active_field_count, 0) AS active_field_count,
            COALESCE(flc.mapped_field_count, 0) AS mapped_field_count
       FROM villages v
       LEFT JOIN farmer_counts fc ON fc.village_id = v.id
       LEFT JOIN field_counts flc ON flc.village_id = v.id
       ${whereSql}
      ORDER BY lower(v.name) ASC, v.id ASC`
  );

  return rows;
}

export async function findVillageById(db, id) {
  const { rows } = await db.query(
    `${COUNTS_CTE}
     SELECT v.*,
            COALESCE(fc.farmer_count, 0) AS farmer_count,
            COALESCE(flc.active_field_count, 0) AS active_field_count,
            COALESCE(flc.mapped_field_count, 0) AS mapped_field_count
       FROM villages v
       LEFT JOIN farmer_counts fc ON fc.village_id = v.id
       LEFT JOIN field_counts flc ON flc.village_id = v.id
      WHERE v.id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function findVillageByIdForUpdate(db, id) {
  const { rows } = await db.query('SELECT * FROM villages WHERE id = $1 FOR UPDATE', [id]);
  return rows[0] || null;
}

export async function findVillageByIdForShare(db, id) {
  const { rows } = await db.query('SELECT * FROM villages WHERE id = $1 FOR SHARE', [id]);
  return rows[0] || null;
}

export async function insertVillage(
  db,
  { name, blockName, district, state, acrePerBigha, bighaLabel, latitude, longitude, locationNote, actorUserId }
) {
  const { rows } = await db.query(
    `INSERT INTO villages
       (name, block_name, district, state, acre_per_bigha, bigha_label,
        latitude, longitude, location_note, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
     RETURNING *`,
    [name, blockName, district, state, acrePerBigha ?? null, bighaLabel ?? null, latitude ?? null, longitude ?? null, locationNote ?? null, actorUserId]
  );
  return rows[0];
}

export async function updateVillageRow(db, id, data, actorUserId) {
  const { rows } = await db.query(
    `UPDATE villages
        SET name = $2,
            block_name = $3,
            district = $4,
            state = $5,
            acre_per_bigha = $6,
            bigha_label = $7,
            latitude = $8,
            longitude = $9,
            location_note = $10,
            updated_by = $11
      WHERE id = $1
      RETURNING *`,
    [
      id,
      data.name,
      data.blockName,
      data.district,
      data.state,
      data.acrePerBigha,
      data.bighaLabel,
      data.latitude,
      data.longitude,
      data.locationNote,
      actorUserId,
    ]
  );
  return rows[0];
}

export async function setVillageActive(db, id, isActive, actorUserId) {
  const { rows } = await db.query(
    `UPDATE villages
        SET is_active = $2,
            deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
            updated_by = $3
      WHERE id = $1
      RETURNING *`,
    [id, isActive, actorUserId]
  );
  return rows[0];
}
