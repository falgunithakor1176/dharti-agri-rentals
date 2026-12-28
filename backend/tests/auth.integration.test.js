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
import { signAccessToken } from '../src/utils/tokens.js';

dotenv.config({ quiet: true });

function deriveTestDatabaseUrl(devUrl) {
  if (!devUrl) return null;
  const url = new URL(devUrl);
  url.pathname = '/dharti_agri_test';
  return url.toString();
}

const TEST_DB_URL = process.env.TEST_DATABASE_URL || deriveTestDatabaseUrl(process.env.DATABASE_URL);
const OWNER_PHONE = '+919900000001';
const OWNER_PASSWORD = 'OwnerTestPassword!99';

function extractRefreshCookie(res, cookieName) {
  const cookies = res.headers['set-cookie'] || [];
  const raw = cookies.find((c) => c.startsWith(`${cookieName}=`));
  if (!raw) return null;
  return raw.split(';')[0];
}

describe('Auth & RBAC integration (PostgreSQL dharti_agri_test)', () => {
  let db;
  let env;
  let app;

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
      AUTH_MAX_FAILED_ATTEMPTS: '3',
      AUTH_LOCKOUT_MINUTES: '15',
      AUTH_RATE_LIMIT_WINDOW_MS: '60000',
      AUTH_RATE_LIMIT_MAX: '500',
    });

    db = createPool(env);

    // Clean test DB strictly inside dharti_agri_test only
    const { rows: dbNameRows } = await db.query('SELECT current_database() AS name');
    if (dbNameRows[0].name !== 'dharti_agri_test') {
      throw new Error(`Refusing to reset non-test database: ${dbNameRows[0].name}`);
    }

    await db.query(`
      DROP TABLE IF EXISTS razorpay_test_orders, notifications, farmer_follow_ups, subsidy_claims, refund_requests, invoice_credit_notes, operator_wage_entries, tool_rentals, maintenance_parts_used, spare_part_movements, maintenance_tickets, spare_parts, fuel_stock_movements, fuel_logs, fuel_purchases, fuel_tanks, fuel_suppliers, payments, invoice_lines, invoices, hour_meter_readings, jobs, operator_assignments, equipment_assignments, schedule_slots, booking_status_history, bookings, booking_groups, operator_unavailability, operator_wage_rates, operator_skills, operators, rental_rates, service_requirements, rental_services, equipment, equipment_categories, master_data_audit_logs, fields, farmers, villages, auth_audit_logs, auth_sessions, role_permissions, permissions, user_roles, roles, users, schema_migrations CASCADE;
      DROP FUNCTION IF EXISTS set_updated_at(), prevent_row_modification() CASCADE;
    `);

    const m1 = await runMigrations(db);
    expect(m1.applied).toEqual([
      '001_auth_rbac.sql',
      '002_auth_policy_updates.sql',
      '003_user_search_indexes.sql',
      '004_villages_farmers_fields.sql',
      '005_fleet_services_rates_operators.sql',
      '006_bookings_scheduling_jobs_billing.sql',
      '007_job_execution_workflow.sql',
      '008_farmer_confirm_auto_invoice_rbac_cancel.sql',
      '009_diesel_fuel_management.sql',
      '010_maintenance_management.sql',
      '011_tool_rental_management.sql',
      '012_operator_wages_management.sql',
      '013_billing_refunds_credit_notes.sql',
      '014_subsidy_followups.sql',
      '015_notifications.sql',
      '016_razorpay_test.sql',
    ]);

    const m2 = await runMigrations(db);
    expect(m2.applied).toEqual([]);
    expect(m2.skipped).toEqual([
      '001_auth_rbac.sql',
      '002_auth_policy_updates.sql',
      '003_user_search_indexes.sql',
      '004_villages_farmers_fields.sql',
      '005_fleet_services_rates_operators.sql',
      '006_bookings_scheduling_jobs_billing.sql',
      '007_job_execution_workflow.sql',
      '008_farmer_confirm_auto_invoice_rbac_cancel.sql',
      '009_diesel_fuel_management.sql',
      '010_maintenance_management.sql',
      '011_tool_rental_management.sql',
      '012_operator_wages_management.sql',
      '013_billing_refunds_credit_notes.sql',
      '014_subsidy_followups.sql',
      '015_notifications.sql',
      '016_razorpay_test.sql',
    ]);

    const s1 = await seedRbac(db);
    const s2 = await seedRbac(db);
    expect(s1.roles).toBe(6);
    expect(s2.roles).toBe(6);

    const b1 = await bootstrapOwner(
      db,
      {
        BOOTSTRAP_OWNER_NAME: 'Test Owner',
        BOOTSTRAP_OWNER_PHONE: OWNER_PHONE,
        BOOTSTRAP_OWNER_EMAIL: 'owner@test.local',
        BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD,
      },
      env.BCRYPT_ROUNDS
    );
    expect(b1.created).toBe(true);

    const b2 = await bootstrapOwner(
      db,
      {
        BOOTSTRAP_OWNER_NAME: 'Duplicate Owner',
        BOOTSTRAP_OWNER_PHONE: '+919900000002',
        BOOTSTRAP_OWNER_EMAIL: '',
        BOOTSTRAP_OWNER_PASSWORD: OWNER_PASSWORD,
      },
      env.BCRYPT_ROUNDS
    );
    expect(b2.created).toBe(false);

    app = createApp({
      db,
      env,
      logger: createLogger('silent'),
      rateLimitOptions: { windowMs: 60000, max: 500 },
    });
  });

  afterAll(async () => {
    if (db) {
      await db.end();
    }
  });

  it('logs in owner with normalized phone and rejects invalid credentials', async () => {
    const bad = await request(app)
      .post('/api/auth/login')
      .send({ phone: '99000 00001', password: 'WrongPassword!' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');

    const ok = await request(app)
      .post('/api/auth/login')
      .send({ phone: '99000 00001', password: OWNER_PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect(ok.body.user.roles).toContain('OWNER');
    expect(extractRefreshCookie(ok, env.REFRESH_COOKIE_NAME)).toBeTruthy();

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${ok.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.user.phone).toBe(OWNER_PHONE);
  });

  it('rejects missing and expired access tokens', async () => {
    const missing = await request(app).get('/api/auth/me');
    expect(missing.status).toBe(401);

    const expiredJwt = signAccessToken(
      { userId: 1, sessionId: '00000000-0000-4000-8000-000000000000', tokenVersion: 1, roles: ['OWNER'] },
      { ...env, JWT_ACCESS_EXPIRES_IN: '-1s' }
    );
    const expired = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredJwt}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('protects the last active OWNER from deactivation and disables role-changing API', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    const token = login.body.accessToken;
    const ownerId = login.body.user.id;

    const deact = await request(app)
      .patch(`/api/users/${ownerId}/deactivate`)
      .set('Authorization', `Bearer ${token}`);
    expect(deact.status).toBe(409);
    expect(deact.body.error.code).toBe('LAST_OWNER_PROTECTED');

    // Role-changing API is disabled for this MVP (returns 404, not merely hidden in UI)
    const demote = await request(app)
      .put(`/api/users/${ownerId}/roles`)
      .set('Authorization', `Bearer ${token}`)
      .send({ roleCodes: ['MANAGER'] });
    expect(demote.status).toBe(404);
  });

  it('handles refresh rotation, concurrent refresh serialization, replay detection (committed), and logout', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    const cookie1 = extractRefreshCookie(login, env.REFRESH_COOKIE_NAME);

    // Block untrusted Origin (CSRF guard)
    const csrfBlocked = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookie1);
    expect(csrfBlocked.status).toBe(403);
    expect(csrfBlocked.body.error.code).toBe('CSRF_ORIGIN_BLOCKED');

    // Block cross-site Fetch Metadata even when Origin header is omitted
    const fetchSiteBlocked = await request(app)
      .post('/api/auth/refresh')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Cookie', cookie1);
    expect(fetchSiteBlocked.status).toBe(403);
    expect(fetchSiteBlocked.body.error.code).toBe('CSRF_ORIGIN_BLOCKED');

    // Normal rotation
    const r1 = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', cookie1);
    expect(r1.status).toBe(200);
    const cookie2 = extractRefreshCookie(r1, env.REFRESH_COOKIE_NAME);
    const token2 = r1.body.accessToken;
    expect(cookie2).not.toBe(cookie1);

    // Verify replay of rotated cookie1 revokes the ENTIRE family (committed!)
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookie1);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // Subsequent refresh using cookie2 MUST also fail because revocation committed
    const afterReplayRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookie2);
    expect(afterReplayRefresh.status).toBe(401);

    // Previously valid access token2 MUST fail immediately due to token_version bump & revoked session
    const afterReplayMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token2}`);
    expect(afterReplayMe.status).toBe(401);

    // Concurrent refresh with same cookie: strictly serialized; at most ONE succeeds
    const freshLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    const concCookie = extractRefreshCookie(freshLogin, env.REFRESH_COOKIE_NAME);
    const [c1, c2] = await Promise.all([
      request(app).post('/api/auth/refresh').set('Cookie', concCookie),
      request(app).post('/api/auth/refresh').set('Cookie', concCookie),
    ]);
    const statuses = [c1.status, c2.status].sort();
    expect(statuses).toEqual([200, 401]);

    // Logout revokes session immediately
    const logoutLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    const logoutCookie = extractRefreshCookie(logoutLogin, env.REFRESH_COOKIE_NAME);
    const logoutToken = logoutLogin.body.accessToken;

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', logoutCookie);
    expect(logoutRes.status).toBe(200);

    const postLogoutMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${logoutToken}`);
    expect(postLogoutMe.status).toBe(401);
  });

  it('enforces farmer self-registration (no role injection), immediate login, blocks promotion, and RBAC', async () => {
    const inject = await request(app).post('/api/auth/register').send({
      fullName: 'Bad Actor',
      phone: '9800000099',
      villageName: 'Indore',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
      roleCodes: ['OWNER'],
    });
    expect(inject.status).toBe(400);

    const reg = await request(app).post('/api/auth/register').send({
      fullName: 'Ramesh Patel',
      phone: '98000 00010',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.roles).toEqual(['FARMER']);
    expect(reg.body.user.verificationStatus).toBe('ACTIVE');
    expect(reg.body.user.verifiedAt).toBeNull();

    // Farmer can log in immediately after registration without mandatory pre-verification
    const farmerLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: '9800000010', password: 'FarmerPassword!1' });
    expect(farmerLogin.status).toBe(200);
    expect(farmerLogin.body.user.roles).toEqual(['FARMER']);

    // Farmer is still forbidden from admin /api/users routes
    const forbidden = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${farmerLogin.body.accessToken}`);
    expect(forbidden.status).toBe(403);

    // Role-changing API is disabled for farmer accounts too (404)
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    const promoteRes = await request(app)
      .put(`/api/users/${reg.body.user.id}/roles`)
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`)
      .send({ roleCodes: ['STAFF'] });
    expect(promoteRes.status).toBe(404);

    // Owner verifies farmer identity (for future private farm record linking)
    const verifyRes = await request(app)
      .patch(`/api/users/${reg.body.user.id}/verify`)
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.user.verifiedAt).toBeTruthy();

    // Server-side tab separation & counts check
    const farmersTab = await request(app)
      .get('/api/users?tab=farmers&search=Ramesh&page=1&limit=10')
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(farmersTab.status).toBe(200);
    expect(farmersTab.body.users).toHaveLength(1);
    expect(farmersTab.body.counts.farmers.total).toBe(1);
    expect(farmersTab.body.pagination.total).toBe(1);

    const internalTab = await request(app)
      .get('/api/users?tab=internal&page=1&limit=10')
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(internalTab.status).toBe(200);
    expect(internalTab.body.users.every((u) => !u.roles.includes('FARMER'))).toBe(true);
    expect(internalTab.body.counts.internal.byRole.OWNER).toBe(1);

    // Deactivate & reactivate farmer account; deactivated login returns generic 401 (no enumeration)
    const deact = await request(app)
      .patch(`/api/users/${reg.body.user.id}/deactivate`)
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(deact.status).toBe(200);
    expect(deact.body.user.isActive).toBe(false);

    const inactiveLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: '9800000010', password: 'FarmerPassword!1' });
    expect(inactiveLogin.status).toBe(401);
    expect(inactiveLogin.body.error.code).toBe('INVALID_CREDENTIALS');

    const react = await request(app)
      .patch(`/api/users/${reg.body.user.id}/reactivate`)
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(react.status).toBe(200);
    expect(react.body.user.isActive).toBe(true);

    // Escaped LIKE wildcard search "%" does not return all users
    const wildcardSearch = await request(app)
      .get('/api/users?tab=farmers&search=%25')
      .set('Authorization', `Bearer ${ownerLogin.body.accessToken}`);
    expect(wildcardSearch.status).toBe(200);
    expect(wildcardSearch.body.pagination.total).toBe(0);

    // Helmet security headers present and X-Powered-By disabled
    expect(wildcardSearch.headers['x-content-type-options']).toBe('nosniff');
    expect(wildcardSearch.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(wildcardSearch.headers['x-powered-by']).toBeUndefined();
  });

  it('provisions employees with one-time temp password, forces change, supports Owner reset, and lockout', async () => {
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    const ownerToken = ownerLogin.body.accessToken;

    // Backend rejects creating OWNER or FARMER accounts via employee creation endpoint
    const ownerInject = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Unauthorized Owner',
        phone: '9800000021',
        preferredLanguage: 'en',
        roleCodes: ['OWNER'],
      });
    expect(ownerInject.status).toBe(400);

    const farmerInject = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Wrong Endpoint Farmer',
        phone: '9800000022',
        preferredLanguage: 'en',
        roleCodes: ['FARMER'],
      });
    expect(farmerInject.status).toBe(400);

    // Owner creates Staff account (no password in payload)
    const created = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        fullName: 'Desk Staff',
        phone: '9800000020',
        preferredLanguage: 'hi',
        roleCodes: ['STAFF'],
      });
    expect(created.status).toBe(201);
    expect(created.body.temporaryPassword).toBeTruthy();
    expect(created.body.user.mustChangePassword).toBe(true);

    const staffId = created.body.user.id;
    const tempPwd1 = created.body.temporaryPassword;

    // Staff list never exposes temporary password
    const listRes = await request(app)
      .get('/api/users?tab=internal&search=Desk')
      .set('Authorization', `Bearer ${ownerToken}`);
    const staffRow = listRes.body.users.find((u) => u.id === staffId);
    expect(staffRow.temporaryPassword).toBeUndefined();
    expect(staffRow.passwordHash).toBeUndefined();
    expect(staffRow.password_hash).toBeUndefined();

    // Role-changing API disabled for internal employee accounts (404)
    const promoteOwner = await request(app)
      .put(`/api/users/${staffId}/roles`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ roleCodes: ['OWNER'] });
    expect(promoteOwner.status).toBe(404);

    // First login succeeds with mustChangePassword=true
    const firstLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: '9800000020', password: tempPwd1 });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.user.mustChangePassword).toBe(true);

    // Protected module route blocked until password changed
    const blocked = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${firstLogin.body.accessToken}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Change password succeeds & clears flag
    const changed = await request(app)
      .post('/api/auth/change-password')
      .set('Authorization', `Bearer ${firstLogin.body.accessToken}`)
      .send({
        currentPassword: tempPwd1,
        newPassword: 'StaffPermanent!99',
        confirmNewPassword: 'StaffPermanent!99',
      });
    expect(changed.status).toBe(200);
    expect(changed.body.user.mustChangePassword).toBe(false);

    // Staff still lacks users:read -> 403
    const staffDenied = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${changed.body.accessToken}`);
    expect(staffDenied.status).toBe(403);

    // Lockout after 3 failed attempts
    for (let i = 0; i < 3; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ phone: '9800000020', password: 'WrongPassword!' });
    }
    const locked = await request(app)
      .post('/api/auth/login')
      .send({ phone: '9800000020', password: 'StaffPermanent!99' });
    expect(locked.status).toBe(401);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');

    // Owner reset unlocks, revokes previous sessions, and issues new temp password
    const reset = await request(app)
      .post(`/api/users/${staffId}/reset-password`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(reset.status).toBe(200);
    expect(reset.body.temporaryPassword).toBeTruthy();
    expect(reset.body.temporaryPassword).not.toBe(tempPwd1);
    expect(reset.body.user.mustChangePassword).toBe(true);

    const oldTokenDead = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${changed.body.accessToken}`);
    expect(oldTokenDead.status).toBe(401);

    const postResetLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: '9800000020', password: reset.body.temporaryPassword });
    expect(postResetLogin.status).toBe(200);
    expect(postResetLogin.body.user.mustChangePassword).toBe(true);
  });

  it('reproduces full employee lifecycle across MANAGER, STAFF, OPERATOR, and MECHANIC (incl. reset invalidation)', async () => {
    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ phone: OWNER_PHONE, password: OWNER_PASSWORD });
    expect(ownerLogin.status).toBe(200);
    const ownerToken = ownerLogin.body.accessToken;

    const specs = [
      { role: 'MANAGER', phone: '8100000001', fullName: 'Manager Lifecycle' },
      { role: 'STAFF', phone: '8100000002', fullName: 'Staff Lifecycle' },
      { role: 'OPERATOR', phone: '8100000003', fullName: 'Operator Lifecycle' },
      { role: 'MECHANIC', phone: '8100000004', fullName: 'Mechanic Lifecycle' },
    ];

    for (const s of specs) {
      // 1. OWNER creates employee account
      const created = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          fullName: s.fullName,
          phone: s.phone,
          preferredLanguage: 'en',
          roleCodes: [s.role],
        });
      expect(created.status).toBe(201);
      expect(created.body.user.isActive).toBe(true);
      expect(created.body.user.verificationStatus).toBe('ACTIVE');
      expect(created.body.user.mustChangePassword).toBe(true);
      expect(created.body.user.roles).toEqual([s.role]);
      expect(created.body.user.phone).toBe(`+91${s.phone}`);
      const tempPwd1 = created.body.temporaryPassword;
      expect(tempPwd1).toHaveLength(14);

      // 2. First login with generated temp password (using raw 10-digit input)
      const firstLogin = await request(app)
        .post('/api/auth/login')
        .send({ phone: s.phone, password: tempPwd1 });
      expect(firstLogin.status).toBe(200);
      expect(firstLogin.body.user.mustChangePassword).toBe(true);
      expect(firstLogin.body.user.roles).toEqual([s.role]);

      // 3. Protected endpoint blocked until password is changed
      const blockedBeforeChange = await request(app)
        .get('/api/villages/lookup')
        .set('Authorization', `Bearer ${firstLogin.body.accessToken}`);
      expect(blockedBeforeChange.status).toBe(403);
      expect(blockedBeforeChange.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

      // 4. OWNER password reset invalidates Temp Password #1 immediately; Temp Password #2 works
      const resetRes = await request(app)
        .post(`/api/users/${created.body.user.id}/reset-password`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(resetRes.status).toBe(200);
      const tempPwd2 = resetRes.body.temporaryPassword;
      expect(tempPwd2).not.toBe(tempPwd1);

      const oldTempFails = await request(app)
        .post('/api/auth/login')
        .send({ phone: s.phone, password: tempPwd1 });
      expect(oldTempFails.status).toBe(401);
      expect(oldTempFails.body.error.code).toBe('INVALID_CREDENTIALS');

      const loginWithTemp2 = await request(app)
        .post('/api/auth/login')
        .send({ phone: `+91 ${s.phone}`, password: tempPwd2 });
      expect(loginWithTemp2.status).toBe(200);
      expect(loginWithTemp2.body.user.mustChangePassword).toBe(true);

      // 5. Mandatory password change
      const permPwd = `PermPass!${s.role}26`;
      const changed = await request(app)
        .post('/api/auth/change-password')
        .set('Authorization', `Bearer ${loginWithTemp2.body.accessToken}`)
        .send({
          currentPassword: tempPwd2,
          newPassword: permPwd,
          confirmNewPassword: permPwd,
        });
      expect(changed.status).toBe(200);
      expect(changed.body.user.mustChangePassword).toBe(false);

      // 6. Subsequent login with permanent password succeeds; tempPwd2 no longer works
      const temp2Dead = await request(app)
        .post('/api/auth/login')
        .send({ phone: s.phone, password: tempPwd2 });
      expect(temp2Dead.status).toBe(401);

      const permLogin = await request(app)
        .post('/api/auth/login')
        .send({ phone: s.phone, password: permPwd });
      expect(permLogin.status).toBe(200);
      expect(permLogin.body.user.mustChangePassword).toBe(false);
      expect(permLogin.body.user.roles).toEqual([s.role]);

      // 7. Role-based post-login access check
      const lookupAfter = await request(app)
        .get('/api/villages/lookup')
        .set('Authorization', `Bearer ${permLogin.body.accessToken}`);
      expect(lookupAfter.status).toBe(200);

      // Newly created OPERATOR account has no auto-created operators business row yet
      if (s.role === 'OPERATOR') {
        const myOp = await request(app)
          .get('/api/operators/me')
          .set('Authorization', `Bearer ${permLogin.body.accessToken}`);
        expect(myOp.status).toBe(200);
        expect(myOp.body.operator).toBeNull();
      }
    }
  }, 15_000);

  it('returns PHONE_ALREADY_REGISTERED on concurrent duplicate farmer registration', async () => {
    const payload = {
      fullName: 'Concurrent Farmer',
      phone: '9800000088',
      villageName: 'Sanwer',
      password: 'FarmerPassword!1',
      confirmPassword: 'FarmerPassword!1',
    };
    const [r1, r2] = await Promise.all([
      request(app).post('/api/auth/register').send(payload),
      request(app).post('/api/auth/register').send(payload),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const conflict = r1.status === 409 ? r1 : r2;
    expect(conflict.body.error.code).toBe('PHONE_ALREADY_REGISTERED');
  });

  it('enforces append-only auth_audit_logs with zero credentials', async () => {
    await expect(db.query(`DELETE FROM auth_audit_logs`)).rejects.toThrow(/append-only/);
    await expect(
      db.query(`UPDATE auth_audit_logs SET event_type = 'TAMPERED'`)
    ).rejects.toThrow(/append-only/);

    const { rows } = await db.query(`SELECT metadata FROM auth_audit_logs`);
    expect(rows.length).toBeGreaterThan(5);
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(OWNER_PASSWORD);
    expect(serialized).not.toContain('StaffPermanent!99');
  });
});
