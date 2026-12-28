import pg from 'pg';
import { createBookingsService } from '../modules/bookings/bookings.service.js';
import { createJobsService } from '../modules/jobs/jobs.service.js';

const url = new URL(process.env.DATABASE_URL);
if (process.env.NODE_ENV === 'production' || url.pathname !== '/dharti_agri_dev' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error('Schedule samples require local dharti_agri_dev');
}
const db = new pg.Pool({ connectionString: url.href });
const bookings = createBookingsService({ db });
const jobs = createJobsService({ db });
const tag = 'Demo schedule v1';
const plan = [
  // Service, start offset in minutes, duration (zero for the waiting list).
  ['Seed Drill', -5, 95],
  ['Combine Harvester', -5, 155],
  ['Tractor + Rotavator', 30, 120],
  ['Seed Drill', 135, 75],
  ['Combine Harvester', 210, 90],
  ['Tractor + Rotavator', 255, 135],
  ['Seed Drill', 345, 105],
  ['Tractor + Rotavator', -85, 0],
  ['Seed Drill', -45, 0],
  ['Combine Harvester', -15, 0],
];

async function seed() {
  const { rows: [owner] } = await db.query(
    "SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE u.full_name='Demo Owner' AND r.code='OWNER'"
  );
  if (!owner) throw new Error('Demo Owner missing');
  const auth = { userId: owner.id, roles: ['OWNER'] };
  const { rows: farmers } = await db.query('SELECT id FROM farmers WHERE is_active AND user_id IS NULL ORDER BY id LIMIT 10');
  const { rows: services } = await db.query('SELECT id, name FROM rental_services WHERE is_active');
  if (farmers.length < plan.length) throw new Error('Seed demo farmers first');
  const base = Math.floor(Date.now() / 60000) * 60000;
  const at = minutes => new Date(base + minutes * 60000).toISOString();
  for (const [i, [name, offset, duration]] of plan.entries()) {
    const notes = tag + ' #' + (i + 1);
    const serviceId = services.find(s => s.name === name)?.id;
    if (!serviceId) throw new Error('Missing service ' + name);
    let { rows: [b] } = await db.query('SELECT id,status FROM bookings WHERE notes=$1 AND created_by=$2', [notes, owner.id]);
    if (b && (b.status !== 'PENDING' || !duration)) continue;
    let slot;
    if (duration) {
      const times = { startAt: at(offset), endAt: at(offset + duration), travelBufferMins: 30 };
      const resources = await bookings.getAvailableResources({ serviceId, ...times });
      const operator = resources.operators.find(o => o.available);
      const equipmentIds = resources.requirements.flatMap(req => {
        const matches = resources.equipment.filter(e => e.available && e.categoryId === req.categoryId);
        if (matches.length < req.quantity) throw new Error('Equipment unavailable for ' + name);
        return matches.slice(0, req.quantity).map(e => e.id);
      });
      if (!operator) throw new Error('No available operator for ' + name);
      slot = { ...times, equipmentIds, operatorId: operator.id };
    }
    b ??= await bookings.createBooking({
      farmerId: farmers[i].id, serviceId, notes, source: 'DESK', estimatedUnits: String(i + 2),
      idempotencyKey: 'c5480156-538c-45c2-83db-00000000000' + i,
    }, auth);
    if (!duration) {
      await db.query('UPDATE bookings SET requested_at=$1 WHERE id=$2 AND notes=$3', [at(offset), b.id, notes]);
    } else {
      await bookings.scheduleBooking(b.id, slot, owner.id);
      if (offset < 0) await jobs.assistedStartJob({ bookingId: b.id, notes, reason: tag, confirmOnBehalf: true }, auth);
    }
  }
  console.log((await db.query('SELECT status,count(*) FROM bookings WHERE notes LIKE $1 GROUP BY status', [tag + ' #%'])).rows);
}

try {
  await seed();
} finally {
  await db.end();
}
