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
  let manager;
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

    app = createApp({ db, env, logger: createLogger('silent'), rateLimitOptions: { windowMs: 60000, max: 500 } });
    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    manager = await createEmployeeAndLogin(app, owner.token, { fullName: 'Fleet Manager', phone: '9900000305', roleCode: 'MANAGER' });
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

    const unitId = created.body.equipment.id;

    // BUG-08: No-op update (including equivalent decimal '12.5' == '12.50') writes ZERO audit rows
    const { rows: beforeNoop } = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM master_data_audit_logs WHERE entity_type = 'EQUIPMENT' AND entity_id = $1`,
      [unitId]
    );
    const noop = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Tractor 9', status: 'IN_SERVICE', currentHours: '12.5' });
    expect(noop.status).toBe(200);
    const { rows: afterNoop } = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM master_data_audit_logs WHERE entity_type = 'EQUIPMENT' AND entity_id = $1`,
      [unitId]
    );
    expect(afterNoop[0].cnt).toBe(beforeNoop[0].cnt);

    // BUG-08: Updating descriptive/meter config fields logs full before/after diff
    const descUpdate = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        name: 'Tractor 9 Upgraded',
        brandModel: 'Swaraj 855',
        serviceIntervalHours: '250.00',
        purchaseYear: 2024,
        notes: 'Front bumper fitted',
      });
    expect(descUpdate.status).toBe(200);
    const { rows: descAudit } = await db.query(
      `SELECT action, changes, actor_user_id FROM master_data_audit_logs
        WHERE entity_type = 'EQUIPMENT' AND entity_id = $1 AND action = 'EQUIPMENT_UPDATED'
        ORDER BY id DESC LIMIT 1`,
      [unitId]
    );
    expect(descAudit).toHaveLength(1);
    expect(descAudit[0].changes.after).toMatchObject({
      name: 'Tractor 9 Upgraded',
      brandModel: 'Swaraj 855',
      serviceIntervalHours: '250.00',
      purchaseYear: 2024,
      notes: 'Front bumper fitted',
    });
    expect(descAudit[0].changes.before.name).toBe('Tractor 9');

    // BUG-07: IN_SERVICE -> OUT_OF_SERVICE requires mandatory reason
    const oosNoReason = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ status: 'OUT_OF_SERVICE' });
    expect(oosNoReason.status).toBe(400);
    expect(oosNoReason.body.error.code).toBe('REASON_REQUIRED');

    // MANAGER can mark OUT_OF_SERVICE -> IN_SERVICE with reason
    const oosOk = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ status: 'OUT_OF_SERVICE', reason: 'Clutch adjustment needed' });
    expect(oosOk.status).toBe(200);
    expect(oosOk.body.equipment.status).toBe('OUT_OF_SERVICE');

    const backNoReason = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ status: 'IN_SERVICE' });
    expect(backNoReason.status).toBe(400);

    const backOk = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ status: 'IN_SERVICE', reason: 'Clutch repaired and tested' });
    expect(backOk.status).toBe(200);

    // MANAGER cannot retire equipment (OWNER only)
    const mgrRetire = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ status: 'RETIRED', reason: 'Attempt by manager' });
    expect(mgrRetire.status).toBe(403);
    expect(mgrRetire.body.error.code).toBe('OWNER_REQUIRED');

    // OWNER cannot retire without mandatory reason
    const retireNoReason = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'RETIRED' });
    expect(retireNoReason.status).toBe(400);
    expect(retireNoReason.body.error.code).toBe('REASON_REQUIRED');

    // OWNER can transition OUT_OF_SERVICE -> RETIRED with reason
    await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'OUT_OF_SERVICE', reason: 'Engine seized' });
    const retireOk = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'RETIRED', reason: 'Sold after engine failure' });
    expect(retireOk.status).toBe(200);
    expect(retireOk.body.equipment.status).toBe('RETIRED');

    // RETIRED -> OUT_OF_SERVICE and ordinary PATCH RETIRED -> IN_SERVICE are blocked
    const retToOos = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'OUT_OF_SERVICE', reason: 'Try repair' });
    expect(retToOos.status).toBe(409);
    expect(retToOos.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    const retPatchToIn = await request(app)
      .patch(`/api/equipment/${unitId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'IN_SERVICE', reason: 'Try bypass restore' });
    expect(retPatchToIn.status).toBe(409);
    expect(retPatchToIn.body.error.code).toBe('INVALID_STATUS_TRANSITION');

    // Reactivating an inactive RETIRED unit must NOT auto-restore operational status
    await request(app)
      .patch(`/api/equipment/${unitId}/deactivate`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Archive retired unit' });
    const reactivated = await request(app)
      .patch(`/api/equipment/${unitId}/reactivate`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.equipment.isActive).toBe(true);
    expect(reactivated.body.equipment.status).toBe('RETIRED');

    // Explicit restore endpoint: MANAGER blocked (403), missing reason blocked (400), OWNER ok (200)
    const mgrRestore = await request(app)
      .patch(`/api/equipment/${unitId}/restore`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ reason: 'Manager attempt' });
    expect(mgrRestore.status).toBe(403);

    const restoreNoReason = await request(app)
      .patch(`/api/equipment/${unitId}/restore`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: '' });
    expect(restoreNoReason.status).toBe(400);

    const restoreOk = await request(app)
      .patch(`/api/equipment/${unitId}/restore`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Reconditioned engine installed' });
    expect(restoreOk.status).toBe(200);
    expect(restoreOk.body.equipment.status).toBe('IN_SERVICE');

    const { rows: statusAudit } = await db.query(
      `SELECT action, reason, changes, actor_user_id, created_at FROM master_data_audit_logs
        WHERE entity_type = 'EQUIPMENT' AND entity_id = $1 AND action IN ('EQUIPMENT_STATUS_CHANGED', 'EQUIPMENT_RESTORED')
        ORDER BY id DESC`,
      [unitId]
    );
    expect(statusAudit.some((r) => r.action === 'EQUIPMENT_RESTORED' && r.reason === 'Reconditioned engine installed')).toBe(true);
    expect(statusAudit.every((r) => r.actor_user_id && r.created_at && r.reason)).toBe(true);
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

    // STAFF & MANAGER blocked from adding rates (Decision 3: OWNER-only)
    const staffDenied = await request(app)
      .post(`/api/services/${reaper.id}/rates`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ rate: '1500.00', effectiveFrom: '2026-01-01' });
    expect(staffDenied.status).toBe(403);
    const mgrRateDenied = await request(app)
      .post(`/api/services/${reaper.id}/rates`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ rate: '1500.00', effectiveFrom: '2026-01-01' });
    expect(mgrRateDenied.status).toBe(403);

    // MANAGER also blocked from managing operator wage rates (Decision 3: OWNER-only)
    const opsNow = (await request(app).get('/api/operators').set('Authorization', `Bearer ${owner.token}`)).body.operators;
    const mgrWageDenied = await request(app)
      .post(`/api/operators/${opsNow[0].id}/wage-rates`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ basis: 'DAY', rate: '500.00', effectiveFrom: '2026-01-01' });
    expect(mgrWageDenied.status).toBe(403);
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

  it('manages operator account linking, mismatch protection, concurrency races, OWNER-only unlink, and audit logs', async () => {
    const cats = (await request(app).get('/api/equipment/categories').set('Authorization', `Bearer ${owner.token}`)).body.categories;
    const tractorCat = cats.find((c) => c.code === 'TRACTOR');

    // Create eligible unlinked OPERATOR users and an inactive OPERATOR user
    const unlinkedA = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Unlinked Op A',
      phone: '9900000311',
      roleCode: 'OPERATOR',
    });
    const unlinkedB = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Unlinked Op B',
      phone: '9900000312',
      roleCode: 'OPERATOR',
    });
    const unlinkedC = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Unlinked Op C',
      phone: '9900000313',
      roleCode: 'OPERATOR',
    });
    const inactiveOpUser = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Inactive Op User',
      phone: '9900000314',
      roleCode: 'OPERATOR',
    });
    const deactRes = await request(app)
      .patch(`/api/users/${inactiveOpUser.user.id}/deactivate`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(deactRes.status).toBe(200);

    // GET /api/operators/unlinked-users: RBAC & exact eligibility filter
    expect((await request(app).get('/api/operators/unlinked-users').set('Authorization', `Bearer ${staff.token}`)).status).toBe(403);
    expect((await request(app).get('/api/operators/unlinked-users').set('Authorization', `Bearer ${operator.token}`)).status).toBe(403);

    const unlinkedList = await request(app)
      .get('/api/operators/unlinked-users?limit=50')
      .set('Authorization', `Bearer ${manager.token}`);
    expect(unlinkedList.status).toBe(200);
    const listedIds = unlinkedList.body.users.map((u) => u.id);
    expect(listedIds).toContain(unlinkedA.user.id);
    expect(listedIds).toContain(unlinkedB.user.id);
    expect(listedIds).toContain(unlinkedC.user.id);
    expect(listedIds).not.toContain(operator.user.id); // already linked
    expect(listedIds).not.toContain(staff.user.id); // wrong role
    expect(listedIds).not.toContain(manager.user.id); // wrong role
    expect(listedIds).not.toContain(farmer.user.id); // wrong role
    expect(listedIds).not.toContain(inactiveOpUser.user.id); // inactive

    // POST /api/operators/from-user validations & success
    const fromWrongRole = await request(app)
      .post('/api/operators/from-user')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: staff.user.id });
    expect(fromWrongRole.status).toBe(400);
    expect(fromWrongRole.body.error.code).toBe('NOT_AN_OPERATOR_USER');

    const fromInactive = await request(app)
      .post('/api/operators/from-user')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: inactiveOpUser.user.id });
    expect(fromInactive.status).toBe(409);
    expect(fromInactive.body.error.code).toBe('ENTITY_DEACTIVATED');

    const fromAlreadyLinked = await request(app)
      .post('/api/operators/from-user')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: operator.user.id });
    expect(fromAlreadyLinked.status).toBe(409);
    expect(fromAlreadyLinked.body.error.code).toBe('USER_ALREADY_LINKED');

    // Duplicate phone conflict on from-user
    const dupPhoneOffline = await request(app)
      .post('/api/operators')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fullName: 'Existing Offline Phone', phone: '9900000311', skillCategoryIds: [tractorCat.id] });
    expect(dupPhoneOffline.status).toBe(201);
    const fromDupPhone = await request(app)
      .post('/api/operators/from-user')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedA.user.id });
    expect(fromDupPhone.status).toBe(409);
    expect(fromDupPhone.body.error.code).toBe('DUPLICATE_OPERATOR');

    // Successful from-user creation for unlinkedB
    const fromUserOk = await request(app)
      .post('/api/operators/from-user')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedB.user.id, skillCategoryIds: [tractorCat.id] });
    expect(fromUserOk.status).toBe(201);
    expect(fromUserOk.body.operator.hasLogin).toBe(true);
    expect(fromUserOk.body.operator.linkedUser.id).toBe(unlinkedB.user.id);
    const opFromUserId = fromUserOk.body.operator.id;

    // Create offline operator with DIFFERENT phone than unlinkedC to test phone-mismatch linking
    const offlineMismatch = await request(app)
      .post('/api/operators')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ fullName: 'Ramesh Offline Driver', phone: '9900000390', skillCategoryIds: [tractorCat.id] });
    expect(offlineMismatch.status).toBe(201);
    const mismatchOpId = offlineMismatch.body.operator.id;

    // Add wage + leave to confirm unlink preserves history
    const wageRes = await request(app)
      .post(`/api/operators/${mismatchOpId}/wage-rates`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ basis: 'DAY', rate: '650.00', effectiveFrom: '2026-01-01' });
    expect(wageRes.status).toBe(201);
    const leaveRes = await request(app)
      .post(`/api/operators/${mismatchOpId}/unavailability`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ startAt: '2027-02-01T06:00:00Z', endAt: '2027-02-02T18:00:00Z', kind: 'LEAVE', reason: 'Preserved leave' });
    expect(leaveRes.status).toBe(201);

    // POST /api/operators/:id/link-user negative checks
    const noConfirm = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedC.user.id });
    expect(noConfirm.status).toBe(400);

    const linkWrongRole = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: staff.user.id, identityConfirmed: true });
    expect(linkWrongRole.status).toBe(400);
    expect(linkWrongRole.body.error.code).toBe('NOT_AN_OPERATOR_USER');

    const linkInactiveUser = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: inactiveOpUser.user.id, identityConfirmed: true });
    expect(linkInactiveUser.status).toBe(409);
    expect(linkInactiveUser.body.error.code).toBe('ENTITY_DEACTIVATED');

    const linkAlreadyLinkedUser = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedB.user.id, identityConfirmed: true });
    expect(linkAlreadyLinkedUser.status).toBe(409);
    expect(linkAlreadyLinkedUser.body.error.code).toBe('USER_ALREADY_LINKED');

    // Deactivated operator cannot be linked
    await db.query(`UPDATE operators SET is_active = false, deactivated_at = now() WHERE id = $1`, [mismatchOpId]);
    const linkDeactOp = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedC.user.id, identityConfirmed: true });
    expect(linkDeactOp.status).toBe(409);
    expect(linkDeactOp.body.error.code).toBe('ENTITY_DEACTIVATED');
    await db.query(`UPDATE operators SET is_active = true, deactivated_at = NULL WHERE id = $1`, [mismatchOpId]);

    // Link with mismatched phone succeeds WITHOUT overwriting either phone or name
    const mismatchLink = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedC.user.id, identityConfirmed: true, reason: 'Verified Aadhar at depot' });
    expect(mismatchLink.status).toBe(200);
    expect(mismatchLink.body.operator.fullName).toBe('Ramesh Offline Driver');
    expect(mismatchLink.body.operator.phone).toBe('+919900000390');
    expect(mismatchLink.body.operator.linkedUser.fullName).toBe('Unlinked Op C');
    expect(mismatchLink.body.operator.linkedUser.phone).toBe('+919900000313');

    // Linking an already-linked operator fails
    const linkAlreadyLinkedOp = await request(app)
      .post(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ userId: unlinkedA.user.id, identityConfirmed: true });
    expect(linkAlreadyLinkedOp.status).toBe(409);
    expect(linkAlreadyLinkedOp.body.error.code).toBe('OPERATOR_ALREADY_LINKED');

    // DELETE /api/operators/:id/link-user: MANAGER denied, short reason denied, OWNER succeeds & preserves history
    const mgrUnlink = await request(app)
      .delete(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ reason: 'Manager attempt' });
    expect(mgrUnlink.status).toBe(403);

    const badReason = await request(app)
      .delete(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'no' });
    expect(badReason.status).toBe(400);

    const ownerUnlink = await request(app)
      .delete(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Operator changed mobile account' });
    expect(ownerUnlink.status).toBe(200);
    expect(ownerUnlink.body.operator.userId).toBeNull();
    expect(ownerUnlink.body.operator.hasLogin).toBe(false);
    expect(ownerUnlink.body.operator.skills).toHaveLength(1);
    expect(ownerUnlink.body.operator.currentWages).toHaveLength(1);
    expect(ownerUnlink.body.operator.upcomingUnavailability).toHaveLength(1);

    // Unlinked login immediately loses /api/operators/me
    const meAfterUnlink = await request(app)
      .get('/api/operators/me')
      .set('Authorization', `Bearer ${unlinkedC.token}`);
    expect(meAfterUnlink.status).toBe(200);
    expect(meAfterUnlink.body.operator).toBeNull();

    // Concurrent Race A: 2 users (unlinkedA, unlinkedC) -> 1 operator (mismatchOpId) => [200, 409]
    const [raceA1, raceA2] = await Promise.all([
      request(app).post(`/api/operators/${mismatchOpId}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: unlinkedA.user.id, identityConfirmed: true }),
      request(app).post(`/api/operators/${mismatchOpId}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: unlinkedC.user.id, identityConfirmed: true }),
    ]);
    expect([raceA1.status, raceA2.status].sort()).toEqual([200, 409]);

    // Unlink winner so both users are free for Race B
    await request(app)
      .delete(`/api/operators/${mismatchOpId}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Cleanup before Race B' });

    // Concurrent Race B: 1 user (unlinkedA) -> 2 operators (mismatchOpId, dupPhoneOffline) => [200, 409]
    const offlineBId = dupPhoneOffline.body.operator.id;
    const [raceB1, raceB2] = await Promise.all([
      request(app).post(`/api/operators/${mismatchOpId}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: unlinkedA.user.id, identityConfirmed: true }),
      request(app).post(`/api/operators/${offlineBId}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: unlinkedA.user.id, identityConfirmed: true }),
    ]);
    expect([raceB1.status, raceB2.status].sort()).toEqual([200, 409]);

    // Verify audit logs recorded created-from-user, linked (with phoneMatched: false), and unlinked (with reason)
    const { rows: auditRows } = await db.query(
      `SELECT entity_id, action, reason, changes
         FROM master_data_audit_logs
        WHERE entity_type = 'OPERATOR'
          AND action IN ('OPERATOR_CREATED_FROM_USER', 'OPERATOR_LINKED_USER', 'OPERATOR_UNLINKED_USER')
          AND entity_id = ANY($1::bigint[])
        ORDER BY id ASC`,
      [[opFromUserId, mismatchOpId, offlineBId]]
    );
    expect(auditRows.some((r) => r.action === 'OPERATOR_CREATED_FROM_USER' && String(r.entity_id) === opFromUserId)).toBe(true);
    expect(
      auditRows.some(
        (r) =>
          r.action === 'OPERATOR_LINKED_USER' &&
          String(r.entity_id) === mismatchOpId &&
          r.changes?.after?.phoneMatched === false &&
          r.changes?.after?.userId === unlinkedC.user.id
      )
    ).toBe(true);
    expect(
      auditRows.some(
        (r) =>
          r.action === 'OPERATOR_UNLINKED_USER' &&
          String(r.entity_id) === mismatchOpId &&
          r.reason === 'Operator changed mobile account' &&
          r.changes?.before?.userId === unlinkedC.user.id &&
          r.changes?.after?.userId === null
      )
    ).toBe(true);
  }, 15_000);
});
