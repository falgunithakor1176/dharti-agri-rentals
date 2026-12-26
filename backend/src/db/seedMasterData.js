import { fileURLToPath } from 'node:url';
import { getPool, closePool, withTransaction } from './pool.js';
import { logger } from '../config/logger.js';

// Demonstration master data ONLY — fictional names, synthetic phone numbers, and
// synthetic Indore-area GPS coordinates (NOT real personal or surveyed field data).
const VILLAGES = [
  // First 10 match existing seeded demo FARMER users.village_name values
  { name: 'Sanwer', block: 'Sanwer', factor: '0.625000', lat: '22.976500', lng: '75.832100' },
  { name: 'Depalpur', block: 'Depalpur', factor: '0.625000', lat: '22.849800', lng: '75.545300' },
  { name: 'Hatod', block: 'Hatod', factor: null, lat: '22.801200', lng: '75.736400' },
  { name: 'Mangliya', block: 'Sanwer', factor: '0.625000', lat: '22.805400', lng: '75.944200' },
  { name: 'Piplya', block: 'Indore', factor: '0.625000', lat: '22.712300', lng: '75.862100' },
  { name: 'Betma', block: 'Depalpur', factor: '0.625000', lat: '22.690800', lng: '75.611900' },
  { name: 'Gautampura', block: 'Depalpur', factor: null, lat: '22.989600', lng: '75.514200' },
  { name: 'Kampel', block: 'Indore', factor: '0.625000', lat: '22.642200', lng: '76.021800' },
  { name: 'Khudel', block: 'Indore', factor: '0.625000', lat: '22.696400', lng: '76.023200' },
  { name: 'Tillor', block: 'Indore', factor: null, lat: '22.615200', lng: '75.932400' },
  // Remaining 30 Indore-region villages (8 total unconfigured factors, 10 without GPS)
  { name: 'Kshipra', block: 'Sanwer', factor: '0.625000', lat: '22.893100', lng: '75.931200' },
  { name: 'Palia', block: 'Hatod', factor: '0.625000', lat: '22.828100', lng: '75.764200' },
  { name: 'Jamburdi', block: 'Hatod', factor: '0.625000', lat: '22.761500', lng: '75.710400' },
  { name: 'Mhowgaon', block: 'Mhow', factor: '0.625000', lat: '22.573400', lng: '75.752100' },
  { name: 'Simrol', block: 'Mhow', factor: null, lat: '22.523600', lng: '75.921800' },
  { name: 'Rau', block: 'Indore', factor: '0.625000', lat: '22.634500', lng: '75.806900' },
  { name: 'Kishanganj', block: 'Mhow', factor: '0.625000', lat: '22.581200', lng: '75.788100' },
  { name: 'Manpur', block: 'Mhow', factor: '0.625000', lat: '22.432100', lng: '75.619800' },
  { name: 'Harsola', block: 'Mhow', factor: '0.625000', lat: '22.548200', lng: '75.814500' },
  { name: 'Bicholi', block: 'Indore', factor: '0.625000', lat: '22.681200', lng: '75.922100' },
  { name: 'Kanadia', block: 'Indore', factor: null, lat: '22.719200', lng: '75.951400' },
  { name: 'Dharampuri', block: 'Sanwer', factor: '0.625000', lat: '22.921100', lng: '75.789100' },
  { name: 'Chandrawatiganj', block: 'Sanwer', factor: '0.625000', lat: '23.021800', lng: '75.741200' },
  { name: 'Ajnod', block: 'Sanwer', factor: '0.625000', lat: '22.941200', lng: '75.689400' },
  { name: 'Barlai', block: 'Sanwer', factor: '0.625000', lat: '22.861200', lng: '75.961200' },
  { name: 'Kajlana', block: 'Sanwer', factor: null, lat: '22.991200', lng: '75.874200' },
  { name: 'Rangaswasa', block: 'Indore', factor: '0.625000', lat: '22.612400', lng: '75.771200' },
  { name: 'Gawli Palasia', block: 'Mhow', factor: '0.625000', lat: '22.559100', lng: '75.718200' },
  { name: 'Double Chowki', block: 'Indore', factor: '0.625000', lat: '22.681900', lng: '76.091200' },
  { name: 'Dudhiya', block: 'Indore', factor: '0.625000', lat: '22.671200', lng: '75.978100' },
  // 10 villages intentionally without GPS coordinates
  { name: 'Banjari', block: 'Sanwer', factor: '0.625000', lat: null, lng: null },
  { name: 'Pachola', block: 'Depalpur', factor: '0.625000', lat: null, lng: null },
  { name: 'Gokanya', block: 'Depalpur', factor: null, lat: null, lng: null },
  { name: 'Kachhaliya', block: 'Hatod', factor: '0.625000', lat: null, lng: null },
  { name: 'Bhicholi Hapsi', block: 'Indore', factor: '0.625000', lat: null, lng: null },
  { name: 'Jamli', block: 'Mhow', factor: '0.625000', lat: null, lng: null },
  { name: 'Choral', block: 'Mhow', factor: null, lat: null, lng: null },
  { name: 'Nainod', block: 'Hatod', factor: '0.625000', lat: null, lng: null },
  { name: 'Dattoda', block: 'Mhow', factor: '0.625000', lat: null, lng: null },
  { name: 'Lasudiya Parmar', block: 'Sanwer', factor: '0.625000', lat: null, lng: null },
];

