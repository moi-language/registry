CREATE TABLE IF NOT EXISTS users (
  githubId INTEGER PRIMARY KEY CHECK (githubId BETWEEN 1 AND 9007199254740991),
  login TEXT CHECK (length(login) BETWEEN 1 AND 39 AND login NOT GLOB '*[^A-Za-z0-9-]*'),
  disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1)),
  createdAt INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
CREATE TABLE IF NOT EXISTS packages (
  name TEXT PRIMARY KEY CHECK (length(name) BETWEEN 1 AND 96 AND name NOT GLOB '*[^A-Za-z0-9_.]*'),
  repository TEXT NOT NULL CHECK (length(repository) BETWEEN 3 AND 256 AND repository NOT GLOB '*[^A-Za-z0-9_./-]*'),
  createdAt INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
CREATE TABLE IF NOT EXISTS packageOwners (
  packageName TEXT NOT NULL REFERENCES packages(name) ON DELETE RESTRICT,
  githubId INTEGER NOT NULL REFERENCES users(githubId) ON DELETE RESTRICT,
  grantedAt INTEGER NOT NULL DEFAULT (unixepoch()),
  revokedAt INTEGER CHECK (revokedAt IS NULL OR revokedAt >= grantedAt),
  PRIMARY KEY (packageName, githubId)
) STRICT;
CREATE INDEX IF NOT EXISTS ownersByUser ON packageOwners(githubId, packageName);
