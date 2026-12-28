import { fileURLToPath } from 'node:url';
import { getPool, closePool, withTransaction } from './pool.js';
import { logger } from '../config/logger.js';

export const ROLES = [
  {
    code: 'OWNER',
    name: 'Owner',
    description: 'Full business ownership, user/role management, config, capital finance, and analytics.',
  },
  {
    code: 'MANAGER',
    name: 'Manager',
    description: 'Daily scheduling, queue overrides, operator dispatch, maintenance planning, and refund approvals.',
  },
  {
    code: 'STAFF',
    name: 'Staff',
    description: 'Desk intake, farmer/field records, tool checkout/return, deposits, billing, and cash/UPI receipts.',
  },
  {
    code: 'OPERATOR',
    name: 'Operator',
    description: 'Field execution for assigned jobs, meter readings, diesel logs, breakdown reports, and own wages.',
  },
  {
    code: 'MECHANIC',
    name: 'Mechanic',
    description: 'Preventive service, breakdown repair tickets, meter updates, and spare part consumption.',
  },
  {
    code: 'FARMER',
    name: 'Farmer',
    description: 'Self-registered or staff-linked farmer account with scoped access to own bookings, bills, and dues.',
  },
];

export const PERMISSIONS = [
  // Auth & Users
  { code: 'users:read', module: 'users', description: 'View user accounts and roles' },
  { code: 'users:manage', module: 'users', description: 'Create, deactivate, and reset passwords for accounts' },
  { code: 'users:verify', module: 'users', description: 'Verify pending self-registered farmer accounts' },
  { code: 'roles:manage', module: 'users', description: 'Manage role assignments and system RBAC settings' },
  { code: 'config:manage', module: 'config', description: 'Manage bigha conversion, travel buffers, and penalties' },
  { code: 'audit:read', module: 'audit', description: 'View identity, RBAC, and operational audit logs' },

  // Villages & Farmers
  { code: 'villages:read', module: 'villages', description: 'View villages and configured conversion factors' },
  { code: 'villages:manage', module: 'villages', description: 'Create and update villages and conversion factors' },
  { code: 'farmers:read', module: 'farmers', description: 'View farmer profiles and fields' },
  { code: 'farmers:write', module: 'farmers', description: 'Create and update farmer profiles and fields' },

  // Fleet & Rates
  { code: 'equipment:read', module: 'equipment', description: 'View fleet units and tools' },
  { code: 'equipment:manage', module: 'equipment', description: 'Create and manage fleet units and tools' },
  { code: 'rates:read', module: 'rates', description: 'View standard and group rental rates' },
  { code: 'rates:manage', module: 'rates', description: 'Manage versioned rental rates and deposits' },

  // Operators
  { code: 'operators:read', module: 'operators', description: 'View operator profiles and availability' },
  { code: 'operators:manage', module: 'operators', description: 'Manage operator records, skills, and leave' },

  // Bookings & Scheduling
  { code: 'bookings:read', module: 'bookings', description: 'View bookings and queue' },
  { code: 'bookings:create', module: 'bookings', description: 'Create individual, missed-call, and group bookings' },
  { code: 'bookings:update', module: 'bookings', description: 'Update or cancel bookings' },
  { code: 'queue:override', module: 'bookings', description: 'Override FIFO queue order with mandatory reason' },
  { code: 'schedule:read', module: 'schedule', description: 'View machine and operator schedules' },
  { code: 'schedule:manage', module: 'schedule', description: 'Assign slots and reschedule for weather/breakdowns' },

  // Field Jobs & Fuel
  { code: 'jobs:read', module: 'jobs', description: 'View field jobs' },
  { code: 'jobs:execute', module: 'jobs', description: 'Log field execution, photos, and assisted farmer confirmation' },
  { code: 'jobs:adjust', module: 'jobs', description: 'Adjust disputed downtime or billable hours' },
  { code: 'meter_readings:create', module: 'jobs', description: 'Record equipment hour meter readings' },
  { code: 'fuel_logs:read', module: 'fuel', description: 'View diesel fill logs (scoped for operators)' },
  { code: 'fuel_logs:create', module: 'fuel', description: 'Record machine and job diesel fills' },
  { code: 'fuel_logs:reverse', module: 'fuel', description: 'Reverse erroneous diesel fill records with reason' },
  { code: 'fuel_tanks:read', module: 'fuel', description: 'View optional central depot fuel tanks and movements' },
  { code: 'fuel_tanks:manage', module: 'fuel', description: 'Create, configure, and deactivate central depot tanks' },
  { code: 'fuel_stock:adjust', module: 'fuel', description: 'Record opening stock, gains, shortages, spillage, and returns' },
  { code: 'fuel_suppliers:read', module: 'fuel', description: 'View diesel pump and supplier records' },
  { code: 'fuel_suppliers:manage', module: 'fuel', description: 'Create, update, and deactivate diesel suppliers' },
  { code: 'fuel_purchases:read', module: 'fuel', description: 'View bulk and direct diesel purchase records' },
  { code: 'fuel_purchases:create', module: 'fuel', description: 'Record bulk depot purchases and authorize credit purchases' },
  { code: 'fuel_purchases:manage', module: 'fuel', description: 'Mark unpaid credit diesel purchases as paid' },
  { code: 'fuel_purchases:reverse', module: 'fuel', description: 'Reverse erroneous bulk diesel purchases' },
  { code: 'follow_ups:manage', module: 'jobs', description: 'Create and track straw reaper follow-up prompts' },

  // Small Tools
  { code: 'tools:checkout', module: 'tools', description: 'Check out small tools against refundable deposit' },
  { code: 'tools:checkin', module: 'tools', description: 'Check in small tools and inspect condition' },
  { code: 'tools:override_fee', module: 'tools', description: 'Override late or damage fee calculations' },

  // Maintenance & Spares
  { code: 'maintenance:read', module: 'maintenance', description: 'View service schedules and repair tickets' },
  { code: 'breakdowns:report', module: 'maintenance', description: 'Raise equipment breakdown reports' },
  { code: 'maintenance:manage', module: 'maintenance', description: 'Log preventive services and close repairs' },
  { code: 'spare_parts:read', module: 'inventory', description: 'View spare parts stock levels' },
  { code: 'spare_parts:consume', module: 'inventory', description: 'Record spare parts consumed in repairs' },
  { code: 'spare_parts:restock', module: 'inventory', description: 'Adjust or restock spare parts inventory' },

  // Billing, Payments, Deposits
  { code: 'invoices:read', module: 'billing', description: 'View GST-free invoices and lines' },
  { code: 'invoices:create', module: 'billing', description: 'Create draft invoices' },
  { code: 'invoices:issue', module: 'billing', description: 'Issue finalized invoices' },
  { code: 'invoices:cancel', module: 'billing', description: 'Cancel invoices with documented reason' },
  { code: 'payments:read', module: 'payments', description: 'View payments and outstanding dues' },
  { code: 'payments:record', module: 'payments', description: 'Record cash and UPI payments' },
  { code: 'deposits:settle', module: 'payments', description: 'Apply or release refundable deposits' },
  { code: 'refunds:approve', module: 'payments', description: 'Approve refunds (separation of duties)' },

  // Wages & Capital Finance
  { code: 'wages:read', module: 'wages', description: 'View operator wage entries' },
  { code: 'wages:manage', module: 'wages', description: 'Manage operator wage rates and payouts' },
  { code: 'loans:read', module: 'finance', description: 'View tractor loan and EMI schedules' },
  { code: 'loans:manage', module: 'finance', description: 'Manage tractor loan and EMI records' },
  { code: 'subsidy:read', module: 'finance', description: 'View harvester subsidy claim status' },
  { code: 'subsidy:manage', module: 'finance', description: 'Manage harvester subsidy claims and receipts' },

  // Analytics & Export
  { code: 'analytics:read_ops', module: 'analytics', description: 'View operational utilization and queue metrics' },
  { code: 'analytics:read_financial', module: 'analytics', description: 'View profit, costs, and village dues analytics' },
  { code: 'reports:export', module: 'analytics', description: 'Export summary reports' },
];

