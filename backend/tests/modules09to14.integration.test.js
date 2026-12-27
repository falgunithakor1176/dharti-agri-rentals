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
const OWNER_PHONE = '+919900001001';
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
      newPassword: 'ModulePassword!2026',
      confirmNewPassword: 'ModulePassword!2026',
    });
  expect(changed.status).toBe(200);
  return { token: changed.body.accessToken, user: changed.body.user };
}

describe('Core Modules 09, 10, 04-Wages, 11-12-Ext, 13 & 14 (dharti_agri_test)', () => {
  let db;
  let app;
  let owner;
  let manager;
  let staff;
  let mechanic;
  let mechanic2;
  let op1;
  let farmer1;
  let farmerRec;
  let tractor1;
  let tool1;
  let toolService;
  let opProfile1;
  let completedJob;
  let invoiceFromTool;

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
        BOOTSTRAP_OWNER_NAME: 'Suite Owner',
        BOOTSTRAP_OWNER_PHONE: OWNER_PHONE,
        BOOTSTRAP_OWNER_EMAIL: 'owner@suite.test',
        BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD,
      },
      env.BCRYPT_ROUNDS
    );
    await seedFleetOperators(db);

    app = createApp({ db, env, logger: createLogger('silent') });
    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    manager = await createEmp(app, owner.token, 'Suite Manager', '+919900001002', 'MANAGER');
    staff = await createEmp(app, owner.token, 'Suite Staff', '+919900001003', 'STAFF');
    mechanic = await createEmp(app, owner.token, 'Suite Mechanic 1', '+919900001004', 'MECHANIC');
    mechanic2 = await createEmp(app, owner.token, 'Suite Mechanic 2', '+919900001005', 'MECHANIC');
    op1 = await createEmp(app, owner.token, 'Suite Operator', '+919900001006', 'OPERATOR');

    await request(app).post('/api/auth/register').send({
      fullName: 'Suite Farmer',
      phone: '+919900001007',
      villageName: 'Suitegaon',
      password: 'ModulePassword!2026',
      confirmPassword: 'ModulePassword!2026',
      preferredLanguage: 'en',
    });
    farmer1 = await loginAs(app, '+919900001007', 'ModulePassword!2026');

    const vRes = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Suitegaon', district: 'Indore', state: 'Madhya Pradesh', bighaToAcreFactor: '0.625' });
    const fRes = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fullName: 'Suite Farmer', phone: '+919900001007', villageId: vRes.body.village.id });
    farmerRec = fRes.body.farmer;

    await request(app)
      .post(`/api/farmers/${farmerRec.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: farmer1.user.id, identityConfirmed: true });

    const { rows: eqs } = await db.query(
      `SELECT e.id, e.asset_code, e.current_hours, ec.code AS cat FROM equipment e JOIN equipment_categories ec ON ec.id = e.category_id`
    );
    tractor1 = eqs.find((e) => e.asset_code === 'TR-01');
    tool1 = eqs.find((e) => e.cat === 'BATTERY_SPRAYER');
    const rot1 = eqs.find((e) => e.asset_code === 'RT-01');

    const { rows: svcs } = await db.query(`SELECT id, code FROM rental_services`);
    toolService = svcs.find((s) => s.code === 'BATTERY_SPRAYER');
    const rotService = svcs.find((s) => s.code === 'TRACTOR_ROTAVATOR');

    // Create operator profile, link op1, grant skills & wage rate
    const opP = await request(app)
      .post('/api/operators')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fullName: 'Suite Operator', phone: '+919900001006', skillCategoryIds: [] });
    opProfile1 = opP.body.operator;

    const { rows: cats } = await db.query(`SELECT id FROM equipment_categories WHERE code IN ('TRACTOR', 'ROTAVATOR')`);
    for (const c of cats) {
      await db.query(`INSERT INTO operator_skills (operator_id, category_id, certified_at) VALUES ($1, $2, CURRENT_DATE)`, [opProfile1.id, c.id]);
    }
    await request(app)
      .post(`/api/operators/${opProfile1.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: op1.user.id, identityConfirmed: true });

    // Owner configures hourly wage rate (₹120/hr)
    const wr = await request(app)
      .post(`/api/operators/${opProfile1.id}/wage-rates`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ basis: 'HOUR', rate: '120.00', effectiveFrom: '2026-01-01' });
    expect(wr.status).toBe(201);

    // Booking -> Schedule -> Start -> Complete job for wage calculation test
    const bRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ farmerId: farmerRec.id, serviceId: String(rotService.id), source: 'DESK' });
    const start = new Date(Date.now() + 30 * 60_000).toISOString();
    const end = new Date(Date.now() + 210 * 60_000).toISOString();
    await request(app)
      .post(`/api/bookings/${bRes.body.booking.id}/schedule`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ startAt: start, endAt: end, equipmentIds: [String(tractor1.id), String(rot1.id)], operatorId: opProfile1.id });
    const stRes = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: bRes.body.booking.id, startMeter: String(tractor1.current_hours) });
    const cmpRes = await request(app)
      .post(`/api/jobs/${stRes.body.job.id}/complete`)
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ endMeter: (Number(tractor1.current_hours) + 3).toFixed(2), downtimeHours: '0', dieselLiters: '0' });
    expect(cmpRes.status).toBe(200);
    completedJob = cmpRes.body.job;
  });

  afterAll(async () => {
    await db?.end();
  });

  it('Module 09: full maintenance lifecycle, mechanic isolation, spare parts WAC & immutable ledger', async () => {
    const partRes = await request(app)
      .post('/api/maintenance/parts')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ partCode: 'FLT-OIL-01', name: 'Engine Oil Filter', unit: 'PCS', lowStockThreshold: '2' });
    expect(partRes.status).toBe(201);
    const part = partRes.body.part;

    // Purchase 5 @ ₹200
    const restock = await request(app)
      .post(`/api/maintenance/parts/${part.id}/movements`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ movementType: 'PURCHASE_IN', qty: '5', unitCost: '200', supplierName: 'Indore Spares' });
    expect(restock.status).toBe(201);
    expect(restock.body.part.currentQty).toBe('5.000');

    // Operator reports breakdown
    const tRes = await request(app)
      .post('/api/maintenance/tickets')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ equipmentId: String(tractor1.id), ticketType: 'BREAKDOWN', severity: 'HIGH', title: 'Oil leakage near filter' });
    expect(tRes.status).toBe(201);
    const ticketId = tRes.body.ticket.id;

    // Manager assigns mechanic 1
    await request(app).post(`/api/maintenance/tickets/${ticketId}/start`)
      .set('Authorization', `Bearer ${owner.token}`).expect(409);
    const assign = await request(app)
      .post(`/api/maintenance/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ mechanicUserId: mechanic.user.id });
    expect(assign.status).toBe(200);
    await request(app).post(`/api/maintenance/tickets/${ticketId}/parts`)
      .set('Authorization', `Bearer ${mechanic.token}`).send({ partId: part.id, qty: '1' }).expect(409);

    // Mechanic 2 CANNOT view mechanic 1's assigned ticket (403)
    const crossMech = await request(app)
      .get(`/api/maintenance/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${mechanic2.token}`);
    expect(crossMech.status).toBe(403);

    // Mechanic 1 starts, consumes 2 filters, marks READY_FOR_VERIFICATION (no ₹ leak)
    expect((await request(app).post(`/api/maintenance/tickets/${ticketId}/start`).set('Authorization', `Bearer ${mechanic.token}`)).status).toBe(200);
    const consume = await request(app)
      .post(`/api/maintenance/tickets/${ticketId}/parts`)
      .set('Authorization', `Bearer ${mechanic.token}`)
      .send({ partId: part.id, qty: '2', idempotencyKey: crypto.randomUUID() });
    expect(consume.status).toBe(201);

    // Mechanic cannot verify-close (403 separation of duties)
    const mechClose = await request(app)
      .post(`/api/maintenance/tickets/${ticketId}/verify-close`)
      .set('Authorization', `Bearer ${mechanic.token}`)
      .send({ verificationNote: 'Self close attempt' });
    expect(mechClose.status).toBe(403);

    const ready = await request(app)
      .post(`/api/maintenance/tickets/${ticketId}/ready`)
      .set('Authorization', `Bearer ${mechanic.token}`)
      .send({ diagnosis: 'Cracked seal', repairNotes: 'Replaced filter' });
    expect(ready.status).toBe(200);
    expect(ready.body.ticket.status).toBe('READY_FOR_VERIFICATION');
    expect(ready.body.ticket.totalCost).toBeUndefined();

    // Manager verifies & closes ticket
    const close = await request(app)
      .post(`/api/maintenance/tickets/${ticketId}/verify-close`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ verificationNote: 'Inspected leak-free', returnToService: true });
    expect(close.status).toBe(200);
    expect(close.body.ticket.status).toBe('CLOSED');
    expect(close.body.ticket.partsCost).toBe('400.00');

    // Immutable spare_part_movements trigger rejects tampering
    await expect(db.query(`DELETE FROM spare_part_movements`)).rejects.toThrow();
  });

  it('Module 10: prevents double tool checkout under concurrency, separates deposits, and reuses billing engine', async () => {
    const expReturn = new Date(Date.now() + 2 * 86400_000).toISOString();
    const [c1, c2] = await Promise.all([
      request(app).post('/api/tools').set('Authorization', `Bearer ${staff.token}`).send({
        farmerId: farmerRec.id,
        equipmentId: String(tool1.id),
        serviceId: String(toolService.id),
        qty: 1,
        expectedReturnAt: expReturn,
        collectDeposit: true,
        depositMethod: 'CASH',
        checkoutImmediately: true,
      }),
      request(app).post('/api/tools').set('Authorization', `Bearer ${manager.token}`).send({
        farmerId: farmerRec.id,
        equipmentId: String(tool1.id),
        serviceId: String(toolService.id),
        qty: 1,
        expectedReturnAt: expReturn,
        collectDeposit: true,
        depositMethod: 'CASH',
        checkoutImmediately: true,
      }),
    ]);
    expect([c1.status, c2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const rental = (c1.status === 201 ? c1 : c2).body.rental;
    expect(rental.depositCollected).toBe('1000.00');

    // Return tool -> generates 0% GST invoice in shared invoices table & refunds deposit cleanly
    const ret = await request(app)
      .post(`/api/tools/${rental.id}/return`)
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ returnQty: 1, conditionIn: 'Good', damageFeeAmount: '0', refundDepositAmount: '1000.00', refundMethod: 'CASH' });
    expect(ret.status).toBe(200);
    expect(ret.body.rental.status).toBe('RETURNED');
    expect(ret.body.rental.invoiceId).toBeTruthy();
    invoiceFromTool = ret.body.rental.invoiceId;

    // Shared /api/billing/invoices includes the tool rental invoice
    const invList = await request(app).get('/api/billing/invoices').set('Authorization', `Bearer ${owner.token}`);
    expect(invList.status).toBe(200);
    expect(invList.body.invoices.some((i) => i.id === invoiceFromTool)).toBe(true);
  });

  it('Module 04 Wages: generates reproducible wage entries, blocks duplicates under concurrency, and supports operator self-service', async () => {
    const [w1, w2] = await Promise.all([
      request(app).post('/api/wages/generate').set('Authorization', `Bearer ${manager.token}`).send({ jobId: completedJob.id }),
      request(app).post('/api/wages/generate').set('Authorization', `Bearer ${owner.token}`).send({ jobId: completedJob.id }),
    ]);
    expect([w1.status, w2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const entry = (w1.status === 201 ? w1 : w2).body.entry;
    expect(entry.grossAmount).toBe('360.00');

    // Manager reviews; Owner adjusts/approves/pays
    expect((await request(app).post(`/api/wages/${entry.id}/review`).set('Authorization', `Bearer ${manager.token}`)).status).toBe(200);
    expect((await request(app).post(`/api/wages/${entry.id}/approve`).set('Authorization', `Bearer ${manager.token}`).send({ adjustmentAmount: '50', reason: 'Unauth' })).status).toBe(403);

    const appRes = await request(app)
      .post(`/api/wages/${entry.id}/approve`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ adjustmentAmount: '40.00', reason: 'Long travel bonus' });
    expect(appRes.status).toBe(200);
    expect(appRes.body.entry.netAmount).toBe('400.00');

    const payRes = await request(app)
      .post(`/api/wages/${entry.id}/pay`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ paymentMethod: 'UPI', paymentRef: 'UTR-WAGE-1' });
    expect(payRes.status).toBe(200);
    expect(payRes.body.entry.status).toBe('PAID');

    // Operator self-service shows only own wages
    const myWages = await request(app).get('/api/wages/my').set('Authorization', `Bearer ${op1.token}`);
    expect(myWages.status).toBe(200);
    expect(myWages.body.entries.length).toBe(1);
  });

  it('Modules 11-12 Ext: credit notes, honest gateway status, and Owner-only refund workflow', async () => {
    const cap = await request(app).get('/api/billing/payment-capabilities').set('Authorization', `Bearer ${owner.token}`);
    expect(cap.status).toBe(200);
    expect(cap.body.onlineGatewayEnabled).toBe(false);

    // Owner issues credit note on tool invoice without mutating issued invoice
    const cn = await request(app)
      .post(`/api/billing/invoices/${invoiceFromTool}/credit-note`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ amount: '50.00', reason: 'Goodwill waiver on sprayer rental' });
    expect(cn.status).toBe(201);

    // Staff cannot issue credit note or approve refund
    expect((await request(app).post(`/api/billing/invoices/${invoiceFromTool}/credit-note`).set('Authorization', `Bearer ${staff.token}`).send({ amount: '10', reason: 'Unauth test' })).status).toBe(403);

    const rfd = await request(app)
      .post('/api/billing/refunds')
      .set('Authorization', `Bearer ${farmer1.token}`)
      .send({ invoiceId: invoiceFromTool, amount: '50.00', reason: 'Deposit / adjustment refund' });
    expect(rfd.status).toBe(201);

    expect((await request(app).post(`/api/billing/refunds/${rfd.body.refund.id}/approve`).set('Authorization', `Bearer ${manager.token}`).send({})).status).toBe(403);
    expect((await request(app).post(`/api/billing/refunds/${rfd.body.refund.id}/approve`).set('Authorization', `Bearer ${owner.token}`).send({ note: 'Approved' })).status).toBe(200);
    expect((await request(app).post(`/api/billing/refunds/${rfd.body.refund.id}/execute`).set('Authorization', `Bearer ${owner.token}`).send({ method: 'CASH' })).status).toBe(200);
  });

  it('Modules 13 & 14: subsidy tracking, straw reaper follow-ups, role-scoped analytics & CSV export', async () => {
    const sub = await request(app)
      .post('/api/subsidy/claims')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        schemeName: 'State Agri Machinery Grant (User Record)',
        applicationDate: '2026-12-01',
        claimedAmount: '100000.00',
        equipmentId: String(tractor1.id),
      });
    expect(sub.status).toBe(201);

    const fu = await request(app)
      .post('/api/subsidy/follow-ups')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        farmerId: farmerRec.id,
        followUpType: 'STRAW_REAPER',
        subject: 'Post-harvest wheat straw clearing',
        nextFollowUpDate: '2026-12-30',
      });
    expect(fu.status).toBe(201);

    const repOwner = await request(app).get('/api/reports/overview').set('Authorization', `Bearer ${owner.token}`);
    expect(repOwner.status).toBe(200);
    expect(repOwner.body.canSeeFinancial).toBe(true);
    expect(repOwner.body.financials.maintenanceExpense).toBe('400.00');
    expect(repOwner.body.financials.wagesPaid).toBe('400.00');
    expect(repOwner.body.financials.subsidyReceivable).toBe('100000.00');
    expect(repOwner.body.operations.pendingFollowUps).toBe(1);

    // Staff cannot see financial P&L or export invoices CSV
    const repStaff = await request(app).get('/api/reports/overview').set('Authorization', `Bearer ${staff.token}`);
    expect(repStaff.status).toBe(200);
    expect(repStaff.body.canSeeFinancial).toBe(false);
    expect(repStaff.body.financials).toBeUndefined();

    const csv = await request(app).get('/api/reports/export/invoices.csv').set('Authorization', `Bearer ${owner.token}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect((await request(app).get('/api/reports/export/invoices.csv').set('Authorization', `Bearer ${staff.token}`)).status).toBe(403);
  });

  it('reviews farmer tool requests, corrects dates and records a single deposit', async () => {
    const post = (actor, path, body) => request(app).post('/api/tools' + path)
      .set('Authorization', `Bearer ${actor.token}`).send(body);
    const future = new Date(Date.now() + 86400000).toISOString();
    const data = { equipmentId: String(tool1.id), serviceId: String(toolService.id), expectedReturnAt: future };
    await post(farmer1, '', { ...data, expectedReturnAt: new Date(0).toISOString() }).expect(400);
    const first = (await post(farmer1, '', data).expect(201)).body.rental;
    await post(farmer1, '/' + first.id + '/decline', { reason: 'Unavailable' }).expect(403);
    await post(owner, '/' + first.id + '/decline', { reason: 'Unavailable' }).expect(200);
    await post(owner, '/' + first.id + '/checkout', {}).expect(409);
    const second = (await post(farmer1, '', data).expect(201)).body.rental;
    const path = '/' + second.id + '/checkout';
    await db.query("UPDATE tool_rentals SET expected_return_at = now() - interval '1 day' WHERE id = $1", [second.id]);
    await post(staff, path, {}).expect(400);
    const body = { expectedReturnAt: future, conditionOut: 'Good', collectDeposit: true };
    await post(staff, path, body).expect(200);
    await post(staff, path, body).expect(409);
    const receipt = await db.query("SELECT amount FROM payments WHERE tool_rental_id=$1 AND payment_kind='DEPOSIT_RECEIVED'", [second.id]);
    expect(receipt.rows).toEqual([{ amount: second.depositSnapshot }]);
  });
});
