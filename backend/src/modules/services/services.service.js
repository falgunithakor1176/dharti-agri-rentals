import { withTransaction } from '../../db/pool.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import { recordMasterDataAudit } from '../audit/masterDataAudit.repository.js';

export function createServicesService({ db }) {
  return {
    async listServices() {
      const { rows: services } = await db.query(`
        SELECT s.*,
               r.id AS current_rate_id,
               r.rate AS current_rate,
               r.deposit_amount AS current_deposit,
               r.late_fee_per_day AS current_late_fee,
               r.effective_from AS current_effective_from,
               r.is_demo AS current_rate_is_demo
          FROM rental_services s
          LEFT JOIN LATERAL (
            SELECT id, rate, deposit_amount, late_fee_per_day, effective_from, is_demo
              FROM rental_rates rr
             WHERE rr.service_id = s.id
               AND rr.effective_from <= CURRENT_DATE
               AND (rr.effective_to IS NULL OR rr.effective_to > CURRENT_DATE)
             ORDER BY rr.effective_from DESC
             LIMIT 1
          ) r ON true
         ORDER BY s.is_active DESC, s.id ASC
      `);

      const { rows: reqRows } = await db.query(`
        SELECT sr.service_id, sr.quantity, c.id AS category_id, c.code AS category_code, c.name AS category_name, c.kind
          FROM service_requirements sr
          JOIN equipment_categories c ON c.id = sr.category_id
         ORDER BY sr.service_id, c.id
      `);

      const reqsByService = new Map();
      for (const r of reqRows) {
        const key = String(r.service_id);
        if (!reqsByService.has(key)) reqsByService.set(key, []);
        reqsByService.get(key).push({
          categoryId: String(r.category_id),
          categoryCode: r.category_code,
          categoryName: r.category_name,
          kind: r.kind,
          quantity: r.quantity,
        });
      }

      return services.map((s) => ({
        id: String(s.id),
        code: s.code,
        name: s.name,
        description: s.description,
        billingUnit: s.billing_unit,
        needsOperator: Boolean(s.needs_operator),
        imagePath: s.image_path,
        isActive: s.is_active,
        requirements: reqsByService.get(String(s.id)) || [],
        currentRate: s.current_rate_id
          ? {
              id: String(s.current_rate_id),
              rate: s.current_rate,
              depositAmount: s.current_deposit,
              lateFeePerDay: s.current_late_fee,
              effectiveFrom: s.current_effective_from,
              isDemo: Boolean(s.current_rate_is_demo),
            }
          : null,
      }));
    },

    async listRateHistory(serviceId) {
      const { rows: svc } = await db.query('SELECT id, name FROM rental_services WHERE id = $1', [serviceId]);
      if (svc.length === 0) throw new NotFoundError('Service not found', 'SERVICE_NOT_FOUND');

      const { rows } = await db.query(
        `SELECT * FROM rental_rates WHERE service_id = $1 ORDER BY effective_from DESC, id DESC`,
        [serviceId]
      );
      return {
        serviceId: String(serviceId),
        serviceName: svc[0].name,
        rates: rows.map((r) => ({
          id: String(r.id),
          rate: r.rate,
          depositAmount: r.deposit_amount,
          lateFeePerDay: r.late_fee_per_day,
          effectiveFrom: r.effective_from,
          effectiveTo: r.effective_to,
          notes: r.notes,
          isDemo: Boolean(r.is_demo),
          createdAt: r.created_at,
        })),
      };
    },

    /**
     * Adds a new versioned rate row. If an open-ended current rate starts strictly before
     * effectiveFrom, it is automatically closed on effectiveFrom so history stays non-overlapping.
     */
    async addRateVersion(serviceId, data, actorUserId) {
      if (data.effectiveTo && data.effectiveTo <= data.effectiveFrom) {
        throw new BadRequestError('effectiveTo must be after effectiveFrom.', undefined, 'INVALID_DATE_RANGE');
      }

      try {
        return await withTransaction(async (client) => {
          const { rows: svc } = await client.query(
            'SELECT id FROM rental_services WHERE id = $1 FOR UPDATE',
            [serviceId]
          );
          if (svc.length === 0) throw new NotFoundError('Service not found', 'SERVICE_NOT_FOUND');

          // Close existing open-ended rate starting before the new version
          await client.query(
            `UPDATE rental_rates
                SET effective_to = $2::date
              WHERE service_id = $1
                AND effective_to IS NULL
                AND effective_from < $2::date`,
            [serviceId, data.effectiveFrom]
          );

          const { rows } = await client.query(
            `INSERT INTO rental_rates
               (service_id, rate, deposit_amount, late_fee_per_day, effective_from, effective_to, notes, is_demo, created_by)
             VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, false, $8)
             RETURNING *`,
            [
              serviceId,
              data.rate,
              data.depositAmount ?? '0.00',
              data.lateFeePerDay ?? '0.00',
              data.effectiveFrom,
              data.effectiveTo ?? null,
              data.notes ?? null,
              actorUserId,
            ]
          );

          await recordMasterDataAudit(client, {
            entityType: 'RATE',
            entityId: rows[0].id,
            action: 'SERVICE_RATE_ADDED',
            actorUserId,
            changes: {
              after: {
                serviceId: String(serviceId),
                rate: rows[0].rate,
                depositAmount: rows[0].deposit_amount,
                effectiveFrom: rows[0].effective_from,
              },
            },
          });

          return {
            id: String(rows[0].id),
            serviceId: String(serviceId),
            rate: rows[0].rate,
            depositAmount: rows[0].deposit_amount,
            lateFeePerDay: rows[0].late_fee_per_day,
            effectiveFrom: rows[0].effective_from,
            effectiveTo: rows[0].effective_to,
            notes: rows[0].notes,
            isDemo: Boolean(rows[0].is_demo),
          };
        }, db);
      } catch (err) {
        if (err?.code === '23P01') {
          throw new ConflictError(
            'This rate date range overlaps an existing rate version for the service.',
            'RATE_PERIOD_OVERLAP'
          );
        }
        throw err;
      }
    },
  };
}
