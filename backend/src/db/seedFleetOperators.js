import { fileURLToPath } from 'node:url';
import { getPool, closePool, withTransaction } from './pool.js';
import { logger } from '../config/logger.js';

const CATEGORIES = [
  { code: 'TRACTOR', name: 'Tractor', kind: 'MACHINE', tracksHours: true, imagePath: '/images/service-rotavator.jpg' },
  { code: 'ROTAVATOR', name: 'Rotavator', kind: 'IMPLEMENT', tracksHours: false, imagePath: '/images/service-rotavator.jpg' },
  { code: 'SEED_DRILL', name: 'Seed Drill', kind: 'IMPLEMENT', tracksHours: false, imagePath: '/images/service-seed-drill.jpg' },
  { code: 'COMBINE_HARVESTER', name: 'Combine Harvester', kind: 'MACHINE', tracksHours: true, imagePath: '/images/service-combine-harvester.jpg' },
  { code: 'STRAW_REAPER', name: 'Straw Reaper', kind: 'IMPLEMENT', tracksHours: false, imagePath: '/images/service-straw-reaper.jpg' },
  { code: 'BATTERY_SPRAYER', name: 'Battery Sprayer', kind: 'TOOL', tracksHours: false, imagePath: '/images/service-small-tools.jpg' },
  { code: 'WATER_PUMP', name: 'Water Pump', kind: 'TOOL', tracksHours: false, imagePath: '/images/service-small-tools.jpg' },
];

const EQUIPMENT_SEED = [
  // 8 Tractors
  ...Array.from({ length: 8 }, (_, i) => ({
    categoryCode: 'TRACTOR',
    assetCode: `TR-${String(i + 1).padStart(2, '0')}`,
    name: `Tractor ${i + 1}`,
    brandModel: i < 4 ? 'Mahindra 575 DI' : i < 6 ? 'Swaraj 744 FE' : 'John Deere 5050D',
    tracksHours: true,
    currentHours: (420 + i * 115).toFixed(2),
    serviceIntervalHours: '250.00',
    purchaseYear: 2020 + (i % 5),
    status: i === 7 ? 'OUT_OF_SERVICE' : 'IN_SERVICE',
    notes: i === 7 ? 'Demo note: scheduled service check' : null,
  })),
  // 5 Rotavators
  ...Array.from({ length: 5 }, (_, i) => ({
    categoryCode: 'ROTAVATOR',
    assetCode: `RT-${String(i + 1).padStart(2, '0')}`,
    name: `Rotavator ${i + 1}`,
    brandModel: 'Shaktiman 6ft',
    tracksHours: false,
    currentHours: '0.00',
    serviceIntervalHours: null,
    purchaseYear: 2021 + (i % 3),
    status: 'IN_SERVICE',
    notes: null,
  })),
  // 5 Seed Drills
  ...Array.from({ length: 5 }, (_, i) => ({
    categoryCode: 'SEED_DRILL',
    assetCode: `SD-${String(i + 1).padStart(2, '0')}`,
    name: `Seed Drill ${i + 1}`,
    brandModel: 'National 9-Tyne',
    tracksHours: false,
    currentHours: '0.00',
    serviceIntervalHours: null,
    purchaseYear: 2021 + (i % 4),
    status: 'IN_SERVICE',
    notes: null,
  })),
  // 2 Combine Harvesters
  {
    categoryCode: 'COMBINE_HARVESTER',
    assetCode: 'CH-01',
    name: 'Combine Harvester 1',
    brandModel: 'Kartar 4000',
    tracksHours: true,
    currentHours: '680.00',
    serviceIntervalHours: '200.00',
    purchaseYear: 2022,
    status: 'IN_SERVICE',
    notes: 'Demo subsidized harvester unit',
  },
  {
    categoryCode: 'COMBINE_HARVESTER',
    assetCode: 'CH-02',
    name: 'Combine Harvester 2',
    brandModel: 'Preet 987',
    tracksHours: true,
    currentHours: '510.00',
    serviceIntervalHours: '200.00',
    purchaseYear: 2023,
    status: 'IN_SERVICE',
    notes: null,
  },
  // 2 Straw Reapers
  {
    categoryCode: 'STRAW_REAPER',
    assetCode: 'SR-01',
    name: 'Straw Reaper 1',
    brandModel: 'Dashmesh 756',
    tracksHours: false,
    currentHours: '0.00',
    serviceIntervalHours: null,
    purchaseYear: 2023,
    status: 'IN_SERVICE',
    notes: null,
  },
  {
    categoryCode: 'STRAW_REAPER',
    assetCode: 'SR-02',
    name: 'Straw Reaper 2',
    brandModel: 'Dashmesh 756',
    tracksHours: false,
    currentHours: '0.00',
    serviceIntervalHours: null,
    purchaseYear: 2024,
    status: 'IN_SERVICE',
    notes: null,
  },
  // Small Tools (3 Battery Sprayers + 3 Water Pumps)
  ...Array.from({ length: 3 }, (_, i) => ({
    categoryCode: 'BATTERY_SPRAYER',
    assetCode: `BS-${String(i + 1).padStart(2, '0')}`,
    name: `Battery Sprayer ${i + 1}`,
    brandModel: 'KisanKraft 16L',
    tracksHours: false,
    currentHours: '0.00',
    serviceIntervalHours: null,
    purchaseYear: 2024,
    status: 'IN_SERVICE',
    notes: null,
  })),
  ...Array.from({ length: 3 }, (_, i) => ({
    categoryCode: 'WATER_PUMP',
    assetCode: `WP-${String(i + 1).padStart(2, '0')}`,
    name: `Water Pump ${i + 1}`,
    brandModel: 'Honda WB20X',
    tracksHours: false,
    currentHours: '0.00',
    serviceIntervalHours: null,
    purchaseYear: 2023,
    status: 'IN_SERVICE',
    notes: null,
  })),
];

