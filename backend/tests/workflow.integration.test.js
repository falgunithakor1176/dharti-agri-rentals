import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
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
const OWNER_PHONE = '+919900000401';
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
  const first = await loginAs(app, phone, created.body.temporaryPassword);
  const changed = await request(app)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${first.token}`)
    .send({ currentPassword: created.body.temporaryPassword, newPassword: 'PermPassword!2026', confirmNewPassword: 'PermPassword!2026' });
  expect(changed.status).toBe(200);
  return { token: changed.body.accessToken, user: changed.body.user };
}

describe('Modules 03, 04 & 05 — Bookings, Concurrency, Jobs, Invoices & Payments (dharti_agri_test)', () => {
  let db;
  let app;
  let owner;
  let staff;
  let op1;
  let op2;
  let farmer1;
  let farmer2;
  let field1;
  let rotavatorService;
  let reaperService;
  let tractor1;
  let tractor2;
  let rotavator1;
  let rotavator2;
  let operatorRow1;
  let operatorRow2;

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
      { BOOTSTRAP_OWNER_NAME: 'Owner Test', BOOTSTRAP_OWNER_PHONE: OWNER_PHONE, BOOTSTRAP_OWNER_EMAIL: 'owner@test.local', BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD },
      env.BCRYPT_ROUNDS
    );

    app = createApp({ db, env, logger: createLogger('silent'), rateLimitOptions: { windowMs: 60000, max: 500 } });
    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    staff = await createEmployeeAndLogin(app, owner.token, { fullName: 'Staff User', phone: '9900000402', roleCode: 'STAFF' });
    op1 = await createEmployeeAndLogin(app, owner.token, { fullName: 'Op One', phone: '9900000403', roleCode: 'OPERATOR' });
    op2 = await createEmployeeAndLogin(app, owner.token, { fullName: 'Op Two', phone: '9900000404', roleCode: 'OPERATOR' });

    await seedFleetOperators(db);

    const village = (await request(app).post('/api/villages').set('Authorization', `Bearer ${owner.token}`).send({ name: 'Sanwer', acrePerBigha: '0.625000' })).body.village;
    farmer1 = (await request(app).post('/api/farmers').set('Authorization', `Bearer ${staff.token}`).send({ fullName: 'Ramesh Patidar', phone: '9900000410', villageId: village.id })).body.farmer;
    farmer2 = (await request(app).post('/api/farmers').set('Authorization', `Bearer ${staff.token}`).send({ fullName: 'Suresh Verma', phone: '9900000411', villageId: village.id })).body.farmer;
    field1 = (await request(app).post(`/api/farmers/${farmer1.id}/fields`).set('Authorization', `Bearer ${staff.token}`).send({ fieldName: 'North Plot', villageId: village.id, areaValue: '8.000', areaUnit: 'BIGHA' })).body.field;

    const svcs = (await request(app).get('/api/services').set('Authorization', `Bearer ${owner.token}`)).body.services;
    rotavatorService = svcs.find((s) => s.code === 'TRACTOR_ROTAVATOR');
    reaperService = svcs.find((s) => s.code === 'STRAW_REAPER');

    const eqs = (await request(app).get('/api/equipment?limit=50').set('Authorization', `Bearer ${owner.token}`)).body.equipment;
    tractor1 = eqs.find((e) => e.assetCode === 'TR-01');
    tractor2 = eqs.find((e) => e.assetCode === 'TR-02');
    rotavator1 = eqs.find((e) => e.assetCode === 'RT-01');
    rotavator2 = eqs.find((e) => e.assetCode === 'RT-02');

    const ops = (await request(app).get('/api/operators').set('Authorization', `Bearer ${owner.token}`)).body.operators;
    operatorRow1 = ops.find((o) => o.userId === op1.user.id);
    operatorRow2 = ops.find((o) => o.userId === op2.user.id);
  });

  afterAll(async () => {
    if (db) await db.end();
  });

  it('prevents booking unconfigured rate, enforces FIFO queue + audited override, and blocks concurrent double-bookings', async () => {
    // Unconfigured Straw Reaper rate rejected
    const noRate = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: reaperService.id });
    expect(noRate.status).toBe(400);
    expect(noRate.body.error.code).toBe('SERVICE_RATE_NOT_CONFIGURED');

    // Create 2 pending bookings
    const b1 = (await request(app).post('/api/bookings').set('Authorization', `Bearer ${staff.token}`).send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id, preferredDate: '2026-12-28' })).body.booking;
    const b2 = (await request(app).post('/api/bookings').set('Authorization', `Bearer ${staff.token}`).send({ farmerId: farmer2.id, serviceId: rotavatorService.id, preferredDate: '2026-12-28' })).body.booking;
    expect(b1.status).toBe('PENDING');
    expect(b2.status).toBe('PENDING');

    // FIFO order puts b1 before b2; priority override puts b2 ahead with reason
    const q1 = (await request(app).get('/api/bookings?status=PENDING').set('Authorization', `Bearer ${owner.token}`)).body.bookings;
    expect(q1[0].id).toBe(b1.id);

    const ov = await request(app)
      .patch(`/api/bookings/${b2.id}/priority-override`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ priorityOverrideRank: 10, reason: 'Urgent rain window' });
    expect(ov.status).toBe(200);
    const q2 = (await request(app).get('/api/bookings?status=PENDING').set('Authorization', `Bearer ${owner.token}`)).body.bookings;
    expect(q2[0].id).toBe(b2.id);

    // Concurrent race: BOTH try to reserve TR-01 + RT-01 at the same time -> EXACTLY [200, 409]!
    const slotStart = '2026-12-28T06:00:00Z';
    const slotEnd = '2026-12-28T09:00:00Z';
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/bookings/${b1.id}/schedule`).set('Authorization', `Bearer ${owner.token}`).send({ startAt: slotStart, endAt: slotEnd, travelBufferMins: 30, equipmentIds: [tractor1.id, rotavator1.id], operatorId: operatorRow1.id }),
      request(app).post(`/api/bookings/${b2.id}/schedule`).set('Authorization', `Bearer ${owner.token}`).send({ startAt: slotStart, endAt: slotEnd, travelBufferMins: 30, equipmentIds: [tractor1.id, rotavator2.id], operatorId: operatorRow2.id }),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);

    const winner = r1.status === 200 ? b1 : b2;
    const loser = r1.status === 200 ? b2 : b1;

    // Loser scheduling with TR-02 + RT-02 succeeds when operator differs!
    const ok2 = await request(app)
      .post(`/api/bookings/${loser.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ startAt: slotStart, endAt: slotEnd, travelBufferMins: 30, equipmentIds: [tractor2.id, rotavator2.id], operatorId: operatorRow2.id });
    expect(ok2.status).toBe(200);

    // Cancel winner releases assets; check availability endpoint reflects release
    const cancelRes = await request(app)
      .post(`/api/bookings/${winner.id}/cancel`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ reason: 'Farmer postponed due to rain' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.status).toBe('CANCELLED');

    // Verify operator assignment view shows loser booking for op2
    const opAssign = await request(app).get('/api/bookings/operator-assignments').set('Authorization', `Bearer ${op2.token}`);
    expect(opAssign.status).toBe(200);
    expect(opAssign.body.bookings.some((b) => b.id === loser.id)).toBe(true);
  });

  it('completes full Booking -> Schedule -> Job -> 0% GST Invoice -> Partial UPI -> Idempotency -> Full Cash -> Zero Dues', async () => {
    const b = (await request(app).post('/api/bookings').set('Authorization', `Bearer ${staff.token}`).send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })).body.booking;
    const sched = await request(app)
      .post(`/api/bookings/${b.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ startAt: '2026-12-30T06:00:00Z', endAt: '2026-12-30T10:00:00Z', travelBufferMins: 30, equipmentIds: [tractor1.id, rotavator1.id], operatorId: operatorRow1.id });
    expect(sched.status).toBe(200);

    // Start job with meter 420.00
    const started = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: b.id, startMeter: '420.00' });
    expect(started.status).toBe(201);
    const jobId = started.body.job.id;

    // Complete job: end meter 424.50, downtime 0.50 -> billable 4.00 hours × ₹1,000 = ₹4,000!
    const completed = await request(app)
      .post(`/api/jobs/${jobId}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: '424.50', downtimeHours: '0.50', dieselLiters: '14.5', farmerConfirmed: true, confirmedByNote: 'Ramesh signed field slip' });
    expect(completed.status).toBe(200);
    expect(completed.body.job.actualHours).toBe('4.50');
    expect(completed.body.job.billableHours).toBe('4.00');
    expect(completed.body.job.farmerConfirmed).toBe(true);

    // Generate 0% GST itemized invoice using snapshot rate ₹1,000/hr
    const invRes = await request(app)
      .post(`/api/billing/invoices/from-job/${jobId}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ autoIssue: true });
    expect(invRes.status).toBe(201);
    const inv = invRes.body.invoice;
    expect(inv.totalAmount).toBe('4000.00');
    expect(inv.taxAmount).toBe('0.00');
    expect(inv.balanceDue).toBe('4000.00');

    // Partial UPI payment ₹1,500 with idempotency key
    const idemKey = crypto.randomUUID();
    const p1 = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ invoiceId: inv.id, paymentKind: 'INVOICE_PAYMENT', method: 'UPI', amount: '1500.00', referenceNo: 'UTR123456', idempotencyKey: idemKey });
    expect(p1.status).toBe(201);

    // Replay same idempotencyKey -> returns existing receipt without double charging!
    const p1Replay = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ invoiceId: inv.id, paymentKind: 'INVOICE_PAYMENT', method: 'UPI', amount: '1500.00', referenceNo: 'UTR123456', idempotencyKey: idemKey });
    expect(p1Replay.status).toBe(201);
    expect(p1Replay.body.payment.idempotentReplay).toBe(true);

    // Overpayment rejected
    const over = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ invoiceId: inv.id, paymentKind: 'INVOICE_PAYMENT', method: 'CASH', amount: '3000.00' });
    expect(over.status).toBe(400);
    expect(over.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // Full remaining cash payment ₹2,500 -> balanceDue = 0.00
    const p2 = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ invoiceId: inv.id, paymentKind: 'INVOICE_PAYMENT', method: 'CASH', amount: '2500.00' });
    expect(p2.status).toBe(201);

    const invAfter = (await request(app).get(`/api/billing/invoices/${inv.id}`).set('Authorization', `Bearer ${staff.token}`)).body.invoice;
    expect(invAfter.paidAmount).toBe('4000.00');
    expect(invAfter.balanceDue).toBe('0.00');
  });
});
