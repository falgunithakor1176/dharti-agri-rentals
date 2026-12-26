import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool, closePool, withTransaction } from './pool.js';
import { getEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { hashPassword } from '../utils/password.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CREDS_DOC_PATH = path.resolve(__dirname, '../../../DEMO_CREDENTIALS.local.md');

// Deterministic realistic fictional names & Indore-area villages (zero real personal data).
const FIRST_NAMES = [
  'Ramesh', 'Mohan', 'Sunita', 'Govind', 'Kamlesh',
  'Mahesh', 'Kiran', 'Babulal', 'Savita', 'Hemant',
  'Lakshmi', 'Shankar', 'Devendra', 'Rekha', 'Narendra',
  'Omprakash', 'Seema', 'Jagdish', 'Pankaj', 'Kavita',
];
const LAST_NAMES = [
  'Patel', 'Choudhary', 'Bai', 'Patidar', 'Sharma',
  'Verma', 'Yadav', 'Solanki', 'Malviya', 'Gurjar',
];
const VILLAGES = [
  'Sanwer', 'Depalpur', 'Hatod', 'Mangliya', 'Piplya',
  'Betma', 'Gautampura', 'Kampel', 'Khudel', 'Tillor',
];

function buildFarmerDemoAccounts(count = 100) {
  // Keep the first 5 farmers identical to the initial demo seed so re-runs stay idempotent.
  const fixedFirstFive = [
    { fullName: 'Ramesh Patel', phone: '+919200000001', role: 'FARMER', lang: 'hi', villageName: 'Sanwer' },
    { fullName: 'Mohan Choudhary', phone: '+919200000002', role: 'FARMER', lang: 'hi', villageName: 'Depalpur' },
    { fullName: 'Sunita Bai', phone: '+919200000003', role: 'FARMER', lang: 'hi', villageName: 'Hatod' },
    { fullName: 'Govind Patidar', phone: '+919200000004', role: 'FARMER', lang: 'hi', villageName: 'Mangliya' },
    { fullName: 'Kamlesh Sharma', phone: '+919200000005', role: 'FARMER', lang: 'en', villageName: 'Piplya' },
  ];

  const farmers = [...fixedFirstFive];
  for (let i = 6; i <= count; i += 1) {
    const first = FIRST_NAMES[(i * 7) % FIRST_NAMES.length];
    const last = LAST_NAMES[(i * 3) % LAST_NAMES.length];
    const villageName = VILLAGES[i % VILLAGES.length];
    const suffix = String(i).padStart(3, '0');
    farmers.push({
      fullName: `${first} ${last}`,
      phone: `+919200000${suffix}`,
      role: 'FARMER',
      lang: i % 4 === 0 ? 'en' : 'hi',
      villageName,
    });
  }
  return farmers;
}

// Demonstration workforce counts (NOT permanent application limits).
// Existing Owner (+919876543210 from bootstrap:owner) is preserved untouched.
export const DEMO_INTERNAL_USERS = [
  // 1 Manager
  { fullName: 'Rajesh Sharma', phone: '+919100000001', role: 'MANAGER', lang: 'en' },
  // 2 Staff
  { fullName: 'Anita Verma', phone: '+919100000002', role: 'STAFF', lang: 'en' },
  { fullName: 'Suresh Tiwari', phone: '+919100000003', role: 'STAFF', lang: 'hi' },
  // 10 Operators
  { fullName: 'Vikram Singh', phone: '+919100000011', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Manoj Patidar', phone: '+919100000012', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Deepak Yadav', phone: '+919100000013', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Santosh Chauhan', phone: '+919100000014', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Rakesh Solanki', phone: '+919100000015', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Harish Malviya', phone: '+919100000016', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Kailash Rathore', phone: '+919100000017', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Prakash Gurjar', phone: '+919100000018', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Dinesh Verma', phone: '+919100000019', role: 'OPERATOR', lang: 'hi' },
  { fullName: 'Ashok Prajapati', phone: '+919100000020', role: 'OPERATOR', lang: 'hi' },
  // 1 Mechanic
  { fullName: 'Imran Khan', phone: '+919100000031', role: 'MECHANIC', lang: 'hi' },
];

export const DEMO_FARMER_USERS = buildFarmerDemoAccounts(100);
export const DEMO_USERS = [...DEMO_INTERNAL_USERS, ...DEMO_FARMER_USERS];

export async function seedDemoUsers(pool, { bcryptRounds = 12, commonPassword = null } = {}) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seed script is strictly forbidden in production.');
  }

  // Verify database name clearly indicates development or test before modifying anything
  const { rows: dbRows } = await pool.query('SELECT current_database() AS name');
  const dbName = dbRows[0]?.name || '';
  if (!/(dev|test)/i.test(dbName)) {
    throw new Error(
      `Refusing to run demo seed against non-dev/test database: "${dbName}".`
    );
  }

  const demoPassword = commonPassword || process.env.DEMO_USER_PASSWORD;
  if (!demoPassword || demoPassword.length < 10) {
    throw new Error(
      'DEMO_USER_PASSWORD must be configured (min 10 characters) in environment before running seed:demo.'
    );
  }

  const passwordHash = await hashPassword(demoPassword, bcryptRounds);

  const summary = await withTransaction(async (client) => {
    const { rows: roleRows } = await client.query('SELECT id, code FROM roles');
    const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));

    let created = 0;
    let skipped = 0;
    const newlyCreatedPhones = [];

    for (const demo of DEMO_USERS) {
      const roleId = roleMap.get(demo.role);
      if (!roleId) {
        throw new Error(`Role missing: ${demo.role}. Run \`npm run seed\` first.`);
      }

      const { rows: existing } = await client.query(
        'SELECT id FROM users WHERE phone = $1',
        [demo.phone]
      );
      if (existing.length > 0) {
        skipped += 1;
        continue;
      }

      const { rows: inserted } = await client.query(
        `INSERT INTO users
           (full_name, phone, password_hash, preferred_language,
            is_active, must_change_password, verification_status, village_name, password_changed_at)
         VALUES ($1, $2, $3, $4, true, false, 'ACTIVE', $5, now())
         RETURNING id`,
        [demo.fullName, demo.phone, passwordHash, demo.lang, demo.villageName || null]
      );

      await client.query(
        `INSERT INTO user_roles (user_id, role_id, assigned_by)
         VALUES ($1, $2, NULL)
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [inserted[0].id, roleId]
      );

      await client.query(
        `INSERT INTO auth_audit_logs (event_type, actor_user_id, target_user_id, metadata)
         VALUES ('DEMO_USER_SEEDED', NULL, $1, $2::jsonb)`,
        [inserted[0].id, JSON.stringify({ role: demo.role, source: 'seed:demo' })]
      );

      created += 1;
      newlyCreatedPhones.push(demo.phone);
    }

    return { created, skipped, newlyCreatedPhones, database: dbName };
  }, pool);

  // Preserve any existing credentials doc note if previously seeded accounts used an earlier password
  if (summary.created > 0) {
    let previousPasswordNote = null;
    try {
      const prev = await fs.readFile(CREDS_DOC_PATH, 'utf8');
      const match = prev.match(/## Common Demo Password[\s\S]*?`([^`]+)`/);
      if (match && match[1] && match[1] !== demoPassword) {
        previousPasswordNote = match[1];
      }
    } catch {
      // No prior file
    }

    const ownerPhone = process.env.BOOTSTRAP_OWNER_PHONE || '+919876543210';
    const newlyCreatedSet = new Set(summary.newlyCreatedPhones);
    const lines = [
      '# Dharti Agri Rentals — Local Demo Credentials (DO NOT COMMIT)',
      '',
      '> Excluded from Git via `.gitignore`. Fictional development-only demo accounts — do NOT send real notifications to these numbers.',
      '> Demonstration quantities (1 Owner, 1 Manager, 2 Staff, 10 Operators, 1 Mechanic, 100 Farmers) are NOT permanent workforce limits.',
      '',
      '## Owner (Bootstrapped — Preserved Untouched)',
      `- Phone: \`${ownerPhone}\``,
      '- Password: See `BOOTSTRAP_OWNER_PASSWORD` in `backend/.env`.',
      '',
      '## Common Demo Password (Newly Seeded Accounts — via `DEMO_USER_PASSWORD`)',
      `\`${demoPassword}\``,
      '',
      ...(previousPasswordNote
        ? [
            '## Previously Seeded Accounts (Preserved Untouched)',
            `- The first 19 demo accounts seeded before expanding to 100 farmers retain their original password: \`${previousPasswordNote}\``,
            '',
          ]
        : []),
      '## Internal Users (14 seeded + 1 Owner)',
      '| Role | Name | Phone | Language | Password Batch |',
      '|---|---|---|---|---|',
      ...DEMO_INTERNAL_USERS.map(
        (u) =>
          `| ${u.role} | ${u.fullName} | \`${u.phone}\` | ${u.lang} | ${
            newlyCreatedSet.has(u.phone) ? 'DEMO_USER_PASSWORD' : 'Preserved original'
          } |`
      ),
      '',
      `## Farmer Accounts (${DEMO_FARMER_USERS.length} total)`,
      '| # | Name | Phone | Village | Language | Password Batch |',
      '|---|---|---|---|---|---|',
      ...DEMO_FARMER_USERS.map(
        (u, idx) =>
          `| ${idx + 1} | ${u.fullName} | \`${u.phone}\` | ${u.villageName} | ${u.lang} | ${
            newlyCreatedSet.has(u.phone) ? 'DEMO_USER_PASSWORD' : 'Preserved original'
          } |`
      ),
      '',
    ];
    await fs.writeFile(CREDS_DOC_PATH, lines.join('\n'), 'utf8');
  }

  return {
    database: summary.database,
    created: summary.created,
    skipped: summary.skipped,
    totalDefined: DEMO_USERS.length,
    credentialsFile: summary.created > 0 ? 'DEMO_CREDENTIALS.local.md' : 'unchanged (already seeded)',
  };
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const env = getEnv();
    const result = await seedDemoUsers(getPool(), { bcryptRounds: env.BCRYPT_ROUNDS });
    logger.info(result, 'Demo user seed complete');
  } catch (err) {
    logger.error({ err }, 'Demo user seed failed');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
