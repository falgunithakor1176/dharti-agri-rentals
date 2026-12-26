export async function findUserByPhone(db, normalizedPhone) {
  const { rows } = await db.query(
    `SELECT id, full_name, phone, email, password_hash, preferred_language,
            is_active, token_version, failed_login_attempts, locked_until,
            must_change_password, verification_status, village_name
       FROM users
      WHERE phone = $1`,
    [normalizedPhone]
  );
  return rows[0] || null;
}

export async function findUserByIdForShare(db, userId) {
  const { rows } = await db.query(
    `SELECT id, full_name, phone, email, preferred_language,
            is_active, token_version, must_change_password, verification_status, village_name
       FROM users
      WHERE id = $1
      FOR SHARE`,
    [userId]
  );
  return rows[0] || null;
}

export async function findUserByIdWithPassword(db, userId) {
  const { rows } = await db.query(
    `SELECT id, full_name, phone, email, password_hash, preferred_language,
            is_active, token_version, must_change_password, verification_status, village_name
       FROM users
      WHERE id = $1
      FOR UPDATE`,
    [userId]
  );
  return rows[0] || null;
}

export async function createFarmerUser(db, { fullName, phone, villageName, passwordHash, preferredLanguage }) {
  const { rows: roleRows } = await db.query(`SELECT id FROM roles WHERE code = 'FARMER'`);
  if (roleRows.length === 0) {
    throw new Error('FARMER role missing. Run `npm run seed` first.');
  }
  const farmerRoleId = roleRows[0].id;

  // Self-registered farmers can log in immediately (verification_status = 'ACTIVE').
  // verified_by / verified_at remain NULL until identity is confirmed for linking existing private farmer records.
  const { rows } = await db.query(
    `INSERT INTO users
       (full_name, phone, password_hash, preferred_language,
        is_active, must_change_password, verification_status, village_name, password_changed_at)
     VALUES ($1, $2, $3, $4, true, false, 'ACTIVE', $5, now())
     RETURNING id, full_name, phone, email, preferred_language,
               is_active, must_change_password, verification_status, verified_at, village_name, created_at`,
    [fullName, phone, passwordHash, preferredLanguage, villageName]
  );
  const user = rows[0];

  await db.query(
    `INSERT INTO user_roles (user_id, role_id, assigned_by)
     VALUES ($1, $2, NULL)`,
    [user.id, farmerRoleId]
  );

  return user;
}

export async function updateUserPasswordAfterChange(db, { userId, passwordHash }) {
  const { rows } = await db.query(
    `UPDATE users
        SET password_hash = $2,
            must_change_password = false,
            password_changed_at = now(),
            token_version = token_version + 1,
            failed_login_attempts = 0,
            locked_until = NULL
      WHERE id = $1
      RETURNING id, full_name, phone, email, preferred_language,
                is_active, token_version, must_change_password, verification_status, village_name`,
    [userId, passwordHash]
  );
  return rows[0];
}

export async function getUserRolesAndPermissions(db, userId) {
  const { rows: roleRows } = await db.query(
    `SELECT r.code
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = $1
      ORDER BY r.code`,
    [userId]
  );

  const { rows: permRows } = await db.query(
    `SELECT DISTINCT p.code
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = $1
      ORDER BY p.code`,
    [userId]
  );

  return {
    roles: roleRows.map((r) => r.code),
    permissions: permRows.map((p) => p.code),
  };
}

/**
 * Single indexed lookup validating live session status, user active status,
 * matching token_version, and fetching current roles & permissions.
 */
export async function getActiveAuthContext(db, { userId, sessionId, tokenVersion }) {
  const { rows } = await db.query(
    `SELECT u.id, u.full_name, u.phone, u.email, u.preferred_language,
            u.must_change_password, u.verification_status, u.village_name,
            COALESCE(
              ARRAY_AGG(DISTINCT r.code ORDER BY r.code) FILTER (WHERE r.code IS NOT NULL),
              ARRAY[]::VARCHAR[]
            ) AS roles,
            COALESCE(
              ARRAY_AGG(DISTINCT p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL),
              ARRAY[]::VARCHAR[]
            ) AS permissions
       FROM users u
       JOIN auth_sessions s
         ON s.user_id = u.id
        AND s.id = $2
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE u.id = $1
        AND u.is_active = true
        AND u.verification_status = 'ACTIVE'
        AND u.token_version = $3
      GROUP BY u.id`,
    [userId, sessionId, tokenVersion]
  );
  return rows[0] || null;
}

