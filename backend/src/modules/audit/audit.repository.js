const FORBIDDEN_METADATA_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'refreshtoken',
  'refresh_token',
  'refreshtokenhash',
  'refresh_token_hash',
  'accesstoken',
  'access_token',
  'token',
  'secret',
]);

function sanitizeMetadata(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  const clean = {};
  for (const [key, value] of Object.entries(input)) {
    if (FORBIDDEN_METADATA_KEYS.has(key.toLowerCase())) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

export async function recordAuthAudit(
  db,
  {
    eventType,
    actorUserId = null,
    targetUserId = null,
    sessionId = null,
    ipAddress = null,
    userAgent = null,
    metadata = {},
  }
) {
  const safeMeta = sanitizeMetadata(metadata);
  await db.query(
    `INSERT INTO auth_audit_logs
       (event_type, actor_user_id, target_user_id, session_id, ip_address, user_agent, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      eventType,
      actorUserId,
      targetUserId,
      sessionId,
      ipAddress,
      userAgent,
      JSON.stringify(safeMeta),
    ]
  );
}
