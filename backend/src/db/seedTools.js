import pg from 'pg';
import { createToolsService } from '../modules/tools/tools.routes.js';

const url = new URL(process.env.DATABASE_URL);
if (process.env.NODE_ENV === 'production' || url.pathname !== '/dharti_agri_dev' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error('Tool samples require local dharti_agri_dev');
}
const db = new pg.Pool({ connectionString: url.href });
const tools = createToolsService({ db });

async function seed() {
  const { rows: [manager] } = await db.query(
    "SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.full_name='Demo Manager' AND r.code='MANAGER'"
  );
  const { rows: [farmer] } = await db.query(
    "SELECT f.id, f.user_id FROM farmers f JOIN users u ON u.id=f.user_id WHERE u.full_name='Demo Farmer' AND f.is_active"
  );
  const { rows: offline } = await db.query('SELECT id FROM farmers WHERE is_active AND user_id IS NULL ORDER BY id LIMIT 5');
  if (!manager || !farmer || offline.length < 5) throw new Error('Seed the demo accounts and farmers first');
  const desk = { userId: manager.id, roles: ['MANAGER'] };
  const portal = { userId: farmer.user_id, roles: ['FARMER'] };
  const samples = [
    ['WP-03', farmer, 'returned', 1],
    ['BS-03', offline[0], 'returned', 2],
    ['WP-02', offline[1], 'returned', 3],
    ['BS-01', farmer, 'active', 2],
    ['WP-01', offline[2], 'active', 1],
    ['BS-03', offline[3], 'active', 3],
    ['WP-02', farmer, 'request', 2],
    ['BS-02', offline[4], 'request', 4],
  ];
  for (const [i, [code, renter, type, days]] of samples.entries()) {
    const { rows: [tool] } = await db.query(
      "SELECT e.id, s.id AS service_id FROM equipment e JOIN service_requirements sr ON sr.category_id=e.category_id JOIN rental_services s ON s.id=sr.service_id WHERE e.asset_code=$1 AND s.is_active AND s.name LIKE 'Small Tool%'", [code]
    );
    if (!tool) throw new Error('Missing rental service for ' + code);
    const checkout = type !== 'request';
    const { rental, idempotentReplay } = await tools.checkoutOrRequest({
      equipmentId: tool.id, serviceId: tool.service_id, farmerId: renter.id, qty: 1,
      expectedReturnAt: new Date(Date.now() + days * 86400000).toISOString(),
      checkoutImmediately: checkout, collectDeposit: checkout, depositMethod: 'CASH',
      conditionOut: checkout ? 'Inspected and working' : null,
      notes: 'Demo tool rental #' + (i + 1),
      idempotencyKey: '0f427817-85ed-4ba3-979a-e8a7b1c8d00' + i,
    }, !checkout && renter === farmer ? portal : desk);
    if (type === 'returned' && rental.status === 'CHECKED_OUT') {
      await tools.returnTool(rental.id, {
        returnQty: 1, conditionIn: 'Clean and working', refundDepositAmount: rental.depositCollected,
      }, desk);
    }
    console.log(code, type, idempotentReplay ? 'existing' : 'added');
  }
}

try {
  await seed();
} finally {
  await db.end();
}