// 41 realistic first names × 31 realistic surnames = 1,271 unique full names
const FIRST_NAMES = [
  'Aarav', 'Ajay', 'Anil', 'Arjun', 'Ashok', 'Babulal', 'Bhagwan', 'Bharat',
  'Deepak', 'Devendra', 'Dinesh', 'Ganesh', 'Geeta', 'Govind', 'Harish',
  'Hemant', 'Jagdish', 'Jitendra', 'Kailash', 'Kamlesh', 'Kavita', 'Kiran',
  'Kishore', 'Lakshmi', 'Mahesh', 'Manoj', 'Meena', 'Mohan', 'Mukesh',
  'Narendra', 'Omprakash', 'Pankaj', 'Prakash', 'Rajesh', 'Ramesh', 'Ratan',
  'Rekha', 'Sandeep', 'Savita', 'Seema', 'Shankar',
];
const LAST_NAMES = [
  'Patel', 'Choudhary', 'Patidar', 'Sharma', 'Verma', 'Yadav', 'Solanki',
  'Malviya', 'Gurjar', 'Prajapati', 'Rathore', 'Chauhan', 'Joshi', 'Tiwari',
  'Dangi', 'Khati', 'Carpenter', 'Mewada', 'Rajput', 'Parmar', 'Sisodiya',
  'Panwar', 'Kumawat', 'Saini', 'Thakur', 'Mishra', 'Dubey', 'Shukla',
  'Panchal', 'Bairagi', 'Nagar',
];
const FIELD_LABELS = [
  'Nadi Wala Khet', 'Road Side Plot', 'Canal East Field', 'Peepal Tree Plot',
  'Highway Lease Plot', 'Borewell Field', 'Mandir Back Plot', 'Boundary Khet',
];
const LANDMARKS = [
  'Near canal culvert (demo)', 'Beside rural link road (demo)', 'Opposite tube well (demo)',
  'Near old peepal tree (demo)', 'Behind village panchayat (demo)', 'Near drainage bund (demo)',
];
const SOIL_TYPES = ['Black cotton soil', 'Loamy soil', 'Medium black soil', null];

function jitterCoord(base, offsetStep, scale) {
  if (base == null) return null;
  const delta = (((offsetStep * 37) % 21) - 10) * scale;
  return (Number(base) + delta).toFixed(6);
}

