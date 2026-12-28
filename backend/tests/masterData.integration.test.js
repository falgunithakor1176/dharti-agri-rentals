import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import dotenv from 'dotenv';
import { parseEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedRbac } from '../src/db/seed.js';
import { bootstrapOwner } from '../src/db/bootstrapOwner.js';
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
const OWNER_PHONE = '+919900000101';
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
    .send({
      fullName,
      phone,
      preferredLanguage: 'en',
      roleCodes: [roleCode],
    });
  expect(created.status).toBe(201);
  const tempPwd = created.body.temporaryPassword;
  const firstLogin = await loginAs(app, phone, tempPwd);
  const newPassword = 'PermPassword!2026';
  const changed = await request(app)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${firstLogin.token}`)
    .send({
      currentPassword: tempPwd,
      newPassword,
      confirmNewPassword: newPassword,
    });
  expect(changed.status).toBe(200);
  return { token: changed.body.accessToken, user: changed.body.user };
}

async function registerFarmerAndLogin(app, { fullName, phone, villageName = 'Sanwer' }) {
  const password = 'FarmerPassword!1';
  const reg = await request(app).post('/api/auth/register').send({
    fullName,
    phone,
    villageName,
    password,
    confirmPassword: password,
  });
  expect(reg.status).toBe(201);
  const login = await loginAs(app, phone, password);
  return { token: login.token, user: login.user };
}

describe('Module 02A — Villages, Farmers & Fields integration (dharti_agri_test)', () => {
  let db;
  let env;
  let app;

  let owner;
  let manager;
  let staff;
  let operator;
  let mechanic;
  let farmerUser1;
  let farmerUser2;
  let farmerUser3;

  let sanwerVillage;
  let unconfiguredVillage;
  let offlineFarmer1;

  beforeAll(async () => {
    if (!TEST_DB_URL) {
      throw new Error('DATABASE_URL or TEST_DATABASE_URL required for integration tests');
    }

    env = parseEnv({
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
    const { rows: dbNameRows } = await db.query('SELECT current_database() AS name');
    if (dbNameRows[0].name !== 'dharti_agri_test') {
      throw new Error(`Refusing to reset non-test database: ${dbNameRows[0].name}`);
    }

    await db.query(`
      DROP TABLE IF EXISTS razorpay_test_orders, notifications, farmer_follow_ups, subsidy_claims, refund_requests, invoice_credit_notes, operator_wage_entries, tool_rentals, maintenance_parts_used, spare_part_movements, maintenance_tickets, spare_parts, fuel_stock_movements, fuel_logs, fuel_purchases, fuel_tanks, fuel_suppliers, payments, invoice_lines, invoices, hour_meter_readings, jobs, operator_assignments, equipment_assignments, schedule_slots, booking_status_history, bookings, booking_groups, operator_unavailability, operator_wage_rates, operator_skills, operators, rental_rates, service_requirements, rental_services, equipment, equipment_categories, master_data_audit_logs, fields, farmers, villages, auth_audit_logs, auth_sessions, role_permissions, permissions, user_roles, roles, users, schema_migrations CASCADE;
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

    app = createApp({
      db,
      env,
      logger: createLogger('silent'),
      rateLimitOptions: { windowMs: 60000, max: 500 },
    });

    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    manager = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Manager User',
      phone: '9900000102',
      roleCode: 'MANAGER',
    });
    staff = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Staff User',
      phone: '9900000103',
      roleCode: 'STAFF',
    });
    operator = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Operator User',
      phone: '9900000104',
      roleCode: 'OPERATOR',
    });
    mechanic = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Mechanic User',
      phone: '9900000105',
      roleCode: 'MECHANIC',
    });
    farmerUser1 = await registerFarmerAndLogin(app, {
      fullName: 'Ramesh Patidar',
      phone: '9900000201',
    });
    farmerUser2 = await registerFarmerAndLogin(app, {
      fullName: 'Suresh Patidar',
      phone: '9900000202',
    });
    farmerUser3 = await registerFarmerAndLogin(app, {
      fullName: 'Dinesh Verma',
      phone: '9900000203',
    });
  });

  afterAll(async () => {
    if (db) await db.end();
  });

  it('handles village CRUD, case-insensitive uniqueness, optional factor/GPS, and preserves blank GPS as null', async () => {
    const v1 = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        name: 'Sanwer',
        blockName: 'Sanwer',
        acrePerBigha: '0.625000',
        bighaLabel: 'Demo Pakka Bigha',
        latitude: '22.976200',
        longitude: '75.833600',
      });
    expect(v1.status).toBe(201);
    expect(v1.body.village.acrePerBigha).toBe('0.625000');
    sanwerVillage = v1.body.village;

    // Duplicate case-insensitive (name, block, district) -> 409
    const dup = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'sanwer', blockName: 'SANWER', district: 'indore' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_VILLAGE');

    // Blank GPS stays null (never 0) and unconfigured factor stays null
    const v2 = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'Depalpur',
        blockName: 'Depalpur',
        acrePerBigha: '',
        latitude: '',
        longitude: '   ',
      });
    expect(v2.status).toBe(201);
    expect(v2.body.village.acrePerBigha).toBeNull();
    expect(v2.body.village.latitude).toBeNull();
    expect(v2.body.village.longitude).toBeNull();
    unconfiguredVillage = v2.body.village;

    // Half-coordinate pair rejected with 400
    const half = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Hatod', latitude: '22.790000' });
    expect(half.status).toBe(400);

    // Bad range rejected with 400
    const badRange = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Hatod', latitude: '99', longitude: '75.8' });
    expect(badRange.status).toBe(400);

    // Swapped MP coordinates return soft non-blocking warning
    const swapped = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Rau', blockName: 'Indore', latitude: '75.800000', longitude: '22.640000' });
    expect(swapped.status).toBe(201);
    expect(swapped.body.village.regionWarning).toBe('COORDINATES_OUTSIDE_MP_REGION');
  });

  it('enforces RBAC matrix strictly across all 6 roles', async () => {
    // MECHANIC denied everything in 02A management APIs
    expect(
      (await request(app).get('/api/villages').set('Authorization', `Bearer ${mechanic.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/farmers').set('Authorization', `Bearer ${mechanic.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/fields/map-pins').set('Authorization', `Bearer ${mechanic.token}`)).status
    ).toBe(403);

    // OPERATOR blocked from full villages management, map-summary, farmers directory, and fields
    expect(
      (await request(app).get('/api/villages').set('Authorization', `Bearer ${operator.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/villages/${sanwerVillage.id}`).set('Authorization', `Bearer ${operator.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/villages/map-summary').set('Authorization', `Bearer ${operator.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/farmers').set('Authorization', `Bearer ${operator.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/fields/map-pins').set('Authorization', `Bearer ${operator.token}`)).status
    ).toBe(403);

    // FARMER blocked from villages management directory & single village management endpoint
    expect(
      (await request(app).get('/api/villages').set('Authorization', `Bearer ${farmerUser1.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/villages/${sanwerVillage.id}`).set('Authorization', `Bearer ${farmerUser1.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/villages/map-summary').set('Authorization', `Bearer ${farmerUser1.token}`)).status
    ).toBe(403);

    // Restricted lookup API works for FARMER & OPERATOR with NO counts, NO GPS, NO summary stats
    for (const tok of [farmerUser1.token, operator.token, staff.token]) {
      const lookup = await request(app).get('/api/villages/lookup').set('Authorization', `Bearer ${tok}`);
      expect(lookup.status).toBe(200);
      expect(lookup.body.counts).toBeUndefined();
      expect(lookup.body.villages.length).toBeGreaterThan(0);
      const row = lookup.body.villages[0];
      expect(row.farmerCount).toBeUndefined();
      expect(row.activeFieldCount).toBeUndefined();
      expect(row.mappedFieldCount).toBeUndefined();
      expect(row.latitude).toBeUndefined();
      expect(row.longitude).toBeUndefined();
    }

    // STAFF has read-only access to /api/villages, blocked from writes, map-summary, and map-pins
    expect(
      (await request(app).get('/api/villages').set('Authorization', `Bearer ${staff.token}`)).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/villages')
          .set('Authorization', `Bearer ${staff.token}`)
          .send({ name: 'Blocked Village' })
      ).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/villages/map-summary').set('Authorization', `Bearer ${staff.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/fields/map-pins').set('Authorization', `Bearer ${staff.token}`)).status
    ).toBe(403);

    // FARMER unlinked self-service returns linked: false, blocked from directory
    const myProfile = await request(app)
      .get('/api/farmers/me')
      .set('Authorization', `Bearer ${farmerUser1.token}`);
    expect(myProfile.status).toBe(200);
    expect(myProfile.body.linked).toBe(false);

    const myFields = await request(app)
      .get('/api/farmers/me/fields')
      .set('Authorization', `Bearer ${farmerUser1.token}`);
    expect(myFields.status).toBe(200);
    expect(myFields.body.linked).toBe(false);
    expect(myFields.body.fields).toEqual([]);

    expect(
      (await request(app).get('/api/farmers').set('Authorization', `Bearer ${farmerUser1.token}`)).status
    ).toBe(403);
  });

  it('detects duplicate farmers on create, update (excluding self), and create-from-user', async () => {
    const f1 = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fullName: 'Ramesh Patidar',
        phone: '99000 00201',
        villageId: sanwerVillage.id,
        notes: 'Private internal note',
      });
    expect(f1.status).toBe(201);
    expect(f1.body.farmer.hasLogin).toBe(false);
    offlineFarmer1 = f1.body.farmer;

    // Create with shared family phone without ack -> 409 DUPLICATE_FARMER_WARNING
    const warn = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fullName: 'Mohan Patidar',
        phone: '9900000201',
        villageId: sanwerVillage.id,
        phoneOwnerNote: 'Brother phone',
      });
    expect(warn.status).toBe(409);
    expect(warn.body.error.code).toBe('DUPLICATE_FARMER_WARNING');
    expect(warn.body.error.details.matches.some((m) => m.id === offlineFarmer1.id)).toBe(true);

    // Explicit acknowledgement succeeds for shared family phone
    const brother = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fullName: 'Mohan Patidar',
        phone: '9900000201',
        villageId: sanwerVillage.id,
        phoneOwnerNote: 'Brother phone',
        duplicateAcknowledged: true,
      });
    expect(brother.status).toBe(201);
    expect(brother.body.farmer.duplicateAcknowledged).toBe(true);

    // Update self keeping same phone & village must NOT self-match as duplicate
    const selfUpdate = await request(app)
      .patch(`/api/farmers/${brother.body.farmer.id}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        phone: '9900000201',
        notes: 'Updated note',
      });
    expect(selfUpdate.status).toBe(200);

    // Updating a distinct farmer to collide with existing phone triggers 409 warning
    const third = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fullName: 'Gopal Sharma',
        phone: '9900000999',
        villageId: sanwerVillage.id,
      });
    expect(third.status).toBe(201);

    const collideUpdate = await request(app)
      .patch(`/api/farmers/${third.body.farmer.id}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ phone: '9900000201' });
    expect(collideUpdate.status).toBe(409);
    expect(collideUpdate.body.error.code).toBe('DUPLICATE_FARMER_WARNING');

    // create-from-user with matching phone warns unless acknowledged
    const fromUserWarn = await request(app)
      .post('/api/farmers/from-user')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        userId: farmerUser1.user.id,
        villageId: sanwerVillage.id,
      });
    expect(fromUserWarn.status).toBe(409);
    expect(fromUserWarn.body.error.code).toBe('DUPLICATE_FARMER_WARNING');

    // Clean create-from-user succeeds when no match exists (farmerUser3)
    const fromUserOk = await request(app)
      .post('/api/farmers/from-user')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        userId: farmerUser3.user.id,
        villageId: unconfiguredVillage.id,
      });
    expect(fromUserOk.status).toBe(201);
    expect(fromUserOk.body.farmer.linkedUser.id).toBe(farmerUser3.user.id);
    expect(fromUserOk.body.farmer.linkedUser.ownershipVerified).toBe(true);
  });

  it('computes exact NUMERIC area_acres, preserves bigha snapshot, prevents fan-out counts, and omits PII on map-pins', async () => {
    // BIGHA on village with NULL factor -> 400
    const noFactor = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'Depalpur Plot',
        villageId: unconfiguredVillage.id,
        areaValue: '5.000',
        areaUnit: 'BIGHA',
      });
    expect(noFactor.status).toBe(400);
    expect(noFactor.body.error.code).toBe('VILLAGE_BIGHA_FACTOR_NOT_CONFIGURED');

    // Create 3 active fields for offlineFarmer1 (including cross-village ACRE plot!)
    const fl1 = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'Khet North',
        villageId: sanwerVillage.id,
        areaValue: '12.000',
        areaUnit: 'BIGHA',
        landmark: 'Near Shiv temple',
        latitude: '22.977000',
        longitude: '75.834000',
        locationAccuracyM: '10.50',
        locationSource: 'MAP_PIN',
      });
    expect(fl1.status).toBe(201);
    expect(fl1.body.field.acrePerBighaUsed).toBe('0.625000');
    expect(fl1.body.field.areaAcres).toBe('7.500');

    // Active duplicate field name for same farmer -> 409
    const dupField = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'khet north',
        villageId: sanwerVillage.id,
        areaValue: '2.000',
        areaUnit: 'ACRE',
      });
    expect(dupField.status).toBe(409);
    expect(dupField.body.error.code).toBe('DUPLICATE_FIELD_NAME');

    // Deactivate & reuse same field name is allowed
    const flTemp = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'Temp Plot',
        villageId: sanwerVillage.id,
        areaValue: '1.000',
        areaUnit: 'ACRE',
      });
    expect(flTemp.status).toBe(201);
    await request(app)
      .patch(`/api/fields/${flTemp.body.field.id}/deactivate`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ reason: 'Sold plot' });

    const fl2 = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'Temp Plot',
        villageId: sanwerVillage.id,
        areaValue: '3.250',
        areaUnit: 'ACRE',
        latitude: '',
        longitude: '',
      });
    expect(fl2.status).toBe(201);
    expect(fl2.body.field.latitude).toBeNull();
    expect(fl2.body.field.areaAcres).toBe('3.250');

    const fl3 = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'Well Side Plot',
        villageId: sanwerVillage.id,
        areaValue: '4.000',
        areaUnit: 'BIGHA',
      });
    expect(fl3.status).toBe(201);

    // Update village factor -> existing fields MUST keep snapshot 0.625000 & 7.500!
    const factorUpdate = await request(app)
      .patch(`/api/villages/${sanwerVillage.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ acrePerBigha: '0.500000', reason: 'Revised local factor' });
    expect(factorUpdate.status).toBe(200);

    const afterVillageEdit = await request(app)
      .get(`/api/fields/${fl1.body.field.id}`)
      .set('Authorization', `Bearer ${staff.token}`);
    expect(afterVillageEdit.body.field.acrePerBighaUsed).toBe('0.625000');
    expect(afterVillageEdit.body.field.areaAcres).toBe('7.500');

    // Editing ONLY landmark preserves historical snapshot 0.625000 and locationCapturedAt
    const prevCapturedAt = fl1.body.field.locationCapturedAt;
    const landmarkOnly = await request(app)
      .patch(`/api/fields/${fl1.body.field.id}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ landmark: 'Near Banyan tree' });
    expect(landmarkOnly.status).toBe(200);
    expect(landmarkOnly.body.field.acrePerBighaUsed).toBe('0.625000');
    expect(landmarkOnly.body.field.areaAcres).toBe('7.500');
    expect(landmarkOnly.body.field.locationCapturedAt).toBe(prevCapturedAt);

    // Submitting numerically equivalent decimal coordinates must NOT refresh locationCapturedAt
    const equivCoords = await request(app)
      .patch(`/api/fields/${fl1.body.field.id}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ latitude: '22.977', longitude: '75.834' });
    expect(equivCoords.status).toBe(200);
    expect(equivCoords.body.field.locationCapturedAt).toBe(prevCapturedAt);

    // Verify NO fan-out duplicate counts on /api/villages/map-summary
    const summary = await request(app)
      .get('/api/villages/map-summary')
      .set('Authorization', `Bearer ${manager.token}`);
    expect(summary.status).toBe(200);
    const sanwerSum = summary.body.villages.find((v) => v.id === sanwerVillage.id);
    // sanwer has 3 active farmers (offlineFarmer1, brother, third) and 3 active fields (fl1, fl2, fl3)
    expect(sanwerSum.farmerCount).toBe(3);
    expect(sanwerSum.activeFieldCount).toBe(3);
    expect(sanwerSum.mappedFieldCount).toBe(1);

    // Verify /api/fields/map-pins omits PII (phone, email, notes, userId)
    const pinsRes = await request(app)
      .get(`/api/fields/map-pins?villageId=${sanwerVillage.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(pinsRes.status).toBe(200);
    expect(pinsRes.body.pins).toHaveLength(1);
    const pin = pinsRes.body.pins[0];
    expect(pin.phone).toBeUndefined();
    expect(pin.email).toBeUndefined();
    expect(pin.notes).toBeUndefined();
    expect(pin.userId).toBeUndefined();
    expect(pin.farmerName).toBe('Ramesh Patidar');
  });

  it('handles secure linking, unlinking, role checks, and concurrent link-user races', async () => {
    // Linking non-FARMER user (operator) is rejected
    const badRole = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/link-user`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ userId: operator.user.id });
    expect(badRole.status).toBe(400);
    expect(badRole.body.error.code).toBe('NOT_A_FARMER_USER');

    // Concurrent race A: 2 different users trying to link to the SAME farmer -> [200, 409]
    const [raceA1, raceA2] = await Promise.all([
      request(app)
        .post(`/api/farmers/${offlineFarmer1.id}/link-user`)
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ userId: farmerUser1.user.id }),
      request(app)
        .post(`/api/farmers/${offlineFarmer1.id}/link-user`)
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ userId: farmerUser2.user.id }),
    ]);
    expect([raceA1.status, raceA2.status].sort()).toEqual([200, 409]);

    const winningUser = raceA1.status === 200 ? farmerUser1 : farmerUser2;
    const losingUser = raceA1.status === 200 ? farmerUser2 : farmerUser1;

    // Linked farmer now sees own profile & 3 active fields via /me and /me/fields
    const meAfterLink = await request(app)
      .get('/api/farmers/me')
      .set('Authorization', `Bearer ${winningUser.token}`);
    expect(meAfterLink.status).toBe(200);
    expect(meAfterLink.body.linked).toBe(true);
    expect(meAfterLink.body.farmer.id).toBe(offlineFarmer1.id);
    expect(meAfterLink.body.farmer.linkedUser.ownershipVerified).toBe(true);

    const myFieldsAfterLink = await request(app)
      .get('/api/farmers/me/fields')
      .set('Authorization', `Bearer ${winningUser.token}`);
    expect(myFieldsAfterLink.status).toBe(200);
    expect(myFieldsAfterLink.body.fields).toHaveLength(3);

    // STAFF cannot unlink (403); OWNER/MANAGER can
    const staffUnlink = await request(app)
      .delete(`/api/farmers/${offlineFarmer1.id}/link-user`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ reason: 'Should fail' });
    expect(staffUnlink.status).toBe(403);

    // Create two more offline farmers for concurrent race B: 1 user -> 2 farmers
    // Use distinct realistic names so pg_trgm duplicate warning does not trigger in the same village
    const fARes = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ fullName: 'Kishore Malviya', phone: '9900000771', villageId: sanwerVillage.id });
    expect(fARes.status).toBe(201);
    const fA = fARes.body.farmer;

    const fBRes = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ fullName: 'Bhagirath Solanki', phone: '9900000772', villageId: sanwerVillage.id });
    expect(fBRes.status).toBe(201);
    const fB = fBRes.body.farmer;

    const [raceB1, raceB2] = await Promise.all([
      request(app)
        .post(`/api/farmers/${fA.id}/link-user`)
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ userId: losingUser.user.id }),
      request(app)
        .post(`/api/farmers/${fB.id}/link-user`)
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ userId: losingUser.user.id }),
    ]);
    expect([raceB1.status, raceB2.status].sort()).toEqual([200, 409]);

    // Unlink requires reason & preserves both farmer and user rows
    const noReason = await request(app)
      .delete(`/api/farmers/${offlineFarmer1.id}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ reason: '' });
    expect(noReason.status).toBe(400);

    const unlinkOk = await request(app)
      .delete(`/api/farmers/${offlineFarmer1.id}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ reason: 'Wrong account linked by desk staff' });
    expect(unlinkOk.status).toBe(200);
    expect(unlinkOk.body.farmer.userId).toBeNull();
    expect(unlinkOk.body.farmer.hasLogin).toBe(false);
  });

  it('escapes LIKE wildcards, paginates deterministically, and enforces append-only audit logs', async () => {
    const wildcard = await request(app)
      .get('/api/farmers?search=%25&page=1&limit=10')
      .set('Authorization', `Bearer ${staff.token}`);
    expect(wildcard.status).toBe(200);
    expect(wildcard.body.pagination.total).toBe(0);

    const page1 = await request(app)
      .get('/api/farmers?page=1&limit=2&sort=name_asc')
      .set('Authorization', `Bearer ${staff.token}`);
    expect(page1.status).toBe(200);
    expect(page1.body.farmers).toHaveLength(2);
    expect(page1.body.pagination.total).toBeGreaterThanOrEqual(5);

    // Partial phone digit search (6 digits) matches phone fragments instead of ID-only lookup
    const partialPhone = await request(app)
      .get('/api/farmers?search=9900000&page=1&limit=10')
      .set('Authorization', `Bearer ${staff.token}`);
    expect(partialPhone.status).toBe(200);
    expect(partialPhone.body.pagination.total).toBeGreaterThanOrEqual(5);

    const suffixPhone = await request(app)
      .get('/api/farmers?search=000771&page=1&limit=10')
      .set('Authorization', `Bearer ${staff.token}`);
    expect(suffixPhone.status).toBe(200);
    expect(suffixPhone.body.farmers.some((f) => f.phone === '+919900000771')).toBe(true);

    // Explicit #ID search returns exact matching farmer
    const byId = await request(app)
      .get(`/api/farmers?search=%23${offlineFarmer1.id}&page=1&limit=10`)
      .set('Authorization', `Bearer ${staff.token}`);
    expect(byId.status).toBe(200);
    expect(byId.body.farmers).toHaveLength(1);
    expect(byId.body.farmers[0].id).toBe(offlineFarmer1.id);

    // BUG-14 verification: deactivated farmer rejects linking & field creation with 409
    const deactRes = await request(app)
      .patch(`/api/farmers/${offlineFarmer1.id}/deactivate`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ reason: 'Moved away' });
    expect(deactRes.status).toBe(200);

    const linkInactive = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/link-user`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ userId: farmerUser1.user.id });
    expect(linkInactive.status).toBe(409);
    expect(linkInactive.body.error.code).toBe('ENTITY_DEACTIVATED');

    const fieldInactive = await request(app)
      .post(`/api/farmers/${offlineFarmer1.id}/fields`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        fieldName: 'Blocked Plot',
        villageId: sanwerVillage.id,
        areaValue: '2.000',
        areaUnit: 'ACRE',
      });
    expect(fieldInactive.status).toBe(409);
    expect(fieldInactive.body.error.code).toBe('ENTITY_DEACTIVATED');

    // Append-only trigger rejects UPDATE and DELETE
    await expect(db.query(`DELETE FROM master_data_audit_logs`)).rejects.toThrow(/append-only/);
    await expect(
      db.query(`UPDATE master_data_audit_logs SET action = 'TAMPERED'`)
    ).rejects.toThrow(/append-only/);

    const { rows: auditRows } = await db.query(
      `SELECT action, changes FROM master_data_audit_logs`
    );
    const actions = new Set(auditRows.map((r) => r.action));
    expect(actions.has('VILLAGE_FACTOR_UPDATED')).toBe(true);
    expect(actions.has('FARMER_CREATED_DUPLICATE_ACK')).toBe(true);
    expect(actions.has('FARMER_LINKED_USER')).toBe(true);
    expect(actions.has('FARMER_UNLINKED_USER')).toBe(true);
    expect(actions.has('FIELD_CREATED')).toBe(true);

    // Verify FARMER_UPDATED audit logs meaningful fields including notes, phoneOwnerNote & preferredLanguage
    const farmerUpdateAudit = auditRows.find((r) => r.action === 'FARMER_UPDATED');
    expect(farmerUpdateAudit).toBeTruthy();
    expect(farmerUpdateAudit.changes.after).toHaveProperty('notes');
    expect(farmerUpdateAudit.changes.after).toHaveProperty('phoneOwnerNote');
    expect(farmerUpdateAudit.changes.after).toHaveProperty('preferredLanguage');
  });
});
