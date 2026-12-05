CREATE TABLE aiva_assistant_sessions (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX aiva_assistant_session_expiry ON aiva_assistant_sessions (expires_at);

CREATE TABLE aiva_assistant_oauth (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES aiva_assistant_sessions (id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  return_to TEXT NOT NULL,
  verifier TEXT NOT NULL,
  claimed INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  UNIQUE (session_id, provider)
);

CREATE INDEX aiva_assistant_oauth_expiry ON aiva_assistant_oauth (expires_at);

CREATE TABLE aiva_assistant_accounts (
  session_id TEXT NOT NULL REFERENCES aiva_assistant_sessions (id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  sealed_tokens TEXT NOT NULL,
  PRIMARY KEY (session_id, provider)
);

CREATE TABLE aiva_assistant_confirmations (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES aiva_assistant_sessions (id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  sealed_action TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX aiva_assistant_confirmation_expiry ON aiva_assistant_confirmations (expires_at);
CREATE INDEX aiva_assistant_confirmation_session ON aiva_assistant_confirmations (session_id);
