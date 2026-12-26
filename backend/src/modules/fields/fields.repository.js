export async function listFieldsByFarmer(db, farmerId, status = 'active') {
  const conditions = ['fl.farmer_id = $1'];
  if (status === 'active') conditions.push('fl.is_active = true');
  else if (status === 'deactivated') conditions.push('fl.is_active = false');

  const { rows } = await db.query(
    `SELECT fl.*, v.name AS village_name, v.block_name AS village_block_name
       FROM fields fl
       JOIN villages v ON v.id = fl.village_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY fl.is_active DESC, lower(fl.field_name) ASC, fl.id ASC`,
    [farmerId]
  );
  return rows;
}

export async function findFieldById(db, fieldId) {
  const { rows } = await db.query(
    `SELECT fl.*, v.name AS village_name, v.block_name AS village_block_name
       FROM fields fl
       JOIN villages v ON v.id = fl.village_id
      WHERE fl.id = $1`,
    [fieldId]
  );
  return rows[0] || null;
}

export async function findFieldByIdForUpdate(db, fieldId) {
  const { rows } = await db.query('SELECT * FROM fields WHERE id = $1 FOR UPDATE', [fieldId]);
  return rows[0] || null;
}

export async function insertField(db, data, actorUserId) {
  const { rows } = await db.query(
    `INSERT INTO fields
       (farmer_id, village_id, field_name, area_value, area_unit, acre_per_bigha_used,
        landmark, soil_type, latitude, longitude, location_accuracy_m, location_source,
        location_captured_at, created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)
     RETURNING *`,
    [
      data.farmerId,
      data.villageId,
      data.fieldName,
      data.areaValue,
      data.areaUnit,
      data.acrePerBighaUsed,
      data.landmark ?? null,
      data.soilType ?? null,
      data.latitude ?? null,
      data.longitude ?? null,
      data.locationAccuracyM ?? null,
      data.locationSource ?? null,
      data.locationCapturedAt ?? null,
      actorUserId,
    ]
  );
  return rows[0];
}

export async function updateFieldRow(db, fieldId, data, actorUserId) {
  const { rows } = await db.query(
    `UPDATE fields
        SET village_id = $2,
            field_name = $3,
            area_value = $4,
            area_unit = $5,
            acre_per_bigha_used = $6,
            landmark = $7,
            soil_type = $8,
            latitude = $9,
            longitude = $10,
            location_accuracy_m = $11,
            location_source = $12,
            location_captured_at = $13,
            updated_by = $14
      WHERE id = $1
      RETURNING *`,
    [
      fieldId,
      data.villageId,
      data.fieldName,
      data.areaValue,
      data.areaUnit,
      data.acrePerBighaUsed,
      data.landmark,
      data.soilType,
      data.latitude,
      data.longitude,
      data.locationAccuracyM,
      data.locationSource,
      data.locationCapturedAt,
      actorUserId,
    ]
  );
  return rows[0];
}

export async function setFieldActive(db, fieldId, isActive, actorUserId) {
  const { rows } = await db.query(
    `UPDATE fields
        SET is_active = $2,
            deactivated_at = CASE WHEN $2 THEN NULL ELSE now() END,
            updated_by = $3
      WHERE id = $1
      RETURNING *`,
    [fieldId, isActive, actorUserId]
  );
  return rows[0];
}

// Minimal non-PII projection for Owner/Manager Village Coverage Map (omits phone, email, notes).
export async function getMappedFieldPins(db, { villageId = null, limit = 2000 } = {}) {
  const conditions = ['fl.is_active = true', 'fl.latitude IS NOT NULL', 'fl.longitude IS NOT NULL'];
  const params = [];
  if (villageId) {
    params.push(villageId);
    conditions.push(`fl.village_id = $${params.length}`);
  }
  const whereSql = `WHERE ${conditions.join(' AND ')}`;

  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS total FROM fields fl ${whereSql}`,
    params
  );
  const totalMapped = countRows[0].total;

  params.push(limit);
  const { rows } = await db.query(
    `SELECT fl.id, fl.field_name, fl.village_id, v.name AS village_name,
            fl.farmer_id, f.full_name AS farmer_name,
            fl.area_acres, fl.area_value, fl.area_unit,
            fl.latitude, fl.longitude, fl.location_source, fl.location_accuracy_m, fl.landmark
       FROM fields fl
       JOIN villages v ON v.id = fl.village_id
       JOIN farmers f ON f.id = fl.farmer_id
       ${whereSql}
      ORDER BY fl.id ASC
      LIMIT $${params.length}`,
    params
  );

  return { rows, totalMapped };
}