export async function seedMasterData(pool, { totalFarmersTarget = 1200, linkedDemoUserLimit = 60 } = {}) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Master data demo seed is strictly forbidden in production.');
  }

  const { rows: dbRows } = await pool.query('SELECT current_database() AS name');
  const dbName = dbRows[0]?.name || '';
  if (!/(dev|test)/i.test(dbName)) {
    throw new Error(`Refusing to seed demo master data into non-dev/test DB: "${dbName}".`);
  }

  return withTransaction(async (client) => {
    const { rows: ownerRows } = await client.query(
      `SELECT u.id FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
        WHERE r.code = 'OWNER' AND u.is_active = true
        ORDER BY u.id ASC LIMIT 1`
    );
    const ownerId = ownerRows[0]?.id || null;

    // 1. Seed 40 villages idempotently
    let villagesCreated = 0;
    const villageRows = [];
    for (const v of VILLAGES) {
      const { rows: existing } = await client.query(
        `SELECT * FROM villages
          WHERE lower(btrim(name)) = lower(btrim($1))
            AND lower(btrim(block_name)) = lower(btrim($2))
            AND lower(btrim(district)) = lower('Indore')`,
        [v.name, v.block]
      );
      if (existing.length > 0) {
        villageRows.push(existing[0]);
        continue;
      }

      const { rows: inserted } = await client.query(
        `INSERT INTO villages
           (name, block_name, district, state, acre_per_bigha, bigha_label,
            latitude, longitude, location_note, created_by, updated_by)
         VALUES ($1, $2, 'Indore', 'Madhya Pradesh', $3, $4, $5, $6, $7, $8, $8)
         RETURNING *`,
        [
          v.name,
          v.block,
          v.factor,
          v.factor ? 'Demo seed factor — confirm locally' : 'Unconfigured (demo validation)',
          v.lat,
          v.lng,
          v.lat ? 'Synthetic demo village center' : null,
          ownerId,
        ]
      );
      villagesCreated += 1;
      villageRows.push(inserted[0]);
    }

    const villageByName = new Map(villageRows.map((r) => [r.name.toLowerCase(), r]));
    const { rows: existingFarmerCountRows } = await client.query(
      `SELECT COUNT(*)::int AS count FROM farmers`
    );
    if (existingFarmerCountRows[0].count >= totalFarmersTarget) {
      return {
        database: dbName,
        villagesCreated,
        farmersCreated: 0,
        linkedDemoUsers: 0,
        fieldsCreated: 0,
        skippedReason: 'Master data already seeded',
      };
    }

    // 2. Link up to `linkedDemoUserLimit` existing unlinked demo FARMER logins
    //    (leave the remaining ~40 unlinked so staff can test the Unlinked Logins tab!)
    const { rows: farmerUsers } = await client.query(
      `SELECT u.id, u.full_name, u.phone, u.preferred_language, u.village_name
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         LEFT JOIN farmers f ON f.user_id = u.id
        WHERE r.code = 'FARMER'
          AND u.is_active = true
          AND f.id IS NULL
          AND u.phone LIKE '+919200000%'
        ORDER BY u.id ASC
        LIMIT $1`,
      [linkedDemoUserLimit]
    );

    let farmersCreated = 0;
    let linkedDemoUsers = 0;
    const allFarmerRows = [];

    for (const fu of farmerUsers) {
      const homeVillage =
        villageByName.get((fu.village_name || '').toLowerCase()) || villageRows[0];

      const { rows: insertedFarmer } = await client.query(
        `INSERT INTO farmers
           (user_id, village_id, full_name, phone, preferred_language,
            notes, duplicate_acknowledged, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, 'Demo farmer linked to seeded login account', false, $6, $6)
         ON CONFLICT DO NOTHING
         RETURNING *`,
        [fu.id, homeVillage.id, fu.full_name, fu.phone, fu.preferred_language || 'hi', ownerId]
      );
      if (insertedFarmer.length > 0) {
        if (ownerId) {
          await client.query(
            `UPDATE users SET verified_by = $2, verified_at = COALESCE(verified_at, now()) WHERE id = $1`,
            [fu.id, ownerId]
          );
        }
        farmersCreated += 1;
        linkedDemoUsers += 1;
        allFarmerRows.push(insertedFarmer[0]);
      }
    }

    // 3. Seed offline farmers up to ~1,200 total (including 20 intentional shared family phone pairs!)
    const { rows: currentCountRows } = await client.query('SELECT COUNT(*)::int AS count FROM farmers');
    let seq = currentCountRows[0].count;
    let offlineIdx = 1;

    while (seq < totalFarmersTarget) {
      const homeVillage = villageRows[offlineIdx % villageRows.length];
      const isSharedFamily = offlineIdx <= 20 && allFarmerRows.length >= offlineIdx;
      const basePhone = isSharedFamily
        ? allFarmerRows[offlineIdx - 1].phone
        : `+9193000${String(offlineIdx).padStart(5, '0')}`;

      const nameIdx = offlineIdx - 1;
      const first = FIRST_NAMES[nameIdx % FIRST_NAMES.length];
      const last = LAST_NAMES[Math.floor(nameIdx / FIRST_NAMES.length) % LAST_NAMES.length];
      const fullName = isSharedFamily ? `${first} ${last} (Family)` : `${first} ${last}`;
      const phoneOwnerNote = isSharedFamily
        ? `Shared family phone with ${allFarmerRows[offlineIdx - 1].full_name} (demo)`
        : null;

      const { rows: inserted } = await client.query(
        `INSERT INTO farmers
           (user_id, village_id, full_name, phone, phone_owner_note, preferred_language,
            notes, duplicate_acknowledged, created_by, updated_by)
         VALUES (NULL, $1, $2, $3, $4, $5, 'Demo offline farmer (no login)', $6, $7, $7)
         RETURNING *`,
        [
          homeVillage.id,
          fullName,
          basePhone,
          phoneOwnerNote,
          offlineIdx % 5 === 0 ? 'en' : 'hi',
          isSharedFamily,
          ownerId,
        ]
      );
      allFarmerRows.push(inserted[0]);
      farmersCreated += 1;
      seq += 1;
      offlineIdx += 1;
    }

    // 4. Seed 1–3 agricultural fields per farmer (mixing ACRE/BIGHA, cross-village, optional synthetic GPS)
    const villageById = new Map(villageRows.map((v) => [String(v.id), v]));
    let fieldsCreated = 0;

    for (let i = 0; i < allFarmerRows.length; i += 1) {
      const farmer = allFarmerRows[i];
      const fieldCount = (i % 3) + 1; // 1, 2, or 3 fields

      for (let f = 0; f < fieldCount; f += 1) {
        const isCrossVillage = f === 1 && i % 8 === 0;
        const plotVillage = isCrossVillage
          ? villageRows[(i + 1) % villageRows.length]
          : villageById.get(String(farmer.village_id)) || villageRows[0];

        const fieldName = FIELD_LABELS[(i + f * 2) % FIELD_LABELS.length];
        const canUseBigha = plotVillage.acre_per_bigha !== null;
        const useBigha = canUseBigha && (i + f) % 2 === 0;
        const areaUnit = useBigha ? 'BIGHA' : 'ACRE';
        const areaValue = useBigha ? ((i % 10) + 2).toFixed(3) : (((i % 8) + 1) * 0.75 + 0.5).toFixed(3);
        const factorUsed = useBigha ? plotVillage.acre_per_bigha : null;

        // ~35% of fields get synthetic demo GPS pins near the village center (only if village has coords)
        const hasGps = plotVillage.latitude !== null && (i + f) % 3 === 0;
        const lat = hasGps ? jitterCoord(plotVillage.latitude, i + f + 1, 0.0025) : null;
        const lng = hasGps ? jitterCoord(plotVillage.longitude, i + f + 3, 0.0025) : null;
        const sources = ['DEVICE_GPS', 'MAP_PIN', 'MANUAL_ENTRY'];
        const source = hasGps ? sources[(i + f) % sources.length] : null;
        const accuracy = source === 'DEVICE_GPS' ? String(6 + ((i * 7) % 140)) : null;

        const fieldRes = await client.query(
          `INSERT INTO fields
             (farmer_id, village_id, field_name, area_value, area_unit, acre_per_bigha_used,
              landmark, soil_type, latitude, longitude, location_accuracy_m, location_source,
              location_captured_at, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)
           ON CONFLICT DO NOTHING`,
          [
            farmer.id,
            plotVillage.id,
            f === 0 ? fieldName : `${fieldName} ${f + 1}`,
            areaValue,
            areaUnit,
            factorUsed,
            LANDMARKS[(i + f) % LANDMARKS.length],
            SOIL_TYPES[(i + f) % SOIL_TYPES.length],
            lat,
            lng,
            accuracy,
            source,
            hasGps ? new Date() : null,
            ownerId,
          ]
        );
        fieldsCreated += fieldRes.rowCount || 0;
      }
    }

    return {
      database: dbName,
      villagesTotal: villageRows.length,
      villagesCreated,
      farmersCreated,
      linkedDemoUsers,
      fieldsCreated,
    };
  }, pool);
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const result = await seedMasterData(getPool());
    logger.info(result, 'Module 02A master data seed complete');
  } catch (err) {
    logger.error({ err }, 'Module 02A master data seed failed');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