const SERVICES_SEED = [
  {
    code: 'TRACTOR_ROTAVATOR',
    name: 'Tractor + Rotavator',
    description: 'Soil preparation with tractor, 6ft rotavator, operator and diesel.',
    billingUnit: 'HOUR',
    needsOperator: true,
    imagePath: '/images/service-rotavator.jpg',
    requirements: [
      { categoryCode: 'TRACTOR', quantity: 1 },
      { categoryCode: 'ROTAVATOR', quantity: 1 },
    ],
    rate: { rate: '1000.00', depositAmount: '0.00', lateFeePerDay: '0.00', effectiveFrom: '2026-01-01', notes: 'Confirmed brief rate (demo)', isDemo: false },
  },
  {
    code: 'SEED_DRILL',
    name: 'Seed Drill',
    description: 'Uniform row sowing with tractor, 9-tyne seed drill and operator.',
    billingUnit: 'ACRE',
    needsOperator: true,
    imagePath: '/images/service-seed-drill.jpg',
    requirements: [
      { categoryCode: 'TRACTOR', quantity: 1 },
      { categoryCode: 'SEED_DRILL', quantity: 1 },
    ],
    rate: { rate: '900.00', depositAmount: '0.00', lateFeePerDay: '0.00', effectiveFrom: '2026-01-01', notes: 'Confirmed brief rate (demo)', isDemo: false },
  },
  {
    code: 'COMBINE_HARVESTER',
    name: 'Combine Harvester',
    description: 'Harvesting, threshing and cleaning in one pass with operator.',
    billingUnit: 'ACRE',
    needsOperator: true,
    imagePath: '/images/service-combine-harvester.jpg',
    requirements: [{ categoryCode: 'COMBINE_HARVESTER', quantity: 1 }],
    rate: { rate: '2000.00', depositAmount: '0.00', lateFeePerDay: '0.00', effectiveFrom: '2026-01-01', notes: 'Confirmed brief rate (demo)', isDemo: false },
  },
  {
    code: 'STRAW_REAPER',
    name: 'Straw Reaper',
    description: 'Post-harvest stubble clearance; rate configurable by Owner.',
    billingUnit: 'ACRE',
    needsOperator: true,
    imagePath: '/images/service-straw-reaper.jpg',
    requirements: [
      { categoryCode: 'TRACTOR', quantity: 1 },
      { categoryCode: 'STRAW_REAPER', quantity: 1 },
    ],
    // Intentionally left without an active rate to demonstrate configurable-rate warning
    rate: null,
  },
  {
    code: 'BATTERY_SPRAYER',
    name: 'Small Tool — Battery Sprayer',
    description: '16L battery backpack sprayer; ₹1,000 refundable deposit required.',
    billingUnit: 'DAY',
    needsOperator: false,
    imagePath: '/images/service-small-tools.jpg',
    requirements: [{ categoryCode: 'BATTERY_SPRAYER', quantity: 1 }],
    rate: { rate: '300.00', depositAmount: '1000.00', lateFeePerDay: '100.00', effectiveFrom: '2026-01-01', notes: 'Confirmed ₹300/day & ₹1,000 deposit (late fee demo)', isDemo: true },
  },
  {
    code: 'WATER_PUMP',
    name: 'Small Tool — Water Pump',
    description: 'Portable irrigation water pump; ₹1,000 refundable deposit required.',
    billingUnit: 'DAY',
    needsOperator: false,
    imagePath: '/images/service-small-tools.jpg',
    requirements: [{ categoryCode: 'WATER_PUMP', quantity: 1 }],
    rate: { rate: '300.00', depositAmount: '1000.00', lateFeePerDay: '100.00', effectiveFrom: '2026-01-01', notes: 'Confirmed ₹300/day & ₹1,000 deposit (late fee demo)', isDemo: true },
  },
];

