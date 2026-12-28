import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import dotenv from 'dotenv';
import { parseEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedRbac } from '../src/db/seed.js';
import { seedFleetOperators } from '../src/db/seedFleetOperators.js';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/config/logger.js';
import { hashPassword } from '../src/utils/password.js';

dotenv.config({ quiet: true });

function deriveTestDatabaseUrl(devUrl) {
  if (!devUrl) return null;
  const url = new URL(devUrl);
  url.pathname = '/dharti_agri_test';
  return url.toString();
}

const TEST_DB_URL = process.env.TEST_DATABASE_URL || deriveTestDatabaseUrl(process.env.DATABASE_URL);
const PW = 'FarmerPortal!2026';

describe('Farmer Portal E2E, Cross-Farmer Security & Notifications (dharti_agri_test)', () => {
  let db;
  let app;
  let ownerToken;
  let operatorToken;
  let farmer1Token;
  let farmer2Token;
  let unlinkedFarmerToken;
  let villageId;
  let farmer1Id;
  let farmer2Id;
  let field1Id;
  let field2Id;
  let serviceId;
  let tractorId;
  let rotavatorId;
  let operatorProfileId;

  beforeAll(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      LOG_LEVEL: 'silent',
      DATABASE_URL: TEST_DB_URL,
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_ACCESS_SECRET: 'farmer-portal-test-secret-minimum-32-chars!!',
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
      DROP FUNCTION IF EXISTS set_updated_at(), prevent_row_modification(), prevent_referenced_rate_mutation(), prevent_referenced_service_unit_mutation() CASCADE;
      DROP SEQUENCE IF EXISTS invoice_no_seq, fuel_purchase_no_seq, fuel_log_no_seq, maintenance_ticket_no_seq, tool_rental_no_seq, wage_entry_no_seq, credit_note_no_seq, refund_request_no_seq, subsidy_claim_no_seq, follow_up_no_seq CASCADE;
    `);

    await runMigrations(db);
    await seedRbac(db);
    await seedFleetOperators(db);

    app = createApp({ db, env, logger: createLogger('silent') });

    const pwHash = await hashPassword(PW, 10);
    const { rows: roles } = await db.query('SELECT id, code FROM roles');
    const roleId = Object.fromEntries(roles.map((r) => [r.code, r.id]));

    const mkUser = async (name, phone, roleCode) => {
      const { rows } = await db.query(
        `INSERT INTO users (full_name, phone, password_hash, must_change_password, is_active, verification_status, preferred_language)
         VALUES ($1, $2, $3, false, true, 'ACTIVE', 'en') RETURNING id`,
        [name, phone, pwHash]
      );
      await db.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [rows[0].id, roleId[roleCode]]);
      return rows[0].id;
    };

    const ownerUid = await mkUser('Test Owner', '+919900000001', 'OWNER');
    const opUid = await mkUser('Test Operator', '+919900000002', 'OPERATOR');
    const f1Uid = await mkUser('Farmer One', '+919900000011', 'FARMER');
    const f2Uid = await mkUser('Farmer Two', '+919900000012', 'FARMER');
    await mkUser('Unlinked Farmer', '+919900000013', 'FARMER');

    const { rows: vRows } = await db.query(
      `INSERT INTO villages (name, district, state, acre_per_bigha, created_by, updated_by)
       VALUES ('Sanwer', 'Indore', 'Madhya Pradesh', 0.625, $1, $1) RETURNING id`,
      [ownerUid]
    );
    villageId = vRows[0].id;

    const { rows: f1 } = await db.query(
      `INSERT INTO farmers (user_id, village_id, full_name, phone, preferred_language, is_active, created_by, updated_by)
       VALUES ($1, $2, 'Farmer One', '+919900000011', 'en', true, $3, $3) RETURNING id`,
      [f1Uid, villageId, ownerUid]
    );
    farmer1Id = f1[0].id;
    const { rows: f2 } = await db.query(
      `INSERT INTO farmers (user_id, village_id, full_name, phone, preferred_language, is_active, created_by, updated_by)
       VALUES ($1, $2, 'Farmer Two', '+919900000012', 'en', true, $3, $3) RETURNING id`,
      [f2Uid, villageId, ownerUid]
    );
    farmer2Id = f2[0].id;

    field1Id = (
      await db.query(
        `INSERT INTO fields (farmer_id, village_id, field_name, area_value, area_unit, created_by, updated_by)
         VALUES ($1, $2, 'North Plot', 4.000, 'ACRE', $3, $3) RETURNING id`,
        [farmer1Id, villageId, ownerUid]
      )
    ).rows[0].id;
    field2Id = (
      await db.query(
        `INSERT INTO fields (farmer_id, village_id, field_name, area_value, area_unit, created_by, updated_by)
         VALUES ($1, $2, 'South Plot', 2.500, 'ACRE', $3, $3) RETURNING id`,
        [farmer2Id, villageId, ownerUid]
      )
    ).rows[0].id;

    const { rows: opRows } = await db.query(
      `INSERT INTO operators (user_id, full_name, phone, employment_status, is_active, created_by, updated_by)
       VALUES ($1, 'Test Operator', '+919900000002', 'ACTIVE', true, $2, $2) RETURNING id`,
      [opUid, ownerUid]
    );
    operatorProfileId = opRows[0].id;

    const { rows: cats } = await db.query(`SELECT id, code FROM equipment_categories WHERE code IN ('TRACTOR', 'ROTAVATOR')`);
    for (const c of cats) {
      await db.query(`INSERT INTO operator_skills (operator_id, category_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [operatorProfileId, c.id]);
    }
    const { rows: svc } = await db.query(`SELECT id FROM rental_services WHERE code = 'TRACTOR_ROTAVATOR' LIMIT 1`);
    serviceId = svc[0].id;
    const { rows: eqs } = await db.query(
      `SELECT e.id, ec.code FROM equipment e JOIN equipment_categories ec ON ec.id = e.category_id
        WHERE ec.code IN ('TRACTOR', 'ROTAVATOR') AND e.is_active = true AND e.status = 'IN_SERVICE'`
    );
    tractorId = eqs.find((e) => e.code === 'TRACTOR').id;
    rotavatorId = eqs.find((e) => e.code === 'ROTAVATOR').id;

    const login = async (phone) => (await request(app).post('/api/auth/login').send({ phone, password: PW })).body.accessToken;
    ownerToken = await login('+919900000001');
    operatorToken = await login('+919900000002');
    farmer1Token = await login('+919900000011');
    farmer2Token = await login('+919900000012');
    unlinkedFarmerToken = await login('+919900000013');
  });

  afterAll(async () => {
    await db?.end();
  });

  it('handles unlinked farmer dashboard cleanly and enforces empty state', async () => {
    const res = await request(app).get('/api/farmer-portal/dashboard').set('Authorization', `Bearer ${unlinkedFarmerToken}`);
    expect(res.status).toBe(200);
    expect(res.body.linked).toBe(false);
    expect(res.body.summary.totalFields).toBe(0);
    expect(res.body.availableServices.length).toBeGreaterThanOrEqual(1);

    const bkFail = await request(app).post('/api/bookings').set('Authorization', `Bearer ${unlinkedFarmerToken}`).send({
      serviceId: String(serviceId),
      source: 'FARMER_PORTAL',
    });
    expect(bkFail.status).toBe(403);
  });

  it('runs complete Farmer E2E flow with timeline, notifications, credit notes, payment, and cross-farmer blocking', async () => {
    // 1. Farmer 1 cannot book using Farmer 2's field!
    const spoofField = await request(app).post('/api/bookings').set('Authorization', `Bearer ${farmer1Token}`).send({
      serviceId: String(serviceId),
      fieldId: String(field2Id),
      source: 'FARMER_PORTAL',
    });
    expect(spoofField.status).toBe(400);

    // 2. Farmer 1 submits booking with idempotency key (even sending farmerId=farmer2Id must be ignored!)
    const idempKey = '11111111-2222-4333-8444-555555555555';
    const b1 = await request(app).post('/api/bookings').set('Authorization', `Bearer ${farmer1Token}`).send({
      farmerId: String(farmer2Id),
      serviceId: String(serviceId),
      fieldId: String(field1Id),
      source: 'FARMER_PORTAL',
      idempotencyKey: idempKey,
    });
    expect(b1.status).toBe(201);
    expect(b1.body.booking.farmerId).toBe(String(farmer1Id));
    const bookingId = b1.body.booking.id;

    // Duplicate retry returns same booking (no duplicate row)
    const b1Retry = await request(app).post('/api/bookings').set('Authorization', `Bearer ${farmer1Token}`).send({
      serviceId: String(serviceId),
      fieldId: String(field1Id),
      source: 'FARMER_PORTAL',
      idempotencyKey: idempKey,
    });
    expect(b1Retry.body.booking.id).toBe(bookingId);

    // 3. Owner schedules slot within next 20 mins -> triggers BOOKING_SCHEDULED notification
    const startAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const endAt = new Date(Date.now() + 130 * 60_000).toISOString();
    const sched = await request(app).post(`/api/bookings/${bookingId}/schedule`).set('Authorization', `Bearer ${ownerToken}`).send({
      startAt,
      endAt,
      travelBufferMins: 30,
      equipmentIds: [String(tractorId), String(rotavatorId)],
      operatorId: String(operatorProfileId),
    });
    expect(sched.status).toBe(200);

    // Farmer 1 sees real timeline & serviceImagePath in GET /api/bookings/my
    const myBk = await request(app).get('/api/bookings/my').set('Authorization', `Bearer ${farmer1Token}`);
    expect(myBk.status).toBe(200);
    expect(myBk.body.bookings[0].history.length).toBeGreaterThanOrEqual(2);
    expect(myBk.body.bookings[0].serviceImagePath).toBeTruthy();

    // 4. Operator starts & completes job -> triggers CONFIRMATION_REQUIRED notification
    const started = await request(app).post('/api/jobs/start').set('Authorization', `Bearer ${operatorToken}`).send({
      bookingId,
      startMeter: '100.00',
    });
    expect(started.status).toBe(201);
    const jobId = started.body.job.id;

    const completed = await request(app).post(`/api/jobs/${jobId}/complete`).set('Authorization', `Bearer ${operatorToken}`).send({
      endMeter: '102.00',
      downtimeHours: '0',
    });
    expect(completed.status).toBe(200);

    // Farmer 2 CANNOT confirm Farmer 1's job!
    const crossConfirm = await request(app).post(`/api/jobs/${jobId}/farmer-confirm`).set('Authorization', `Bearer ${farmer2Token}`).send({});
    expect(crossConfirm.status).toBe(403);

    // 5. Farmer 1 confirms work -> auto-issues invoice + triggers INVOICE_GENERATED notification
    const conf = await request(app).post(`/api/jobs/${jobId}/farmer-confirm`).set('Authorization', `Bearer ${farmer1Token}`).send({});
    expect(conf.status).toBe(200);
    const invId = conf.body.job?.invoice?.id || conf.body.invoice?.id;
    expect(invId).toBeTruthy();

    // 6. Owner issues small credit note -> Farmer 1 CAN view own credit notes (no 403!) and Farmer 2 CANNOT see it!
    const cn = await request(app).post(`/api/billing/invoices/${invId}/credit-note`).set('Authorization', `Bearer ${ownerToken}`).send({
      amount: '100.00',
      reason: 'Goodwill discount after wet patch',
    });
    expect(cn.status).toBe(201);

    const f1Cn = await request(app).get('/api/billing/credit-notes').set('Authorization', `Bearer ${farmer1Token}`);
    expect(f1Cn.status).toBe(200);
    expect(f1Cn.body.creditNotes).toHaveLength(1);

    const f2Cn = await request(app).get('/api/billing/credit-notes').set('Authorization', `Bearer ${farmer2Token}`);
    expect(f2Cn.status).toBe(200);
    expect(f2Cn.body.creditNotes).toHaveLength(0);

    // Invoice list includes creditedAmount
    const f1Invs = await request(app).get('/api/billing/invoices').set('Authorization', `Bearer ${farmer1Token}`);
    expect(f1Invs.body.invoices[0].creditedAmount).toBe('100.00');

    // 7. Cross-farmer checks: field history, invoice, notifications
    expect((await request(app).get(`/api/farmer-portal/fields/${field1Id}/history`).set('Authorization', `Bearer ${farmer2Token}`)).status).toBe(403);
    expect((await request(app).get(`/api/farmer-portal/fields/${field1Id}/history`).set('Authorization', `Bearer ${farmer1Token}`)).status).toBe(200);
    expect((await request(app).get(`/api/billing/invoices/${invId}`).set('Authorization', `Bearer ${farmer2Token}`)).status).toBe(403);

    const f1Notifs = await request(app).get('/api/notifications').set('Authorization', `Bearer ${farmer1Token}`);
    expect(f1Notifs.status).toBe(200);
    expect(f1Notifs.body.notifications.length).toBeGreaterThanOrEqual(3);
    const notifId = f1Notifs.body.notifications[0].id;
    expect((await request(app).post(`/api/notifications/${notifId}/read`).set('Authorization', `Bearer ${farmer2Token}`)).status).toBe(404);
    expect((await request(app).post(`/api/notifications/${notifId}/read`).set('Authorization', `Bearer ${farmer1Token}`)).status).toBe(200);

    // 8. Farmer dashboard returns live aggregated stats
    const dash = await request(app).get('/api/farmer-portal/dashboard').set('Authorization', `Bearer ${farmer1Token}`);
    expect(dash.status).toBe(200);
    expect(dash.body.linked).toBe(true);
    expect(dash.body.summary.completedJobs).toBe(1);
    expect(Number(dash.body.summary.outstandingDue)).toBeGreaterThan(0);

    // 9. Support request & preferences (strictly rejects role/phone injection)
    const sup = await request(app).post('/api/farmer-portal/support').set('Authorization', `Bearer ${farmer1Token}`).send({
      followUpType: 'GENERAL_INQUIRY',
      subject: 'Update my landmark',
      notes: 'Please add near water tank to my north plot landmark.',
    });
    expect(sup.status).toBe(201);
    const supList = await request(app).get('/api/farmer-portal/support').set('Authorization', `Bearer ${farmer1Token}`);
    expect(supList.body.requests).toHaveLength(1);
    const supListF2 = await request(app).get('/api/farmer-portal/support').set('Authorization', `Bearer ${farmer2Token}`);
    expect(supListF2.body.requests).toHaveLength(0);

    const prefOk = await request(app).patch('/api/auth/me/preferences').set('Authorization', `Bearer ${farmer1Token}`).send({
      preferredLanguage: 'hi',
    });
    expect(prefOk.status).toBe(200);
    expect(prefOk.body.preferredLanguage).toBe('hi');

    const prefInject = await request(app).patch('/api/auth/me/preferences').set('Authorization', `Bearer ${farmer1Token}`).send({
      preferredLanguage: 'en',
      roles: ['OWNER'],
    });
    expect(prefInject.status).toBe(400);
  });
});
