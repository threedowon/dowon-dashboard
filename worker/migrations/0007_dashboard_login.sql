CREATE TABLE dashboard_logins (
 id TEXT PRIMARY KEY,
 browser_hash TEXT NOT NULL,
 owner TEXT NOT NULL,
 number INTEGER,
 remember INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','approved','denied','active')),
 expires INTEGER NOT NULL,
 session_hash TEXT UNIQUE
);
CREATE INDEX dashboard_login_expiry ON dashboard_logins(expires);
CREATE TABLE dashboard_recovery_used (hash TEXT PRIMARY KEY, used INTEGER NOT NULL, claim TEXT NOT NULL);
CREATE TABLE dashboard_login_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX dashboard_limits_expiry ON dashboard_login_limits(expires);
