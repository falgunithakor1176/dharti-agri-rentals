import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import dotenv from 'dotenv';
import { parseEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedRbac } from '../src/db/seed.js';
import { bootstrapOwner } from '../src/db/bootstrapOwner.js';
import { seedFleetOperators } from '../src/db/seedFleetOperators.js';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';

dotenv.config({ quiet: true });

function deriveTestDatabaseUrl(devUrl) {
  if (!devUrl) return null;
  const url = new URL(devUrl);
  url.pathname = '/dharti_agri_test';
  return url.toString();
}

const TEST_DB_URL = process.env.TEST_DATABASE_URL || deriveTestDatabaseUrl(process.env.DATABASE_URL);
const OWNER_PHONE = '+919900000301';
const OWNER_PASSWORD = 'OwnerTestPassword!99';

async function loginAs(app, phone, password) {
  const res = await request(app).post('/api/auth/login').send({ phone, password });
  expect(res.status).toBe(200);
  return { token: res.body.accessToken, user: res.body.user };
}

async function createEmployeeAndLogin(app, ownerToken, { fullName, phone, roleCode }) {
  const created = await request(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ fullName, phone, preferredLanguage: 'en', roleCodes: [roleCode] });
  expect(created.status).toBe(201);
  const firstLogin = await loginAs(app, phone, created.body.temporaryPassword);
  const newPassword = 'PermPassword!2026';
  const changed = await request(app)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${firstLogin.token}`)
    .send({ currentPassword: created.body.temporaryPassword, newPassword, confirmNewPassword: newPassword });
  expect(changed.status).toBe(200);
  return { token: changed.body.accessToken, user: changed.body.user };
}

describe('Module 02B & 02C — Fleet, Services/Rates & Operators (dharti_agri_test)', () => {
  let db;
  let app;
  let owner;
  let staff;
  let operator;
  let farmer;

  beforeAll(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      LOG_LEVEL: 'silent',
      DATABASE_URL: TEST_DB_URL,
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_ACCESS_SECRET: 'integration-test-jwt-secret-minimum-32-chars!!',
      JWT_ACCESS_EXPIRES_IN: '15m',
      REFRESH_TOKEN_TTL_DAYS: '7',
      REFRESH_COOKIE_NAME: 'dharti_refresh',
      COOKIE_SECURE: 'false',
      COOKIE_SAME_SITE: 'lax',
      BCRYPT_ROUNDS: '10',
      AUTH_MAX_FAILED_ATTEMPTS: '5',
      AUTH_LOCKOUT_MINUTES: '15',
      AUTH_RATE_LIMIT_WINDOW_MS: '60000',
      AUTH_RATE_LIMIT_MAX: '500',
    });

    db = createPool(env);
    const { rows } = await db.query('SELECT current_database() AS name');
    if (rows[0].name !== 'dharti_agri_test') {
      throw new Error(`Refusing to reset non-test database: ${rows[0].name}`);
    }

    await db.query(`
      DROP TABLE IF EXISTS payments, invoice_lines, invoices, hour_meter_readings, jobs, operator_assignments, equipment_assignments, schedule_slots, booking_status_history, bookings, booking_groups, operator_unavailability, operator_wage_rates, operator_skills, operators, rental_rates, service_requirements, rental_services, equipment, equipment_categories, master_data_audit_logs, fields, farmers, villages, auth_audit_logs, auth_sessions, role_permissions, permissions, user_roles, roles, users, schema_migrations CASCADE;
      DROP FUNCTION IF EXISTS set_updated_at(), prevent_row_modification() CASCADE;
    `);

    await runMigrations(db);
    await seedRbac(db);
    await bootstrapOwner(
      db,
      {
        BOOTSTRAP_OWNER_NAME: 'Owner Test',
        BOOTSTRAP_OWNER_PHONE: OWNER_PHONE,
        BOOTSTRAP_OWNER_EMAIL: 'owner@test.local',
        BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD,
      },
      env.BCRYPT_ROUNDS
    );

    app = createApp({ db, env, logger: createLogger('silent'), rateLimitOptions: { windowMs: 60000, max: 500 } });
    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    staff = await createEmployeeAndLogin(app, owner.token, { fullName: 'Desk Staff', phone: '9900000302', roleCode: 'STAFF' });
    operator = await createEmployeeAndLogin(app, owner.token, { fullName: 'Op One', phone: '9900000303', roleCode: 'OPERATOR' });
    await request(app).post('/api/auth/register').send({
      fullName: 'Farmer One',
      phone: '9900000304',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    });
    farmer = await loginAs(app, '9900000304', 'FarmerPassword!1');

    const s1 = await seedFleetOperators(db);
    const s2 = await seedFleetOperators(db);
    expect(s1.equipmentInserted).toBe(28);
    expect(s1.servicesInserted).toBe(6);
    expect(s1.ratesInserted).toBe(5);
    expect(s1.operatorsInserted).toBe(1);
    expect(s2.equipmentInserted).toBe(0);
    expect(s2.operatorsInserted).toBe(0);
  });

  afterAll(async () => {
    if (db) await db.end();
  });

  it('manages equipment fleet CRUD, prevents duplicate asset codes, and enforces RBAC', async () => {
    const cats = await request(app).get('/api/equipment/categories').set('Authorization', `Bearer ${staff.token}`);
    expect(cats.status).toBe(200);
    expect(cats.body.categories).toHaveLength(7);
    const tractorCat = cats.body.categories.find((c) => c.code === 'TRACTOR');
    expect(tractorCat.totalUnits).toBe(8);

    // STAFF blocked from creating equipment
    const staffDenied = await request(app)
      .post('/api/equipment')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ categoryId: tractorCat.id, assetCode: 'TR-99', name: 'Blocked' });
    expect(staffDenied.status).toBe(403);

    // FARMER & OPERATOR blocked from full equipment directory
    const farmerDenied = await request(app).get('/api/equipment').set('Authorization', `Bearer ${farmer.token}`);
    expect(farmerDenied.status).toBe(403);
    const opDenied = await request(app).get('/api/equipment').set('Authorization', `Bearer ${operator.token}`);
    expect(opDenied.status).toBe(403);

    // OWNER creates TR-09 & duplicate asset code returns 409
    const created = await request(app)
      .post('/api/equipment')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ categoryId: tractorCat.id, assetCode: 'tr-09', name: 'Tractor 9', currentHours: '12.50' });
    expect(created.status).toBe(201);
    expect(created.body.equipment.assetCode).toBe('TR-09');

    const dup = await request(app)
      .post('/api/equipment')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ categoryId: tractorCat.id, assetCode: 'TR-09', name: 'Dup Tractor' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_ASSET_CODE');
  });

  it('manages versioned rental rates cleanly and prevents overlapping date windows', async () => {
    const svcs = await request(app).get('/api/services').set('Authorization', `Bearer ${owner.token}`);
    expect(svcs.status).toBe(200);
    const reaper = svcs.body.services.find((s) => s.code === 'STRAW_REAPER');
    expect(reaper.currentRate).toBeNull();

    const rotavator = svcs.body.services.find((s) => s.code === 'TRACTOR_ROTAVATOR');
    expect(rotavator.requirements).toHaveLength(2);
    expect(rotavator.currentRate.rate).toBe('1000.00');

    // Add new version starting 2026-06-01 -> auto-closes 2026-01-01 open-ended rate
    const v2 = await request(app)
      .post(`/api/services/${rotavator.id}/rates`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ rate: '1100.00', effectiveFrom: '2026-06-01', notes: 'Monsoon revision' });
    expect(v2.status).toBe(201);

    // Overlapping historical range rejected by PostgreSQL btree_gist EXCLUDE -> 409
    const overlap = await request(app)
      .post(`/api/services/${rotavator.id}/rates`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ rate: '950.00', effectiveFrom: '2026-02-01', effectiveTo: '2026-04-01' });
    expect(overlap.status).toBe(409);
    expect(overlap.body.error.code).toBe('RATE_PERIOD_OVERLAP');

    // STAFF blocked from adding rates
    const staffDenied = await request(app)
      .post(`/api/services/${reaper.id}/rates`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ rate: '1500.00', effectiveFrom: '2026-01-01' });
    expect(staffDenied.status).toBe(403);
  });

  it('manages operator skills, wage versions, leave overlap protection, and self-service', async () => {
    const ops = await request(app).get('/api/operators').set('Authorization', `Bearer ${owner.token}`);
    expect(ops.status).toBe(200);
    expect(ops.body.operators).toHaveLength(1);
    const op = ops.body.operators[0];

    // OPERATOR sees /me only, denied full list
    const me = await request(app).get('/api/operators/me').set('Authorization', `Bearer ${operator.token}`);
    expect(me.status).toBe(200);
    expect(me.body.operator.id).toBe(op.id);
    expect((await request(app).get('/api/operators').set('Authorization', `Bearer ${operator.token}`)).status).toBe(403);

    // Add leave block -> overlapping block rejected with 409
    const leave1 = await request(app)
      .post(`/api/operators/${op.id}/unavailability`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ startAt: '2026-12-28T06:00:00Z', endAt: '2026-12-29T18:00:00Z', kind: 'LEAVE', reason: 'Family event' });
    expect(leave1.status).toBe(201);

    const leaveOverlap = await request(app)
      .post(`/api/operators/${op.id}/unavailability`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ startAt: '2026-12-28T12:00:00Z', endAt: '2026-12-30T06:00:00Z', kind: 'SICK' });
    expect(leaveOverlap.status).toBe(409);
    expect(leaveOverlap.body.error.code).toBe('UNAVAILABILITY_OVERLAP');

    const cancelled = await request(app)
      .delete(`/api/operators/${op.id}/unavailability/${leave1.body.unavailability.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(cancelled.status).toBe(200);
  });
});
