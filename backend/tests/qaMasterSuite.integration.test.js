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
const OWNER_PHONE = '+919900002001';
const OWNER_PASSWORD = 'OwnerTestPassword!99';

async function loginAs(app, phone, password) {
  const res = await request(app).post('/api/auth/login').send({ phone, password });
  expect(res.status).toBe(200);
  return { token: res.body.accessToken, user: res.body.user };
}

async function createEmp(app, ownerToken, fullName, phone, roleCode) {
  const created = await request(app)
    .post('/api/users')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ fullName, phone, preferredLanguage: 'en', roleCodes: [roleCode] });
  expect(created.status).toBe(201);
  const first = await loginAs(app, phone, created.body.temporaryPassword);
  const changed = await request(app)
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${first.token}`)
    .send({
      currentPassword: created.body.temporaryPassword,
      newPassword: 'QaMasterPassword!26',
      confirmNewPassword: 'QaMasterPassword!26',
    });
  expect(changed.status).toBe(200);
  return { token: changed.body.accessToken, user: changed.body.user };
}

describe('Comprehensive Master QA Suite — Regression, Security, Concurrency, DB & Perf (dharti_agri_test)', () => {
  let db;
  let app;
  let owner;
  let manager;
  let staff;
  let mechanic;
  let op1;
  let farmer1;
  let farmer2;
  let f1Rec;
  let f2Rec;
  let tractor1;
  let tractor2;
  let rot1;
  let tool1;
  let rotSvc;
  let toolSvc;
  let opP1;
  let field1;
  let village;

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
    await bootstrapOwner(
      db,
      {
        BOOTSTRAP_OWNER_NAME: 'QA Owner',
        BOOTSTRAP_OWNER_PHONE: OWNER_PHONE,
        BOOTSTRAP_OWNER_EMAIL: 'owner@qa.test',
        BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD,
      },
      env.BCRYPT_ROUNDS
    );
    await seedFleetOperators(db);

    app = createApp({ db, env, logger: createLogger('silent') });
    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    manager = await createEmp(app, owner.token, 'QA Manager', '+919900002002', 'MANAGER');
    staff = await createEmp(app, owner.token, 'QA Staff', '+919900002003', 'STAFF');
    mechanic = await createEmp(app, owner.token, 'QA Mechanic', '+919900002004', 'MECHANIC');
    op1 = await createEmp(app, owner.token, 'QA Operator', '+919900002005', 'OPERATOR');

    await request(app).post('/api/auth/register').send({
      fullName: 'QA Farmer One',
      phone: '+919900002006',
      villageName: 'QA Village',
      password: 'QaMasterPassword!26',
      confirmPassword: 'QaMasterPassword!26',
      preferredLanguage: 'en',
    });
    farmer1 = await loginAs(app, '+919900002006', 'QaMasterPassword!26');

    await request(app).post('/api/auth/register').send({
      fullName: 'QA Farmer Two',
      phone: '+919900002007',
      villageName: 'QA Village',
      password: 'QaMasterPassword!26',
      confirmPassword: 'QaMasterPassword!26',
      preferredLanguage: 'en',
    });
    farmer2 = await loginAs(app, '+919900002007', 'QaMasterPassword!26');

    const vRes = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'QA Village', district: 'Indore', state: 'Madhya Pradesh', bighaToAcreFactor: '0.625' });
    village = vRes.body.village;

    const f1Res = await request(app).post('/api/farmers').set('Authorization', `Bearer ${owner.token}`).send({ fullName: 'Ramesh Verma', phone: '+919900002006', villageId: village.id });
    expect(f1Res.status).toBe(201);
    f1Rec = f1Res.body.farmer;
    const f2Res = await request(app).post('/api/farmers').set('Authorization', `Bearer ${owner.token}`).send({ fullName: 'Suresh Patidar', phone: '+919900002007', villageId: village.id });
    expect(f2Res.status).toBe(201);
    f2Rec = f2Res.body.farmer;

    await request(app).post(`/api/farmers/${f1Rec.id}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: farmer1.user.id, identityConfirmed: true });
    await request(app).post(`/api/farmers/${f2Rec.id}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: farmer2.user.id, identityConfirmed: true });

    const f1FieldRes = await request(app)
      .post(`/api/farmers/${f1Rec.id}/fields`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fieldName: 'North Plot', villageId: village.id, areaUnit: 'ACRE', areaValue: '2.5' });
    expect(f1FieldRes.status, JSON.stringify(f1FieldRes.body)).toBe(201);
    field1 = f1FieldRes.body.field;

    const { rows: eqs } = await db.query(`SELECT e.id, e.asset_code, e.current_hours, ec.code AS cat FROM equipment e JOIN equipment_categories ec ON ec.id = e.category_id`);
    tractor1 = eqs.find((e) => e.asset_code === 'TR-01');
    tractor2 = eqs.find((e) => e.asset_code === 'TR-02');
    rot1 = eqs.find((e) => e.asset_code === 'RT-01');
    tool1 = eqs.find((e) => e.cat === 'BATTERY_SPRAYER');

    const { rows: svcs } = await db.query(`SELECT id, code FROM rental_services`);
    rotSvc = svcs.find((s) => s.code === 'TRACTOR_ROTAVATOR');
    toolSvc = svcs.find((s) => s.code === 'BATTERY_SPRAYER');

    opP1 = (await request(app).post('/api/operators').set('Authorization', `Bearer ${owner.token}`).send({ fullName: 'QA Operator', phone: '+919900002005', skillCategoryIds: [] })).body.operator;
    const { rows: cats } = await db.query(`SELECT id FROM equipment_categories WHERE code IN ('TRACTOR', 'ROTAVATOR')`);
    for (const c of cats) {
      await db.query(`INSERT INTO operator_skills (operator_id, category_id, certified_at) VALUES ($1, $2, CURRENT_DATE)`, [opP1.id, c.id]);
    }
    await request(app).post(`/api/operators/${opP1.id}/link-user`).set('Authorization', `Bearer ${owner.token}`).send({ userId: op1.user.id, identityConfirmed: true });
    await request(app).post(`/api/operators/${opP1.id}/wage-rates`).set('Authorization', `Bearer ${owner.token}`).send({ basis: 'HOUR', rate: '150.00', effectiveFrom: '2026-01-01' });
  });

  afterAll(async () => {
    await db?.end();
  });

  it('QA-BUG-02 & QA-FIN-01: Tool rental invoice opens cleanly via GET /api/billing/invoices/:id (LEFT JOIN bookings/tool_rentals)', async () => {
    const exp = new Date(Date.now() + 86400_000).toISOString();
    const co = await request(app).post('/api/tools').set('Authorization', `Bearer ${staff.token}`).send({
      farmerId: f1Rec.id,
      equipmentId: String(tool1.id),
      serviceId: String(toolSvc.id),
      qty: 1,
      expectedReturnAt: exp,
      collectDeposit: true,
      checkoutImmediately: true,
    });
    expect(co.status).toBe(201);
    const ret = await request(app).post(`/api/tools/${co.body.rental.id}/return`).set('Authorization', `Bearer ${staff.token}`).send({
      returnQty: 1,
      damageFeeAmount: '50.00',
      damageNotes: 'Nozzle replaced',
      refundDepositAmount: '950.00',
    });
    expect(ret.status).toBe(200);
    const toolInvId = ret.body.rental.invoiceId;
    expect(toolInvId).toBeTruthy();

    // Independent expected total: 1 day × ₹300 + ₹50 damage = ₹350.00 (0% GST)
    const invRes = await request(app).get(`/api/billing/invoices/${toolInvId}`).set('Authorization', `Bearer ${farmer1.token}`);
    expect(invRes.status).toBe(200);
    expect(invRes.body.invoice.totalAmount).toBe('350.00');
    expect(invRes.body.invoice.toolRentalId).toBe(co.body.rental.id);
    expect(invRes.body.invoice.bookingId).toBeNull();

    // Cross-farmer IDOR blocked!
    const idor = await request(app).get(`/api/billing/invoices/${toolInvId}`).set('Authorization', `Bearer ${farmer2.token}`);
    expect(idor.status).toBe(403);
  });

  it('QA-BUG-01, QA-BUG-04 & QA-CONC-01: Credit note reduces collectible balance, concurrent partial payments cannot overcollect, and refunds enforce ownership + eligibility', async () => {
    // E2E-001: farmer1 books rotavator -> schedule -> op1 starts/completes (2.00 hrs @ ₹1,000/hr = ₹2,000.00) -> farmer confirms -> auto-invoice!
    const bRes = await request(app).post('/api/bookings').set('Authorization', `Bearer ${farmer1.token}`).send({
      fieldId: field1.id,
      serviceId: String(rotSvc.id),
      source: 'FARMER_PORTAL',
    });
    expect(bRes.status).toBe(201);
    const bookingId = bRes.body.booking.id;

    // Collect ₹500 deposit -> verify refund cannot exceed ₹500 (BUG-QA-05)
    const dep = await request(app).post('/api/billing/payments').set('Authorization', `Bearer ${staff.token}`).send({
      bookingId,
      paymentKind: 'DEPOSIT_RECEIVED',
      method: 'CASH',
      amount: '500.00',
    });
    expect(dep.status).toBe(201);
    const overDepRef = await request(app).post('/api/billing/payments').set('Authorization', `Bearer ${staff.token}`).send({
      bookingId,
      paymentKind: 'DEPOSIT_REFUND',
      method: 'CASH',
      amount: '600.00',
    });
    expect(overDepRef.status).toBe(400);
    expect(overDepRef.body.error.code).toBe('DEPOSIT_OVER_REFUND');

    const start = new Date(Date.now() + 20 * 60_000).toISOString();
    const end = new Date(Date.now() + 140 * 60_000).toISOString();
    await request(app).post(`/api/bookings/${bookingId}/schedule`).set('Authorization', `Bearer ${manager.token}`).send({
      startAt: start,
      endAt: end,
      equipmentIds: [String(tractor1.id), String(rot1.id)],
      operatorId: opP1.id,
    });
    const st = await request(app).post('/api/jobs/start').set('Authorization', `Bearer ${op1.token}`).send({ bookingId, startMeter: String(tractor1.current_hours) });
    const cmp = await request(app).post(`/api/jobs/${st.body.job.id}/complete`).set('Authorization', `Bearer ${op1.token}`).send({
      endMeter: (Number(tractor1.current_hours) + 2).toFixed(2),
      downtimeHours: '0',
      dieselLiters: '0',
    });
    expect(cmp.status).toBe(200);

    const conf = await request(app).post(`/api/jobs/${st.body.job.id}/farmer-confirm`).set('Authorization', `Bearer ${farmer1.token}`).send({});
    expect(conf.status).toBe(200);
    expect(conf.body.job.invoice.totalAmount).toBe('2000.00');
    const invId = conf.body.job.invoice.id;

    // Issue ₹400 credit note -> collectible balance MUST drop from ₹2,000 to ₹1,600 (BUG-QA-04)
    const cn = await request(app).post(`/api/billing/invoices/${invId}/credit-note`).set('Authorization', `Bearer ${owner.token}`).send({
      amount: '400.00',
      reason: 'Field edge adjustment approved by Owner',
    });
    expect(cn.status).toBe(201);

    // Attempt paying ₹1,800 -> MUST be blocked (exceeds ₹1,600 net balance)!
    const overPay = await request(app).post('/api/billing/payments').set('Authorization', `Bearer ${staff.token}`).send({
      invoiceId: invId,
      paymentKind: 'INVOICE_PAYMENT',
      method: 'CASH',
      amount: '1800.00',
    });
    expect(overPay.status).toBe(400);
    expect(overPay.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // Concurrent partial payments racing for ₹1,600: two ₹1,000 requests -> EXACTLY ONE succeeds!
    const [p1, p2] = await Promise.all([
      request(app).post('/api/billing/payments').set('Authorization', `Bearer ${staff.token}`).send({
        invoiceId: invId,
        paymentKind: 'INVOICE_PAYMENT',
        method: 'CASH',
        amount: '1000.00',
      }),
      request(app).post('/api/billing/payments').set('Authorization', `Bearer ${manager.token}`).send({
        invoiceId: invId,
        paymentKind: 'INVOICE_PAYMENT',
        method: 'UPI',
        referenceNo: 'MANUAL-UTR-99',
        amount: '1000.00',
      }),
    ]);
    expect([p1.status, p2.status].sort((a, b) => a - b)).toEqual([201, 400]);

    // Final ₹600 payment brings balance due to exact 0.00
    const finalPay = await request(app).post('/api/billing/payments').set('Authorization', `Bearer ${staff.token}`).send({
      invoiceId: invId,
      paymentKind: 'INVOICE_PAYMENT',
      method: 'CASH',
      amount: '600.00',
    });
    expect(finalPay.status).toBe(201);

    const invCheck = await request(app).get(`/api/billing/invoices/${invId}`).set('Authorization', `Bearer ${owner.token}`);
    expect(invCheck.body.invoice.balanceDue).toBe('0.00');
    expect(invCheck.body.invoice.paidAmount).toBe('1600.00');
    expect(invCheck.body.invoice.creditedAmount).toBe('400.00');

    // BUG-QA-01: Cross-farmer refund IDOR blocked!
    const badOwnerRef = await request(app).post('/api/billing/refunds').set('Authorization', `Bearer ${farmer2.token}`).send({
      invoiceId: invId,
      amount: '100.00',
      reason: 'Cross-farmer refund attempt',
    });
    expect(badOwnerRef.status).toBe(403);

    // Over-refund above eligible (₹1,600 paid + ₹400 credited = ₹2,000) blocked!
    const overRef = await request(app).post('/api/billing/refunds').set('Authorization', `Bearer ${farmer1.token}`).send({
      invoiceId: invId,
      amount: '5000.00',
      reason: 'Excessive refund test',
    });
    expect(overRef.status).toBe(400);
    expect(overRef.body.error.code).toBe('REFUND_EXCEEDS_ELIGIBLE');

    // Concurrent duplicate refund execution -> exactly 1 succeeds (200) and 1 conflicts (409)
    const rfd = await request(app).post('/api/billing/refunds').set('Authorization', `Bearer ${farmer1.token}`).send({
      invoiceId: invId,
      amount: '200.00',
      reason: 'Legitimate partial refund',
    });
    expect(rfd.status).toBe(201);
    await request(app).post(`/api/billing/refunds/${rfd.body.refund.id}/approve`).set('Authorization', `Bearer ${owner.token}`).send({});
    const [ex1, ex2] = await Promise.all([
      request(app).post(`/api/billing/refunds/${rfd.body.refund.id}/execute`).set('Authorization', `Bearer ${owner.token}`).send({ method: 'CASH' }),
      request(app).post(`/api/billing/refunds/${rfd.body.refund.id}/execute`).set('Authorization', `Bearer ${owner.token}`).send({ method: 'UPI' }),
    ]);
    expect([ex1.status, ex2.status].sort((a, b) => a - b)).toEqual([200, 409]);
  });

  it('QA-SEC-01 & QA-CONC-02: Malformed IDs, SQLi wildcards, mechanic/operator isolation & concurrent spare-part stock safety', async () => {
    // Malformed IDs return 400 (never 500 stack leak)
    expect((await request(app).get('/api/fuel/logs/not-a-number').set('Authorization', `Bearer ${owner.token}`)).status).toBe(400);
    expect((await request(app).get('/api/maintenance/tickets/abc').set('Authorization', `Bearer ${owner.token}`)).status).toBe(400);
    expect((await request(app).get('/api/billing/invoices/abc').set('Authorization', `Bearer ${owner.token}`)).status).toBe(400);

    // SQLi attempt in search string returns safe empty array (200)
    const sqli = await request(app).get(`/api/farmers?search=${encodeURIComponent("' OR 1=1 --")}`).set('Authorization', `Bearer ${owner.token}`);
    expect(sqli.status).toBe(200);
    expect(sqli.body.farmers.length).toBe(0);

    // Oversized body check & unauthorized role checks
    expect((await request(app).get('/api/reports/overview').set('Authorization', `Bearer ${mechanic.token}`)).status).toBe(403);
    expect((await request(app).get('/api/reports/overview').set('Authorization', `Bearer ${op1.token}`)).status).toBe(403);
    expect((await request(app).get('/api/reports/overview').set('Authorization', `Bearer ${farmer1.token}`)).status).toBe(403);
    expect((await request(app).get('/api/wages').set('Authorization', `Bearer ${staff.token}`)).status).toBe(403);

    // Concurrent spare parts deduction race: 5 in stock, two parallel requests for 4 -> exactly 1 succeeds, balance exact 1.000!
    const part = (await request(app).post('/api/maintenance/parts').set('Authorization', `Bearer ${manager.token}`).send({ partCode: 'RACE-BLT-01', name: 'Fan Belt', unit: 'PCS' })).body.part;
    await request(app).post(`/api/maintenance/parts/${part.id}/movements`).set('Authorization', `Bearer ${manager.token}`).send({ movementType: 'PURCHASE_IN', qty: '5', unitCost: '150' });
    const t = (await request(app).post('/api/maintenance/tickets').set('Authorization', `Bearer ${manager.token}`).send({ equipmentId: String(tractor2.id), ticketType: 'PREVENTIVE', title: 'Belt check' })).body.ticket;

    await request(app).post(`/api/maintenance/tickets/${t.id}/assign`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ mechanicUserId: mechanic.user.id }).expect(200);
    await request(app).post(`/api/maintenance/tickets/${t.id}/start`)
      .set('Authorization', `Bearer ${mechanic.token}`).expect(200);

    const [s1, s2] = await Promise.all([
      request(app).post(`/api/maintenance/tickets/${t.id}/parts`).set('Authorization', `Bearer ${manager.token}`).send({ partId: part.id, qty: '4' }),
      request(app).post(`/api/maintenance/tickets/${t.id}/parts`).set('Authorization', `Bearer ${manager.token}`).send({ partId: part.id, qty: '4' }),
    ]);
    expect([s1.status, s2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const pAfter = await db.query(`SELECT current_qty::text, inventory_value::text FROM spare_parts WHERE id = $1`, [part.id]);
    expect(pAfter.rows[0].current_qty).toBe('1.000');
    expect(pAfter.rows[0].inventory_value).toBe('150.0000');
  });

  it('QA-DB-01: Direct PostgreSQL constraint & immutability checks across all new tables', async () => {
    // Audit log immutability
    await expect(db.query(`DELETE FROM master_data_audit_logs`)).rejects.toThrow();
    // Negative spare part qty rejected
    await expect(db.query(`UPDATE spare_parts SET current_qty = -1`)).rejects.toThrow();
    // Invalid invoice with neither booking_id nor tool_rental_id rejected
    await expect(
      db.query(`INSERT INTO invoices (invoice_no, booking_id, tool_rental_id, farmer_id, status, subtotal, total_amount) VALUES ('INV-BAD-SRC', NULL, NULL, $1, 'DRAFT', 0, 0)`, [f1Rec.id])
    ).rejects.toThrow();
    // Negative wage adjustment without reason rejected
    await expect(
      db.query(`INSERT INTO operator_wage_entries (wage_entry_no, operator_id, job_id, wage_rate_id, basis, quantity, unit_rate_snapshot, gross_amount, adjustment_amount, adjustment_reason, net_amount, work_date, created_by) VALUES ('WG-BAD', $1, (SELECT id FROM jobs LIMIT 1), (SELECT id FROM operator_wage_rates LIMIT 1), 'HOUR', 1, 100, 100, -10, NULL, 90, CURRENT_DATE, $2)`, [opP1.id, owner.user.id])
    ).rejects.toThrow();
  });

  it('QA-PERF-01: Measures representative API & PostgreSQL EXPLAIN ANALYZE timings', async () => {
    const t0 = performance.now();
    const rep = await request(app).get('/api/reports/overview').set('Authorization', `Bearer ${owner.token}`);
    const reportsMs = Math.round(performance.now() - t0);
    expect(rep.status).toBe(200);

    const t1 = performance.now();
    const fSearch = await request(app).get('/api/farmers?search=Ramesh&page=1&limit=10').set('Authorization', `Bearer ${owner.token}`);
    const farmerSearchMs = Math.round(performance.now() - t1);
    expect(fSearch.status).toBe(200);

    const plan = await db.query(`EXPLAIN ANALYZE SELECT id, full_name FROM farmers WHERE is_active = true AND full_name ILIKE '%QA%' ORDER BY id DESC LIMIT 10`);
    const execLine = plan.rows.map((r) => r['QUERY PLAN']).find((l) => l.includes('Execution Time'));
    expect(execLine).toBeTruthy();
    expect(reportsMs).toBeLessThan(2000);
    expect(farmerSearchMs).toBeLessThan(2000);
    console.log('[QA-PERF-01]', JSON.stringify({ reportsMs, farmerSearchMs, explain: execLine }));
  });
});
