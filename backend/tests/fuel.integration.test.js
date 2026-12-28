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
const OWNER_PHONE = '+919900000801';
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
    .send({
      currentPassword: created.body.temporaryPassword,
      newPassword: 'FuelPassword!2026',
      confirmNewPassword: 'FuelPassword!2026',
    });
  expect(changed.status).toBe(200);
  return { token: changed.body.accessToken, user: changed.body.user };
}

describe('Core Module 08 — Diesel & Fuel Management (dharti_agri_test)', () => {
  let db;
  let app;
  let owner;
  let manager;
  let staff;
  let mechanic;
  let op1;
  let op2;
  let farmer;
  let opProfile1;
  let opProfile2;
  let tractor1;
  let tractor2;
  let tractor3;
  let rotavator1;
  let sprayer1;
  let job1;
  let booking1;
  let supplier;
  let tank;
  let bulkPurchase100;
  let issue50LogId;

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
      DROP SEQUENCE IF EXISTS invoice_no_seq, fuel_purchase_no_seq, fuel_log_no_seq CASCADE;
    `);

    await runMigrations(db);
    await seedRbac(db);
    await bootstrapOwner(
      db,
      {
        BOOTSTRAP_OWNER_NAME: 'Fuel Test Owner',
        BOOTSTRAP_OWNER_PHONE: OWNER_PHONE,
        BOOTSTRAP_OWNER_EMAIL: 'owner@fuel.test',
        BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD,
      },
      env.BCRYPT_ROUNDS
    );
    await seedFleetOperators(db);

    app = createApp({ db, env, logger: createLogger('silent') });
    owner = await loginAs(app, OWNER_PHONE, OWNER_PASSWORD);
    manager = await createEmployeeAndLogin(app, owner.token, { fullName: 'Fuel Manager', phone: '+919900000802', roleCode: 'MANAGER' });
    staff = await createEmployeeAndLogin(app, owner.token, { fullName: 'Fuel Staff', phone: '+919900000803', roleCode: 'STAFF' });
    mechanic = await createEmployeeAndLogin(app, owner.token, { fullName: 'Fuel Mechanic', phone: '+919900000804', roleCode: 'MECHANIC' });
    op1 = await createEmployeeAndLogin(app, owner.token, { fullName: 'Operator One', phone: '+919900000805', roleCode: 'OPERATOR' });
    op2 = await createEmployeeAndLogin(app, owner.token, { fullName: 'Operator Two', phone: '+919900000806', roleCode: 'OPERATOR' });

    const fReg = await request(app).post('/api/auth/register').send({
      fullName: 'Fuel Farmer',
      phone: '+919900000807',
      villageName: 'Fuelgaon',
      password: 'FuelPassword!2026',
      confirmPassword: 'FuelPassword!2026',
      preferredLanguage: 'en',
    });
    expect(fReg.status).toBe(201);
    farmer = await loginAs(app, '+919900000807', 'FuelPassword!2026');

    // Create village, farmer, field, equipment refs, operator links, and 1 active job assigned to op1 on tractor1
    const vRes = await request(app)
      .post('/api/villages')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Fuelgaon', district: 'Indore', state: 'Madhya Pradesh', bighaToAcreFactor: '0.625' });
    expect(vRes.status).toBe(201);

    const farmerRes = await request(app)
      .post('/api/farmers')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fullName: 'Ramesh Fuel Farmer', phone: '+919900000808', villageId: vRes.body.village.id });
    expect(farmerRes.status).toBe(201);

    const { rows: eqRows } = await db.query(
      `SELECT e.id, e.asset_code, e.consumes_fuel, e.current_hours, ec.code AS category_code
         FROM equipment e
         JOIN equipment_categories ec ON ec.id = e.category_id
        ORDER BY e.asset_code ASC`
    );
    tractor1 = eqRows.find((e) => e.asset_code === 'TR-01');
    tractor2 = eqRows.find((e) => e.asset_code === 'TR-02');
    tractor3 = eqRows.find((e) => e.asset_code === 'TR-03');
    rotavator1 = eqRows.find((e) => e.asset_code === 'RT-01');
    sprayer1 = eqRows.find((e) => e.category_code === 'BATTERY_SPRAYER');

    const opP1 = await request(app)
      .post('/api/operators')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fullName: 'Operator One', phone: '+919900000805', skillCategoryIds: [] });
    expect(opP1.status).toBe(201);
    opProfile1 = opP1.body.operator;

    const opP2 = await request(app)
      .post('/api/operators')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fullName: 'Operator Two', phone: '+919900000806', skillCategoryIds: [] });
    expect(opP2.status).toBe(201);
    opProfile2 = opP2.body.operator;

    // Grant tractor + rotavator skills to opProfile1 so scheduling succeeds
    const { rows: trCats } = await db.query(
      `SELECT id FROM equipment_categories WHERE code IN ('TRACTOR', 'ROTAVATOR')`
    );
    for (const c of trCats) {
      await db.query(
        `INSERT INTO operator_skills (operator_id, category_id, certified_at) VALUES ($1, $2, CURRENT_DATE) ON CONFLICT DO NOTHING`,
        [opProfile1.id, c.id]
      );
      await db.query(
        `INSERT INTO operator_skills (operator_id, category_id, certified_at) VALUES ($1, $2, CURRENT_DATE) ON CONFLICT DO NOTHING`,
        [opProfile2.id, c.id]
      );
    }

    const link1 = await request(app)
      .post(`/api/operators/${opProfile1.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: op1.user.id, identityConfirmed: true });
    expect(link1.status).toBe(200);
    const link2 = await request(app)
      .post(`/api/operators/${opProfile2.id}/link-user`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ userId: op2.user.id, identityConfirmed: true });
    expect(link2.status).toBe(200);

    const { rows: svcRows } = await db.query(`SELECT id FROM rental_services WHERE code = 'TRACTOR_ROTAVATOR'`);
    const bRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        farmerId: farmerRes.body.farmer.id,
        serviceId: String(svcRows[0].id),
        source: 'DESK',
      });
    expect(bRes.status).toBe(201);
    booking1 = bRes.body.booking;

    const slot = relSlot(30, 120);
    const schedRes = await request(app)
      .post(`/api/bookings/${booking1.id}/schedule`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        ...slot,
        equipmentIds: [String(tractor1.id), String(rotavator1.id)],
        operatorId: String(opProfile1.id),
      });
    expect(schedRes.status).toBe(200);

    const startRes = await request(app)
      .post('/api/jobs/start')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ bookingId: booking1.id, startMeter: String(tractor1.current_hours) });
    expect(startRes.status).toBe(201);
    job1 = startRes.body.job;
  });

  afterAll(async () => {
    await db?.end();
  });

  it('starts with NO fictional depot tanks (D1) and marks ONLY motorized machines as fuel-consuming (D10)', async () => {
    const tankRes = await request(app).get('/api/fuel/tanks').set('Authorization', `Bearer ${owner.token}`);
    expect(tankRes.status).toBe(200);
    expect(tankRes.body.tanks).toEqual([]);

    expect(tractor1.consumes_fuel).toBe(true);
    expect(rotavator1.consumes_fuel).toBe(false);
    expect(sprayer1.consumes_fuel).toBe(false);

    // Non-fuel equipment is blocked from fuel recording
    const badEq = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        equipmentId: String(rotavator1.id),
        liters: '10',
        unitPrice: '94.00',
        paymentMethod: 'CASH',
      });
    expect(badEq.status).toBe(400);
    expect(badEq.body.error.code).toBe('FUEL_EQUIPMENT_INELIGIBLE');
  });

  it('manages normalized fuel suppliers (D6) and blocks duplicates', async () => {
    const createRes = await request(app)
      .post('/api/fuel/suppliers')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ name: 'Indore HP Highway Pump', phone: '9826012345', address: 'AB Road' });
    expect(createRes.status).toBe(201);
    supplier = createRes.body.supplier;

    const dup = await request(app)
      .post('/api/fuel/suppliers')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'indore hp highway pump' });
    expect(dup.status).toBe(409);

    // Operator gets minimal supplier list (no phone/address/purchaseCount)
    const opList = await request(app).get('/api/fuel/suppliers').set('Authorization', `Bearer ${op1.token}`);
    expect(opList.status).toBe(200);
    expect(opList.body.suppliers[0]).toEqual({ id: supplier.id, name: supplier.name, isActive: true });
    expect(opList.body.suppliers[0].phone).toBeUndefined();
  });

  it('supports optional depot creation (D2), opening stock (D5), and rejects non-Owner adjustments', async () => {
    const mgrTank = await request(app)
      .post('/api/fuel/tanks')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ tankCode: 'DT-01', name: 'Main Yard Tank', capacityLiters: '1000', lowStockThresholdLiters: '150' });
    expect(mgrTank.status).toBe(403);

    const tRes = await request(app)
      .post('/api/fuel/tanks')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ tankCode: 'DT-01', name: 'Main Yard Tank', capacityLiters: '1000', lowStockThresholdLiters: '150' });
    expect(tRes.status).toBe(201);
    tank = tRes.body.tank;
    expect(tank.isLowStock).toBe(true);

    // Manager blocked from stock adjustments
    const mgrAdj = await request(app)
      .post(`/api/fuel/tanks/${tank.id}/adjustments`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ movementType: 'OPENING_STOCK_IN', liters: '100', unitCost: '90', reason: 'Initial dipstick count' });
    expect(mgrAdj.status).toBe(403);

    // Opening stock without explicit unitCost rejected
    const noCost = await request(app)
      .post(`/api/fuel/tanks/${tank.id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ movementType: 'OPENING_STOCK_IN', liters: '100', reason: 'Initial dipstick count' });
    expect(noCost.status).toBe(400);

    // Opening stock 100 L @ ₹90 = ₹9,000
    const openRes = await request(app)
      .post(`/api/fuel/tanks/${tank.id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ movementType: 'OPENING_STOCK_IN', liters: '100', unitCost: '90', reason: 'Initial yard diesel tank reading' });
    expect(openRes.status).toBe(201);
    expect(openRes.body.tank.currentLiters).toBe('100.000');
    expect(openRes.body.tank.inventoryValue).toBe('9000.0000');
    expect(openRes.body.tank.avgUnitCost).toBe('90.0000');

    // Duplicate opening stock blocked
    const dupOpen = await request(app)
      .post(`/api/fuel/tanks/${tank.id}/adjustments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ movementType: 'OPENING_STOCK_IN', liters: '50', unitCost: '90', reason: 'Duplicate attempt' });
    expect(dupOpen.status).toBe(409);

    // Cannot deactivate tank holding stock
    const deact = await request(app)
      .patch(`/api/fuel/tanks/${tank.id}/deactivate`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Decommission test' });
    expect(deact.status).toBe(409);
    expect(deact.body.error.code).toBe('TANK_HAS_STOCK');
  });

  it('enforces exact WAC math and safe purchase reversal restrictions (never clamps negative valuation)', async () => {
    // Bulk buy 100 L @ ₹100 (CREDIT/UNPAID) -> 200 L, value ₹19,000, WAC ₹95.0000
    const pRes = await request(app)
      .post('/api/fuel/purchases')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({
        tankId: tank.id,
        supplierId: supplier.id,
        receiptRef: 'HP-INV-101',
        liters: '100',
        unitPrice: '100.00',
        paymentMethod: 'CREDIT',
      });
    expect(pRes.status).toBe(201);
    bulkPurchase100 = pRes.body.purchase;
    expect(bulkPurchase100.paymentStatus).toBe('UNPAID');
    expect(pRes.body.tank.currentLiters).toBe('200.000');
    expect(pRes.body.tank.inventoryValue).toBe('19000.0000');
    expect(pRes.body.tank.avgUnitCost).toBe('95.0000');

    // Unpaid credit purchase must NOT be counted as cash paid!
    const sumBefore = await request(app).get('/api/fuel/summary').set('Authorization', `Bearer ${owner.token}`);
    expect(sumBefore.status).toBe(200);
    expect(sumBefore.body.purchases.actualCashPaid).toBe('0.00');
    expect(sumBefore.body.purchases.unpaidSupplierLiabilities).toBe('10000.00');
    expect(sumBefore.body.reconciliation.isPurchaseCashBalanced).toBe(true);
    expect(sumBefore.body.reconciliation.isTankLedgerBalanced).toBe(true);

    // Issue 50 L to assigned tractor1 / job1 by OPERATOR -> value delta = -4750.0000 (50 * 95), tank = 150 L, ₹14,250
    const issueRes = await request(app)
      .post('/api/fuel/logs/depot-issue')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({
        tankId: tank.id,
        equipmentId: String(tractor1.id),
        jobId: job1.id,
        liters: '50',
      });
    expect(issueRes.status).toBe(201);
    issue50LogId = issueRes.body.log.id;
    // Financial cost fields MUST be stripped for OPERATOR
    expect(issueRes.body.log.unitCostSnapshot).toBeUndefined();
    expect(issueRes.body.log.totalCostSnapshot).toBeUndefined();

    // Reversing the ₹100 bulk purchase while a subsequent posted ISSUE_OUT exists MUST be blocked!
    const blockedRev = await request(app)
      .post(`/api/fuel/purchases/${bulkPurchase100.id}/reverse`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Wrong bill entered by mistake' });
    expect(blockedRev.status).toBe(409);
    expect(blockedRev.body.error.code).toBe('PURCHASE_REVERSAL_BLOCKED_BY_SUBSEQUENT_MOVEMENTS');

    // Reverse the 50 L issue -> tank returns to exact 200 L, ₹19,000.0000
    const revIssue = await request(app)
      .post(`/api/fuel/logs/${issue50LogId}/reverse`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ reason: 'Entered against wrong shift' });
    expect(revIssue.status).toBe(200);
    expect(revIssue.body.log.status).toBe('REVERSED');

    // Now reversing the ₹100 purchase is clean -> exact 100 L, ₹9,000.0000, WAC ₹90.0000
    const revPurch = await request(app)
      .post(`/api/fuel/purchases/${bulkPurchase100.id}/reverse`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Duplicate supplier invoice entry' });
    expect(revPurch.status).toBe(200);
    expect(revPurch.body.tank.currentLiters).toBe('100.000');
    expect(revPurch.body.tank.inventoryValue).toBe('9000.0000');
    expect(revPurch.body.tank.avgUnitCost).toBe('90.0000');
  });

  it('handles direct refueling, operator receipt/credit rules, and idempotency mismatch detection', async () => {
    // Operator missing receiptRef rejected
    const noRcpt = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({
        equipmentId: String(tractor1.id),
        jobId: job1.id,
        liters: '20',
        unitPrice: '94.50',
        paymentMethod: 'CASH',
      });
    expect(noRcpt.status).toBe(400);
    expect(noRcpt.body.error.code).toBe('RECEIPT_REF_REQUIRED');

    // Operator and Staff blocked from CREDIT direct purchase (D3)
    const opCredit = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({
        equipmentId: String(tractor1.id),
        jobId: job1.id,
        receiptRef: 'SLIP-77',
        liters: '20',
        unitPrice: '94.50',
        paymentMethod: 'CREDIT',
      });
    expect(opCredit.status).toBe(403);
    expect(opCredit.body.error.code).toBe('CREDIT_PURCHASE_REQUIRES_MANAGER');

    const staffCredit = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        equipmentId: String(tractor1.id),
        receiptRef: 'SLIP-78',
        liters: '20',
        unitPrice: '94.50',
        paymentMethod: 'CREDIT',
      });
    expect(staffCredit.status).toBe(403);

    // Valid idempotent direct fill by operator
    const idemKey = crypto.randomUUID();
    const payload = {
      equipmentId: String(tractor1.id),
      jobId: job1.id,
      supplierId: supplier.id,
      receiptRef: 'SLIP-1001',
      liters: '20',
      unitPrice: '94.50',
      paymentMethod: 'CASH',
      idempotencyKey: idemKey,
    };
    const d1 = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${op1.token}`).send(payload);
    expect(d1.status).toBe(201);
    expect(d1.body.log.sourceType).toBe('DIRECT_PURCHASE');

    // Exact replay returns 200 idempotentReplay
    const d2 = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${op1.token}`).send(payload);
    expect(d2.status).toBe(200);
    expect(d2.body.idempotentReplay).toBe(true);
    expect(d2.body.log.id).toBe(d1.body.log.id);

    // Reusing key with DIFFERENT payload returns 409 mismatch
    const d3 = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${op1.token}`)
      .send({ ...payload, liters: '25' });
    expect(d3.status).toBe(409);
    expect(d3.body.error.code).toBe('IDEMPOTENCY_KEY_REUSE_MISMATCH');

    // Cross-operator access blocked!
    const crossRead = await request(app)
      .get(`/api/fuel/logs/${d1.body.log.id}`)
      .set('Authorization', `Bearer ${op2.token}`);
    expect(crossRead.status).toBe(403);

    const crossCreate = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${op2.token}`)
      .send({
        equipmentId: String(tractor2.id),
        receiptRef: 'UNAUTH-9',
        liters: '10',
        unitPrice: '94.00',
        paymentMethod: 'CASH',
      });
    expect(crossCreate.status).toBe(403);
    expect(crossCreate.body.error.code).toBe('EQUIPMENT_NOT_ASSIGNED_TO_OPERATOR');

    // Mismatched equipment for job1 leaves zero orphan rows (transaction rollback)
    const beforeCnt = await db.query('SELECT COUNT(*)::int AS c FROM fuel_purchases');
    const badRel = await request(app)
      .post('/api/fuel/logs/direct')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        equipmentId: String(tractor2.id),
        jobId: job1.id,
        liters: '10',
        unitPrice: '94.00',
        paymentMethod: 'CASH',
      });
    expect(badRel.status).toBe(400);
    expect(badRel.body.error.code).toBe('EQUIPMENT_NOT_ASSIGNED_TO_JOB');
    const afterCnt = await db.query('SELECT COUNT(*)::int AS c FROM fuel_purchases');
    expect(afterCnt.rows[0].c).toBe(beforeCnt.rows[0].c);
  });

  it('tracks credit purchase settlement and reconciles all financial & inventory balances without double-counting', async () => {
    const creditRes = await request(app)
      .post('/api/fuel/purchases')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        tankId: tank.id,
        supplierId: supplier.id,
        receiptRef: 'HP-CR-202',
        liters: '300',
        unitPrice: '96.00',
        paymentMethod: 'CREDIT',
      });
    expect(creditRes.status).toBe(201);
    const creditId = creditRes.body.purchase.id;

    // Tank now has 400 L (100 @ 90 + 300 @ 96 = 37800.0000 -> WAC 94.5000)
    expect(creditRes.body.tank.currentLiters).toBe('400.000');
    expect(creditRes.body.tank.inventoryValue).toBe('37800.0000');

    // Mark credit purchase PAID via UPI
    const paidRes = await request(app)
      .post(`/api/fuel/purchases/${creditId}/mark-paid`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ settledMethod: 'UPI', settledRef: 'UTR998877' });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.purchase.paymentStatus).toBe('PAID');

    // Summary reconciles exact cash paid, zero unpaid, balanced ledger, and NO double counting
    const sum = await request(app).get('/api/fuel/summary').set('Authorization', `Bearer ${owner.token}`);
    expect(sum.status).toBe(200);
    expect(sum.body.purchases.bulkPurchasedValue).toBe('28800.00');
    expect(sum.body.purchases.directPurchasedValue).toBe('1890.00');
    expect(sum.body.purchases.actualCashPaid).toBe('30690.00');
    expect(sum.body.purchases.unpaidSupplierLiabilities).toBe('0.00');
    expect(sum.body.equipmentFuel.totalMachineFuelExpense).toBe('1890.00');
    expect(sum.body.reconciliation.isTankLedgerBalanced).toBe(true);
    expect(sum.body.reconciliation.isPurchaseCashBalanced).toBe(true);
  });

  it('prevents negative tank stock under concurrent depot issuance races', async () => {
    // Tank currently holds 400.000 L. Fire two parallel 300 L issuances -> exactly 1 succeeds, 1 gets 409!
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/fuel/logs/depot-issue')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ tankId: tank.id, equipmentId: String(tractor2.id), liters: '300' }),
      request(app)
        .post('/api/fuel/logs/depot-issue')
        .set('Authorization', `Bearer ${manager.token}`)
        .send({ tankId: tank.id, equipmentId: String(tractor3.id), liters: '300' }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const tAfter = await request(app).get('/api/fuel/tanks').set('Authorization', `Bearer ${owner.token}`);
    const dt1 = tAfter.body.tanks.find((t) => t.id === tank.id);
    expect(dt1.currentLiters).toBe('100.000');
  });

  it('computes reliable fill-to-fill consumption with intervening partial fills & validates meter chronology', async () => {
    const baseHours = Number(tractor3.current_hours);
    const t0 = new Date('2026-12-20T06:00:00Z').toISOString();
    const t1 = new Date('2026-12-21T06:00:00Z').toISOString();
    const t2 = new Date('2026-12-22T06:00:00Z').toISOString();
    const t3 = new Date('2026-12-23T06:00:00Z').toISOString();

    // Anchor full tank #1 at baseHours + 10
    const f1 = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${owner.token}`).send({
      equipmentId: String(tractor3.id),
      liters: '30',
      unitPrice: '90.00',
      paymentMethod: 'CASH',
      meterValue: (baseHours + 10).toFixed(2),
      isFullTank: true,
      fueledAt: t0,
    });
    expect(f1.status).toBe(201);

    // Intervening partial fill (no meter) 20 L
    const fp = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${owner.token}`).send({
      equipmentId: String(tractor3.id),
      liters: '20',
      unitPrice: '90.00',
      paymentMethod: 'CASH',
      isFullTank: false,
      fueledAt: t1,
    });
    expect(fp.status).toBe(201);

    // Anchor full tank #2 at baseHours + 20 (+10 hrs, consumed 20 + 40 = 60 L => 6.000 L/hr)
    const f2 = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${owner.token}`).send({
      equipmentId: String(tractor3.id),
      liters: '40',
      unitPrice: '90.00',
      paymentMethod: 'CASH',
      meterValue: (baseHours + 20).toFixed(2),
      isFullTank: true,
      fueledAt: t2,
    });
    expect(f2.status).toBe(201);

    // Trailing partial fill 15 L (MUST stay unmeasured, never fabricated!)
    const fTrail = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${owner.token}`).send({
      equipmentId: String(tractor3.id),
      liters: '15',
      unitPrice: '90.00',
      paymentMethod: 'CASH',
      isFullTank: false,
      fueledAt: t3,
    });
    expect(fTrail.status).toBe(201);

    // Meter regression rejected
    const badReg = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${owner.token}`).send({
      equipmentId: String(tractor3.id),
      liters: '5',
      unitPrice: '90.00',
      paymentMethod: 'CASH',
      meterValue: (baseHours + 15).toFixed(2),
      fueledAt: new Date('2026-12-24T06:00:00Z').toISOString(),
    });
    expect(badReg.status).toBe(409);
    expect(badReg.body.error.code).toBe('METER_READING_REGRESSION');

    // Backdated reading above later reading rejected
    const badChron = await request(app).post('/api/fuel/logs/direct').set('Authorization', `Bearer ${owner.token}`).send({
      equipmentId: String(tractor3.id),
      liters: '5',
      unitPrice: '90.00',
      paymentMethod: 'CASH',
      meterValue: (baseHours + 25).toFixed(2),
      fueledAt: new Date('2026-12-21T12:00:00Z').toISOString(),
    });
    expect(badChron.status).toBe(409);
    expect(badChron.body.error.code).toBe('METER_READING_CHRONOLOGY_CONFLICT');

    const rep = await request(app)
      .get(`/api/fuel/reports/consumption?equipmentId=${tractor3.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(rep.status).toBe(200);
    const row = rep.body.equipment[0];
    expect(row.measuredSegments).toBe(1);
    expect(row.measuredHours).toBe('10.00');
    expect(row.measuredLiters).toBe('60.000');
    expect(row.avgLitersPerHour).toBe('6.000');
    expect(row.avgCostPerHour).toBe('540.00');
    // Unmeasured = leading 30 L + trailing 15 L = 45 L (plus any depot issue if assigned to tractor3!)
    expect(Number(row.unmeasuredLiters)).toBeGreaterThanOrEqual(45);
  });

  it('enforces all 6 roles RBAC & immutable stock ledger trigger', async () => {
    for (const [roleToken, expected] of [
      [farmer.token, 403],
      [mechanic.token, 403],
      [op1.token, 403],
    ]) {
      const s = await request(app).get('/api/fuel/summary').set('Authorization', `Bearer ${roleToken}`);
      expect(s.status).toBe(expected);
      const r = await request(app).get('/api/fuel/reports/consumption').set('Authorization', `Bearer ${roleToken}`);
      expect(r.status).toBe(expected);
    }

    // Staff gets summary WITHOUT financial cost fields
    const staffSum = await request(app).get('/api/fuel/summary').set('Authorization', `Bearer ${staff.token}`);
    expect(staffSum.status).toBe(200);
    expect(staffSum.body.canSeeFinancial).toBe(false);
    expect(staffSum.body.purchases.actualCashPaid).toBeUndefined();
    expect(staffSum.body.equipmentFuel.totalMachineFuelExpense).toBeUndefined();

    // Direct SQL UPDATE/DELETE on immutable fuel_stock_movements fails with 55000
    await expect(
      db.query(`UPDATE fuel_stock_movements SET reason = 'tamper' WHERE id = (SELECT id FROM fuel_stock_movements LIMIT 1)`)
    ).rejects.toThrow();
    await expect(
      db.query(`DELETE FROM fuel_stock_movements WHERE id = (SELECT id FROM fuel_stock_movements LIMIT 1)`)
    ).rejects.toThrow();

    // DB constraint rejects direct_fill with tank_id set
    await expect(
      db.query(
        `INSERT INTO fuel_purchases (purchase_no, purchase_type, tank_id, liters, unit_price, total_cost, payment_method, payment_status, paid_at, recorded_by)
         VALUES ('FP-BAD-1', 'DIRECT_FILL', $1, 10, 90, 900, 'CASH', 'PAID', now(), $2)`,
        [tank.id, owner.user.id]
      )
    ).rejects.toThrow();
  });

  it('separates date-wise cash outflow (paid_at) from purchase date (purchased_at), flags PAID reversal refund checks, and prevents job/fuel deadlocks', async () => {
    // 1. Cross-date credit purchase: bought Dec 10, paid Dec 15
    const cross = await request(app)
      .post('/api/fuel/purchases')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        tankId: tank.id,
        supplierId: supplier.id,
        liters: '50',
        unitPrice: '92.00',
        paymentMethod: 'CREDIT',
        purchasedAt: '2026-12-10T06:00:00+05:30',
      });
    expect(cross.status).toBe(201);
    const crossId = cross.body.purchase.id;

    const settle = await request(app)
      .post(`/api/fuel/purchases/${crossId}/mark-paid`)
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ settledMethod: 'CASH', paidAt: '2026-12-15T10:00:00+05:30' });
    expect(settle.status).toBe(200);

    const day10 = await request(app)
      .get('/api/fuel/summary?from=2026-12-10&to=2026-12-10')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(day10.status).toBe(200);
    expect(day10.body.purchases.totalPurchasedValue).toBe('4600.00');
    expect(day10.body.purchases.paidPurchaseValue).toBe('4600.00');
    expect(day10.body.purchases.actualCashPaid).toBe('0.00');
    expect(day10.body.reconciliation.isPurchaseCashBalanced).toBe(true);

    const day15 = await request(app)
      .get('/api/fuel/summary?from=2026-12-15&to=2026-12-15')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(day15.status).toBe(200);
    expect(day15.body.purchases.totalPurchasedValue).toBe('0.00');
    expect(day15.body.purchases.actualCashPaid).toBe('4600.00');
    expect(day15.body.purchases.cashPaid).toBe('4600.00');

    // 2. Reversing a PAID bulk purchase MUST be BLOCKED so historical cash outflow never disappears!
    const revPaid = await request(app)
      .post(`/api/fuel/purchases/${crossId}/reverse`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ reason: 'Erroneous paid bulk entry test' });
    expect(revPaid.status).toBe(409);
    expect(revPaid.body.error.code).toBe('PAID_PURCHASE_REVERSAL_BLOCKED');

    // Verify historical Dec 15 cash outflow stayed intact
    const day15After = await request(app)
      .get('/api/fuel/summary?from=2026-12-15&to=2026-12-15')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(day15After.status).toBe(200);
    expect(day15After.body.purchases.actualCashPaid).toBe('4600.00');

    // 3. Concurrent completeJob vs createDepotIssue on SAME job1 & tractor1 -> zero 40P01 deadlock!
    const [fuelRace, completeRace] = await Promise.all([
      request(app)
        .post('/api/fuel/logs/depot-issue')
        .set('Authorization', `Bearer ${op1.token}`)
        .send({ tankId: tank.id, equipmentId: String(tractor1.id), jobId: job1.id, liters: '10' }),
      request(app)
        .post(`/api/jobs/${job1.id}/complete`)
        .set('Authorization', `Bearer ${op1.token}`)
        .send({ endMeter: (Number(tractor1.current_hours) + 2).toFixed(2), downtimeHours: '0', dieselLiters: '0' }),
    ]);
    expect(fuelRace.status).not.toBe(500);
    expect(completeRace.status).not.toBe(500);
    expect([200, 201]).toContain(completeRace.status);
    expect([201, 400, 403, 409]).toContain(fuelRace.status);
  });
});
