import { fileURLToPath } from 'node:url';
import { getPool, closePool, withTransaction } from './pool.js';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { hashPassword } from '../utils/password.js';

export const DEMO_PERSONAS = [
  {
    roleCode: 'OWNER',
    phone: '+919800000001',
    fullName: 'Demo Owner',
    labelEn: 'Owner',
    labelHi: 'ओनर',
    descEn: 'Full admin, pricing & reports',
    descHi: 'पूर्ण प्रशासन, दरें और रिपोर्ट',
  },
  {
    roleCode: 'MANAGER',
    phone: '+919800000002',
    fullName: 'Demo Manager',
    labelEn: 'Manager',
    labelHi: 'मैनेजर',
    descEn: 'Scheduling, ops & maintenance',
    descHi: 'शेड्यूलिंग, कार्य और रखरखाव',
  },
  {
    roleCode: 'STAFF',
    phone: '+919800000003',
    fullName: 'Demo Staff',
    labelEn: 'Staff',
    labelHi: 'स्टाफ',
    descEn: 'Bookings, tools & collections',
    descHi: 'बुकिंग, टूल और भुगतान',
  },
  {
    roleCode: 'OPERATOR',
    phone: '+919800000004',
    fullName: 'Demo Operator',
    labelEn: 'Operator',
    labelHi: 'ऑपरेटर',
    descEn: 'Assigned jobs, fuel & wages',
    descHi: 'सौंपे कार्य, ईंधन और मजदूरी',
  },
  {
    roleCode: 'MECHANIC',
    phone: '+919800000005',
    fullName: 'Demo Mechanic',
    labelEn: 'Mechanic',
    labelHi: 'मैकेनिक',
    descEn: 'Assigned repairs & parts',
    descHi: 'मरम्मत कार्य और पार्ट्स',
  },
  {
    roleCode: 'FARMER',
    phone: '+919800000006',
    fullName: 'Demo Farmer',
    labelEn: 'Farmer',
    labelHi: 'किसान',
    descEn: 'My farm, bookings & bills',
    descHi: 'मेरा खेत, बुकिंग और बिल',
  },
];

export const DEMO_PERSONA_BY_ROLE = new Map(DEMO_PERSONAS.map((p) => [p.roleCode, p]));