export async function recordFailedLoginAttempt(db, { userId, maxAttempts, lockoutMinutes }) {
  const { rows } = await db.query(
    `UPDATE users
        SET failed_login_attempts = failed_login_attempts + 1,
            locked_until = CASE
              WHEN failed_login_attempts + 1 >= $2
                THEN now() + make_interval(mins => $3)
              ELSE locked_until
            END
      WHERE id = $1
      RETURNING failed_login_attempts, locked_until`,
    [userId, maxAttempts, lockoutMinutes]
  );
  return rows[0];
}

export async function resetLoginAttemptsOnSuccess(db, userId) {
  await db.query(
    `UPDATE users
        SET failed_login_attempts = 0,
            locked_until = NULL,
            last_login_at = now()
      WHERE id = $1`,
    [userId]
  );
}

export async function createAuthSession(
  db,
  { id, userId, refreshTokenHash, tokenFamilyId, deviceLabel, ipAddress, userAgent, expiresAt }
) {
  const { rows } = await db.query(
    `INSERT INTO auth_sessions
       (id, user_id, refresh_token_hash, token_family_id, device_label, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, token_family_id, expires_at`,
    [id, userId, refreshTokenHash, tokenFamilyId, deviceLabel, ipAddress, userAgent, expiresAt]
  );
  return rows[0];
}

export async function findSessionByHashForUpdate(db, refreshTokenHash) {
  const { rows } = await db.query(
    `SELECT id, user_id, token_family_id, replaced_by_session_id,
            expires_at, revoked_at, revoked_reason, device_label
       FROM auth_sessions
      WHERE refresh_token_hash = $1
      FOR UPDATE`,
    [refreshTokenHash]
  );
  return rows[0] || null;
}

export async function markSessionRotated(db, { sessionId, replacedBySessionId }) {
  await db.query(
    `UPDATE auth_sessions
        SET revoked_at = now(),
            revoked_reason = 'ROTATED',
            replaced_by_session_id = $2,
            last_used_at = now()
      WHERE id = $1`,
    [sessionId, replacedBySessionId]
  );
}

export async function revokeSessionById(db, { sessionId, userId, reason }) {
  const { rowCount } = await db.query(
    `UPDATE auth_sessions
        SET revoked_at = now(),
            revoked_reason = $3,
            last_used_at = now()
      WHERE id = $1
        AND user_id = $2
        AND revoked_at IS NULL`,
    [sessionId, userId, reason]
  );
  return rowCount > 0;
}

export async function revokeSessionByHash(db, { refreshTokenHash, reason }) {
  const { rows } = await db.query(
    `UPDATE auth_sessions
        SET revoked_at = now(),
            revoked_reason = $2,
            last_used_at = now()
      WHERE refresh_token_hash = $1
        AND revoked_at IS NULL
      RETURNING id, user_id`,
    [refreshTokenHash, reason]
  );
  return rows[0] || null;
}

export async function revokeSessionFamily(db, { tokenFamilyId, reason }) {
  const { rowCount } = await db.query(
    `UPDATE auth_sessions
        SET revoked_at = now(),
            revoked_reason = $2
      WHERE token_family_id = $1
        AND revoked_at IS NULL`,
    [tokenFamilyId, reason]
  );
  return rowCount;
}

export async function revokeAllUserSessions(db, { userId, reason }) {
  const { rowCount } = await db.query(
    `UPDATE auth_sessions
        SET revoked_at = now(),
            revoked_reason = $2
      WHERE user_id = $1
        AND revoked_at IS NULL`,
    [userId, reason]
  );
  return rowCount;
}

export async function incrementTokenVersion(db, userId) {
  const { rows } = await db.query(
    `UPDATE users
        SET token_version = token_version + 1
      WHERE id = $1
      RETURNING token_version`,
    [userId]
  );
  return rows[0]?.token_version;
}