export const ROLE_PERMISSION_CODES = {
  OWNER: PERMISSIONS.map((p) => p.code),
  MANAGER: [
    'users:read',
    'users:verify',
    'audit:read',
    'villages:read',
    'villages:manage',
    'farmers:read',
    'farmers:write',
    'equipment:read',
    'equipment:manage',
    'rates:read',
    'operators:read',
    'operators:manage',
    'bookings:read',
    'bookings:create',
    'bookings:update',
    'queue:override',
    'schedule:read',
    'schedule:manage',
    'jobs:read',
    'jobs:execute',
    'jobs:adjust',
    'meter_readings:create',
    'fuel_logs:read',
    'fuel_logs:create',
    'fuel_logs:reverse',
    'fuel_tanks:read',
    'fuel_suppliers:read',
    'fuel_suppliers:manage',
    'fuel_purchases:read',
    'fuel_purchases:create',
    'fuel_purchases:manage',
    'follow_ups:manage',
    'tools:checkout',
    'tools:checkin',
    'tools:override_fee',
    'maintenance:read',
    'breakdowns:report',
    'maintenance:manage',
    'spare_parts:read',
    'spare_parts:consume',
    'spare_parts:restock',
    'invoices:read',
    'invoices:create',
    'invoices:issue',
    'invoices:cancel',
    'payments:read',
    'payments:record',
    'deposits:settle',
    'wages:read',
    'analytics:read_ops',
    'reports:export',
  ],
  STAFF: [
    'users:verify',
    'villages:read',
    'farmers:read',
    'farmers:write',
    'equipment:read',
    'rates:read',
    'operators:read',
    'bookings:read',
    'bookings:create',
    'schedule:read',
    'jobs:read',
    'fuel_logs:read',
    'fuel_logs:create',
    'fuel_tanks:read',
    'fuel_suppliers:read',
    'fuel_purchases:read',
    'follow_ups:manage',
    'tools:checkout',
    'tools:checkin',
    'maintenance:read',
    'breakdowns:report',
    'spare_parts:read',
    'invoices:read',
    'invoices:create',
    'invoices:issue',
    'payments:read',
    'payments:record',
    'deposits:settle',
    'analytics:read_ops',
  ],
  OPERATOR: [
    'villages:read',
    'farmers:read',
    'equipment:read',
    'operators:read',
    'bookings:read',
    'schedule:read',
    'jobs:read',
    'jobs:execute',
    'meter_readings:create',
    'fuel_logs:read',
    'fuel_logs:create',
    'follow_ups:manage',
    'maintenance:read',
    'breakdowns:report',
    'wages:read',
  ],
  MECHANIC: [
    'equipment:read',
    'schedule:read',
    'jobs:read',
    'meter_readings:create',
    'maintenance:read',
    'breakdowns:report',
    'maintenance:manage',
    'spare_parts:read',
    'spare_parts:consume',
  ],
  FARMER: [
    'villages:read',
    'rates:read',
    'bookings:read',
    'bookings:create',
    'invoices:read',
    'payments:read',
  ],
};

