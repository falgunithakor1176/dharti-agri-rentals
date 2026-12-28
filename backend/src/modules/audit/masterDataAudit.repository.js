export async function recordMasterDataAudit(
  db,
  {
    entityType,
    entityId,
    action,
    actorUserId = null,
    reason = null,
    changes = {},
  }
) {
  await db.query(
    `INSERT INTO master_data_audit_logs
       (entity_type, entity_id, action, actor_user_id, reason, changes)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [entityType, entityId, action, actorUserId, reason, JSON.stringify(changes || {})]
  );
}