export async function seedDemoPersonas(pool, { password, bcryptRounds = 12, env = process.env } = {}) {
  if (env.NODE_ENV === 'production' && env.ALLOW_PUBLIC_DEMO_MODE !== 'true') {
    throw new Error('Refusing to seed demo personas in production without ALLOW_PUBLIC_DEMO_MODE=true');
  }
  if (!password || password.length < 10) {
    throw new Error('DEMO_LOGIN_PASSWORD (or DEMO_USER_PASSWORD) must be configured with at least 10 characters.');
  }

  const passwordHash = await hashPassword(password, bcryptRounds);

  return withTransaction(async (client) => {
    const { rows: roleRows } = await client.query('SELECT id, code FROM roles');
    const roleIdByCode = new Map(roleRows.map((r) => [r.code, r.id]));

    const userIdByRole = new Map();
    for (const persona of DEMO_PERSONAS) {
      const roleId = roleIdByCode.get(persona.roleCode);
      if (!roleId) {
        throw new Error(`Role missing for demo persona: ${persona.roleCode}`);
      }

      const { rows: existing } = await client.query('SELECT id FROM users WHERE phone = $1', [persona.phone]);
      let userId;
      if (existing.length > 0) {
        userId = existing[0].id;
        await client.query(
          `UPDATE users
              SET password_hash = $2,
                  must_change_password = false,
                  is_active = true,
                  deactivated_at = NULL,
                  verification_status = 'ACTIVE',
                  failed_login_attempts = 0,
                  locked_until = NULL
            WHERE id = $1`,
          [userId, passwordHash]
        );
      } else {
        const { rows: ins } = await client.query(
          `INSERT INTO users
             (full_name, phone, password_hash, must_change_password, is_active, verification_status, preferred_language)
           VALUES ($1, $2, $3, false, true, 'ACTIVE', 'en')
           RETURNING id`,
          [persona.fullName, persona.phone, passwordHash]
        );
        userId = ins[0].id;
      }

      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [userId, roleId]
      );
      userIdByRole.set(persona.roleCode, userId);
    }

    const ownerId = userIdByRole.get('OWNER');
    const managerId = userIdByRole.get('MANAGER');
    const staffId = userIdByRole.get('STAFF');
    const opUserId = userIdByRole.get('OPERATOR');
    const mechUserId = userIdByRole.get('MECHANIC');
    const farmerUserId = userIdByRole.get('FARMER');

    // Ensure at least 1 village exists for demo farmer & field
    let { rows: vRows } = await client.query(`SELECT id FROM villages WHERE is_active = true ORDER BY id ASC LIMIT 1`);
    if (vRows.length === 0) {
      vRows = (
        await client.query(
          `INSERT INTO villages (name, district, state, acre_per_bigha, created_by, updated_by)
           VALUES ('Demo Village', 'Indore', 'Madhya Pradesh', 0.625, $1, $1)
           RETURNING id`,
          [ownerId]
        )
      ).rows;
    }
    const villageId = vRows[0].id;

    // 1. Link Demo Operator 1:1 with skills & active wage rate
    let { rows: opRows } = await client.query(`SELECT id FROM operators WHERE user_id = $1 LIMIT 1`, [opUserId]);
    if (opRows.length === 0) {
      opRows = (
        await client.query(
          `INSERT INTO operators (user_id, full_name, phone, employment_status, is_active, created_by, updated_by)
           VALUES ($1, 'Demo Operator', '+919800000004', 'ACTIVE', true, $2, $2)
           RETURNING id`,
          [opUserId, ownerId]
        )
      ).rows;
    }
    const demoOpId = opRows[0].id;

    const { rows: catRows } = await client.query(`SELECT id, code FROM equipment_categories WHERE code IN ('TRACTOR', 'ROTAVATOR', 'SEED_DRILL')`);
    for (const c of catRows) {
      await client.query(
        `INSERT INTO operator_skills (operator_id, category_id, certified_at)
         VALUES ($1, $2, CURRENT_DATE)
         ON CONFLICT DO NOTHING`,
        [demoOpId, c.id]
      );
    }
    const { rows: wrExists } = await client.query(`SELECT id FROM operator_wage_rates WHERE operator_id = $1 LIMIT 1`, [demoOpId]);
    if (wrExists.length === 0) {
      await client.query(
        `INSERT INTO operator_wage_rates (operator_id, basis, rate, effective_from, is_demo, created_by)
         VALUES ($1, 'HOUR', 120.00, '2026-01-01', true, $2)`,
        [demoOpId, ownerId]
      );
    }

    // 2. Link Demo Farmer 1:1 with field plot
    let { rows: fRows } = await client.query(`SELECT id FROM farmers WHERE user_id = $1 LIMIT 1`, [farmerUserId]);
    if (fRows.length === 0) {
      fRows = (
        await client.query(
          `INSERT INTO farmers (user_id, full_name, phone, village_id, preferred_language, is_active, created_by, updated_by)
           VALUES ($1, 'Demo Farmer', '+919800000006', $2, 'en', true, $3, $3)
           RETURNING id`,
          [farmerUserId, villageId, staffId]
        )
      ).rows;
    }
    const demoFarmerId = fRows[0].id;

    let { rows: flRows } = await client.query(`SELECT id FROM fields WHERE farmer_id = $1 LIMIT 1`, [demoFarmerId]);
    if (flRows.length === 0) {
      flRows = (
        await client.query(
          `INSERT INTO fields (farmer_id, village_id, field_name, area_value, area_unit, is_active, created_by, updated_by)
           VALUES ($1, $2, 'Demo Main Plot', 3.000, 'ACRE', true, $3, $3)
           RETURNING id`,
          [demoFarmerId, villageId, staffId]
        )
      ).rows;
    }
    const demoFieldId = flRows[0].id;

    // 3. Ensure Demo Mechanic has an assigned maintenance ticket (if equipment exists)
    const { rows: eqRows } = await client.query(`SELECT id, asset_code FROM equipment WHERE is_active = true AND status <> 'RETIRED' ORDER BY id ASC LIMIT 2`);
    if (eqRows.length > 0) {
      const { rows: mtExists } = await client.query(
        `SELECT id FROM maintenance_tickets WHERE assigned_mechanic_user_id = $1 LIMIT 1`,
        [mechUserId]
      );
      if (mtExists.length === 0) {
        const { rows: seq } = await client.query(`SELECT 'MT-DEMO-' || LPAD(nextval('maintenance_ticket_no_seq')::text, 5, '0') AS no`);
        await client.query(
          `INSERT INTO maintenance_tickets
             (ticket_no, equipment_id, ticket_type, severity, status, title, description,
              reported_by_user_id, assigned_mechanic_user_id)
           VALUES ($1, $2, 'PREVENTIVE', 'MEDIUM', 'ASSIGNED',
                   'Demo 250-hr Filter & Oil Inspection',
                   'Scheduled evaluation maintenance task assigned to Demo Mechanic.',
                   $3, $4)`,
          [seq[0].no, eqRows[0].id, managerId, mechUserId]
        );
      }
    }

    // 4. Ensure Demo Farmer & Demo Operator share a real scheduled/pending booking if none exists
    const { rows: svcRows } = await client.query(
      `SELECT s.id, rr.id AS rate_id
         FROM rental_services s
         JOIN rental_rates rr ON rr.service_id = s.id
        WHERE s.code = 'TRACTOR_ROTAVATOR'
          AND rr.effective_from <= CURRENT_DATE
          AND (rr.effective_to IS NULL OR rr.effective_to > CURRENT_DATE)
        ORDER BY rr.effective_from DESC
        LIMIT 1`
    );
    const { rows: existingDemoBooking } = await client.query(
      `SELECT id FROM bookings WHERE farmer_id = $1 LIMIT 1`,
      [demoFarmerId]
    );
    if (svcRows.length > 0 && existingDemoBooking.length === 0) {
      const { rows: bIns } = await client.query(
        `INSERT INTO bookings
           (booking_no, farmer_id, field_id, service_id, rate_id, status, source, notes, created_by, updated_by)
         VALUES ('BK-DEMO-0001', $1, $2, $3, $4, 'PENDING', 'FARMER_PORTAL', 'Sample demo booking for evaluation', $5, $5)
         ON CONFLICT (booking_no) DO NOTHING
         RETURNING id`,
        [demoFarmerId, demoFieldId, svcRows[0].id, svcRows[0].rate_id, farmerUserId]
      );
      if (bIns.length > 0) {
        await client.query(
          `INSERT INTO booking_status_history (booking_id, from_status, to_status, event_type, changed_by)
           VALUES ($1, NULL, 'PENDING', 'CREATED', $2)`,
          [bIns[0].id, farmerUserId]
        );
      }
    }

    // 5. Ensure at least 1 demo follow-up exists for Staff/Manager
    const { rows: fuExists } = await client.query(`SELECT id FROM farmer_follow_ups WHERE farmer_id = $1 LIMIT 1`, [demoFarmerId]);
    if (fuExists.length === 0) {
      const { rows: fSeq } = await client.query(`SELECT 'FUP-DEMO-' || LPAD(nextval('follow_up_no_seq')::text, 5, '0') AS no`);
      await client.query(
        `INSERT INTO farmer_follow_ups
           (follow_up_no, farmer_id, follow_up_type, subject, contact_name, contact_phone,
            assigned_to_user_id, next_follow_up_date, status, notes, created_by, updated_by)
         VALUES ($1, $2, 'STRAW_REAPER', 'Demo Post-Harvest Straw Reaper Check', 'Demo Farmer', '+919800000006',
                 $3, (now() AT TIME ZONE 'Asia/Kolkata')::date + 2, 'PENDING', 'Evaluation follow-up task', $4, $4)`,
        [fSeq[0].no, demoFarmerId, staffId, managerId]
      );
    }

    return {
      personasSeeded: DEMO_PERSONAS.length,
      operatorProfileId: String(demoOpId),
      farmerProfileId: String(demoFarmerId),
    };
  }, pool);
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const env = getEnv();
    const res = await seedDemoPersonas(getPool(), {
      password: env.demoLoginPassword,
      bcryptRounds: env.BCRYPT_ROUNDS,
      env: process.env,
    });
    logger.info(res, 'Demo personas seeded successfully');
  } catch (err) {
    logger.error({ err: err.message }, 'Demo persona seed failed');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
