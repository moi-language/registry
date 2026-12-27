// Only call after GitHub verification or validation of a private registry session.
// Old sessions may fill a missing login, but cannot undo a later rename or suspension.
export async function identify(db, user, fresh) {
  const row = await db.prepare(`
    INSERT INTO users(githubId, login) VALUES (?, ?)
    ON CONFLICT(githubId) DO UPDATE SET login = excluded.login
    WHERE users.disabled = 0 AND (users.login IS NULL OR (? = 1 AND users.login <> excluded.login))
    RETURNING login`).bind(user.id, user.login, fresh ? 1 : 0).first();
  return row ?? db.prepare("SELECT login FROM users WHERE githubId = ? AND disabled = 0")
    .bind(user.id).first();
}

// D1 can revoke immediately. An additional grant still requires independent source review.
export async function permitted(db, owners, name, id) {
  const reviewed = owners.get(name);
  if (reviewed?.id !== String(id)) return false;
  const grant = await db.prepare(`
    SELECT 1 AS allowed FROM packageOwners AS o
    JOIN users AS u ON u.githubId = o.githubId
    JOIN packages AS p ON p.name = o.packageName
    WHERE o.packageName = ? AND o.githubId = ? AND p.repository = ?
      AND u.disabled = 0 AND o.revokedAt IS NULL`)
    .bind(name, id, reviewed.repository).first();
  return grant?.allowed === 1;
}
