import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import dotenv from 'dotenv';
import { parseEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedRbac } from '../src/db/seed.js';
import { seedFleetOperators } from '../src/db/seedFleetOperators.js';
import { seedDemoPersonas, DEMO_PERSONAS } from '../src/db/seedDemoPersonas.js';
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
const DEMO_PW = 'EvaluatorDemo!2026';

describe('Demo Login & Evaluator Personas (dharti_agri_test)', () => {
  let db;
  let disabledApp;
  let enabledApp;
  let cookieName;

  beforeAll(async () => {
    const baseEnv = {
      NODE_ENV: 'test',
      PORT: '4000',
      LOG_LEVEL: 'silent',
      DATABASE_URL: TEST_DB_URL,
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_ACCESS_SECRET: 'demo-test-jwt-secret-minimum-32-characters!!',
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
    };
    const disabledEnv = parseEnv({ ...baseEnv, DEMO_LOGIN_ENABLED: 'false' });
    const enabledEnv = parseEnv({
      ...baseEnv,
      DEMO_LOGIN_ENABLED: 'true',
      DEMO_LOGIN_PASSWORD: DEMO_PW,
    });
    cookieName = enabledEnv.REFRESH_COOKIE_NAME;

    db = createPool(enabledEnv);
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

    // Run seed twice to prove strict idempotency
    const s1 = await seedDemoPersonas(db, { password: DEMO_PW, bcryptRounds: 10, env: { NODE_ENV: 'test' } });
    const s2 = await seedDemoPersonas(db, { password: DEMO_PW, bcryptRounds: 10, env: { NODE_ENV: 'test' } });
    expect(s1.operatorProfileId).toBe(s2.operatorProfileId);
    expect(s1.farmerProfileId).toBe(s2.farmerProfileId);

    disabledApp = createApp({ db, env: disabledEnv, logger: createLogger('silent') });
    enabledApp = createApp({ db, env: enabledEnv, logger: createLogger('silent') });
  });

  afterAll(async () => {
    await db?.end();
  });

  it('disables demo login by default and blocks enabling in production without explicit override', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: TEST_DB_URL,
        JWT_ACCESS_SECRET: 'demo-test-jwt-secret-minimum-32-characters!!',
        COOKIE_SECURE: 'true',
        DEMO_LOGIN_ENABLED: 'true',
      })
    ).toThrow(/ALLOW_PUBLIC_DEMO_MODE/);
  });

  it('returns disabled when DEMO_LOGIN_ENABLED=false and rejects POST /api/auth/demo-login with 403', async () => {
    const listRes = await request(disabledApp).get('/api/auth/demo-accounts');
    expect(listRes.status).toBe(200);
    expect(listRes.body).toEqual({ enabled: false, personas: [] });

    const loginRes = await request(disabledApp).post('/api/auth/demo-login').send({ roleCode: 'OWNER' });
    expect(loginRes.status).toBe(403);
    expect(loginRes.body.error.code).toBe('DEMO_LOGIN_DISABLED');
  });

  it('exposes only non-secret persona metadata (zero phones/passwords/hashes)', async () => {
    const res = await request(enabledApp).get('/api/auth/demo-accounts');
    expect(res.status).toBe(200);
    expect(res.body.enabled).toBe(true);
    expect(res.body.personas).toHaveLength(6);
    const json = JSON.stringify(res.body);
    expect(json).not.toContain('+91');
    expect(json).not.toContain(DEMO_PW);
    expect(json).not.toContain('password');
  });

  it('authenticates all 6 demo roles via real JWT/refresh/RBAC, verifies linked profiles, and revokes on logout', async () => {
    const tokens = {};
    for (const p of DEMO_PERSONAS) {
      const loginRes = await request(enabledApp).post('/api/auth/demo-login').send({ roleCode: p.roleCode });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.demoMode).toBe(true);
      expect(loginRes.body.accessToken).toBeTruthy();
      expect(loginRes.body.user.roles).toContain(p.roleCode);
      const setCookie = loginRes.headers['set-cookie'] || [];
      expect(setCookie.some((c) => c.startsWith(`${cookieName}=`) && c.includes('HttpOnly'))).toBe(true);
      tokens[p.roleCode] = { token: loginRes.body.accessToken, cookie: setCookie.find((c) => c.startsWith(`${cookieName}=`)).split(';')[0] };
    }

    // Verify linked profiles & sample data
    const opMe = await request(enabledApp).get('/api/operators/me').set('Authorization', `Bearer ${tokens.OPERATOR.token}`);
    expect(opMe.status).toBe(200);
    expect(opMe.body.operator.fullName).toBe('Demo Operator');

    const mechTickets = await request(enabledApp).get('/api/maintenance/tickets').set('Authorization', `Bearer ${tokens.MECHANIC.token}`);
    expect(mechTickets.status).toBe(200);
    expect(mechTickets.body.tickets.length).toBeGreaterThanOrEqual(1);

    const farmerMe = await request(enabledApp).get('/api/farmers/me').set('Authorization', `Bearer ${tokens.FARMER.token}`);
    expect(farmerMe.status).toBe(200);
    expect(farmerMe.body.linked).toBe(true);
    expect(farmerMe.body.farmer.fullName).toBe('Demo Farmer');

    const farmerFields = await request(enabledApp).get('/api/farmers/me/fields').set('Authorization', `Bearer ${tokens.FARMER.token}`);
    expect(farmerFields.status).toBe(200);
    expect(farmerFields.body.linked).toBe(true);
    expect(farmerFields.body.fields.length).toBeGreaterThanOrEqual(1);

    // Verify RBAC is strictly enforced for demo roles too!
    expect((await request(enabledApp).get('/api/reports/overview').set('Authorization', `Bearer ${tokens.OWNER.token}`)).status).toBe(200);
    expect((await request(enabledApp).get('/api/reports/overview').set('Authorization', `Bearer ${tokens.MANAGER.token}`)).status).toBe(200);
    expect((await request(enabledApp).get('/api/reports/overview').set('Authorization', `Bearer ${tokens.OPERATOR.token}`)).status).toBe(403);
    expect((await request(enabledApp).get('/api/reports/overview').set('Authorization', `Bearer ${tokens.MECHANIC.token}`)).status).toBe(403);
    expect((await request(enabledApp).get('/api/reports/overview').set('Authorization', `Bearer ${tokens.FARMER.token}`)).status).toBe(403);

    // Logout revokes session immediately
    const lo = await request(enabledApp).post('/api/auth/logout').set('Cookie', tokens.OWNER.cookie);
    expect(lo.status).toBe(200);
    const afterLo = await request(enabledApp).get('/api/auth/me').set('Authorization', `Bearer ${tokens.OWNER.token}`);
    expect(afterLo.status).toBe(401);
  });
});
