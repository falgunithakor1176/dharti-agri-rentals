import { z } from 'zod';
import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { requirePasswordChanged } from '../../middleware/authorize.js';
import { NotFoundError } from '../../utils/errors.js';

const notifIdParamSchema = z.object({
  id: z.string().regex(/^\d+$/, 'Notification id must be numeric'),
});

/**
 * Inserts a deduplicated in-app notification row inside an existing DB client or pool.
 * Safe to call inside transactions: conflicts on dedup_key are silently ignored.
 */
export async function createNotification(
  dbOrClient,
  {
    userId,
    category = 'GENERAL',
    titleEn,
    titleHi,
    messageEn,
    messageHi,
    entityType = null,
    entityId = null,
    linkPath = null,
    dedupKey = null,
  }
) {
  if (!userId) return null;
  const { rows } = await dbOrClient.query(
    `INSERT INTO notifications
       (user_id, category, title_en, title_hi, message_en, message_hi, entity_type, entity_id, link_path, dedup_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (dedup_key) WHERE dedup_key IS NOT NULL DO NOTHING
     RETURNING id`,
    [
      userId,
      category,
      String(titleEn).slice(0, 160),
      String(titleHi || titleEn).slice(0, 160),
      String(messageEn),
      String(messageHi || messageEn),
      entityType,
      entityId,
      linkPath,
      dedupKey,
    ]
  );
  return rows[0]?.id ? String(rows[0].id) : null;
}

export async function resolveFarmerUserId(dbOrClient, farmerId) {
  if (!farmerId) return null;
  const { rows } = await dbOrClient.query(
    `SELECT user_id FROM farmers WHERE id = $1 AND is_active = true AND user_id IS NOT NULL LIMIT 1`,
    [farmerId]
  );
  return rows[0]?.user_id || null;
}

export function createNotificationsService({ db }) {
  return {
    async listForUser(userId, { unreadOnly = false, limit = 50 } = {}) {
      const params = [userId, Math.min(Math.max(Number(limit) || 50, 1), 100)];
      const unreadClause = unreadOnly ? 'AND is_read = false' : '';
      const [{ rows }, { rows: countRows }] = await Promise.all([
        db.query(
          `SELECT id, category, title_en, title_hi, message_en, message_hi,
                  entity_type, entity_id, link_path, is_read, read_at, created_at
             FROM notifications
            WHERE user_id = $1 ${unreadClause}
            ORDER BY created_at DESC, id DESC
            LIMIT $2`,
          params
        ),
        db.query(
          `SELECT COUNT(*)::int AS unread_count FROM notifications WHERE user_id = $1 AND is_read = false`,
          [userId]
        ),
      ]);

      return {
        unreadCount: countRows[0]?.unread_count ?? 0,
        notifications: rows.map((r) => ({
          id: String(r.id),
          category: r.category,
          titleEn: r.title_en,
          titleHi: r.title_hi,
          messageEn: r.message_en,
          messageHi: r.message_hi,
          entityType: r.entity_type,
          entityId: r.entity_id ? String(r.entity_id) : null,
          linkPath: r.link_path,
          isRead: Boolean(r.is_read),
          readAt: r.read_at,
          createdAt: r.created_at,
        })),
      };
    },

    async markRead(userId, id) {
      const { rows } = await db.query(
        `UPDATE notifications
            SET is_read = true, read_at = COALESCE(read_at, now())
          WHERE id = $1 AND user_id = $2
          RETURNING id, is_read, read_at`,
        [id, userId]
      );
      if (rows.length === 0) {
        throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
      }
      return { id: String(rows[0].id), isRead: true, readAt: rows[0].read_at };
    },

    async markAllRead(userId) {
      const res = await db.query(
        `UPDATE notifications
            SET is_read = true, read_at = now()
          WHERE user_id = $1 AND is_read = false`,
        [userId]
      );
      return { updatedCount: res.rowCount || 0 };
    },
  };
}

export function createNotificationsRouter({ notificationsService, authenticate }) {
  const router = Router();
  router.use(authenticate, requirePasswordChanged);

  router.get('/', async (req, res) => {
    const unreadOnly = req.query.unreadOnly === 'true';
    res.status(200).json(await notificationsService.listForUser(req.auth.userId, { unreadOnly }));
  });

  router.post('/read-all', async (req, res) => {
    res.status(200).json(await notificationsService.markAllRead(req.auth.userId));
  });

  router.post('/:id/read', validate({ params: notifIdParamSchema }), async (req, res) => {
    res.status(200).json(await notificationsService.markRead(req.auth.userId, req.validatedParams.id));
  });

  return router;
}