export async function seedRbac(pool) {
  return withTransaction(async (client) => {
    for (const role of ROLES) {
      await client.query(
        `INSERT INTO roles (code, name, description, is_system)
         VALUES ($1, $2, $3, true)
         ON CONFLICT (code) DO UPDATE
           SET name = EXCLUDED.name,
               description = EXCLUDED.description`,
        [role.code, role.name, role.description]
      );
    }

    for (const perm of PERMISSIONS) {
      await client.query(
        `INSERT INTO permissions (code, module, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE
           SET module = EXCLUDED.module,
               description = EXCLUDED.description`,
        [perm.code, perm.module, perm.description]
      );
    }

    const { rows: roleRows } = await client.query('SELECT id, code FROM roles');
    const { rows: permRows } = await client.query('SELECT id, code FROM permissions');
    const roleMap = new Map(roleRows.map((r) => [r.code, r.id]));
    const permMap = new Map(permRows.map((p) => [p.code, p.id]));

    let mappingsCount = 0;
    for (const [roleCode, codes] of Object.entries(ROLE_PERMISSION_CODES)) {
      const roleId = roleMap.get(roleCode);
      if (!roleId) {
        throw new Error(`Role not found during seeding: ${roleCode}`);
      }
      for (const permCode of codes) {
        const permId = permMap.get(permCode);
        if (!permId) {
          throw new Error(`Permission not found during seeding: ${permCode}`);
        }
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           VALUES ($1, $2)
           ON CONFLICT (role_id, permission_id) DO NOTHING`,
          [roleId, permId]
        );
        mappingsCount += 1;
      }
    }

    // Repeatable policy revocation so re-running seedRbac keeps existing DBs aligned
    await client.query(`
      DELETE FROM role_permissions rp
       USING roles r, permissions p
       WHERE rp.role_id = r.id
         AND rp.permission_id = p.id
         AND (
           (r.code = 'MANAGER' AND p.code IN ('rates:manage', 'wages:manage', 'refunds:approve'))
           OR (r.code = 'STAFF' AND p.code IN ('bookings:update'))
         )
    `);

    return {
      roles: ROLES.length,
      permissions: PERMISSIONS.length,
      rolePermissionMappings: mappingsCount,
    };
  }, pool);
}

const isDirectRun = process.argv[1] === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    const result = await seedRbac(getPool());
    logger.info(result, 'RBAC seed complete');
  } catch (err) {
    logger.error({ err }, 'RBAC seed failed');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