export async function seedFleetOperators(pool) {
  const { rows: dbRows } = await pool.query('SELECT current_database() AS name');
  const dbName = dbRows[0].name;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo fleet/operator seed in production.');
  }

  return withTransaction(async (client) => {
    const categoryIdByCode = new Map();
    const categoryConsumesFuelByCode = new Map();
    for (const c of CATEGORIES) {
      const consumesFuel = c.kind === 'MACHINE';
      const { rows } = await client.query(
        `INSERT INTO equipment_categories (code, name, kind, tracks_hours, consumes_fuel, image_path)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (code) DO UPDATE
           SET name = EXCLUDED.name,
               image_path = EXCLUDED.image_path,
               consumes_fuel = EXCLUDED.consumes_fuel
         RETURNING id`,
        [c.code, c.name, c.kind, c.tracksHours, consumesFuel, c.imagePath]
      );
      categoryIdByCode.set(c.code, rows[0].id);
      categoryConsumesFuelByCode.set(c.code, consumesFuel);
    }

    let equipmentInserted = 0;
    for (const eq of EQUIPMENT_SEED) {
      const res = await client.query(
        `INSERT INTO equipment
           (category_id, asset_code, name, brand_model, status, tracks_hours, consumes_fuel,
            current_hours, service_interval_hours, purchase_year, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (upper(btrim(asset_code))) DO NOTHING`,
        [
          categoryIdByCode.get(eq.categoryCode),
          eq.assetCode,
          eq.name,
          eq.brandModel,
          eq.status,
          eq.tracksHours,
          Boolean(categoryConsumesFuelByCode.get(eq.categoryCode)),
          eq.currentHours,
          eq.serviceIntervalHours,
          eq.purchaseYear,
          eq.notes,
        ]
      );
      equipmentInserted += res.rowCount;
    }

    let servicesInserted = 0;
    let ratesInserted = 0;
    for (const svc of SERVICES_SEED) {
      const insSvc = await client.query(
        `INSERT INTO rental_services (code, name, description, billing_unit, needs_operator, image_path)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (code) DO NOTHING
         RETURNING id`,
        [svc.code, svc.name, svc.description, svc.billingUnit, svc.needsOperator, svc.imagePath]
      );
      let serviceId = insSvc.rows[0]?.id;
      if (insSvc.rowCount > 0) servicesInserted += 1;
      else {
        const { rows } = await client.query('SELECT id FROM rental_services WHERE code = $1', [svc.code]);
        serviceId = rows[0].id;
      }

      for (const req of svc.requirements) {
        await client.query(
          `INSERT INTO service_requirements (service_id, category_id, quantity)
           VALUES ($1, $2, $3)
           ON CONFLICT (service_id, category_id) DO NOTHING`,
          [serviceId, categoryIdByCode.get(req.categoryCode), req.quantity]
        );
      }

      if (svc.rate) {
        const { rows: existingRates } = await client.query(
          'SELECT 1 FROM rental_rates WHERE service_id = $1 LIMIT 1',
          [serviceId]
        );
        if (existingRates.length === 0) {
          await client.query(
            `INSERT INTO rental_rates
               (service_id, rate, deposit_amount, late_fee_per_day, effective_from, notes, is_demo)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              serviceId,
              svc.rate.rate,
              svc.rate.depositAmount,
              svc.rate.lateFeePerDay,
              svc.rate.effectiveFrom,
              svc.rate.notes,
              svc.rate.isDemo,
            ]
          );
          ratesInserted += 1;
        }
      }
    }

    // Link all existing seeded OPERATOR login accounts (up to 10) cleanly
    const { rows: opUsers } = await client.query(`
      SELECT u.id, u.full_name, u.phone
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      WHERE r.code = 'OPERATOR' AND u.is_active = true
      ORDER BY u.id ASC
    `);

    let operatorsInserted = 0;
    for (let i = 0; i < opUsers.length; i += 1) {
      const u = opUsers[i];
      const existing = await client.query(
        'SELECT id FROM operators WHERE user_id = $1 OR phone = $2 LIMIT 1',
        [u.id, u.phone]
      );
      let operatorId;
      if (existing.rows.length > 0) {
        operatorId = existing.rows[0].id;
      } else {
        const { rows: insOp } = await client.query(
          `INSERT INTO operators (user_id, full_name, phone, license_no, employment_status)
           VALUES ($1, $2, $3, $4, 'ACTIVE')
           RETURNING id`,
          [u.id, u.full_name, u.phone, `MP09-TR-${String(1001 + i)}`]
        );
        operatorId = insOp[0].id;
        operatorsInserted += 1;
      }

      // Assign realistic skills: all operate Tractor/Rotavator/Seed Drill; first 4 operate Harvester & Straw Reaper
      const skillCodes = i < 4
        ? ['TRACTOR', 'ROTAVATOR', 'SEED_DRILL', 'COMBINE_HARVESTER', 'STRAW_REAPER']
        : ['TRACTOR', 'ROTAVATOR', 'SEED_DRILL'];
      for (const sc of skillCodes) {
        await client.query(
          `INSERT INTO operator_skills (operator_id, category_id, certified_at)
           VALUES ($1, $2, '2026-01-01')
           ON CONFLICT (operator_id, category_id) DO NOTHING`,
          [operatorId, categoryIdByCode.get(sc)]
        );
      }

      // Default demo wage rate (HOUR basis ₹120/hr, ACRE basis ₹150/ac)
      const { rows: existingWages } = await client.query(
        'SELECT 1 FROM operator_wage_rates WHERE operator_id = $1 LIMIT 1',
        [operatorId]
      );
      if (existingWages.length === 0) {
        await client.query(
          `INSERT INTO operator_wage_rates (operator_id, basis, rate, effective_from, notes, is_demo)
           VALUES ($1, 'HOUR', 120.00, '2026-01-01', 'Demo hourly wage rate', true),
                  ($1, 'ACRE', 150.00, '2026-01-01', 'Demo per-acre wage rate', true)`,
          [operatorId]
        );
      }
    }

    return {
      database: dbName,
      categories: CATEGORIES.length,
      equipmentInserted,
      servicesInserted,
      ratesInserted,
      operatorsLinkedTotal: opUsers.length,
      operatorsInserted,
    };
  }, pool);
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const result = await seedFleetOperators(getPool());
    logger.info(result, 'Module 02B/02C fleet & operators seed complete');
  } catch (err) {
    logger.error({ err }, 'Module 02B/02C seed failed');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
