-- Initial reviewed grant only. Never reset a suspension or a revocation.
INSERT INTO users(githubId) VALUES (156551050) ON CONFLICT(githubId) DO NOTHING;
INSERT INTO packages(name, repository) VALUES ('mpkg', 'moislang/mpkg') ON CONFLICT(name) DO NOTHING;
INSERT INTO packageOwners(packageName, githubId)
SELECT name, 156551050 FROM packages WHERE name = 'mpkg' AND repository = 'moislang/mpkg'
ON CONFLICT(packageName, githubId) DO NOTHING;
