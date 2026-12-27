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

function relSlot(offsetMins, durationMins = 180) {
  const start = new Date(Date.now() + offsetMins * 60_000);
  const end = new Date(start.getTime() + durationMins * 60_000);
  return { startAt: start.toISOString(), endAt: end.toISOString() };
}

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
      DROP TABLE IF EXISTS notifications, farmer_follow_ups, subsidy_claims, refund_requests, invoice_credit_notes, operator_wage_entries, tool_rentals, maintenance_parts_used, spare_part_movements, maintenance_tickets, spare_parts, fuel_stock_movements, fuel_logs, fuel_purchases, fuel_tanks, fuel_suppliers, payments, invoice_lines, invoices, hour_meter_readings, jobs, operator_assignments, equipment_assignments, schedule_slots, booking_status_history, bookings, booking_groups, operator_unavailability, operator_wage_rates, operator_skills, operators, rental_rates, service_requirements, rental_services, equipment, equipment_categories, master_data_audit_logs, fields, farmers, villages, auth_audit_logs, auth_sessions, role_permissions, permissions, user_roles, roles, users, schema_migrations CASCADE;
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
    const { startAt: slotStart, endAt: slotEnd } = relSlot(48 * 60, 180);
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

    // STAFF cannot cancel directly (Decision 4); OWNER cancels winner and releases assets
    const staffCancelDenied = await request(app)
      .post(`/api/bookings/${winner.id}/cancel`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ reason: 'Unauthorized direct staff cancel' });
    expect(staffCancelDenied.status).toBe(403);

    const cancelRes = await request(app)
      .post(`/api/bookings/${winner.id}/cancel`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Farmer postponed due to rain' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.booking.status).toBe('CANCELLED');

    // Verify availability respects excludeSlotId for rescheduling (BUG-10)
    const loserFull = (await request(app).get(`/api/bookings/${loser.id}`).set('Authorization', `Bearer ${owner.token}`)).body.booking;
    const loserSlotId = loserFull.activeSlot.id;
    const availWithoutExclude = await request(app)
      .get(`/api/bookings/availability?serviceId=${rotavatorService.id}&startAt=${encodeURIComponent(slotStart)}&endAt=${encodeURIComponent(slotEnd)}&travelBufferMins=30`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(availWithoutExclude.status).toBe(200);
    expect(availWithoutExclude.body.equipment.find((e) => e.id === tractor2.id).available).toBe(false);

    const availWithExclude = await request(app)
      .get(`/api/bookings/availability?serviceId=${rotavatorService.id}&startAt=${encodeURIComponent(slotStart)}&endAt=${encodeURIComponent(slotEnd)}&travelBufferMins=30&excludeSlotId=${loserSlotId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(availWithExclude.status).toBe(200);
    expect(availWithExclude.body.equipment.find((e) => e.id === tractor2.id).available).toBe(true);
    expect(availWithExclude.body.operators.find((o) => o.id === operatorRow2.id).available).toBe(true);

    // Verify BUG-05: cannot mark OUT_OF_SERVICE, RETIRED, deactivate, or recategorize booked TR-02
    const oosBlocked = await request(app)
      .patch(`/api/equipment/${tractor2.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'OUT_OF_SERVICE', reason: 'Maintenance check' });
    expect(oosBlocked.status).toBe(409);
    expect(oosBlocked.body.error.code).toBe('EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS');
    expect(oosBlocked.body.error.details.assignments.some((a) => a.bookingId === loser.id)).toBe(true);

    // Non-staff roles (OPERATOR) cannot call availability even with excludeSlotId
    const opAvailDenied = await request(app)
      .get(`/api/bookings/availability?serviceId=${rotavatorService.id}&startAt=${encodeURIComponent(slotStart)}&endAt=${encodeURIComponent(slotEnd)}&excludeSlotId=${loserSlotId}`)
      .set('Authorization', `Bearer ${op2.token}`);
    expect(opAvailDenied.status).toBe(403);

    const deactBlocked = await request(app)
      .patch(`/api/equipment/${tractor2.id}/deactivate`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Try deactivate booked unit' });
    expect(deactBlocked.status).toBe(409);
    expect(deactBlocked.body.error.code).toBe('EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS');

    const badCat = await request(app)
      .patch(`/api/equipment/${tractor2.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ categoryId: '999999' });
    expect(badCat.status).toBe(404);
    expect(badCat.body.error.code).toBe('CATEGORY_NOT_FOUND');

    // Booking must remain untouched (never auto-cancelled)
    const loserStillScheduled = (await request(app).get(`/api/bookings/${loser.id}`).set('Authorization', `Bearer ${owner.token}`)).body.booking;
    expect(loserStillScheduled.status).toBe('SCHEDULED');

    // Verify operator assignment view shows loser booking for op2
    const opAssign = await request(app).get('/api/bookings/operator-assignments').set('Authorization', `Bearer ${op2.token}`);
    expect(opAssign.status).toBe(200);
    expect(opAssign.body.bookings.some((b) => b.id === loser.id)).toBe(true);
  });

  it('blocks equipment unavailability during overdue IN_PROGRESS jobs and blocks lowering currentHours below meter readings', async () => {
    const b = (await request(app).post('/api/bookings').set('Authorization', `Bearer ${staff.token}`).send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })).body.booking;
    const sched = await request(app)
      .post(`/api/bookings/${b.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ ...relSlot(5, 120), travelBufferMins: 30, equipmentIds: [tractor1.id, rotavator1.id], operatorId: operatorRow1.id });
    expect(sched.status).toBe(200);

    const started = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: b.id, startMeter: '500.00' });
    expect(started.status).toBe(201);
    const jobId = started.body.job.id;

    // Simulate overdue job whose scheduled slot ended in the past (still IN_PROGRESS!)
    await db.query(
      `UPDATE equipment_assignments SET start_at = now() - interval '5 hours', end_at = now() - interval '2 hours' WHERE slot_id = $1`,
      [sched.body.booking.activeSlot.id]
    );

    const retireOverdue = await request(app)
      .patch(`/api/equipment/${tractor1.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'RETIRED', reason: 'Decommission test' });
    expect(retireOverdue.status).toBe(409);
    expect(retireOverdue.body.error.code).toBe('EQUIPMENT_HAS_ACTIVE_ASSIGNMENTS');

    // Complete job with end meter 503.25
    const comp = await request(app)
      .post(`/api/jobs/${jobId}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: '503.25', downtimeHours: '0.25', farmerConfirmed: true });
    expect(comp.status).toBe(200);

    // BUG-06: lowering currentHours below recorded meter max (503.25) is rejected with 400
    const lowerHours = await request(app)
      .patch(`/api/equipment/${tractor1.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ currentHours: '500.00' });
    expect(lowerHours.status).toBe(400);
    expect(lowerHours.body.error.code).toBe('INVALID_ENGINE_HOURS');

    // Concurrent race: schedule booking vs mark OUT_OF_SERVICE on TR-01
    const bRace = (await request(app).post('/api/bookings').set('Authorization', `Bearer ${staff.token}`).send({ farmerId: farmer2.id, serviceId: rotavatorService.id })).body.booking;
    const [schedRace, oosRace] = await Promise.all([
      request(app).post(`/api/bookings/${bRace.id}/schedule`).set('Authorization', `Bearer ${owner.token}`).send({ ...relSlot(72 * 60, 180), travelBufferMins: 30, equipmentIds: [tractor1.id, rotavator1.id], operatorId: operatorRow1.id }),
      request(app).patch(`/api/equipment/${tractor1.id}`).set('Authorization', `Bearer ${owner.token}`).send({ status: 'OUT_OF_SERVICE', reason: 'Race test maintenance' }),
    ]);
    expect([schedRace.status, oosRace.status].sort()).toEqual([200, 409]);

    // Clean up winner state if schedRace won so subsequent test can use TR-01
    if (schedRace.status === 200) {
      await request(app).post(`/api/bookings/${bRace.id}/cancel`).set('Authorization', `Bearer ${owner.token}`).send({ reason: 'Race test cleanup' });
    } else {
      await request(app).patch(`/api/equipment/${tractor1.id}`).set('Authorization', `Bearer ${owner.token}`).send({ status: 'IN_SERVICE', reason: 'Race test cleanup complete' });
    }
  });

  it('completes full Booking -> Schedule -> Job -> 0% GST Invoice -> Partial UPI -> Idempotency -> Full Cash -> Zero Dues', async () => {
    const b = (await request(app).post('/api/bookings').set('Authorization', `Bearer ${staff.token}`).send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })).body.booking;
    const sched = await request(app)
      .post(`/api/bookings/${b.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ ...relSlot(5, 240), travelBufferMins: 30, equipmentIds: [tractor1.id, rotavator1.id], operatorId: operatorRow1.id });
    expect(sched.status).toBe(200);

    // Start job with meter 420.00
    const started = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: b.id, startMeter: '420.00' });
    expect(started.status).toBe(201);
    const jobId = started.body.job.id;

    // Complete job: end meter 424.50, downtime 0.50 -> billable 4.00 hours × ₹1,000 = ₹4,000!
    // Completion keeps confirmation PENDING and billing PENDING_REVIEW (never auto-confirms!).
    const completed = await request(app)
      .post(`/api/jobs/${jobId}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: '424.50', downtimeHours: '0.50', dieselLiters: '14.5' });
    expect(completed.status).toBe(200);
    expect(completed.body.job.actualHours).toBe('4.50');
    expect(completed.body.job.billableHours).toBe('4.00');
    expect(completed.body.job.confirmationStatus).toBe('PENDING');
    expect(completed.body.job.billingStatus).toBe('PENDING_REVIEW');

    // Manual invoice before confirmation is blocked with 409 CONFIRMATION_REQUIRED
    const unconfirmedInv = await request(app)
      .post(`/api/billing/invoices/from-job/${jobId}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ autoIssue: true });
    expect(unconfirmedInv.status).toBe(409);
    expect(unconfirmedInv.body.error.code).toBe('CONFIRMATION_REQUIRED');

    // Authorized assisted confirmation atomically auto-generates & issues 0% GST invoice!
    const assistedConf = await request(app)
      .post(`/api/jobs/${jobId}/assisted-confirm`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        confirmationMethod: 'PAPER_SLIP',
        explicitAcknowledgement: true,
        note: 'Ramesh signed field slip #101',
      });
    expect(assistedConf.status).toBe(200);
    expect(assistedConf.body.job.confirmationStatus).toBe('CONFIRMED_ASSISTED');
    expect(assistedConf.body.job.billingStatus).toBe('INVOICED');
    expect(assistedConf.body.job.invoice).toBeTruthy();

    // Idempotent call to POST /from-job/:jobId returns 200 with existing invoice (NO duplicate!)
    const invRes = await request(app)
      .post(`/api/billing/invoices/from-job/${jobId}`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ autoIssue: true });
    expect(invRes.status).toBe(200);
    expect(invRes.body.alreadyExisted).toBe(true);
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

  it('enforces Priority 0 job-level ownership for operators across read, start, complete, unlinked, and inactive states', async () => {
    // Create an unlinked OPERATOR login (no row in `operators` table)
    const unlinkedOp = await createEmployeeAndLogin(app, owner.token, {
      fullName: 'Unlinked Operator',
      phone: '9900000499',
      roleCode: 'OPERATOR',
    });

    // Schedule a booking explicitly assigned to op1
    const b = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })
    ).body.booking;
    const sched = await request(app)
      .post(`/api/bookings/${b.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(10, 180),
        travelBufferMins: 30,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: operatorRow1.id,
      });
    expect(sched.status).toBe(200);

    // Unlinked operator cannot see or start the booking
    expect(
      (await request(app).get('/api/bookings/operator-assignments').set('Authorization', `Bearer ${unlinkedOp.token}`)).body.bookings
    ).toEqual([]);
    const unlinkedStart = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${unlinkedOp.token}`)
      .send({ bookingId: b.id });
    expect(unlinkedStart.status).toBe(403);
    expect(unlinkedStart.body.error.code).toBe('OPERATOR_NOT_LINKED');

    // Unrelated operator (op2) cannot start op1's booking
    const op2Start = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op2.token}`)
      .send({ bookingId: b.id });
    expect(op2Start.status).toBe(403);
    expect(op2Start.body.error.code).toBe('JOB_NOT_ASSIGNED_TO_OPERATOR');

    // Assigned operator (op1) CAN start the job
    const op1Start = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: b.id, startMeter: '600.00' });
    expect(op1Start.status).toBe(201);
    const jobId = op1Start.body.job.id;

    // Unlinked operator & op2 cannot read or complete op1's job by ID (IDOR blocked)
    expect(
      (await request(app).get(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${unlinkedOp.token}`)).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${op2.token}`)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/jobs/${jobId}/complete`)
          .set('Authorization', `Bearer ${op2.token}`)
          .send({ endMeter: '602.00' })
      ).status
    ).toBe(403);
    expect(
      (await request(app).get('/api/jobs').set('Authorization', `Bearer ${op2.token}`)).body.jobs.some((j) => j.id === jobId)
    ).toBe(false);

    // Desk role (OWNER) retains full read access
    expect(
      (await request(app).get(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${owner.token}`)).status
    ).toBe(200);

    // Marking op1's profile INACTIVE immediately blocks access to live job & assignments
    await db.query(`UPDATE operators SET employment_status = 'INACTIVE' WHERE id = $1`, [operatorRow1.id]);
    expect(
      (await request(app).get('/api/bookings/operator-assignments').set('Authorization', `Bearer ${op1.token}`)).body.bookings
    ).toEqual([]);
    expect(
      (await request(app).get('/api/jobs').set('Authorization', `Bearer ${op1.token}`)).body.jobs
    ).toEqual([]);
    const inactiveGet = await request(app).get(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${op1.token}`);
    expect(inactiveGet.status).toBe(403);
    expect(inactiveGet.body.error.code).toBe('OPERATOR_INELIGIBLE');
    const inactiveComplete = await request(app)
      .post(`/api/jobs/${jobId}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: '602.00' });
    expect(inactiveComplete.status).toBe(403);
    expect(inactiveComplete.body.error.code).toBe('OPERATOR_INELIGIBLE');

    // Restore op1 active status & deactivate flag check on /operators/me
    await db.query(`UPDATE operators SET employment_status = 'ACTIVE', is_active = false, deactivated_at = now() WHERE id = $1`, [operatorRow1.id]);
    expect(
      (await request(app).get('/api/operators/me').set('Authorization', `Bearer ${op1.token}`)).body.operator
    ).toBeNull();
    await db.query(`UPDATE operators SET is_active = true, deactivated_at = NULL WHERE id = $1`, [operatorRow1.id]);

    // Eligible assigned op1 can read & complete own job
    expect(
      (await request(app).get(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${op1.token}`)).status
    ).toBe(200);
    const op1Done = await request(app)
      .post(`/api/jobs/${jobId}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: '602.00', farmerConfirmed: true });
    expect(op1Done.status).toBe(200);
  }, 15_000);

  it('blocks OWNER unlinking during IN_PROGRESS job, serializes unlink vs startJob race, and immediately revokes access on unlink', async () => {
    // Schedule a booking assigned to op1
    const b1 = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })
    ).body.booking;
    const sched1 = await request(app)
      .post(`/api/bookings/${b1.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(10, 180),
        travelBufferMins: 30,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: operatorRow1.id,
      });
    expect(sched1.status).toBe(200);

    // Concurrent race: startJob vs OWNER unlinkUser on op1
    const [startRace, unlinkRace] = await Promise.all([
      request(app)
        .post('/api/jobs/start')
        .set('Authorization', `Bearer ${op1.token}`)
        .send({ bookingId: b1.id, startMeter: '610.00' }),
      request(app)
        .delete(`/api/operators/${operatorRow1.id}/link-user`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reason: 'Concurrent unlink vs start test' }),
    ]);

    // Strictly consistent outcome: never an IN_PROGRESS job left without a linked operator!
    if (startRace.status === 201) {
      expect(unlinkRace.status).toBe(409);
      expect(unlinkRace.body.error.code).toBe('OPERATOR_HAS_ACTIVE_JOB');
      expect(unlinkRace.body.error.details.jobs.some((j) => j.jobId === startRace.body.job.id)).toBe(true);

      // Explicit retry while IN_PROGRESS stays blocked
      const stillBlocked = await request(app)
        .delete(`/api/operators/${operatorRow1.id}/link-user`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reason: 'Still running job check' });
      expect(stillBlocked.status).toBe(409);
      expect(stillBlocked.body.error.code).toBe('OPERATOR_HAS_ACTIVE_JOB');

      // Complete job, then schedule a future booking and verify unlink succeeds & revokes access immediately
      const done = await request(app)
        .post(`/api/jobs/${startRace.body.job.id}/complete`)
        .set('Authorization', `Bearer ${op1.token}`)
        .send({ endMeter: '612.00', farmerConfirmed: true });
      expect(done.status).toBe(200);
    } else {
      expect(startRace.status).toBe(403);
      expect(startRace.body.error.code).toBe('OPERATOR_NOT_LINKED');
      expect(unlinkRace.status).toBe(200);
      // Re-link op1 to test the active-job block deterministically
      const relink = await request(app)
        .post(`/api/operators/${operatorRow1.id}/link-user`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ userId: op1.user.id, identityConfirmed: true, reason: 'Relink after race' });
      expect(relink.status).toBe(200);

      const started = await request(app)
        .post('/api/jobs/start')
        .set('Authorization', `Bearer ${op1.token}`)
        .send({ bookingId: b1.id, startMeter: '610.00' });
      expect(started.status).toBe(201);
      const blocked = await request(app)
        .delete(`/api/operators/${operatorRow1.id}/link-user`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reason: 'Blocked during live job' });
      expect(blocked.status).toBe(409);
      expect(blocked.body.error.code).toBe('OPERATOR_HAS_ACTIVE_JOB');

      const done = await request(app)
        .post(`/api/jobs/${started.body.job.id}/complete`)
        .set('Authorization', `Bearer ${op1.token}`)
        .send({ endMeter: '612.00', farmerConfirmed: true });
      expect(done.status).toBe(200);
    }

    // Schedule a future booking assigned to operatorRow1, then unlink op1
    const bFuture = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer2.id, serviceId: rotavatorService.id })
    ).body.booking;
    const schedFuture = await request(app)
      .post(`/api/bookings/${bFuture.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(96 * 60, 180),
        travelBufferMins: 30,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: operatorRow1.id,
      });
    expect(schedFuture.status).toBe(200);

    const unlinkOk = await request(app)
      .delete(`/api/operators/${operatorRow1.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Replaced login after shift' });
    expect(unlinkOk.status).toBe(200);

    // Using existing valid JWT, unlinked operator IMMEDIATELY loses /me, assignments, and jobs
    expect((await request(app).get('/api/operators/me').set('Authorization', `Bearer ${op1.token}`)).body.operator).toBeNull();
    expect((await request(app).get('/api/bookings/operator-assignments').set('Authorization', `Bearer ${op1.token}`)).body.bookings).toEqual([]);
    expect((await request(app).get('/api/jobs').set('Authorization', `Bearer ${op1.token}`)).body.jobs).toEqual([]);

    // Scheduled future assignment stays preserved on the operator profile
    const futureCheck = await request(app).get(`/api/bookings/${bFuture.id}`).set('Authorization', `Bearer ${owner.token}`);
    expect(futureCheck.status).toBe(200);
    expect(futureCheck.body.booking.activeSlot.operator.id).toBe(operatorRow1.id);
  }, 15_000);

  it('serves invoice & receipt documents with deposit separation, repeated read safety, and strict farmer ownership (Modules 11 & 12)', async () => {
    // Register & link farmer1Login -> farmer1, farmer2Login -> farmer2, plus an unlinked farmer login
    await request(app).post('/api/auth/register').send({
      fullName: 'Farmer One Login',
      phone: '9900000410',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    });
    const farmer1Login = await loginAs(app, '9900000410', 'FarmerPassword!1');
    const link1 = await request(app)
      .post(`/api/farmers/${farmer1.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: farmer1Login.user.id });
    expect(link1.status).toBe(200);

    await request(app).post('/api/auth/register').send({
      fullName: 'Farmer Two Login',
      phone: '9900000411',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    });
    const farmer2Login = await loginAs(app, '9900000411', 'FarmerPassword!1');
    const link2 = await request(app)
      .post(`/api/farmers/${farmer2.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: farmer2Login.user.id });
    expect(link2.status).toBe(200);

    await request(app).post('/api/auth/register').send({
      fullName: 'Unlinked Farmer Login',
      phone: '9900000498',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    });
    const unlinkedFarmerLogin = await loginAs(app, '9900000498', 'FarmerPassword!1');

    // Create a booking for farmer1 with a deposit received + deposit refund + invoice w/ partial UPI (no ref) & cash payment
    const bDoc = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })
    ).body.booking;
    await request(app)
      .post(`/api/bookings/${bDoc.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(10, 180),
        travelBufferMins: 30,
        equipmentIds: [tractor2.id, rotavator2.id],
        operatorId: operatorRow2.id,
      });

    // Deposit received & partial refund (strictly separated from invoice payment)
    const depIn = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ bookingId: bDoc.id, paymentKind: 'DEPOSIT_RECEIVED', method: 'CASH', amount: '1000.00' });
    expect(depIn.status).toBe(201);
    const depRefund = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ bookingId: bDoc.id, paymentKind: 'DEPOSIT_REFUND', method: 'CASH', amount: '400.00' });
    expect(depRefund.status).toBe(201);

    // Start & complete job via explicit assisted execution (3.00 hrs * ₹1,000 = ₹3,000.00)
    const jobStart = await request(app)
      .post('/api/jobs/assisted-start')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        bookingId: bDoc.id,
        startMeter: '700.00',
        confirmOnBehalf: true,
        reason: 'Desk entry for invoice document test',
      });
    expect(jobStart.status).toBe(201);
    const jobDone = await request(app)
      .post(`/api/jobs/${jobStart.body.job.id}/assisted-complete`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        endMeter: '703.00',
        confirmOnBehalf: true,
        reason: 'Desk completion for invoice document test',
      });
    expect(jobDone.status).toBe(200);
    expect(jobDone.body.job.confirmationStatus).toBe('PENDING');

    // Farmer confirms own completed job -> auto-issues invoice!
    const conf1 = await request(app)
      .post(`/api/jobs/${jobStart.body.job.id}/farmer-confirm`)
      .set('Authorization', `Bearer ${farmer1Login.token}`)
      .send({ note: 'Confirmed via farmer portal' });
    expect(conf1.status).toBe(200);
    expect(conf1.body.job.confirmationStatus).toBe('CONFIRMED_BY_FARMER');
    expect(conf1.body.job.billingStatus).toBe('INVOICED');
    const inv = (await request(app).get(`/api/billing/invoices/${conf1.body.job.invoice.id}`).set('Authorization', `Bearer ${staff.token}`)).body.invoice;

    // Partial UPI payment WITHOUT reference_no (tests honest null ref + manual verificationStatus)
    const upiNoRef = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ invoiceId: inv.id, paymentKind: 'INVOICE_PAYMENT', method: 'UPI', amount: '1200.00' });
    expect(upiNoRef.status).toBe(201);
    const cashPay = await request(app)
      .post('/api/billing/payments')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ invoiceId: inv.id, paymentKind: 'INVOICE_PAYMENT', method: 'CASH', amount: '800.00' });
    expect(cashPay.status).toBe(201);

    // Verify invoice document endpoint (repeated reads never mutate payments or balance!)
    const { rows: beforeCount } = await db.query('SELECT COUNT(*)::int AS cnt FROM payments WHERE invoice_id = $1', [inv.id]);
    const invDoc1 = await request(app).get(`/api/billing/invoices/${inv.id}`).set('Authorization', `Bearer ${farmer1Login.token}`);
    const invDoc2 = await request(app).get(`/api/billing/invoices/${inv.id}`).set('Authorization', `Bearer ${farmer1Login.token}`);
    const { rows: afterCount } = await db.query('SELECT COUNT(*)::int AS cnt FROM payments WHERE invoice_id = $1', [inv.id]);
    expect(invDoc1.status).toBe(200);
    expect(invDoc2.status).toBe(200);
    expect(afterCount[0].cnt).toBe(beforeCount[0].cnt);
    expect(invDoc1.body.invoice.business.name).toBe('Dharti Agri Rentals');
    expect(invDoc1.body.invoice.totalAmount).toBe('3000.00');
    expect(invDoc1.body.invoice.paidAmount).toBe('2000.00');
    expect(invDoc1.body.invoice.balanceDue).toBe('1000.00');
    expect(invDoc1.body.invoice.depositHeld).toBe('600.00');
    expect(invDoc1.body.invoice.payments).toHaveLength(2);

    // Verify receipt document for UPI without reference
    const rcpUpi = await request(app).get(`/api/billing/payments/${upiNoRef.body.payment.id}`).set('Authorization', `Bearer ${farmer1Login.token}`);
    expect(rcpUpi.status).toBe(200);
    expect(rcpUpi.body.payment.method).toBe('UPI');
    expect(rcpUpi.body.payment.referenceNo).toBeNull();
    expect(rcpUpi.body.payment.verificationStatus).toBe('MANUAL_ENTRY');
    expect(rcpUpi.body.payment.currentBalanceDue).toBe('1000.00');
    expect(rcpUpi.body.payment.historicalBalanceSnapshot).toBeNull();
    expect(rcpUpi.body.payment.recordedByName).toBe('Staff User');

    // Verify deposit received & deposit refund receipts keep deposit balance separate
    const rcpDepIn = await request(app).get(`/api/billing/payments/${depIn.body.payment.id}`).set('Authorization', `Bearer ${staff.token}`);
    expect(rcpDepIn.status).toBe(200);
    expect(rcpDepIn.body.payment.paymentKind).toBe('DEPOSIT_RECEIVED');
    expect(rcpDepIn.body.payment.currentDepositHeld).toBe('600.00');
    expect(rcpDepIn.body.payment.invoiceId).toBeNull();

    const rcpDepRef = await request(app).get(`/api/billing/payments/${depRefund.body.payment.id}`).set('Authorization', `Bearer ${staff.token}`);
    expect(rcpDepRef.status).toBe(200);
    expect(rcpDepRef.body.payment.paymentKind).toBe('DEPOSIT_REFUND');
    expect(rcpDepRef.body.payment.currentDepositHeld).toBe('600.00');

    // Ownership checks: farmer2 CANNOT read farmer1's invoice or receipts (403)
    expect((await request(app).get(`/api/billing/invoices/${inv.id}`).set('Authorization', `Bearer ${farmer2Login.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/billing/payments/${upiNoRef.body.payment.id}`).set('Authorization', `Bearer ${farmer2Login.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/billing/payments/${depIn.body.payment.id}`).set('Authorization', `Bearer ${farmer2Login.token}`)).status).toBe(403);

    // Farmer1 list only contains farmer1's records; unlinked farmer gets empty lists; OPERATOR & MECHANIC denied
    const f1List = await request(app).get('/api/billing/invoices').set('Authorization', `Bearer ${farmer1Login.token}`);
    expect(f1List.status).toBe(200);
    expect(f1List.body.invoices.every((i) => i.farmerId === farmer1.id)).toBe(true);

    const f2List = await request(app).get('/api/billing/invoices').set('Authorization', `Bearer ${farmer2Login.token}`);
    expect(f2List.status).toBe(200);
    expect(f2List.body.invoices).toEqual([]);

    const unlinkedList = await request(app).get('/api/billing/invoices').set('Authorization', `Bearer ${unlinkedFarmerLogin.token}`);
    expect(unlinkedList.status).toBe(200);
    expect(unlinkedList.body.invoices).toEqual([]);

    expect((await request(app).get('/api/billing/payments').set('Authorization', `Bearer ${unlinkedFarmerLogin.token}`)).body.payments).toEqual([]);
    expect((await request(app).get(`/api/billing/invoices/${inv.id}`).set('Authorization', `Bearer ${op2.token}`)).status).toBe(403);

    // Repeated document reads do NOT create duplicate receipt numbers or payments
    const rcpCash2 = await request(app).get(`/api/billing/payments/${cashPay.body.payment.id}`).set('Authorization', `Bearer ${farmer1Login.token}`);
    expect(rcpCash2.status).toBe(200);
    expect(rcpCash2.body.payment.receiptNo).toBe(cashPay.body.payment.receiptNo);
    const finalCount = await db.query('SELECT COUNT(*)::int AS cnt FROM payments WHERE invoice_id = $1', [inv.id]);
    expect(finalCount.rows[0].cnt).toBe(beforeCount[0].cnt);
  }, 15_000);

  it('enforces operator-first execution, explicit assisted workflow for offline operators, and IST timing guards (Modules 5, 6 & 7)', async () => {
    const cats = (await request(app).get('/api/equipment/categories').set('Authorization', `Bearer ${owner.token}`)).body.categories;
    const tractorCat = cats.find((c) => c.code === 'TRACTOR');
    const rotCat = cats.find((c) => c.code === 'ROTAVATOR');

    // Create an offline operator (no login account) certified for Tractor + Rotavator
    const offlineOpRes = await request(app)
      .post('/api/operators')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        fullName: 'Offline Ramesh Driver',
        phone: '9900000488',
        skillCategoryIds: [tractorCat.id, rotCat.id],
      });
    expect(offlineOpRes.status).toBe(201);
    const offlineOpId = offlineOpRes.body.operator.id;

    // 1. Past scheduling blocked without allowPast -> 400 SLOT_IN_PAST
    const bPast = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer1.id, fieldId: field1.id, serviceId: rotavatorService.id })
    ).body.booking;
    const pastBlocked = await request(app)
      .post(`/api/bookings/${bPast.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(-180, 120),
        travelBufferMins: 0,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: offlineOpId,
      });
    expect(pastBlocked.status).toBe(400);
    expect(pastBlocked.body.error.code).toBe('SLOT_IN_PAST');

    // Past scheduling with allowPast: true + reason succeeds and flags isHistoricalEntry
    const pastOk = await request(app)
      .post(`/api/bookings/${bPast.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(-180, 120),
        travelBufferMins: 0,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: offlineOpId,
        allowPast: true,
        reason: 'Backfill paper diary slot',
      });
    expect(pastOk.status).toBe(200);
    expect(pastOk.body.booking.activeSlot.isHistoricalEntry).toBe(true);

    // 2. OWNER blocked from normal /api/jobs/start -> 403 USE_ASSISTED_EXECUTION
    const ownerNormalStart = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ bookingId: bPast.id, startMeter: '800.00' });
    expect(ownerNormalStart.status).toBe(403);
    expect(ownerNormalStart.body.error.code).toBe('USE_ASSISTED_EXECUTION');

    // STAFF & OPERATOR blocked from assisted-start -> 403
    expect(
      (
        await request(app)
          .post('/api/jobs/assisted-start')
          .set('Authorization', `Bearer ${staff.token}`)
          .send({ bookingId: bPast.id, confirmOnBehalf: true, reason: 'Staff try' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/jobs/assisted-start')
          .set('Authorization', `Bearer ${op2.token}`)
          .send({ bookingId: bPast.id, confirmOnBehalf: true, reason: 'Operator try' })
      ).status
    ).toBe(403);

    // Assisted start without confirmOnBehalf or reason -> 400
    expect(
      (
        await request(app)
          .post('/api/jobs/assisted-start')
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ bookingId: bPast.id, reason: 'No confirm box' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/jobs/assisted-start')
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ bookingId: bPast.id, confirmOnBehalf: true, reason: 'no' })
      ).status
    ).toBe(400);

    // Late/overdue assisted start succeeds for offline operator & records actor separately
    const assistedStart = await request(app)
      .post('/api/jobs/assisted-start')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        bookingId: bPast.id,
        startMeter: '800.00',
        confirmOnBehalf: true,
        reason: 'Offline operator called in meter start',
      });
    expect(assistedStart.status).toBe(201);
    const jobId = assistedStart.body.job.id;
    expect(assistedStart.body.job.startedExecutionMode).toBe('ASSISTED_BY_DESK');
    expect(assistedStart.body.job.assignedOperatorId).toBe(offlineOpId);
    expect(assistedStart.body.job.startedByName).toBe('Owner Test');
    expect(assistedStart.body.job.isHistoricalEntry).toBe(true);

    // OWNER blocked from normal /api/jobs/:id/complete -> 403 USE_ASSISTED_EXECUTION
    const ownerNormalComplete = await request(app)
      .post(`/api/jobs/${jobId}/complete`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ endMeter: '802.00' });
    expect(ownerNormalComplete.status).toBe(403);
    expect(ownerNormalComplete.body.error.code).toBe('USE_ASSISTED_EXECUTION');

    // Assisted complete succeeds and records audit trail
    const assistedDone = await request(app)
      .post(`/api/jobs/${jobId}/assisted-complete`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        endMeter: '802.00',
        farmerConfirmed: false,
        confirmOnBehalf: true,
        reason: 'Offline operator submitted paper slip',
      });
    expect(assistedDone.status).toBe(200);
    expect(assistedDone.body.job.completedExecutionMode).toBe('ASSISTED_BY_DESK');
    expect(assistedDone.body.job.farmerConfirmed).toBe(false);

    const { rows: auditRows } = await db.query(
      `SELECT action, actor_user_id, reason, changes
         FROM master_data_audit_logs
        WHERE entity_type = 'JOB' AND entity_id = $1
        ORDER BY id ASC`,
      [jobId]
    );
    expect(auditRows.some((r) => r.action === 'JOB_STARTED_ASSISTED' && r.changes?.after?.assignedOperatorId === offlineOpId)).toBe(true);
    expect(auditRows.some((r) => r.action === 'JOB_COMPLETED_ASSISTED' && r.reason === 'Offline operator submitted paper slip')).toBe(true);

    // 3. Early-start > 60 min before slot blocked -> 409 TOO_EARLY_TO_START; override allowed with reason
    const bEarly = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer2.id, serviceId: rotavatorService.id })
    ).body.booking;
    await request(app)
      .post(`/api/bookings/${bEarly.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(6 * 60, 120),
        travelBufferMins: 30,
        equipmentIds: [tractor2.id, rotavator2.id],
        operatorId: operatorRow2.id,
      });

    const tooEarlyOp = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op2.token}`)
      .send({ bookingId: bEarly.id, startMeter: '900.00' });
    expect(tooEarlyOp.status).toBe(409);
    expect(tooEarlyOp.body.error.code).toBe('TOO_EARLY_TO_START');

    const earlyOverride = await request(app)
      .post('/api/jobs/assisted-start')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        bookingId: bEarly.id,
        startMeter: '900.00',
        confirmOnBehalf: true,
        allowEarlyStart: true,
        reason: 'Farmer requested early dispatch before rain',
      });
    expect(earlyOverride.status).toBe(201);
  }, 15_000);

  it('covers Migration 008: farmer disputes, re-confirmation, SAVEPOINT recovery, NUMERIC math, seq > 5 digits, rate immutability, RBAC, and cancel requests', async () => {
    const f1Login = await loginAs(app, '9900000410', 'FarmerPassword!1');
    const f2Login = await loginAs(app, '9900000411', 'FarmerPassword!1');

    const svcs = (await request(app).get('/api/services').set('Authorization', `Bearer ${owner.token}`)).body.services;
    const seedDrillSvc = svcs.find((s) => s.code === 'SEED_DRILL');
    const eqs = (await request(app).get('/api/equipment?limit=50').set('Authorization', `Bearer ${owner.token}`)).body.equipment;
    const drill1 = eqs.find((e) => e.assetCode === 'SD-01');

    // Re-link op1 (unlinked by the earlier unlink test) so operatorRow1 can run this job normally
    const relinkOp1 = await request(app)
      .post(`/api/operators/${operatorRow1.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: op1.user.id, identityConfirmed: true, reason: 'Relink for Migration 008 test' });
    expect(relinkOp1.status).toBe(200);

    // 1. Create booking for farmer1 using Seed Drill (₹900/acre) and schedule + complete with 0 acres (triggers SAVEPOINT recovery!)
    const bDisp = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer1.id, serviceId: seedDrillSvc.id })
    ).body.booking;
    await request(app)
      .post(`/api/bookings/${bDisp.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(5, 120),
        travelBufferMins: 0,
        equipmentIds: [tractor1.id, drill1.id],
        operatorId: operatorRow1.id,
      });
    const jStart = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: bDisp.id, startMeter: '1000.00' });
    expect(jStart.status).toBe(201);
    const jId = jStart.body.job.id;

    // Complete with completedAreaAcres = '0' (invalid billable quantity for ACRE service!)
    const jDone = await request(app)
      .post(`/api/jobs/${jId}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: '1002.00', completedAreaAcres: '0' });
    expect(jDone.status).toBe(200);
    expect(jDone.body.job.status).toBe('COMPLETED');
    expect(jDone.body.job.confirmationStatus).toBe('PENDING');

    // Farmer2 CANNOT confirm or dispute farmer1's job (403)
    expect(
      (await request(app).post(`/api/jobs/${jId}/farmer-confirm`).set('Authorization', `Bearer ${f2Login.token}`).send({})).status
    ).toBe(403);
    expect(
      (await request(app).post(`/api/jobs/${jId}/farmer-dispute`).set('Authorization', `Bearer ${f2Login.token}`).send({ reason: 'Unauthorized dispute attempt' })).status
    ).toBe(403);

    // Farmer1 confirms job with 0 acres -> SAVEPOINT catches INVALID_BILLABLE_QUANTITY; job stays COMPLETED & CONFIRMED_BY_FARMER, billing = PENDING_REVIEW!
    const confZero = await request(app)
      .post(`/api/jobs/${jId}/farmer-confirm`)
      .set('Authorization', `Bearer ${f1Login.token}`)
      .send({ note: 'Confirming before qty review' });
    expect(confZero.status).toBe(200);
    expect(confZero.body.job.status).toBe('COMPLETED');
    expect(confZero.body.job.confirmationStatus).toBe('CONFIRMED_BY_FARMER');
    expect(confZero.body.job.billingStatus).toBe('PENDING_REVIEW');
    expect(confZero.body.job.billingReviewReason).toBe('INVALID_BILLABLE_QUANTITY');
    expect(confZero.body.job.invoice).toBeNull();

    // Farmer1 raises dispute while uninvoiced -> holds invoice in MEASUREMENT_DISPUTED
    const disp = await request(app)
      .post(`/api/jobs/${jId}/farmer-dispute`)
      .set('Authorization', `Bearer ${f1Login.token}`)
      .send({ reason: 'Actual sown area was 1.155 acres' });
    expect(disp.status).toBe(200);
    expect(disp.body.job.confirmationStatus).toBe('DISPUTED');
    expect(disp.body.job.billingReviewReason).toBe('MEASUREMENT_DISPUTED');

    // STAFF blocked from review-adjust (403)
    expect(
      (await request(app).patch(`/api/jobs/${jId}/review-adjust`).set('Authorization', `Bearer ${staff.token}`).send({ completedAreaAcres: '1.155', reason: 'Staff try' })).status
    ).toBe(403);

    // OWNER adjusts to exact 1.155 acres -> resets confirmationStatus to PENDING (NEVER silently confirms!)
    const adj = await request(app)
      .patch(`/api/jobs/${jId}/review-adjust`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ completedAreaAcres: '1.155', reason: 'Measured plot boundary jointly with farmer' });
    expect(adj.status).toBe(200);
    expect(adj.body.job.confirmationStatus).toBe('PENDING');
    expect(adj.body.job.billingStatus).toBe('PENDING_REVIEW');

    // Set sequence past 5 digits (100000) to prove invoice_no NEVER truncates!
    await db.query(`SELECT setval('invoice_no_seq', 100000, true)`);

    // Concurrent farmer-confirm submissions -> EXACTLY 1 invoice with exact NUMERIC math (1.155 * 900.00 = 1039.50) & non-truncated sequence!
    const [cc1, cc2] = await Promise.all([
      request(app).post(`/api/jobs/${jId}/farmer-confirm`).set('Authorization', `Bearer ${f1Login.token}`).send({ note: 'Accepted revised area' }),
      request(app).post(`/api/jobs/${jId}/farmer-confirm`).set('Authorization', `Bearer ${f1Login.token}`).send({ note: 'Double tap' }),
    ]);
    expect([cc1.status, cc2.status]).toEqual([200, 200]);
    const finalInv = cc1.body.job.invoice || cc2.body.job.invoice;
    expect(finalInv).toBeTruthy();
    expect(finalInv.invoiceNo).toMatch(/^INV-\d{6}-100001$/);
    expect(finalInv.totalAmount).toBe('1039.50');

    // Only 1 active invoice exists in DB
    const { rows: invCnt } = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM invoices WHERE booking_id = $1 AND status <> 'CANCELLED'`,
      [bDisp.id]
    );
    expect(invCnt[0].cnt).toBe(1);

    // Partial unique index uq_invoices_booking_active blocks raw duplicate insert (23505)
    await expect(
      db.query(
        `INSERT INTO invoices (invoice_no, booking_id, farmer_id, status, subtotal, tax_rate, tax_amount, total_amount)
         VALUES ('INV-DUP-TEST', $1, $2, 'ISSUED', 100, 0, 0, 100)`,
        [bDisp.id, farmer1.id]
      )
    ).rejects.toMatchObject({ code: '23505', constraint: 'uq_invoices_booking_active' });

    // Post-invoice review-adjust blocked with 409 INVOICE_ALREADY_ISSUED
    const postAdj = await request(app)
      .patch(`/api/jobs/${jId}/review-adjust`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ completedAreaAcres: '2.000', reason: 'Post-invoice edit attempt' });
    expect(postAdj.status).toBe(409);
    expect(postAdj.body.error.code).toBe('INVOICE_ALREADY_ISSUED');

    // Historical rate & billing_unit immutability triggers reject mutations (55000) while new rate version works!
    await expect(
      db.query(`UPDATE rental_rates SET rate = 9999.00 WHERE id = $1`, [bDisp.rateId])
    ).rejects.toMatchObject({ code: '55000' });
    await expect(
      db.query(`UPDATE rental_services SET billing_unit = 'HOUR' WHERE id = $1`, [seedDrillSvc.id])
    ).rejects.toMatchObject({ code: '55000' });
    const newRateVer = await request(app)
      .post(`/api/services/${seedDrillSvc.id}/rates`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ rate: '950.00', effectiveFrom: '2028-01-01', notes: 'Future rate version allowed' });
    expect(newRateVer.status).toBe(201);

    // Booking Cancellation Request Workflow (Decision 4)
    const bCancel = (
      await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ farmerId: farmer1.id, serviceId: rotavatorService.id })
    ).body.booking;
    await request(app)
      .post(`/api/bookings/${bCancel.id}/schedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(120 * 60, 120),
        travelBufferMins: 30,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: operatorRow1.id,
      });

    // Unrelated farmer2 cannot request cancellation (403)
    expect(
      (await request(app).post(`/api/bookings/${bCancel.id}/cancel-request`).set('Authorization', `Bearer ${f2Login.token}`).send({ reason: 'Wrong farmer' })).status
    ).toBe(403);

    // Farmer1 requests cancellation -> booking status stays SCHEDULED!
    const creq = await request(app)
      .post(`/api/bookings/${bCancel.id}/cancel-request`)
      .set('Authorization', `Bearer ${f1Login.token}`)
      .send({ reason: 'Field still too wet' });
    expect(creq.status).toBe(200);
    expect(creq.body.booking.status).toBe('SCHEDULED');
    expect(creq.body.booking.cancelRequestStatus).toBe('PENDING');

    // Pending cancellation blocks reschedule and job start (409 CANCELLATION_PENDING)
    const reschedBlocked = await request(app)
      .post(`/api/bookings/${bCancel.id}/reschedule`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        ...relSlot(130 * 60, 120),
        travelBufferMins: 30,
        equipmentIds: [tractor1.id, rotavator1.id],
        operatorId: operatorRow1.id,
      });
    expect(reschedBlocked.status).toBe(409);
    expect(reschedBlocked.body.error.code).toBe('CANCELLATION_PENDING');

    const startBlocked = await request(app)
      .post('/api/jobs/assisted-start')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ bookingId: bCancel.id, confirmOnBehalf: true, allowEarlyStart: true, reason: 'Try start while cancel pending' });
    expect(startBlocked.status).toBe(409);
    expect(startBlocked.body.error.code).toBe('CANCELLATION_PENDING');

    // Reject cancellation -> booking stays SCHEDULED; STAFF submits another -> OWNER approves & releases resources!
    const crej = await request(app)
      .post(`/api/bookings/${bCancel.id}/cancel-reject`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ note: 'Machine already on way' });
    expect(crej.status).toBe(200);
    expect(crej.body.booking.status).toBe('SCHEDULED');
    expect(crej.body.booking.cancelRequestStatus).toBe('REJECTED');

    const staffReq = await request(app)
      .post(`/api/bookings/${bCancel.id}/cancel-request`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ reason: 'Confirmed phone cancel by farmer' });
    expect(staffReq.status).toBe(200);
    expect(staffReq.body.booking.cancelRequestStatus).toBe('PENDING');

    const capprove = await request(app)
      .post(`/api/bookings/${bCancel.id}/cancel-approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Approved wet-soil cancellation' });
    expect(capprove.status).toBe(200);
    expect(capprove.body.booking.status).toBe('CANCELLED');
    expect(capprove.body.booking.cancelRequestStatus).toBe('APPROVED');

    // Verify equipment/operator assignments released
    const { rows: activeLeft } = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM equipment_assignments ea
         JOIN schedule_slots ss ON ss.id = ea.slot_id
        WHERE ss.booking_id = $1 AND ea.status = 'ACTIVE'`,
      [bCancel.id]
    );
    expect(activeLeft[0].cnt).toBe(0);
  }, 20_000);
});
